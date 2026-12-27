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

import { Submission } from '../../entities/submission.entity.js';

export enum SubmissionDispatchState {
  PENDING = 'PENDING',
  CLAIMED = 'CLAIMED',
  DISPATCHED = 'DISPATCHED',
  RETRY_WAIT = 'RETRY_WAIT',
  ABANDONED = 'ABANDONED',
}

@Entity('submission_dispatch_outbox')
@Index('uq_submission_dispatch_outbox_submission', ['submission_id'], {
  unique: true,
})
@Index('uq_submission_dispatch_outbox_job', ['job_id'], { unique: true })
@Index('idx_submission_dispatch_outbox_pending', ['next_attempt_at', 'created_at'], {
  where: `"state" IN ('PENDING', 'RETRY_WAIT')`,
})
@Index('idx_submission_dispatch_outbox_expired', ['lease_expires_at'], {
  where: `"state" = 'CLAIMED' AND "lease_expires_at" IS NOT NULL`,
})
@Check(
  'chk_submission_dispatch_outbox_state',
  `"state" IN ('PENDING', 'CLAIMED', 'DISPATCHED', 'RETRY_WAIT', 'ABANDONED')`,
)
@Check('chk_submission_dispatch_outbox_job_identity', '"job_id" = "submission_id"')
@Check(
  'chk_submission_dispatch_outbox_claim',
  `("state" = 'CLAIMED' AND "claim_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL AND "claim_version" > 0) OR ("state" <> 'CLAIMED' AND "claim_token" IS NULL AND "lease_expires_at" IS NULL)`,
)
@Check('chk_submission_dispatch_outbox_attempts', '"dispatch_attempts" >= 0')
@Check(
  'chk_submission_dispatch_outbox_terminal_timestamps',
  `("state" = 'DISPATCHED') = ("dispatched_at" IS NOT NULL) AND ("state" = 'ABANDONED') = ("abandoned_at" IS NOT NULL)`,
)
export class SubmissionDispatchOutbox {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  submission_id: string;

  @ManyToOne(() => Submission, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: Relation<Submission>;

  @Column({ type: 'uuid' })
  job_id: string;

  @Column({ type: 'varchar', length: 32 })
  state: SubmissionDispatchState;

  @Column({ type: 'uuid', nullable: true })
  claim_token: string | null;

  @Column({ type: 'bigint', default: 0 })
  claim_version: string;

  @Column({ type: 'timestamptz', nullable: true })
  lease_expires_at: Date | null;

  @Column({ type: 'integer', default: 0 })
  dispatch_attempts: number;

  @Column({ type: 'timestamptz' })
  next_attempt_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  dispatched_at: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  abandoned_at: Date | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  last_error_code: string | null;

  @Column({ type: 'text', nullable: true })
  last_error_message: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
