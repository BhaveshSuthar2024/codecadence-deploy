import type { DataSource } from 'typeorm';
import { SubmissionQuotaNotReadyException } from './submission-quota.exception.js';

/** Intentionally has no application provider or environment feature flag. */
export const SUBMISSION_QUOTA_TEST_AUTHORIZATION = Symbol(
  'SUBMISSION_QUOTA_TEST_AUTHORIZATION',
);
export interface SubmissionQuotaTestAuthorization {
  readonly kind: 'ISOLATED_QUOTA_TEST';
}
const authorizations = new WeakMap<
  SubmissionQuotaTestAuthorization,
  { database: DataSource; url: string }
>();

function isolatedUrl(database: DataSource): string {
  const raw = process.env.SUBMISSION_QUOTA_SCHEMA_DATABASE_URL;
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.SUBMISSION_QUOTA_SCHEMA_TESTS !== 'APPROVED_ISOLATED' ||
    !raw ||
    database.options.type !== 'postgres' ||
    database.options.url !== raw ||
    !database.isInitialized
  )
    throw new SubmissionQuotaNotReadyException();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SubmissionQuotaNotReadyException();
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5432' ||
    !/^\/codecadence_submit_quota_[a-f0-9]{32}$/.test(url.pathname) ||
    url.search ||
    url.hash ||
    [
      'host',
      'port',
      'database',
      'username',
      'password',
      'replication',
      'ssl',
      'extra',
    ].some((key) => key in database.options)
  )
    throw new SubmissionQuotaNotReadyException();
  return raw;
}

/** Called only by tests after explicit target approval; no implicit connection or startup. */
export async function authorizeIsolatedSubmissionQuota(
  database: DataSource,
): Promise<SubmissionQuotaTestAuthorization> {
  const raw = isolatedUrl(database);
  const [identity] = await database.query(
    'SELECT current_database() AS name,inet_server_addr()::text AS address,inet_server_port() AS port',
  );
  if (
    identity?.name !== new URL(raw).pathname.slice(1) ||
    identity?.address !== '127.0.0.1/32' ||
    identity?.port !== 5432
  )
    throw new SubmissionQuotaNotReadyException();
  const authorization: SubmissionQuotaTestAuthorization = Object.freeze({
    kind: 'ISOLATED_QUOTA_TEST',
  });
  authorizations.set(authorization, { database, url: raw });
  return authorization;
}

export function assertSubmissionQuotaTestAuthorized(
  database: DataSource,
  authorization?: SubmissionQuotaTestAuthorization,
): void {
  const proof = authorization && authorizations.get(authorization);
  if (
    !proof ||
    proof.database !== database ||
    proof.url !== isolatedUrl(database)
  )
    throw new SubmissionQuotaNotReadyException();
}
