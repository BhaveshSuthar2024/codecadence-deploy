import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SubmissionOutputPolicy1794662000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE submissions ADD COLUMN output_policy_snapshot varchar(64),
      ADD CONSTRAINT chk_submissions_output_policy CHECK (
        output_policy_snapshot IS NULL OR output_policy_snapshot = 'FINAL_STDOUT_512K_V1')`);
    await queryRunner.query(`CREATE FUNCTION enforce_submission_output_policy() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          IF NEW.judging_schema_version = 1 AND NEW.output_policy_snapshot IS DISTINCT FROM 'FINAL_STDOUT_512K_V1' THEN
            RAISE EXCEPTION 'New workflow submissions require an output policy.' USING ERRCODE = '23514';
          END IF;
        ELSIF NEW.output_policy_snapshot IS DISTINCT FROM OLD.output_policy_snapshot THEN
          RAISE EXCEPTION 'Submission output policy is immutable.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
    $$`);
    await queryRunner.query(`CREATE TRIGGER trg_submissions_output_policy
      BEFORE INSERT OR UPDATE ON submissions FOR EACH ROW EXECUTE FUNCTION enforce_submission_output_policy()`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    if (!queryRunner.isTransactionActive)
      throw new Error('Output policy rollback requires a transaction.');
    // Serialize with writers before checking; no check/drop race, no data erasure.
    await queryRunner.query('LOCK TABLE submissions IN ACCESS EXCLUSIVE MODE');
    await queryRunner.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM submissions WHERE output_policy_snapshot IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot remove policy-bearing submission data.' USING ERRCODE = '23514';
      END IF;
    END; $$`);
    await queryRunner.query(
      'DROP TRIGGER trg_submissions_output_policy ON submissions',
    );
    await queryRunner.query('DROP FUNCTION enforce_submission_output_policy()');
    await queryRunner.query(
      'ALTER TABLE submissions DROP CONSTRAINT chk_submissions_output_policy, DROP COLUMN output_policy_snapshot',
    );
  }
}
