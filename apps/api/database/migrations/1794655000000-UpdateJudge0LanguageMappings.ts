import { MigrationInterface, QueryRunner } from 'typeorm';

export interface LanguageMappingRow {
  id: number;
  slug: string;
  name: string;
  version: string;
  judge_language_id: number;
  is_enabled: boolean;
  sort_order: number;
}

const historical = {
  cpp: { version: '17', judge_language_id: 63 },
  python: { version: '3', judge_language_id: 71 },
  javascript: { version: 'Node.js', judge_language_id: 93 },
  java: { version: '17', judge_language_id: 62 },
} as const;

const final = {
  cpp: { version: '17', judge_language_id: 54 },
  python: { version: '3', judge_language_id: 71 },
  javascript: { version: 'Node.js', judge_language_id: 63 },
  java: { version: '13', judge_language_id: 62 },
} as const;

const languageSeeds = [
  {
    slug: 'python',
    name: 'Python',
    version: '3',
    judge_language_id: 71,
    sort_order: 1,
  },
  {
    slug: 'cpp',
    name: 'C++',
    version: '17',
    judge_language_id: 54,
    sort_order: 2,
  },
  {
    slug: 'javascript',
    name: 'JavaScript',
    version: 'Node.js',
    judge_language_id: 63,
    sort_order: 3,
  },
  {
    slug: 'java',
    name: 'Java',
    version: '13',
    judge_language_id: 62,
    sort_order: 4,
  },
] as const;

function validate(
  rows: LanguageMappingRow[],
  expected: typeof historical | typeof final,
) {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const missing = languageSeeds.filter((seed) => !bySlug.has(seed.slug));
  if (missing.length > 0) {
    throw new Error(
      `Language mapping catalog is partial; missing ${missing.map(({ slug }) => slug).join(', ')}`,
    );
  }

  for (const seed of languageSeeds) {
    const row = bySlug.get(seed.slug)!;
    const mapping = expected[seed.slug as keyof typeof expected];
    if (
      row.version !== mapping.version ||
      row.judge_language_id !== mapping.judge_language_id
    ) {
      throw new Error(
        `Unexpected ${seed.slug} language mapping: expected version ${mapping.version} and Judge0 ID ${mapping.judge_language_id}, got version ${row.version} and Judge0 ID ${row.judge_language_id}`,
      );
    }
  }

  const expectedSlugsByJudgeId = new Map(
    Object.entries(expected).map(([slug, mapping]) => [
      mapping.judge_language_id,
      slug,
    ]),
  );
  for (const row of rows) {
    const expectedSlug = expectedSlugsByJudgeId.get(row.judge_language_id);
    if (expectedSlug && expectedSlug !== row.slug) {
      throw new Error(
        `Judge0 ID ${row.judge_language_id} is already assigned to language ${row.slug}`,
      );
    }
  }
}

function validateTransitionTargets(
  rows: LanguageMappingRow[],
  target: typeof historical | typeof final,
) {
  const targetSlugs = new Map(
    Object.entries(target).map(([slug, mapping]) => [
      mapping.judge_language_id,
      slug,
    ]),
  );
  for (const row of rows) {
    const targetSlug = targetSlugs.get(row.judge_language_id);
    if (
      targetSlug &&
      row.slug !== targetSlug &&
      !languageSeeds.some((seed) => seed.slug === row.slug)
    ) {
      throw new Error(
        `Judge0 ID ${row.judge_language_id} is already assigned to language ${row.slug}`,
      );
    }
  }
}

function planLanguageMappingUp(rows: LanguageMappingRow[]) {
  if (rows.length === 0)
    return { mode: 'fresh' as const, inserts: languageSeeds };
  try {
    validate(rows, historical);
    validateTransitionTargets(rows, final);
    return { mode: 'historical' as const };
  } catch (historicalError) {
    try {
      validate(rows, final);
      validateTransitionTargets(rows, historical);
      return { mode: 'final' as const };
    } catch {
      throw historicalError;
    }
  }
}

function planLanguageMappingDown(rows: LanguageMappingRow[]) {
  validate(rows, final);
  validateTransitionTargets(rows, historical);
  return { mode: 'final' as const };
}

/**
 * Historical compatibility exception: keep this recorded migration identity.
 * Empty catalogs bootstrap final mappings; historical catalogs retain row identity
 * and metadata; already-final catalogs are accepted without writes.
 * Rollback is canonical, not input-restoring: all three paths roll back to the
 * historical mappings, retaining all language rows (including bootstrap rows).
 * The caller must roll back its transaction on any failure. Transaction-free
 * execution is deliberately unsupported so the table lock spans every statement.
 */
export class UpdateJudge0LanguageMappings1794655000000 implements MigrationInterface {
  name = 'UpdateJudge0LanguageMappings1794655000000';

  static planLanguageMappingUp = planLanguageMappingUp;
  static planLanguageMappingDown = planLanguageMappingDown;

  private requireTransaction(queryRunner: QueryRunner): void {
    if (!queryRunner.isTransactionActive)
      throw new Error(
        'Language mapping migration requires an active transaction.',
      );
  }

  private async modify(
    queryRunner: QueryRunner,
    sql: string,
    parameters: unknown[],
    expectedId?: number,
  ): Promise<void> {
    const result = (await queryRunner.query(
      sql + ' RETURNING "id"',
      parameters,
      true,
    )) as { affected?: number; records: { id: number }[] };
    if (
      result.affected !== 1 ||
      result.records.length !== 1 ||
      (expectedId !== undefined && result.records[0]!.id !== expectedId)
    )
      throw new Error(
        'Language mapping modification did not affect the expected single row.',
      );
  }

  private async updateMapping(
    queryRunner: QueryRunner,
    row: LanguageMappingRow,
    mapping: { version: string; judge_language_id: number },
  ): Promise<void> {
    await this.modify(
      queryRunner,
      `UPDATE "public"."languages" SET "version" = $1, "judge_language_id" = $2 WHERE "id" = $3 AND "slug" = $4 AND "version" = $5 AND "judge_language_id" = $6`,
      [
        mapping.version,
        mapping.judge_language_id,
        row.id,
        row.slug,
        row.version,
        row.judge_language_id,
      ],
      row.id,
    );
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    this.requireTransaction(queryRunner);
    await queryRunner.query(
      `LOCK TABLE "public"."languages" IN SHARE ROW EXCLUSIVE MODE`,
    );
    const rows = (await queryRunner.query(
      `SELECT "id", "slug", "name", "version", "judge_language_id", "is_enabled", "sort_order" FROM "public"."languages" ORDER BY "id"`,
    )) as LanguageMappingRow[];
    const plan = planLanguageMappingUp(rows);

    if (plan.mode === 'fresh') {
      for (const language of plan.inserts) {
        await this.modify(
          queryRunner,
          `INSERT INTO "public"."languages" ("slug", "name", "version", "judge_language_id", "is_enabled", "sort_order") VALUES ($1, $2, $3, $4, true, $5)`,
          [
            language.slug,
            language.name,
            language.version,
            language.judge_language_id,
            language.sort_order,
          ],
        );
      }
      return;
    }

    if (plan.mode === 'historical') {
      const bySlug = new Map(rows.map((row) => [row.slug, row]));
      for (const slug of ['cpp', 'javascript', 'java'] as const)
        await this.updateMapping(queryRunner, bySlug.get(slug)!, final[slug]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    this.requireTransaction(queryRunner);
    await queryRunner.query(
      `LOCK TABLE "public"."languages" IN SHARE ROW EXCLUSIVE MODE`,
    );
    const rows = (await queryRunner.query(
      `SELECT "id", "slug", "name", "version", "judge_language_id", "is_enabled", "sort_order" FROM "public"."languages" ORDER BY "id"`,
    )) as LanguageMappingRow[];
    planLanguageMappingDown(rows);
    const bySlug = new Map(rows.map((row) => [row.slug, row]));
    for (const slug of ['javascript', 'cpp', 'java'] as const)
      await this.updateMapping(
        queryRunner,
        bySlug.get(slug)!,
        historical[slug],
      );
  }
}
