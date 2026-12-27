import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionWorkerLiveness1794658000000 implements MigrationInterface {
  name = 'ExecutionWorkerLiveness1794658000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE execution_lifecycles
        ADD COLUMN worker_heartbeat_at timestamptz,
        ADD COLUMN worker_block_reason text CHECK (
          worker_block_reason IN ('RESERVATION_NOT_OWNED', 'RESERVATION_UNAVAILABLE')
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE execution_lifecycles
        DROP COLUMN worker_block_reason,
        DROP COLUMN worker_heartbeat_at
    `);
  }
}
