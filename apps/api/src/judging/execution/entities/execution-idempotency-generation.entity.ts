import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { ExecutionIdempotencyGenerationState } from '../execution-lifecycle.types.js';

@Entity('execution_idempotency_generations')
@Index(
  'uq_execution_generation_identity',
  [
    'idempotency_generation_id',
    'idempotency_key_id',
    'owner_user_id',
    'idempotency_key',
    'idempotency_generation',
  ],
  { unique: true },
)
@Index(
  'uq_execution_generation_attempt_identity',
  [
    'enqueue_attempt_id',
    'owner_user_id',
    'rate_limit_action',
    'reservation_token',
    'enqueue_owner_token',
    'idempotency_key_id',
    'idempotency_key',
    'idempotency_generation',
  ],
  { unique: true },
)
@Index('idx_execution_generations_retention', ['retention_expires_at'])
@Check(
  'chk_execution_generation_rejection',
  `
  (state = 'REJECTED' AND rejection_retry_after_at IS NOT NULL)
  OR state <> 'REJECTED'
`,
)
@Check(
  'chk_execution_generation_retention',
  `
  (state IN ('TERMINAL', 'ABANDONED') AND terminal_at IS NOT NULL AND retention_expires_at IS NOT NULL AND finalization_reason IS NOT NULL)
  OR (state NOT IN ('TERMINAL', 'ABANDONED') AND terminal_at IS NULL AND retention_expires_at IS NULL AND finalization_reason IS NULL)
`,
)
export class ExecutionIdempotencyGeneration {
  @PrimaryGeneratedColumn('uuid')
  idempotency_generation_id: string;

  @Column('uuid')
  idempotency_key_id: string;

  @Column('uuid')
  owner_user_id: string;

  @Column('varchar', { length: 255 })
  idempotency_key: string;

  @Column('bigint')
  idempotency_generation: string;

  @Column('uuid')
  enqueue_attempt_id: string;

  @Column('varchar', { length: 64 })
  rate_limit_action: string;

  @Column('varchar', { length: 128 })
  reservation_token: string;

  @Column('varchar', { length: 128 })
  enqueue_owner_token: string;

  @Column('varchar', { length: 64 })
  request_fingerprint: string;

  @Column({ type: 'varchar', length: 16 })
  state: ExecutionIdempotencyGenerationState;

  @Column('timestamptz', { nullable: true })
  rejection_retry_after_at: Date | null;

  @Column('timestamptz', { nullable: true })
  terminal_at: Date | null;

  @Column('timestamptz', { nullable: true })
  retention_expires_at: Date | null;

  @Column('varchar', { length: 40, nullable: true })
  finalization_reason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
