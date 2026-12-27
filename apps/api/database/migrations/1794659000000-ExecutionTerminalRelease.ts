import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionTerminalRelease1794659000000 implements MigrationInterface {
  name = 'ExecutionTerminalRelease1794659000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE execution_lifecycles
        ADD COLUMN released_at timestamptz,
        ADD COLUMN release_reason varchar(40),
        ADD CONSTRAINT chk_execution_terminal_release CHECK (
          (released_at IS NULL AND release_reason IS NULL)
          OR (released_at IS NOT NULL AND release_reason IS NOT NULL
            AND release_reason = 'CONFIRMED_RESULT'
            AND state = 'RELEASED' AND provider_phase = 'TERMINAL_CONFIRMED'
            AND retention_expires_at IS NOT NULL
            AND retention_expires_at = released_at + interval '168 hours')
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE execution_lifecycles
        DROP CONSTRAINT chk_execution_terminal_release,
        DROP COLUMN release_reason,
        DROP COLUMN released_at
    `);
  }
}
