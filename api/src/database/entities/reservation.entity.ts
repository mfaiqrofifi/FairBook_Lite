import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SlotEntity } from './slot.entity';

@Entity({ name: 'reservations' })
@Index('idx_reservations_slot_id', ['slotId'])
@Index('idx_reservations_user_id', ['userId'])
export class ReservationEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'slot_id', type: 'bigint' })
  slotId: string;

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status: string;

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

  @ManyToOne(() => SlotEntity, (slot) => slot.reservations, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'slot_id' })
  slot: SlotEntity;
}
