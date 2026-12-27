import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProblemTitleTrigramIndex1794653653168 implements MigrationInterface {
  name = 'AddProblemTitleTrigramIndex1794653653168';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Enable PostgreSQL trigram search support.
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
    `);

    // Index published problem titles for efficient fuzzy and partial search.
    await queryRunner.query(`
      CREATE INDEX "idx_problems_published_title_trgm"
      ON "public"."problems"
      USING GIN ("title" gin_trgm_ops)
      WHERE "publication_status" = 'PUBLISHED';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS
      "public"."idx_problems_published_title_trgm";
    `);

    // Keep pg_trgm installed because other database features
    // may use this shared extension in the future.
  }
}
