import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Unique,
  type Relation,
} from 'typeorm';

import { Language } from '../../problem-catalog/entities/language.entity.js';
import { Problem } from '../../problem-catalog/entities/problem.entity.js';
import { User } from '../../users/entities/user.entity.js';

export enum SubmissionStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
}

export enum SubmissionVerdict {
  ACCEPTED = 'ACCEPTED',
  WRONG_ANSWER = 'WRONG_ANSWER',
  TIME_LIMIT_EXCEEDED = 'TIME_LIMIT_EXCEEDED',
  MEMORY_LIMIT_EXCEEDED = 'MEMORY_LIMIT_EXCEEDED',
  RUNTIME_ERROR = 'RUNTIME_ERROR',
  COMPILE_ERROR = 'COMPILE_ERROR',
  OUTPUT_LIMIT_EXCEEDED = 'OUTPUT_LIMIT_EXCEEDED',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  INFRASTRUCTURE_ERROR = 'INFRASTRUCTURE_ERROR',
}

export enum SubmissionTestVerdict {
  ACCEPTED = 'ACCEPTED',
  WRONG_ANSWER = 'WRONG_ANSWER',
  TIME_LIMIT_EXCEEDED = 'TIME_LIMIT_EXCEEDED',
  MEMORY_LIMIT_EXCEEDED = 'MEMORY_LIMIT_EXCEEDED',
  RUNTIME_ERROR = 'RUNTIME_ERROR',
  COMPILE_ERROR = 'COMPILE_ERROR',
  OUTPUT_LIMIT_EXCEEDED = 'OUTPUT_LIMIT_EXCEEDED',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  INFRASTRUCTURE_ERROR = 'INFRASTRUCTURE_ERROR',
  NOT_RUN = 'NOT_RUN',
}

@Entity('submissions')
@Unique('uq_submissions_id_user', ['id', 'user_id'])
@Index('idx_submissions_user_created', ['user_id', 'created_at'])
@Index('idx_submissions_problem_created', ['problem_id', 'created_at'])
@Index('idx_submissions_language', ['language_id'])
@Index('idx_submissions_queued_created', ['created_at'], {
  where: `"status" = 'QUEUED'`,
})
@Index('uq_submissions_judge_job_id', ['judge_job_id'], {
  unique: true,
  where: '"judge_job_id" IS NOT NULL',
})
@Index('uq_submissions_user_idempotency', ['user_id', 'idempotency_key'], {
  unique: true,
  where: '"idempotency_key" IS NOT NULL',
})
@Check('chk_submissions_test_set_version', '"test_set_version" >= 0')
@Check('chk_submissions_runtime', '"runtime_ms" IS NULL OR "runtime_ms" >= 0')
@Check('chk_submissions_memory', '"memory_kb" IS NULL OR "memory_kb" >= 0')
@Check('chk_submissions_judge_attempts', '"judge_attempts" >= 0')
@Check(
  'chk_submissions_test_counts',
  `(
    ("passed_test_count" IS NULL AND "total_test_count" IS NULL)
    OR (
      "passed_test_count" IS NOT NULL
      AND "total_test_count" IS NOT NULL
      AND "total_test_count" >= 0
      AND "passed_test_count" BETWEEN 0 AND "total_test_count"
    )
  )`,
)
@Check(
  'chk_submissions_status',
  `"status" IN ('QUEUED', 'RUNNING', 'COMPLETED')`,
)
@Check(
  'chk_submissions_verdict',
  `"verdict" IS NULL OR "verdict" IN ('ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'OUTPUT_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILE_ERROR', 'INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR')`,
)
@Check(
  'chk_submissions_v1_counts',
  `"judging_schema_version" = 0 OR ("total_test_count" IS NOT NULL AND "passed_test_count" IS NOT NULL AND "total_test_count" > 0 AND "passed_test_count" BETWEEN 0 AND "total_test_count")`,
)
@Check(
  'chk_submissions_v1_accepted_counts',
  `"judging_schema_version" = 0 OR "verdict" <> 'ACCEPTED' OR ("total_test_count" > 0 AND "passed_test_count" = "total_test_count")`,
)
@Check(
  'chk_submissions_v1_snapshots',
  `"judging_schema_version" = 0 OR ("cpu_time_limit_ms_snapshot" IS NOT NULL AND "wall_time_limit_ms_snapshot" IS NOT NULL AND "memory_limit_mb_snapshot" IS NOT NULL AND "provider_language_id_snapshot" IS NOT NULL AND "output_comparison_snapshot" IS NOT NULL AND "judge_mode_snapshot" IS NOT NULL AND "snapshot_size_bytes" IS NOT NULL AND "cpu_time_limit_ms_snapshot" > 0 AND "wall_time_limit_ms_snapshot" >= "cpu_time_limit_ms_snapshot" AND "memory_limit_mb_snapshot" > 0 AND "provider_language_id_snapshot" > 0 AND "output_comparison_snapshot" IN ('EXACT', 'TRIM_WHITESPACE') AND "judge_mode_snapshot" = 'STDIO' AND "snapshot_size_bytes" >= 0)`,
)
@Check(
  'chk_submissions_claim_consistency',
  `"judging_schema_version" = 0 OR (("status" = 'QUEUED' AND "worker_claim_token" IS NULL AND "lease_expires_at" IS NULL) OR ("status" = 'RUNNING' AND "worker_claim_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL AND "worker_claim_version" > 0) OR ("status" = 'COMPLETED' AND "worker_claim_token" IS NULL AND "lease_expires_at" IS NULL))`,
)
@Check(
  'chk_submissions_v1_terminal_timestamps',
  `"judging_schema_version" = 0 OR (("status" = 'COMPLETED' AND "verdict" IS NOT NULL AND "judged_at" IS NOT NULL) OR ("status" IN ('QUEUED', 'RUNNING') AND "verdict" IS NULL AND "judged_at" IS NULL))`,
)
@Check(
  'chk_submissions_v1_current_test',
  `"judging_schema_version" = 0 OR "current_test_ordinal" IS NULL OR ("current_test_ordinal" >= 0 AND "current_test_ordinal" < "total_test_count")`,
)
@Check(
  'chk_submissions_v1_deadline',
  `"judging_schema_version" = 0 OR ("processing_deadline_at" IS NOT NULL AND "processing_deadline_at" > "created_at")`,
)
@Check(
  'chk_submissions_v1_idempotency',
  `"judging_schema_version" = 0 OR ("idempotency_key" IS NOT NULL AND "request_fingerprint" IS NOT NULL AND "request_fingerprint" ~ '^[0-9a-f]{64}$')`,
)
@Check(
  'chk_submissions_idempotency_pair',
  `("idempotency_key" IS NULL) = ("request_fingerprint" IS NULL)`,
)
@Check(
  'chk_submissions_output_policy',
  `"output_policy_snapshot" IS NULL OR "output_policy_snapshot" = 'FINAL_STDOUT_512K_V1'`,
)
export class Submission {
  @Column({ type: 'varchar', length: 64, nullable: true })
  output_policy_snapshot: string | null;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  @ManyToOne(() => User, (user) => user.submissions, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  problem_id: string;

  @ManyToOne(() => Problem, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'problem_id',
    referencedColumnName: 'id',
  })
  problem: Relation<Problem>;

  @Column({ type: 'smallint' })
  language_id: number;

  @ManyToOne(() => Language, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'language_id' })
  language: Relation<Language>;

  @Column({ type: 'text' })
  source_code: string;

  @Column({ type: 'varchar', length: 20, default: SubmissionStatus.QUEUED })
  status: SubmissionStatus;

  @Column({ type: 'varchar', length: 30, nullable: true })
  verdict: SubmissionVerdict | null;

  @Column({ type: 'smallint', default: 1 })
  judging_schema_version: number;

  @Column({ type: 'integer', nullable: true })
  runtime_ms: number | null;

  @Column({ type: 'integer', nullable: true })
  memory_kb: number | null;

  @Column({ type: 'integer', nullable: true })
  passed_test_count: number | null;

  @Column({ type: 'integer', nullable: true })
  total_test_count: number | null;

  @Column({ type: 'integer', nullable: true })
  cpu_time_limit_ms_snapshot: number | null;

  @Column({ type: 'integer', nullable: true })
  wall_time_limit_ms_snapshot: number | null;

  @Column({ type: 'integer', nullable: true })
  memory_limit_mb_snapshot: number | null;

  @Column({ type: 'integer', nullable: true })
  provider_language_id_snapshot: number | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  output_comparison_snapshot: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  judge_mode_snapshot: string | null;

  @Column({ type: 'integer', nullable: true })
  snapshot_size_bytes: number | null;

  @Column({ type: 'text', nullable: true })
  judge_message: string | null;

  @Column({ type: 'integer' })
  test_set_version: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  judge_job_id: string | null;

  @Column({ type: 'smallint', default: 0 })
  judge_attempts: number;

  @Column({ type: 'timestamptz', nullable: true })
  judge_started_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  judged_at: Date | null;

  @Column({ type: 'uuid', nullable: true })
  worker_claim_token: string | null;

  @Column({ type: 'bigint', default: 0 })
  worker_claim_version: string;

  @Column({ type: 'timestamptz', nullable: true })
  lease_expires_at: Date | null;

  @Column({ type: 'integer', nullable: true })
  current_test_ordinal: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  processing_deadline_at: Date | null;

  @Column({ type: 'uuid', nullable: true })
  idempotency_key: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  request_fingerprint: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
