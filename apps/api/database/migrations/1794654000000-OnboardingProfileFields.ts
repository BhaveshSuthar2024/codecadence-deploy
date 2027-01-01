import { MigrationInterface, QueryRunner } from 'typeorm';

export class OnboardingProfileFields1794654000000
  implements MigrationInterface
{
  name = 'OnboardingProfileFields1794654000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "profiles"
        ADD COLUMN "experience_level" character varying(20),
        ADD COLUMN "primary_language" character varying(30),
        ADD COLUMN "additional_languages" text[] NOT NULL DEFAULT '{}'::text[],
        ADD COLUMN "coding_goals" text[] NOT NULL DEFAULT '{}'::text[],
        ADD COLUMN "onboarding_completed_at" TIMESTAMP WITH TIME ZONE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "profiles"
        DROP COLUMN "onboarding_completed_at",
        DROP COLUMN "coding_goals",
        DROP COLUMN "additional_languages",
        DROP COLUMN "primary_language",
        DROP COLUMN "experience_level"
    `);
  }
}
