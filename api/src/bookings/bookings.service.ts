import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { IdempotencyKeyEntity } from '../database/entities/idempotency-key.entity';
import { PaymentEntity } from '../database/entities/payment.entity';
import { ReservationEntity } from '../database/entities/reservation.entity';
import { SlotEntity } from '../database/entities/slot.entity';
import { RedisService } from '../redis/redis.service';
import { BookingResponseDto } from './dto/booking-response.dto';
import { CreateBookingDto } from './dto/create-booking.dto';

const BOOKINGS_RATE_LIMIT_KEY_PREFIX = 'fairbook:rate_limit:bookings';
const DEFAULT_PAYMENT_PROVIDER = 'mock_gateway';
const DEFAULT_PAYMENT_AMOUNT = 10000;
const DEFAULT_PAYMENT_EXPIRY_MINUTES = 15;

@Injectable()
export class BookingsService {
  private readonly bookingsRateLimitMax: number;
  private readonly bookingsRateLimitWindowSeconds: number;

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(ReservationEntity)
    private readonly reservationsRepository: Repository<ReservationEntity>,
    @InjectRepository(IdempotencyKeyEntity)
    private readonly idempotencyKeysRepository: Repository<IdempotencyKeyEntity>,
    @InjectRepository(PaymentEntity)
    private readonly paymentsRepository: Repository<PaymentEntity>,
    @InjectRepository(SlotEntity)
    private readonly slotsRepository: Repository<SlotEntity>,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.bookingsRateLimitMax = this.parsePositiveNumber(
      this.configService.get<string>('BOOKINGS_RATE_LIMIT_MAX'),
      5,
    );
    this.bookingsRateLimitWindowSeconds = this.parsePositiveNumber(
      this.configService.get<string>('BOOKINGS_RATE_LIMIT_WINDOW_SECONDS'),
      60,
    );
  }

  async createBooking(
    createBookingDto: CreateBookingDto,
  ): Promise<BookingResponseDto> {
    const slotId = this.normalizeSlotId(createBookingDto.slot_id);
    let createdReservationId: string | null = null;
    await this.ensureSlotExists(slotId);

    const existingIdempotencyKey = await this.findExistingIdempotencyKey(
      createBookingDto.idempotency_key,
    );

    if (existingIdempotencyKey) {
      return this.handleExistingIdempotencyKey(existingIdempotencyKey);
    }

    await this.enforceBookingRateLimit(createBookingDto.user_id);
    const reservedResponse = await this.reserveIdempotencyKey(
      createBookingDto,
      slotId,
    );

    if (reservedResponse) {
      return reservedResponse;
    }

    try {
      const reservation = await this.dataSource.transaction(
        async (entityManager) => {
          const reservationsRepository =
            entityManager.getRepository(ReservationEntity);
          const paymentsRepository = entityManager.getRepository(PaymentEntity);

          const reservation = reservationsRepository.create({
            userId: createBookingDto.user_id,
            slotId,
            status: 'pending_payment',
          });

          const savedReservation = await reservationsRepository.save(reservation);

          const expiredAt = this.buildPaymentExpiryDate();
          const payment = paymentsRepository.create({
            bookingId: savedReservation.id,
            provider: DEFAULT_PAYMENT_PROVIDER,
            externalTransactionId: null,
            amount: String(DEFAULT_PAYMENT_AMOUNT),
            status: 'pending',
            paymentUrl: this.buildPaymentUrl(savedReservation.id),
            expiredAt,
          });

          await paymentsRepository.save(payment);

          return savedReservation;
        },
      );

      const bookingResponse = this.toBookingResponse(reservation);
      createdReservationId = bookingResponse.id;

      await this.idempotencyKeysRepository.update(
        { key: createBookingDto.idempotency_key },
        {
          status: 'completed',
          response: {
            id: bookingResponse.id,
            user_id: bookingResponse.user_id,
            slot_id: bookingResponse.slot_id,
            status: bookingResponse.status,
            created_at: bookingResponse.created_at,
          },
        },
      );

      return bookingResponse;
    } catch (error) {
      if (createdReservationId) {
        await this.paymentsRepository.delete({ bookingId: createdReservationId });
        await this.reservationsRepository.delete({ id: createdReservationId });
      }
      await this.clearIdempotencyKey(createBookingDto.idempotency_key);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new InternalServerErrorException('Failed to create booking');
    }
  }

  async getBooking(id: string): Promise<BookingResponseDto> {
    const reservationId = this.normalizeReservationId(id);

    try {
      const reservation = await this.reservationsRepository.findOneBy({
        id: reservationId,
      });

      if (!reservation) {
        throw new NotFoundException('Booking not found');
      }

      return this.toBookingResponse(reservation);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      throw new InternalServerErrorException('Failed to load booking');
    }
  }

  private normalizeSlotId(value: string): string {
    const match = value.match(/^(?:slot-)?(\d+)$/);

    if (!match) {
      throw new BadRequestException(
        'slot_id must be a numeric slot id such as "1" or "slot-1"',
      );
    }

    return match[1];
  }

  private normalizeReservationId(value: string): string {
    if (!/^\d+$/.test(value)) {
      throw new BadRequestException('Booking id must be numeric');
    }

    return value;
  }

  private toBookingResponse(
    reservation: ReservationEntity,
  ): BookingResponseDto {
    return {
      id: reservation.id,
      user_id: reservation.userId,
      slot_id: reservation.slotId,
      status: reservation.status,
      created_at: reservation.createdAt.toISOString(),
    };
  }

  private async ensureSlotExists(slotId: string): Promise<void> {
    const slot = await this.slotsRepository.findOneBy({ id: slotId });

    if (!slot) {
      throw new NotFoundException('Slot not found');
    }
  }

  private parsePositiveNumber(value: string | undefined, fallback: number): number {
    const parsedValue = Number(value);

    return Number.isNaN(parsedValue) || parsedValue <= 0
      ? fallback
      : parsedValue;
  }

  private async enforceBookingRateLimit(userId: string): Promise<void> {
    const key = `${BOOKINGS_RATE_LIMIT_KEY_PREFIX}:${userId}`;
    const currentCount = await this.redisService.increment(key);

    if (currentCount === 1) {
      await this.redisService.expire(key, this.bookingsRateLimitWindowSeconds);
    }

    if (currentCount > this.bookingsRateLimitMax) {
      throw new HttpException(
        `Booking rate limit exceeded. Try again in ${this.bookingsRateLimitWindowSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async findExistingIdempotencyKey(
    key: string,
  ): Promise<IdempotencyKeyEntity | null> {
    return this.idempotencyKeysRepository.findOneBy({ key });
  }

  private async reserveIdempotencyKey(
    createBookingDto: CreateBookingDto,
    slotId: string,
  ): Promise<BookingResponseDto | null> {
    try {
      await this.idempotencyKeysRepository.insert({
        key: createBookingDto.idempotency_key,
        userId: createBookingDto.user_id,
        slotId,
        status: 'started',
        response: null,
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string })?.code === '23505'
      ) {
        const existingIdempotencyKey = await this.findExistingIdempotencyKey(
          createBookingDto.idempotency_key,
        );

        if (existingIdempotencyKey) {
          return this.handleExistingIdempotencyKey(existingIdempotencyKey);
        }
      }

      throw error;
    }

    return null;
  }

  private handleExistingIdempotencyKey(
    idempotencyKey: IdempotencyKeyEntity,
  ): BookingResponseDto {
    if (idempotencyKey.status === 'completed' && idempotencyKey.response) {
      return this.toBookingResponseFromStoredResponse(idempotencyKey.response);
    }

    throw new ConflictException(
      'A booking request with the same idempotency_key is already being processed',
    );
  }

  private toBookingResponseFromStoredResponse(
    response: Record<string, unknown>,
  ): BookingResponseDto {
    return {
      id: String(response.id),
      user_id: String(response.user_id),
      slot_id: String(response.slot_id),
      status: String(response.status),
      created_at: String(response.created_at),
    };
  }

  private async clearIdempotencyKey(key: string): Promise<void> {
    await this.idempotencyKeysRepository.delete({ key });
  }

  private buildPaymentUrl(bookingId: string): string {
    return `https://payments.example.local/checkout/${bookingId}`;
  }

  private buildPaymentExpiryDate(): Date {
    const expiresAt = new Date();
    expiresAt.setMinutes(
      expiresAt.getMinutes() + DEFAULT_PAYMENT_EXPIRY_MINUTES,
    );
    return expiresAt;
  }
}
