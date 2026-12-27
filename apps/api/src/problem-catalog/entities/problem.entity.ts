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

import { User } from '../../users/entities/user.entity.js';

export enum ProblemDifficulty {
  BEGINNER = 'BEGINNER',
  EASY = 'EASY',
  MEDIUM = 'MEDIUM',
  HARD = 'HARD',
}

export enum ProblemJudgeMode {
  STDIO = 'STDIO',
  FUNCTION = 'FUNCTION',
}

export enum ProblemOutputComparison {
  EXACT = 'EXACT',
  TRIM_WHITESPACE = 'TRIM_WHITESPACE',
}

export enum ProblemPublicationStatus {
  DRAFT = 'DRAFT',
  REVIEW = 'REVIEW',
  PUBLISHED = 'PUBLISHED',
  REJECTED = 'REJECTED',
  ARCHIVED = 'ARCHIVED',
}

@Entity('problems')
@Index('uq_problems_problem_number', ['problem_number'], { unique: true })
@Index('uq_problems_slug', ['slug'], { unique: true })
@Index('idx_problems_updated_by', ['updated_by_user_id'])
@Index('idx_problems_published_by', ['published_by_user_id'])
@Index('idx_problems_published_number', ['problem_number'], {
  where: `"publication_status" = 'PUBLISHED'`,
})
@Check('chk_problems_time_limit', '"time_limit_ms" > 0')
@Check('chk_problems_memory_limit', '"memory_limit_mb" > 0')
@Check('chk_problems_test_set_version', '"test_set_version" >= 0')
export class Problem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'integer',
    generated: 'identity',
  })
  problem_number: number;

  @Column({ type: 'varchar', length: 180 })
  slug: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({
    type: 'enum',
    enum: ProblemDifficulty,
    enumName: 'problem_difficulty',
  })
  difficulty: ProblemDifficulty;

  @Column({ type: 'text' })
  description_md: string;

  @Column({ type: 'text', nullable: true })
  constraints_md: string | null;

  @Column({ type: 'text', nullable: true })
  input_format_md: string | null;

  @Column({ type: 'text', nullable: true })
  output_format_md: string | null;

  @Column({
    type: 'enum',
    enum: ProblemJudgeMode,
    enumName: 'problem_judge_mode',
    default: ProblemJudgeMode.STDIO,
  })
  judge_mode: ProblemJudgeMode;

  @Column({
    type: 'enum',
    enum: ProblemOutputComparison,
    enumName: 'problem_output_comparison',
    default: ProblemOutputComparison.TRIM_WHITESPACE,
  })
  output_comparison: ProblemOutputComparison;

  @Column({ type: 'integer', default: 2000 })
  time_limit_ms: number;

  @Column({ type: 'integer', default: 256 })
  memory_limit_mb: number;

  @Column({ type: 'integer', default: 0 })
  test_set_version: number;

  @Column({
    type: 'enum',
    enum: ProblemPublicationStatus,
    enumName: 'problem_publication_status',
    default: ProblemPublicationStatus.DRAFT,
  })
  publication_status: ProblemPublicationStatus;

  @Column({ type: 'uuid', nullable: true })
  created_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.created_problems, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'created_by_user_id' })
  created_by: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  updated_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.updated_problems, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'updated_by_user_id' })
  updated_by: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  published_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.published_problems, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'published_by_user_id' })
  published_by: Relation<User> | null;

  @Column({ type: 'timestamptz', nullable: true })
  published_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
