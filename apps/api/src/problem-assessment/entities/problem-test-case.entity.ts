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
import { Problem } from '../../problem-catalog/entities/problem.entity.js';

export enum TestCaseVisibility {
  SAMPLE = 'SAMPLE',
  REVEAL_ON_FAIL = 'REVEAL_ON_FAIL',
  HIDDEN = 'HIDDEN',
}

export enum TestCaseSource {
  PLATFORM = 'PLATFORM',
  COMMUNITY = 'COMMUNITY',
}

export enum TestCaseValidationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  RETIRED = 'RETIRED',
}

@Entity('problem_test_cases')
@Index('uq_problem_test_cases_id_problem', ['id', 'problem_id'], {
  unique: true,
})
@Index('idx_test_cases_problem', ['problem_id'])
@Index('idx_test_cases_problem_eligible', ['problem_id', 'sort_order'], {
  where: `"validation_status" = 'APPROVED' AND "removed_at" IS NULL`,
})
@Check('chk_test_cases_sort_order', '"sort_order" >= 0')
@Check('chk_test_cases_source', `"source" IN ('PLATFORM', 'COMMUNITY')`)
@Check(
  'chk_test_cases_visibility',
  `"visibility" IN ('SAMPLE', 'REVEAL_ON_FAIL', 'HIDDEN')`,
)
@Check(
  'chk_test_cases_validation_status',
  `"validation_status" IN ('PENDING', 'APPROVED', 'REJECTED', 'RETIRED')`,
)
@Check(
  'chk_test_cases_removed_status',
  `"removed_at" IS NULL OR "validation_status" = 'RETIRED'`,
)
export class ProblemTestCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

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

  @Column({ type: 'text' })
  input: string;

  @Column({ type: 'text' })
  expected_output: string;

  @Column({
    type: 'integer',
    asExpression: 'octet_length("input")',
    generatedType: 'STORED',
  })
  input_size_bytes: number;

  @Column({
    type: 'integer',
    asExpression: 'octet_length("expected_output")',
    generatedType: 'STORED',
  })
  expected_size_bytes: number;

  @Column({
    type: 'text',
    asExpression: `md5(length("input")::text || ':' || "input" || "expected_output")`,
    generatedType: 'STORED',
  })
  content_md5: string;

  @Column({ type: 'varchar', length: 30, default: TestCaseVisibility.HIDDEN })
  visibility: TestCaseVisibility;

  @Column({ type: 'integer', default: 0 })
  sort_order: number;

  @Column({ type: 'text', nullable: true })
  explanation: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  image_key: string | null;

  @Column({ type: 'uuid', nullable: true })
  submitted_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.submitted_test_cases, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'submitted_by_user_id' })
  submitted_by: Relation<User> | null;

  @Column({ type: 'varchar', length: 20, default: TestCaseSource.PLATFORM })
  source: TestCaseSource;

  @Column({
    type: 'varchar',
    length: 20,
    default: TestCaseValidationStatus.PENDING,
  })
  validation_status: TestCaseValidationStatus;

  @Column({ type: 'timestamptz', nullable: true })
  removed_at: Date | null;

  @Column({ type: 'uuid', nullable: true })
  removed_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.removed_test_cases, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'removed_by_user_id' })
  removed_by: Relation<User> | null;

  @Column({ type: 'text', nullable: true })
  removal_reason: string | null;

  @Column({ type: 'uuid', nullable: true })
  reviewed_by_user_id: string | null;

  @ManyToOne(() => User, (user) => user.reviewed_test_cases, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'reviewed_by_user_id' })
  reviewed_by: Relation<User> | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewed_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
