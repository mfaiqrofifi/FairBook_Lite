import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';
import { PaymentEntity } from './entities/payment.entity';
import { ReservationEntity } from './entities/reservation.entity';
import { SlotEntity } from './entities/slot.entity';

function parseNumber(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsedValue = Number(value);
  return Number.isNaN(parsedValue) ? fallback : parsedValue;
}

export function getDatabaseConfig(
  configService: ConfigService,
): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    host: configService.get<string>('POSTGRES_HOST', 'localhost'),
    port: parseNumber(configService.get<string>('POSTGRES_PORT'), 5432),
    username: configService.get<string>('POSTGRES_USER', 'postgres'),
    password: configService.get<string>('POSTGRES_PASSWORD', 'postgres'),
    database: configService.get<string>('POSTGRES_DB', 'fairbook_lite'),
    entities: [
      SlotEntity,
      ReservationEntity,
      IdempotencyKeyEntity,
      PaymentEntity,
    ],
    synchronize: false,
    autoLoadEntities: false,
    logging: false,
  };
}
