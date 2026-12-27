import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { ExecutionEnqueueAttemptState } from '../execution-lifecycle.types.js';

@Entity('execution_enqueue_attempts')
@Index(
  'uq_execution_attempt_identity',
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
@Index(
  'uq_execution_attempt_base_identity',
  [
    'enqueue_attempt_id',
    'owner_user_id',
    'rate_limit_action',
    'reservation_token',
    'enqueue_owner_token',
  ],
  { unique: true },
)
@Index('idx_execution_attempts_state', ['state'])
@Check(
  'chk_execution_attempt_closed_at',
  `(state = 'OPEN' AND closed_at IS NULL) OR (state = 'CLOSED' AND closed_at IS NOT NULL)`,
)
@Check(
  'chk_execution_attempt_idempotency_identity',
  `
  (idempotency_key_id IS NULL AND idempotency_key IS NULL AND idempotency_generation IS NULL)
  OR
  (idempotency_key_id IS NOT NULL AND idempotency_key IS NOT NULL AND idempotency_generation IS NOT NULL)
`,
)
export class ExecutionEnqueueAttempt {
  @PrimaryGeneratedColumn('uuid')
  enqueue_attempt_id: string;

  @Column('uuid')
  owner_user_id: string;

  @Column('varchar', { length: 64 })
  rate_limit_action: string;

  @Column('varchar', { length: 128 })
  reservation_token: string;

  @Column('varchar', { length: 128 })
  enqueue_owner_token: string;

  @Column('uuid', { nullable: true })
  idempotency_key_id: string | null;

  @Column('varchar', { length: 255, nullable: true })
  idempotency_key: string | null;

  @Column('bigint', { nullable: true })
  idempotency_generation: string | null;

  @Column({
    type: 'varchar',
    length: 16,
    default: ExecutionEnqueueAttemptState.OPEN,
  })
  state: ExecutionEnqueueAttemptState;

  @Column('timestamptz', { nullable: true })
  closed_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
