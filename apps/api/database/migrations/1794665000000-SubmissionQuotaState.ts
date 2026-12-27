import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SubmissionQuotaState1794665000000 implements MigrationInterface {
  name = 'SubmissionQuotaState1794665000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    if (!queryRunner.isTransactionActive)
      throw new Error(
        'Submission quota schema requires a migration transaction.',
      );
    await queryRunner.query(`ALTER TABLE "submissions"
      ADD CONSTRAINT "uq_submissions_id_user" UNIQUE ("id", "user_id")`);
    await queryRunner.query(`CREATE TABLE "submission_quota_state" (
      "user_id" uuid NOT NULL,
      "last_admitted_at" timestamptz,
      "daily_count" smallint NOT NULL DEFAULT 0,
      "outstanding_submission_id" uuid,
      CONSTRAINT "pk_submission_quota_state" PRIMARY KEY ("user_id"),
      CONSTRAINT "fk_submission_quota_user" FOREIGN KEY ("user_id")
        REFERENCES "users" ("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
      CONSTRAINT "fk_submission_quota_outstanding_owner"
        FOREIGN KEY ("outstanding_submission_id", "user_id")
        REFERENCES "submissions" ("id", "user_id") ON UPDATE RESTRICT ON DELETE RESTRICT,
      CONSTRAINT "chk_submission_quota_state" CHECK (("last_admitted_at" IS NULL AND "daily_count" = 0 AND "outstanding_submission_id" IS NULL) OR ("last_admitted_at" IS NOT NULL AND isfinite("last_admitted_at") AND "daily_count" BETWEEN 1 AND 10))
    )`);
    await queryRunner.query(`CREATE INDEX "idx_submission_quota_outstanding"
      ON "submission_quota_state" ("outstanding_submission_id")
      WHERE "outstanding_submission_id" IS NOT NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    if (!queryRunner.isTransactionActive)
      throw new Error(
        'Submission quota rollback requires a migration transaction.',
      );
    // Block concurrent writes before checking, and refuse even empty initialized rows.
    await queryRunner.query(
      'LOCK TABLE "submission_quota_state" IN ACCESS EXCLUSIVE MODE',
    );
    await queryRunner.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM "submission_quota_state") THEN
        RAISE EXCEPTION 'Submission quota state exists; rollback requires an explicit preservation plan.';
      END IF;
    END $$`);
    await queryRunner.query('DROP TABLE "submission_quota_state"');
    await queryRunner.query(
      'ALTER TABLE "submissions" DROP CONSTRAINT "uq_submissions_id_user"',
    );
  }
}
