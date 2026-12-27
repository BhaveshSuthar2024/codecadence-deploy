import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProfilePublicFields1794664000000 implements MigrationInterface {
  name = 'ProfilePublicFields1794664000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "profiles"
      ADD COLUMN "location" character varying(100),
      ADD COLUMN "github_url" character varying(2048),
      ADD COLUMN "linkedin_url" character varying(2048),
      ADD COLUMN "website_url" character varying(2048)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    if (!queryRunner.isTransactionActive)
      throw new Error('Profile rollback requires a migration transaction.');
    // Refuse an accidental rollback that would silently lose edited fields.
    await queryRunner.query('LOCK TABLE "profiles" IN ACCESS EXCLUSIVE MODE');
    await queryRunner.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM "profiles" WHERE "location" IS NOT NULL
        OR "github_url" IS NOT NULL OR "linkedin_url" IS NOT NULL OR "website_url" IS NOT NULL)
      THEN RAISE EXCEPTION 'Profile fields contain data; rollback requires an explicit preservation plan.';
      END IF;
    END $$`);
    await queryRunner.query(`ALTER TABLE "profiles"
      DROP COLUMN "website_url", DROP COLUMN "linkedin_url",
      DROP COLUMN "github_url", DROP COLUMN "location"`);
  }
}
