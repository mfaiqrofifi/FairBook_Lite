import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentEntity } from '../database/entities/payment.entity';
import { ReservationEntity } from '../database/entities/reservation.entity';
import { QueueModule } from '../queue/queue.module';
import { PaymentsController } from './payments.controller';
import { MidtransService } from './midtrans.service';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    ConfigModule,
    QueueModule,
    TypeOrmModule.forFeature([PaymentEntity, ReservationEntity]),
  ],
  controllers: [PaymentsController],
  providers: [MidtransService, PaymentsService],
  exports: [MidtransService, PaymentsService],
})
export class PaymentsModule {}
