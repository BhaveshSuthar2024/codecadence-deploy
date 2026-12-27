import {
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Column,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';

import { Language } from './language.entity.js';
import { Problem } from './problem.entity.js';

@Entity('problem_code_templates')
@Index('idx_problem_code_templates_language', ['language_id'])
export class ProblemCodeTemplate {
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

  @PrimaryColumn({ type: 'smallint' })
  language_id: number;

  @ManyToOne(() => Language, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'language_id' })
  language: Relation<Language>;

  @Column({ type: 'text' })
  starter_code: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
