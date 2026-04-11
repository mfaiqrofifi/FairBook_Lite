import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';
import { PaymentEntity } from './entities/payment.entity';
import { ReservationEntity } from './entities/reservation.entity';
import { SlotEntity } from './entities/slot.entity';
import { getDatabaseConfig } from './typeorm.config';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        getDatabaseConfig(configService),
    }),
    TypeOrmModule.forFeature([
      SlotEntity,
      ReservationEntity,
      IdempotencyKeyEntity,
      PaymentEntity,
    ]),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
