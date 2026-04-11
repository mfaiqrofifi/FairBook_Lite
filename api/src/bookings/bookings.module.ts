import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyKeyEntity } from '../database/entities/idempotency-key.entity';
import { PaymentEntity } from '../database/entities/payment.entity';
import { PaymentsModule } from '../payments/payments.module';
import { ReservationEntity } from '../database/entities/reservation.entity';
import { SlotEntity } from '../database/entities/slot.entity';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Module({
  imports: [
    PaymentsModule,
    TypeOrmModule.forFeature([
      ReservationEntity,
      SlotEntity,
      IdempotencyKeyEntity,
      PaymentEntity,
    ]),
  ],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
