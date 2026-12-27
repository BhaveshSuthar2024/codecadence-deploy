import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionEnqueueDispatch1794657000000 implements MigrationInterface {
  name = 'ExecutionEnqueueDispatch1794657000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE execution_enqueue_dispatches (
        enqueue_attempt_id uuid PRIMARY KEY REFERENCES execution_enqueue_attempts (enqueue_attempt_id),
        execution_id uuid NOT NULL UNIQUE,
        reservation_started_at timestamptz NOT NULL,
        state text NOT NULL DEFAULT 'PREPARING',
        rejection_category text,
        cleanup_outcome text CHECK (cleanup_outcome IN ('CANCELED', 'ROLLED_BACK')),
        CHECK (state IN ('PREPARING', 'RATE_REJECTED', 'RESERVATION_UNKNOWN',
          'PRE_ENQUEUE_FAILED', 'DISPATCHING', 'ENQUEUED')),
        CHECK ((state = 'RATE_REJECTED') = (rejection_category IS NOT NULL)),
        CHECK (rejection_category IN ('COOLDOWN', 'HOURLY_QUOTA',
          'DAILY_QUOTA', 'CONCURRENT_EXECUTIONS')),
        CHECK (cleanup_outcome IS NULL OR state IN ('RESERVATION_UNKNOWN', 'PRE_ENQUEUE_FAILED'))
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE execution_enqueue_dispatches');
  }
}
