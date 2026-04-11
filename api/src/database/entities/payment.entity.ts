import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReservationEntity } from './reservation.entity';

@Entity({ name: 'payments' })
@Index('idx_payments_booking_id', ['bookingId'])
@Index('idx_payments_status', ['status'])
export class PaymentEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'booking_id', type: 'bigint', unique: true })
  bookingId: string;

  @Column({ type: 'varchar', length: 64 })
  provider: string;

  @Column({
    name: 'external_transaction_id',
    type: 'varchar',
    length: 128,
    nullable: true,
    unique: true,
  })
  externalTransactionId: string | null;

  @Column({ type: 'bigint' })
  amount: string;

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status: string;

  @Column({ name: 'payment_url', type: 'text', nullable: true })
  paymentUrl: string | null;

  @Column({ name: 'expired_at', type: 'timestamptz', nullable: true })
  expiredAt: Date | null;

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

  @OneToOne(() => ReservationEntity, (reservation) => reservation.payment, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'booking_id' })
  booking: ReservationEntity;
}
