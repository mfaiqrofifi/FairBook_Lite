import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { IdempotencyKeyEntity } from './idempotency-key.entity';
import { ReservationEntity } from './reservation.entity';

@Entity({ name: 'slots' })
export class SlotEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'integer' })
  quota: number;

  @Column({ name: 'remaining_quota', type: 'integer' })
  remainingQuota: number;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;

  @OneToMany(() => ReservationEntity, (reservation) => reservation.slot)
  reservations: ReservationEntity[];

  @OneToMany(
    () => IdempotencyKeyEntity,
    (idempotencyKey) => idempotencyKey.slot,
  )
  idempotencyKeys: IdempotencyKeyEntity[];
}
