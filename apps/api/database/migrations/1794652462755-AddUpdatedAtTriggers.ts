import { MigrationInterface, QueryRunner } from 'typeorm';

const tables = [
  'auth_identities',
  'languages',
  'password_credentials',
  'problem_code_templates',
  'problem_stats',
  'problem_tags',
  'problem_test_cases',
  'problems',
  'profiles',
  'submissions',
  'user_problem_progress',
  'users',
];

export class AddUpdatedAtTriggers1794652462755 implements MigrationInterface {
  name = 'AddUpdatedAtTriggers1794652462755';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create the reusable trigger function.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.set_updated_at()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW.updated_at = CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$;
    `);

    // 2. Attach the trigger to every table containing updated_at.
    for (const table of tables) {
      await queryRunner.query(`
        CREATE TRIGGER "trg_${table}_set_updated_at"
        BEFORE UPDATE ON "public"."${table}"
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Remove all triggers.
    for (const table of tables) {
      await queryRunner.query(`
        DROP TRIGGER IF EXISTS "trg_${table}_set_updated_at"
        ON "public"."${table}";
      `);
    }

    // 2. Remove the function after removing its dependent triggers.
    await queryRunner.query(`
      DROP FUNCTION IF EXISTS public.set_updated_at();
    `);
  }
}
