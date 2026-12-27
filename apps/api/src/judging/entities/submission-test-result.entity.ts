import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import {
  ProblemTestCase,
  TestCaseVisibility,
} from '../../problem-assessment/entities/problem-test-case.entity.js';
import { Submission, SubmissionTestVerdict } from './submission.entity.js';

@Entity('submission_test_results')
@Index('idx_submission_test_results_test_case', ['test_case_id'])
@Index('idx_submission_test_results_submission_problem', [
  'submission_id',
  'problem_id',
])
@Check('chk_submission_test_results_ordinal', '"ordinal" >= 0')
@Check(
  'chk_submission_test_results_verdict',
  `"verdict" IN ('ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'OUTPUT_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILE_ERROR', 'INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR', 'NOT_RUN')`,
)
@Check(
  'chk_submission_test_results_visibility',
  `"visibility" IN ('SAMPLE', 'REVEAL_ON_FAIL', 'HIDDEN')`,
)
@Check(
  'chk_submission_test_results_runtime',
  '"runtime_ms" IS NULL OR "runtime_ms" >= 0',
)
@Check(
  'chk_submission_test_results_memory',
  '"memory_kb" IS NULL OR "memory_kb" >= 0',
)
@Check(
  'chk_submission_test_results_not_run',
  `"verdict" <> 'NOT_RUN' OR ("actual_output" IS NULL AND "runtime_ms" IS NULL AND "memory_kb" IS NULL)`,
)
@Check(
  'chk_submission_test_results_accepted_output',
  `"verdict" <> 'ACCEPTED' OR "actual_output" IS NOT NULL`,
)
@Check(
  'chk_submission_test_results_snapshot_size',
  '"snapshot_size_bytes" >= 0',
)
export class SubmissionTestResult {
  @PrimaryColumn({ type: 'uuid' })
  submission_id: string;

  @PrimaryColumn({ type: 'integer' })
  ordinal: number;

  @Column({ type: 'uuid' })
  problem_id: string;

  @Column({ type: 'uuid' })
  test_case_id: string;

  @Column({ type: 'varchar', length: 30 })
  visibility: TestCaseVisibility;

  @Column({ type: 'varchar', length: 30 })
  verdict: SubmissionTestVerdict;

  @Column({ type: 'integer', nullable: true })
  runtime_ms: number | null;

  @Column({ type: 'integer', nullable: true })
  memory_kb: number | null;

  @Column({ type: 'text', nullable: true })
  actual_output: string | null;

  @Column({ type: 'text' })
  input_snapshot: string;

  @Column({ type: 'text' })
  expected_output_snapshot: string;

  @Column({
    type: 'integer',
    asExpression: 'octet_length("input_snapshot") + octet_length("expected_output_snapshot")',
    generatedType: 'STORED',
  })
  snapshot_size_bytes: number;

  // Relations are retained for navigation and querying.
  // Composite foreign keys are defined in the SQL migration.
  @ManyToOne(() => Submission, { onDelete: 'CASCADE' })
  @JoinColumn([
    { name: 'submission_id', referencedColumnName: 'id' },
    { name: 'problem_id', referencedColumnName: 'problem_id' },
  ])
  submission: Relation<Submission>;

  @ManyToOne(() => ProblemTestCase, { onDelete: 'RESTRICT' })
  @JoinColumn([
    { name: 'test_case_id', referencedColumnName: 'id' },
    { name: 'problem_id', referencedColumnName: 'problem_id' },
  ])
  test_case: Relation<ProblemTestCase>;
}
