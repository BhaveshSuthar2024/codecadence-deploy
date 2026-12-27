import {
  Check,
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';

import { Problem } from '../../problem-catalog/entities/problem.entity.js';

@Entity('problem_stats')
@Check('chk_problem_stats_submissions_count', '"submissions_count" >= 0')
@Check('chk_problem_stats_accepted_count', '"accepted_count" >= 0')
@Check('chk_problem_stats_solved_users_count', '"solved_users_count" >= 0')
@Check(
  'chk_problem_stats_accepted_within_submissions',
  '"accepted_count" <= "submissions_count"',
)
@Check(
  'chk_problem_stats_solved_users_within_accepts',
  '"solved_users_count" <= "accepted_count"',
)
export class ProblemStat {
  @PrimaryColumn({ type: 'uuid' })
  problem_id: string;

  @OneToOne(() => Problem, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'problem_id',
    referencedColumnName: 'id',
  })
  problem: Relation<Problem>;

  @Column({ type: 'bigint', default: 0 })
  submissions_count: string;

  @Column({ type: 'bigint', default: 0 })
  accepted_count: string;

  @Column({ type: 'bigint', default: 0 })
  solved_users_count: string;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    asExpression:
      '(accepted_count::numeric / NULLIF(submissions_count, 0) * 100)',
    generatedType: 'STORED',
    nullable: true,
  })
  acceptance_rate: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
