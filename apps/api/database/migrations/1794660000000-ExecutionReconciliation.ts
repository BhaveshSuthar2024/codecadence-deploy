import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionReconciliation1794660000000 implements MigrationInterface {
  name = 'ExecutionReconciliation1794660000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE execution_enqueue_dispatches
        ADD COLUMN reconcile_after timestamptz DEFAULT (now() + interval '30 seconds'),
        ADD COLUMN reconcile_version bigint NOT NULL DEFAULT 0 CHECK (reconcile_version >= 0),
        ADD COLUMN reconcile_token uuid,
        ADD COLUMN reconcile_until timestamptz,
        ADD COLUMN reconcile_failures integer NOT NULL DEFAULT 0 CHECK (reconcile_failures BETWEEN 0 AND 8),
        ADD COLUMN reconcile_outcome varchar(48),
        ADD COLUMN recovery_claim_version bigint,
        ADD CONSTRAINT chk_execution_recovery_claim_version CHECK (recovery_claim_version > 0),
        ADD CONSTRAINT chk_execution_reconcile_lease CHECK (
          (reconcile_token IS NULL AND reconcile_until IS NULL)
          OR (reconcile_token IS NOT NULL AND reconcile_until IS NOT NULL AND reconcile_version > 0)
        )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_execution_dispatch_reconcile
      ON execution_enqueue_dispatches (reconcile_after, enqueue_attempt_id)
      WHERE reconcile_after IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_execution_dispatch_reconcile');
    await queryRunner.query(`
      ALTER TABLE execution_enqueue_dispatches
        DROP CONSTRAINT chk_execution_reconcile_lease,
        DROP CONSTRAINT chk_execution_recovery_claim_version,
        DROP COLUMN recovery_claim_version,
        DROP COLUMN reconcile_after,
        DROP COLUMN reconcile_version,
        DROP COLUMN reconcile_token,
        DROP COLUMN reconcile_until,
        DROP COLUMN reconcile_failures,
        DROP COLUMN reconcile_outcome
    `);
  }
}
