import { loadEnvFile } from 'node:process';

// CLI development convenience only; production receives its environment explicitly.
if (process.env.NODE_ENV !== 'production') {
  try {
    loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

import { DataSource } from 'typeorm';
import { loadMigrationClasses } from './migration-registry.js';
import { databaseTlsOptions } from '../src/config/database-transport.js';

import { User } from '../src/users/entities/user.entity.js';
import { Profile } from '../src/profiles/entities/profile.entity.js';
import { PasswordCredential } from '../src/credentials/entities/password-credential.entity.js';
import { AuthIdentity } from '../src/identities/entities/auth-identity.entity.js';
import { Session } from '../src/sessions/entities/session.entity.js';
import { AuthToken } from '../src/tokens/entities/auth-token.entity.js';
import { AuthEvent } from '../src/audit/entities/auth-event.entity.js';
import { Language } from '../src/problem-catalog/entities/language.entity.js';
import { Problem } from '../src/problem-catalog/entities/problem.entity.js';
import { ProblemTag } from '../src/problem-catalog/entities/problem-tag.entity.js';
import { ProblemTagMapping } from '../src/problem-catalog/entities/problem-tag-mapping.entity.js';
import { ProblemCodeTemplate } from '../src/problem-catalog/entities/problem-code-template.entity.js';
import { ProblemTestCase } from '../src/problem-assessment/entities/problem-test-case.entity.js';
import { Submission } from '../src/judging/entities/submission.entity.js';
import { SubmissionTestResult } from '../src/judging/entities/submission-test-result.entity.js';
import { SubmissionJudgeAttempt } from '../src/judging/submissions/entities/submission-judge-attempt.entity.js';
import { SubmissionDispatchOutbox } from '../src/judging/submissions/entities/submission-dispatch-outbox.entity.js';
import { SubmissionQuotaState } from '../src/judging/submissions/entities/submission-quota-state.entity.js';
import { UserProblemProgress } from '../src/learner-activity/entities/user-problem-progress.entity.js';
import { UserProblemBookmark } from '../src/learner-activity/entities/user-problem-bookmark.entity.js';
import { ProblemStat } from '../src/problem-statistics/entities/problem-stat.entity.js';
import { ExecutionEnqueueAttempt } from '../src/judging/execution/entities/execution-enqueue-attempt.entity.js';
import { ExecutionIdempotencyKey } from '../src/judging/execution/entities/execution-idempotency-key.entity.js';
import { ExecutionIdempotencyGeneration } from '../src/judging/execution/entities/execution-idempotency-generation.entity.js';
import { ExecutionLifecycle } from '../src/judging/execution/entities/execution-lifecycle.entity.js';

function requiredEnv(key: string): string {
  const value = process.env[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
}

const port = Number(process.env.DB_PORT ?? '5432');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('DB_PORT must be a valid port number.');
}

export default new DataSource({
  type: 'postgres',
  host: requiredEnv('DB_HOST'),
  port,
  username: requiredEnv('DB_USERNAME'),
  password: requiredEnv('DB_PASSWORD'),
  database: requiredEnv('DB_NAME'),
  ssl: databaseTlsOptions(process.env.DB_TLS_MODE),

  entities: [
    User,
    Profile,
    PasswordCredential,
    AuthIdentity,
    Session,
    AuthToken,
    AuthEvent,
    Language,
    Problem,
    ProblemTag,
    ProblemTagMapping,
    ProblemCodeTemplate,
    ProblemTestCase,
    Submission,
    SubmissionTestResult,
    SubmissionJudgeAttempt,
    SubmissionDispatchOutbox,
    SubmissionQuotaState,
    UserProblemProgress,
    UserProblemBookmark,
    ProblemStat,
    ExecutionEnqueueAttempt,
    ExecutionIdempotencyKey,
    ExecutionIdempotencyGeneration,
    ExecutionLifecycle,
  ],

  migrations: await loadMigrationClasses(),

  synchronize: false,
  installExtensions: false,
  migrationsRun: false,
  migrationsTransactionMode: 'all',
  logging: process.env.NODE_ENV === 'development',
});
