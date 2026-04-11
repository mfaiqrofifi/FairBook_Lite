import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { SlotEntity } from './slot.entity';

@Entity({ name: 'idempotency_keys' })
export class IdempotencyKeyEntity {
  @PrimaryColumn({ name: 'key', type: 'varchar', length: 128 })
  key: string;

  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'slot_id', type: 'bigint' })
  slotId: string;

  @Column({ type: 'varchar', length: 32, default: 'started' })
  status: string;

  @Column({ type: 'jsonb', nullable: true })
  response: Record<string, unknown> | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt: Date;

  @ManyToOne(() => SlotEntity, (slot) => slot.idempotencyKeys, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'slot_id' })
  slot: SlotEntity;
}
