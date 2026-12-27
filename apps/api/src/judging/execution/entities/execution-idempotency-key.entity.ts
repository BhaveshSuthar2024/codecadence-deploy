import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('execution_idempotency_keys')
@Index(
  'uq_execution_idempotency_owner_key',
  ['owner_user_id', 'idempotency_key'],
  { unique: true },
)
@Check(
  'chk_execution_idempotency_current_generation_identity',
  `(current_generation IS NULL AND current_generation_id IS NULL)
   OR
   (current_generation IS NOT NULL AND current_generation_id IS NOT NULL)`,
)
export class ExecutionIdempotencyKey {
  @PrimaryGeneratedColumn('uuid')
  idempotency_key_id: string;

  @Column('uuid')
  owner_user_id: string;

  @Column('varchar', { length: 255 })
  idempotency_key: string;

  @Column('bigint', { nullable: true })
  current_generation: string | null;

  @Column('uuid', { nullable: true })
  current_generation_id: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
