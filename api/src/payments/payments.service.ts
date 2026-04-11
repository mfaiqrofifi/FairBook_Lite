import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PaymentEntity } from '../database/entities/payment.entity';
import { ReservationEntity } from '../database/entities/reservation.entity';
import { QueueService } from '../queue/queue.service';
import { MidtransCallbackDto } from './dto/midtrans-callback.dto';
import { MidtransService } from './midtrans.service';

type CallbackStateUpdate = {
  paymentStatus: string;
  bookingStatus: string;
};

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(PaymentEntity)
    private readonly paymentsRepository: Repository<PaymentEntity>,
    @InjectRepository(ReservationEntity)
    private readonly reservationsRepository: Repository<ReservationEntity>,
    private readonly midtransService: MidtransService,
    private readonly queueService: QueueService,
  ) {}

  async handleMidtransCallback(payload: MidtransCallbackDto): Promise<{
    success: true;
  }> {
    this.validateCallbackPayload(payload);

    if (!this.midtransService.verifySignature(payload)) {
      throw new UnauthorizedException('Invalid Midtrans callback signature');
    }

    const bookingId = this.midtransService.extractBookingIdFromOrderId(
      payload.order_id,
    );
    const targetState = this.mapMidtransState(payload);
    let bookingJobPayload:
      | {
          bookingId: string;
          userId: string;
          slotId: string;
        }
      | null = null;

    await this.dataSource.transaction(async (entityManager) => {
      const paymentsRepository = entityManager.getRepository(PaymentEntity);
      const reservationsRepository =
        entityManager.getRepository(ReservationEntity);

      const payment = await paymentsRepository.findOne({
        where: {
          bookingId,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!payment) {
        throw new NotFoundException(
          `Payment not found for booking_id=${bookingId}`,
        );
      }

      const reservation = await reservationsRepository.findOne({
        where: {
          id: bookingId,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!reservation) {
        throw new NotFoundException(
          `Booking not found for booking_id=${bookingId}`,
        );
      }

      const nextPaymentStatus = this.resolvePaymentStatus(
        payment.status,
        targetState.paymentStatus,
      );
      const nextBookingStatus = this.resolveBookingStatus(
        reservation.status,
        targetState.bookingStatus,
      );

      if (
        targetState.paymentStatus === 'confirmed' &&
        nextBookingStatus === 'payment_confirmed'
      ) {
        bookingJobPayload = {
          bookingId: reservation.id,
          userId: reservation.userId,
          slotId: reservation.slotId,
        };
      }

      await paymentsRepository.update(
        { id: payment.id },
        {
          status: nextPaymentStatus,
        },
      );

      await reservationsRepository.update(
        { id: reservation.id },
        {
          status: nextBookingStatus,
        },
      );

      this.logger.log(
        [
          'processed Midtrans callback',
          `booking_id=${bookingId}`,
          `order_id=${payload.order_id}`,
          `transaction_status=${payload.transaction_status}`,
          `payment_status=${nextPaymentStatus}`,
          `booking_status=${nextBookingStatus}`,
        ].join(' '),
      );
    });

    if (bookingJobPayload) {
      try {
        await this.queueService.enqueueBookingJob({
          booking_id: bookingJobPayload.bookingId,
          user_id: bookingJobPayload.userId,
          slot_id: bookingJobPayload.slotId,
          idempotency_key: '',
        });

        this.logger.log(
          `enqueued booking finalization job after payment confirmation booking_id=${bookingJobPayload.bookingId}`,
        );
      } catch (error) {
        this.logger.error(
          `failed to enqueue booking finalization job booking_id=${bookingJobPayload.bookingId}`,
          error instanceof Error ? error.stack : undefined,
        );

        throw new InternalServerErrorException(
          'Payment confirmed but booking finalization could not be queued',
        );
      }
    }

    return { success: true };
  }

  private validateCallbackPayload(payload: MidtransCallbackDto): void {
    if (
      !payload.order_id ||
      !payload.status_code ||
      !payload.gross_amount ||
      !payload.signature_key ||
      !payload.transaction_status
    ) {
      throw new BadRequestException('Invalid Midtrans callback payload');
    }
  }

  private mapMidtransState(payload: MidtransCallbackDto): CallbackStateUpdate {
    switch (payload.transaction_status) {
      case 'settlement':
        return {
          paymentStatus: 'confirmed',
          bookingStatus: 'payment_confirmed',
        };
      case 'capture':
        return payload.fraud_status === 'challenge'
          ? {
              paymentStatus: 'pending',
              bookingStatus: 'pending_payment',
            }
          : {
              paymentStatus: 'confirmed',
              bookingStatus: 'payment_confirmed',
            };
      case 'pending':
        return {
          paymentStatus: 'pending',
          bookingStatus: 'pending_payment',
        };
      case 'expire':
        return {
          paymentStatus: 'expired',
          bookingStatus: 'expired',
        };
      case 'cancel':
      case 'deny':
      case 'failure':
        return {
          paymentStatus: 'failed',
          bookingStatus: 'failed',
        };
      default:
        throw new BadRequestException(
          `Unsupported Midtrans transaction_status=${payload.transaction_status}`,
        );
    }
  }

  private resolvePaymentStatus(current: string, next: string): string {
    if (current === 'confirmed') {
      return current;
    }

    if (current === 'expired' || current === 'failed') {
      return current;
    }

    return next;
  }

  private resolveBookingStatus(current: string, next: string): string {
    if (current === 'payment_confirmed') {
      return current;
    }

    if (current === 'processing' || current === 'success') {
      return current;
    }

    if (current === 'expired' || current === 'failed') {
      return current;
    }

    return next;
  }
}
