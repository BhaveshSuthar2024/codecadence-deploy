import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity.js';
import { Submission } from '../../entities/submission.entity.js';

/** Storage only: admissions and terminal release are implemented in later phases. */
@Entity('submission_quota_state')
@Index('idx_submission_quota_outstanding', ['outstanding_submission_id'], {
  where: '"outstanding_submission_id" IS NOT NULL',
})
@Check(
  'chk_submission_quota_state',
  '("last_admitted_at" IS NULL AND "daily_count" = 0 AND "outstanding_submission_id" IS NULL) OR ("last_admitted_at" IS NOT NULL AND isfinite("last_admitted_at") AND "daily_count" BETWEEN 1 AND 10)',
)
export class SubmissionQuotaState {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_submission_quota_state',
  })
  user_id: string;

  @ManyToOne(() => User, {
    nullable: false,
    cascade: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_submission_quota_user',
  })
  user: Relation<User>;

  /** Identifies the counter's UTC day. Only successful admission may advance it. */
  @Column({ type: 'timestamptz', nullable: true })
  last_admitted_at: Date | null;

  /** Fixed approved maximum; no independently configurable larger allowance. */
  @Column({ type: 'smallint', default: 0 })
  daily_count: number;

  @Column({ type: 'uuid', nullable: true })
  outstanding_submission_id: string | null;

  @ManyToOne(() => Submission, {
    nullable: true,
    cascade: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn([
    {
      name: 'outstanding_submission_id',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_submission_quota_outstanding_owner',
    },
    {
      name: 'user_id',
      referencedColumnName: 'user_id',
      foreignKeyConstraintName: 'fk_submission_quota_outstanding_owner',
    },
  ])
  outstanding_submission: Relation<Submission> | null;
}
