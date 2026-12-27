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
  type Relation,
} from 'typeorm';

import { SubmissionTestResult } from '../../entities/submission-test-result.entity.js';

export enum SubmissionJudgeAttemptState {
  PREPARED = 'PREPARED',
  NOT_SENT = 'NOT_SENT',
  POTENTIALLY_ACCEPTED = 'POTENTIALLY_ACCEPTED',
  REFERENCE_PERSISTED = 'REFERENCE_PERSISTED',
  TERMINAL_CONFIRMED = 'TERMINAL_CONFIRMED',
  AMBIGUOUS = 'AMBIGUOUS',
  PERMANENT_FAILURE = 'PERMANENT_FAILURE',
}

@Index(
  'uq_submission_attempt_provider_reference_domain',
  ['provider_submission_reference'],
  { unique: true, where: '"provider_submission_reference" IS NOT NULL' },
)
@Check(
  'chk_submission_attempt_result_fingerprint',
  `"result_fingerprint" IS NULL OR ("result_fingerprint" ~ '^[0-9a-f]{64}$' AND "state" IN ('TERMINAL_CONFIRMED','PERMANENT_FAILURE'))`,
)
@Check(
  'chk_submission_attempt_intent_time',
  `"intent_authorized_at" IS NULL OR "state" <> 'PREPARED'`,
)
@Entity('submission_judge_attempts')
@Index('idx_submission_judge_attempts_submission_ordinal', [
  'submission_id',
  'ordinal',
  'attempt_number',
])
@Index(
  'uq_submission_judge_attempt_identity',
  ['submission_id', 'ordinal', 'attempt_number'],
  { unique: true },
)
@Index('idx_submission_judge_attempts_recovery', ['last_heartbeat_at'])
@Index(
  'uq_submission_judge_attempts_provider_reference',
  ['submission_id', 'ordinal', 'provider_submission_reference'],
  {
    unique: true,
    where: '"provider_submission_reference" IS NOT NULL',
  },
)
@Index('uq_submission_judge_attempts_active', ['submission_id', 'ordinal'], {
  unique: true,
  where: `"state" IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED', 'REFERENCE_PERSISTED', 'AMBIGUOUS')`,
})
@Check('chk_submission_judge_attempts_ordinal', '"ordinal" >= 0')
@Check('chk_submission_judge_attempts_number', '"attempt_number" > 0')
@Check(
  'chk_submission_judge_attempts_claim_version',
  '"worker_claim_version" > 0',
)
@Check(
  'chk_submission_judge_attempts_state',
  `"state" IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED', 'REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED', 'AMBIGUOUS', 'PERMANENT_FAILURE')`,
)
@Check(
  'chk_submission_judge_attempts_reference',
  `("state" IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED') AND "provider_submission_reference" IS NULL) OR ("state" IN ('REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED') AND "provider_submission_reference" IS NOT NULL) OR ("state" IN ('AMBIGUOUS', 'PERMANENT_FAILURE'))`,
)
@Check(
  'chk_submission_judge_attempts_completed_at',
  `("state" = 'TERMINAL_CONFIRMED') = ("completed_at" IS NOT NULL)`,
)
@Check(
  'chk_submission_judge_attempts_submitted_at',
  `("state" IN ('REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED') AND "submitted_at" IS NOT NULL) OR ("state" IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED') AND "submitted_at" IS NULL) OR "state" IN ('AMBIGUOUS', 'PERMANENT_FAILURE')`,
)
export class SubmissionJudgeAttempt {
  @Column({ type: 'varchar', length: 64, nullable: true })
  result_fingerprint: string | null;
  @Column({ type: 'timestamptz', nullable: true })
  intent_authorized_at: Date | null;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  submission_id: string;

  @Column({ type: 'integer' })
  ordinal: number;

  @ManyToOne(() => SubmissionTestResult, { onDelete: 'CASCADE' })
  @JoinColumn([
    { name: 'submission_id', referencedColumnName: 'submission_id' },
    { name: 'ordinal', referencedColumnName: 'ordinal' },
  ])
  test_result: Relation<SubmissionTestResult>;

  @Column({ type: 'smallint' })
  attempt_number: number;

  @Column({ type: 'varchar', length: 32 })
  state: SubmissionJudgeAttemptState;

  @Column({ type: 'varchar', length: 128, nullable: true })
  provider_submission_reference: string | null;

  @Column({ type: 'uuid' })
  provider_attempt_id: string;

  @Column({ type: 'uuid' })
  worker_claim_token: string;

  @Column({ type: 'bigint' })
  worker_claim_version: string;

  @Column({ type: 'timestamptz' })
  started_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  submitted_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at: Date | null;

  @Column({ type: 'timestamptz' })
  last_heartbeat_at: Date;

  @Column({ type: 'varchar', length: 80, nullable: true })
  failure_code: string | null;

  @Column({ type: 'text', nullable: true })
  failure_message: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
