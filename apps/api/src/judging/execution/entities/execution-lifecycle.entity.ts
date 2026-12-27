import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  ExecutionLifecycleState,
  ExecutionProviderPhase,
} from '../execution-lifecycle.types.js';

@Entity('execution_lifecycles')
@Index('idx_execution_lifecycles_owner', ['owner_user_id', 'created_at'])
@Index('idx_execution_lifecycles_retention', ['retention_expires_at'])
@Index('uq_execution_lifecycle_generation', ['idempotency_generation_id'], {
  unique: true,
  where: '\"idempotency_generation_id\" IS NOT NULL',
})
@Check(
  'chk_execution_lifecycle_worker_claim_identity',
  `
  (worker_claim_version = 0 AND worker_claim_token IS NULL)
  OR
  (worker_claim_version > 0 AND worker_claim_token IS NOT NULL)
`,
)
@Check(
  'chk_execution_lifecycle_retention',
  `
  (state = 'RELEASED' AND retention_expires_at IS NOT NULL)
  OR (state <> 'RELEASED' AND retention_expires_at IS NULL)
`,
)
@Check(
  'chk_execution_lifecycle_output_bounds',
  `
  (stdout IS NULL OR length(stdout) <= 1048576)
  AND (stderr IS NULL OR length(stderr) <= 262144)
  AND (compilation_output IS NULL OR length(compilation_output) <= 262144)
  AND (failure_message IS NULL OR length(failure_message) <= 4096)
`,
)
export class ExecutionLifecycle {
  @PrimaryColumn('uuid')
  execution_id: string;

  @Column('uuid')
  owner_user_id: string;

  @Column('varchar', { length: 64 })
  rate_limit_action: string;

  @Column('varchar', { length: 128 })
  reservation_token: string;

  @Column('uuid')
  enqueue_attempt_id: string;

  @Column('varchar', { length: 128 })
  enqueue_owner_token: string;

  @Column('uuid', { nullable: true })
  idempotency_key_id: string | null;

  @Column('varchar', { length: 255, nullable: true })
  idempotency_key: string | null;

  @Column('bigint', { nullable: true })
  idempotency_generation: string | null;

  @Column('uuid', { nullable: true })
  idempotency_generation_id: string | null;

  @Column('bigint', { default: 1 })
  lifecycle_generation: string;

  @Column({ type: 'varchar', length: 24 })
  state: ExecutionLifecycleState;

  @Column({ type: 'varchar', length: 24 })
  provider_phase: ExecutionProviderPhase;

  @Column('bigint', { default: 0 })
  worker_claim_version: string;

  @Column('varchar', { length: 128, nullable: true })
  worker_claim_token: string | null;

  @Column('timestamptz', { nullable: true })
  worker_heartbeat_at: Date | null;

  @Column('text', { nullable: true })
  worker_block_reason: string | null;

  @Column('varchar', { length: 128, nullable: true })
  provider_submission_reference: string | null;

  @Column('varchar', { length: 128, nullable: true })
  submission_attempt_id: string | null;

  @Column('bigint', { nullable: true })
  submission_owner_claim_version: string | null;

  @Column('timestamptz', { nullable: true })
  submission_started_at: Date | null;

  @Column('varchar', { length: 32, nullable: true })
  result_status: string | null;

  @Column('text', { nullable: true })
  stdout: string | null;

  @Column('text', { nullable: true })
  stderr: string | null;

  @Column('text', { nullable: true })
  compilation_output: string | null;

  @Column('integer', { nullable: true })
  execution_time_ms: number | null;

  @Column('integer', { nullable: true })
  memory_kb: number | null;

  @Column('text', { nullable: true })
  failure_message: string | null;

  @Column('timestamptz', { nullable: true })
  retention_expires_at: Date | null;

  @Column('timestamptz', { nullable: true })
  released_at: Date | null;

  @Column('varchar', { length: 40, nullable: true })
  release_reason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
