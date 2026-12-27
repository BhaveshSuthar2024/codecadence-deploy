import {
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import { Problem } from './problem.entity.js';
import { ProblemTag } from './problem-tag.entity.js';

@Entity('problem_tag_mappings')
@Index('idx_problem_tag_mappings_tag', ['tag_id', 'problem_id'])
export class ProblemTagMapping {
  @PrimaryColumn({ type: 'uuid' })
  problem_id: string;

  @ManyToOne(() => Problem, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'problem_id',
    referencedColumnName: 'id',
  })
  problem: Relation<Problem>;

  @PrimaryColumn({ type: 'uuid' })
  tag_id: string;

  @ManyToOne(() => ProblemTag, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tag_id' })
  tag: Relation<ProblemTag>;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
