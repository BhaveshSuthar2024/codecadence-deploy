import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';

import { Problem } from '../../problem-catalog/entities/problem.entity.js';
import { Submission } from '../../judging/entities/submission.entity.js';
import { User } from '../../users/entities/user.entity.js';

export enum UserProblemStatus {
  ATTEMPTED = 'ATTEMPTED',
  SOLVED = 'SOLVED',
}

@Entity('user_problem_progress')
@Index('idx_progress_problem', ['problem_id'])
@Index('idx_user_problem_progress_accepted_submission', [
  'accepted_submission_id',
])
@Check(
  'chk_user_problem_progress_status',
  `"status" IN ('ATTEMPTED', 'SOLVED')`,
)
@Check('chk_user_problem_progress_attempts', '"attempts_count" > 0')
@Check(
  'chk_user_problem_progress_accepted_submission',
  `("status" = 'SOLVED') = ("accepted_submission_id" IS NOT NULL)`,
)
@Check(
  'chk_user_problem_progress_timestamps',
  '"last_attempted_at" >= "first_attempted_at" AND ("solved_at" IS NULL OR "solved_at" >= "first_attempted_at")',
)
@Check(
  'chk_user_problem_progress_solved_at',
  `("status" = 'SOLVED') = ("solved_at" IS NOT NULL)`,
)
export class UserProblemProgress {
  @PrimaryColumn({ type: 'uuid' })
  user_id: string;

  @ManyToOne(() => User, (user) => user.problem_progress, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @PrimaryColumn({ type: 'uuid' })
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

  @Column({ type: 'varchar', length: 20 })
  status: UserProblemStatus;

  @Column({ type: 'timestamptz' })
  first_attempted_at: Date;

  @Column({ type: 'timestamptz' })
  last_attempted_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  solved_at: Date | null;

  @Column({ type: 'integer', default: 1 })
  attempts_count: number;

  @Column({ type: 'uuid', nullable: true })
  accepted_submission_id: string | null;

  @ManyToOne(() => Submission, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn([
    { name: 'accepted_submission_id', referencedColumnName: 'id' },
    { name: 'user_id', referencedColumnName: 'user_id' },
    { name: 'problem_id', referencedColumnName: 'problem_id' },
  ])
  accepted_submission: Relation<Submission> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
