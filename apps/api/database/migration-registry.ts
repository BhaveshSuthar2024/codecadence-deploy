import { readdir } from 'node:fs/promises';
import type { MigrationInterface } from 'typeorm';

import { InitialAuthSchema1793706065838 } from './migrations/1793706065838-InitialAuthSchema.js';
import { ProblemDomainSchema1794646891969 } from './migrations/1794646891969-ProblemDomainSchema.js';
import { AddUpdatedAtTriggers1794652462755 } from './migrations/1794652462755-AddUpdatedAtTriggers.js';
import { AddProblemTitleTrigramIndex1794653653168 } from './migrations/1794653653168-AddProblemTitleTrigramIndex.js';
import { OnboardingProfileFields1794654000000 } from './migrations/1794654000000-OnboardingProfileFields.js';
import { UpdateJudge0LanguageMappings1794655000000 } from './migrations/1794655000000-UpdateJudge0LanguageMappings.js';
import { ExecutionLifecyclePersistence1794656000000 } from './migrations/1794656000000-ExecutionLifecyclePersistence.js';
import { ExecutionEnqueueDispatch1794657000000 } from './migrations/1794657000000-ExecutionEnqueueDispatch.js';
import { ExecutionWorkerLiveness1794658000000 } from './migrations/1794658000000-ExecutionWorkerLiveness.js';
import { ExecutionTerminalRelease1794659000000 } from './migrations/1794659000000-ExecutionTerminalRelease.js';
import { ExecutionReconciliation1794660000000 } from './migrations/1794660000000-ExecutionReconciliation.js';
import { SubmissionSchemaFoundation1794661000000 } from './migrations/1794661000000-SubmissionSchemaFoundation.js';
import { SubmissionOutputPolicy1794662000000 } from './migrations/1794662000000-SubmissionOutputPolicy.js';
import { SubmissionJudgePersistenceGuards1794663000000 } from './migrations/1794663000000-SubmissionJudgePersistenceGuards.js';
import { ProfilePublicFields1794664000000 } from './migrations/1794664000000-ProfilePublicFields.js';
import { SubmissionQuotaState1794665000000 } from './migrations/1794665000000-SubmissionQuotaState.js';

export interface MigrationRegistration {
  readonly file: string;
  readonly migration: new () => MigrationInterface;
}
export interface RegisteredMigration extends MigrationRegistration {
  readonly name: string;
  readonly timestamp: number;
}

/** The only production migration class list; coverage is checked against the directory. */
export const MIGRATION_REGISTRY: readonly MigrationRegistration[] =
  Object.freeze(
    [
      {
        file: '1793706065838-InitialAuthSchema',
        migration: InitialAuthSchema1793706065838,
      },
      {
        file: '1794646891969-ProblemDomainSchema',
        migration: ProblemDomainSchema1794646891969,
      },
      {
        file: '1794652462755-AddUpdatedAtTriggers',
        migration: AddUpdatedAtTriggers1794652462755,
      },
      {
        file: '1794653653168-AddProblemTitleTrigramIndex',
        migration: AddProblemTitleTrigramIndex1794653653168,
      },
      {
        file: '1794654000000-OnboardingProfileFields',
        migration: OnboardingProfileFields1794654000000,
      },
      {
        file: '1794655000000-UpdateJudge0LanguageMappings',
        migration: UpdateJudge0LanguageMappings1794655000000,
      },
      {
        file: '1794656000000-ExecutionLifecyclePersistence',
        migration: ExecutionLifecyclePersistence1794656000000,
      },
      {
        file: '1794657000000-ExecutionEnqueueDispatch',
        migration: ExecutionEnqueueDispatch1794657000000,
      },
      {
        file: '1794658000000-ExecutionWorkerLiveness',
        migration: ExecutionWorkerLiveness1794658000000,
      },
      {
        file: '1794659000000-ExecutionTerminalRelease',
        migration: ExecutionTerminalRelease1794659000000,
      },
      {
        file: '1794660000000-ExecutionReconciliation',
        migration: ExecutionReconciliation1794660000000,
      },
      {
        file: '1794661000000-SubmissionSchemaFoundation',
        migration: SubmissionSchemaFoundation1794661000000,
      },
      {
        file: '1794662000000-SubmissionOutputPolicy',
        migration: SubmissionOutputPolicy1794662000000,
      },
      {
        file: '1794663000000-SubmissionJudgePersistenceGuards',
        migration: SubmissionJudgePersistenceGuards1794663000000,
      },
      {
        file: '1794664000000-ProfilePublicFields',
        migration: ProfilePublicFields1794664000000,
      },
      {
        file: '1794665000000-SubmissionQuotaState',
        migration: SubmissionQuotaState1794665000000,
      },
    ].map((entry) => Object.freeze(entry)),
  );

export function migrationTimestamp(name: unknown): number {
  // TypeORM uses the last 13 characters. Reject partial parseInt matches too.
  if (
    typeof name !== 'string' ||
    !/^\S+\d{13}$/.test(name) ||
    /[\x00-\x1f\x7f]/.test(name)
  )
    throw new Error('Invalid migration identity.');
  const timestamp = Number(name.slice(-13));
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0)
    throw new Error('Invalid migration timestamp.');
  return timestamp;
}

export function describeMigrations(
  registry: readonly MigrationRegistration[] = MIGRATION_REGISTRY,
): RegisteredMigration[] {
  if (!registry.length) throw new Error('Migration registry is empty.');
  const names = new Set<string>(),
    files = new Set<string>(),
    timestamps = new Set<number>();
  const catalog = registry.map((entry) => {
    if (
      !/^\d{13}-[A-Za-z0-9_-]+$/.test(entry.file) ||
      typeof entry.migration !== 'function'
    )
      throw new Error('Invalid migration registration.');
    const instance = new entry.migration();
    if (
      typeof instance.up !== 'function' ||
      typeof instance.down !== 'function'
    )
      throw new Error('Invalid migration implementation.');
    // Same nullish fallback used by the installed TypeORM MigrationExecutor.
    const name = instance.name ?? instance.constructor.name;
    const timestamp = migrationTimestamp(name);
    if (names.has(name) || files.has(entry.file) || timestamps.has(timestamp))
      throw new Error('Duplicate migration name, file or timestamp.');
    names.add(name);
    files.add(entry.file);
    timestamps.add(timestamp);
    return Object.freeze({ ...entry, name, timestamp });
  });
  return catalog.sort((a, b) => a.timestamp - b.timestamp);
}

export function assertMigrationFiles(
  catalog: readonly RegisteredMigration[],
  files: readonly string[],
  extension: '.ts' | '.js',
): void {
  const applicable = files.filter(
    (file) => /\.(ts|js)$/.test(file) && !file.endsWith('.d.ts'),
  );
  const expected = catalog.map((entry) => entry.file + extension).sort();
  const actual = [...applicable].sort();
  if (
    new Set(actual).size !== actual.length ||
    actual.length !== expected.length ||
    actual.some((file, i) => file !== expected[i])
  )
    throw new Error(
      'Migration files are missing, unexpected or mixed source/compiled artifacts.',
    );
}

export async function loadMigrationCatalog(): Promise<RegisteredMigration[]> {
  const catalog = describeMigrations();
  const files = await readdir(new URL('./migrations/', import.meta.url), {
    withFileTypes: true,
  });
  if (files.some((file) => !file.isFile()))
    throw new Error('Unexpected migration directory entry.');
  const extension = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
  assertMigrationFiles(
    catalog,
    files.map((file) => file.name),
    extension,
  );
  for (const entry of catalog) {
    const moduleUrl = new URL(
      `./migrations/${entry.file}${extension}`,
      import.meta.url,
    ).href;
    const module: Record<string, unknown> = await import(moduleUrl);
    const constructors = Object.values(module).filter(
      (value) => typeof value === 'function',
    );
    if (constructors.length !== 1 || constructors[0] !== entry.migration)
      throw new Error('Migration exports do not match the registry.');
  }
  return catalog;
}

export async function loadMigrationClasses(): Promise<
  MigrationRegistration['migration'][]
> {
  return (await loadMigrationCatalog()).map((entry) => entry.migration);
}

export function assertMigrationAgreement(
  expected: readonly string[],
  actual: unknown,
): asserts actual is string[] {
  if (
    !Array.isArray(actual) ||
    actual.length !== expected.length ||
    !expected.length
  )
    throw new Error('Migrations are incomplete or unexpected.');
  const names = new Set<string>();
  for (let index = 0; index < actual.length; index++) {
    migrationTimestamp(actual[index]);
    if (names.has(actual[index]) || actual[index] !== expected[index])
      throw new Error(
        'Migrations are duplicated, incomplete, unexpected or out of order.',
      );
    names.add(actual[index]);
  }
}

export function assertAppliedMigrations(
  expected: readonly string[],
  receipts: readonly { name: string; timestamp: string | number }[],
): string[] {
  const names = receipts.map((row) => row.name);
  assertMigrationAgreement(expected, names);
  for (const row of receipts) {
    if (
      !/^\d{13}$/.test(String(row.timestamp)) ||
      Number(row.timestamp) !== migrationTimestamp(row.name)
    )
      throw new Error(
        'Migration receipt timestamp does not match its identity.',
      );
  }
  return names;
}
