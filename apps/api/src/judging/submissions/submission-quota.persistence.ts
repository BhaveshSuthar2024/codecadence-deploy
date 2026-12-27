import type { EntityManager } from 'typeorm';
import {
  SubmissionQuotaExceededException,
  SubmissionQuotaUnavailableException,
} from './submission-quota.exception.js';
import { SUBMISSION_QUOTA_POLICY } from './submission-quota.policy.js';

export interface LockedSubmissionQuota {
  readonly user_id: string;
  readonly last_admitted_at: Date | null;
  readonly last_admitted_at_raw: string | null;
  readonly daily_count: number;
  readonly outstanding_submission_id: string | null;
}
export interface SubmissionQuotaAdmission {
  readonly at: Date;
  readonly dailyCount: number;
}
export class SubmissionQuotaSnapshotRetry extends Error {}

export class SubmissionQuotaIntegrityError extends Error {
  constructor(
    readonly code:
      | 'SUBMISSION_QUOTA_STATE_INVALID'
      | 'SUBMISSION_QUOTA_STATE_MISSING'
      | 'SUBMISSION_QUOTA_OWNER_MISMATCH'
      | 'SUBMISSION_QUOTA_RELEASE_CONFLICT',
  ) {
    super(code);
  }
}

export interface LockedSubmissionQuotaOwner {
  readonly user_id: string;
  readonly outstanding_submission_id: string | null;
}

/** Finalization only: never initialize or repair missing state. */
export async function lockExistingSubmissionQuota(
  manager: EntityManager,
  userId: string,
): Promise<LockedSubmissionQuotaOwner | null> {
  requireTransaction(manager);
  const rows: LockedSubmissionQuotaOwner[] = await manager.query(
    'SELECT user_id,outstanding_submission_id FROM submission_quota_state WHERE user_id=$1 FOR UPDATE',
    [userId],
  );
  if (Array.isArray(rows) && rows.length === 0) return null;
  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    rows[0].user_id !== userId ||
    (rows[0].outstanding_submission_id !== null &&
      typeof rows[0].outstanding_submission_id !== 'string')
  )
    throw new SubmissionQuotaIntegrityError('SUBMISSION_QUOTA_STATE_INVALID');
  return Object.freeze(rows[0]);
}

export function requireOutstandingSubmissionQuota(
  state: LockedSubmissionQuotaOwner | null,
  userId: string,
  submissionId: string,
): asserts state is LockedSubmissionQuotaOwner {
  if (!state)
    throw new SubmissionQuotaIntegrityError('SUBMISSION_QUOTA_STATE_MISSING');
  if (
    state.user_id !== userId ||
    state.outstanding_submission_id !== submissionId
  )
    throw new SubmissionQuotaIntegrityError('SUBMISSION_QUOTA_OWNER_MISMATCH');
}

/** Release only concurrency. Quota count and admission timestamp are never written. */
export async function releaseOutstandingSubmissionQuota(
  manager: EntityManager,
  state: LockedSubmissionQuotaOwner,
  submissionId: string,
): Promise<void> {
  requireTransaction(manager);
  requireOutstandingSubmissionQuota(state, state.user_id, submissionId);
  const rows = await manager.query(
    `WITH released AS (
    UPDATE submission_quota_state SET outstanding_submission_id=NULL
    WHERE user_id=$1 AND outstanding_submission_id=$2 RETURNING user_id
  ) SELECT user_id FROM released`,
    [state.user_id, submissionId],
  );
  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    rows[0].user_id !== state.user_id
  )
    throw new SubmissionQuotaIntegrityError(
      'SUBMISSION_QUOTA_RELEASE_CONFLICT',
    );
}

function requireTransaction(manager: EntityManager): void {
  if (!manager.queryRunner?.isTransactionActive)
    throw new SubmissionQuotaUnavailableException();
}

export async function lockSubmissionQuota(
  manager: EntityManager,
  userId: string,
): Promise<LockedSubmissionQuota> {
  requireTransaction(manager);
  // Fail closed on missing state for existing outstanding work, before inserting an empty row.
  const [untracked] = await manager.query(
    `SELECT EXISTS (
    SELECT 1 FROM submissions WHERE user_id=$1 AND status IN ('QUEUED','RUNNING')
  ) AND NOT EXISTS (SELECT 1 FROM submission_quota_state WHERE user_id=$1) AS missing`,
    [userId],
  );
  if (!untracked || untracked.missing !== false)
    throw new SubmissionQuotaUnavailableException();
  await manager.query(
    'INSERT INTO submission_quota_state(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',
    [userId],
  );
  const rows: LockedSubmissionQuota[] = await manager.query(
    'SELECT user_id,last_admitted_at,last_admitted_at::text AS last_admitted_at_raw,daily_count,outstanding_submission_id FROM submission_quota_state WHERE user_id=$1 FOR UPDATE',
    [userId],
  );
  if (rows.length !== 1)
    throw new SubmissionQuotaSnapshotRetry(
      'Quota row is not visible in this transaction snapshot.',
    );
  const row = rows[0];
  if (
    row.user_id !== userId ||
    !Number.isInteger(row.daily_count) ||
    row.daily_count < 0 ||
    row.daily_count > SUBMISSION_QUOTA_POLICY.dailyQuota ||
    (row.last_admitted_at === null
      ? row.daily_count !== 0 ||
        row.outstanding_submission_id !== null ||
        row.last_admitted_at_raw !== null
      : !(row.last_admitted_at instanceof Date) ||
        !Number.isFinite(row.last_admitted_at.getTime()) ||
        row.daily_count < 1 ||
        typeof row.last_admitted_at_raw !== 'string')
  )
    throw new SubmissionQuotaUnavailableException();
  // Check all outstanding rows, not just schema-version-1. Cutover must first drain legacy work.
  const [inconsistent] = await manager.query(
    `SELECT EXISTS (
    SELECT 1 FROM submissions WHERE user_id=$1 AND status IN ('QUEUED','RUNNING')
      AND id IS DISTINCT FROM $2::uuid
  ) AS missing`,
    [userId, row.outstanding_submission_id],
  );
  if (!inconsistent || inconsistent.missing !== false)
    throw new SubmissionQuotaUnavailableException();
  return Object.freeze(row);
}

export async function evaluateSubmissionQuota(
  manager: EntityManager,
  state: LockedSubmissionQuota,
): Promise<SubmissionQuotaAdmission> {
  requireTransaction(manager);
  // One server timestamp, sampled after all relevant lock waits; comparison is explicitly UTC.
  const [clock] = await manager.query(
    `WITH admission_clock AS MATERIALIZED (SELECT clock_timestamp() AS now)
    SELECT now, ($1::timestamptz AT TIME ZONE 'UTC')::date = (now AT TIME ZONE 'UTC')::date AS same_day,
      now < $1::timestamptz AS backward,
      ceil(greatest(0,extract(epoch FROM ($1::timestamptz + $2 * interval '1 second' - now))))::int AS cooldown,
      ceil(extract(epoch FROM (((now AT TIME ZONE 'UTC')::date + 1)::timestamp AT TIME ZONE 'UTC') - now))::int AS day_retry
    FROM admission_clock`,
    [state.last_admitted_at_raw, SUBMISSION_QUOTA_POLICY.cooldownSeconds],
  );
  if (
    !clock ||
    !(clock.now instanceof Date) ||
    !Number.isFinite(clock.now.getTime()) ||
    (state.last_admitted_at !== null && typeof clock.same_day !== 'boolean') ||
    (state.last_admitted_at !== null && clock.backward !== false) ||
    !Number.isInteger(clock.cooldown) ||
    clock.cooldown < 0 ||
    !Number.isInteger(clock.day_retry) ||
    clock.day_retry < 1 ||
    clock.day_retry > 86400
  )
    throw new SubmissionQuotaUnavailableException();
  const count = clock.same_day === true ? state.daily_count : 0;
  if (count >= SUBMISSION_QUOTA_POLICY.dailyQuota)
    throw new SubmissionQuotaExceededException('DAILY_QUOTA', clock.day_retry);
  if (clock.cooldown > 0)
    throw new SubmissionQuotaExceededException('COOLDOWN', clock.cooldown);
  if (state.outstanding_submission_id !== null)
    throw new SubmissionQuotaExceededException('CONCURRENT_EXECUTIONS', 1);
  return Object.freeze({ at: clock.now, dailyCount: count + 1 });
}

export async function recordSubmissionQuotaAdmission(
  manager: EntityManager,
  state: LockedSubmissionQuota,
  admission: SubmissionQuotaAdmission,
  submissionId: string,
): Promise<void> {
  requireTransaction(manager);
  if (
    state.outstanding_submission_id !== null ||
    !Number.isInteger(admission.dailyCount) ||
    admission.dailyCount < 1 ||
    admission.dailyCount > SUBMISSION_QUOTA_POLICY.dailyQuota ||
    !Number.isFinite(admission.at.getTime())
  )
    throw new SubmissionQuotaUnavailableException();
  const rows = await manager.query(
    `WITH admitted AS (UPDATE submission_quota_state SET last_admitted_at=$2,daily_count=$3,outstanding_submission_id=$4
    WHERE user_id=$1 AND outstanding_submission_id IS NULL AND daily_count=$5 AND last_admitted_at IS NOT DISTINCT FROM $6::timestamptz
    RETURNING user_id) SELECT user_id FROM admitted`,
    [
      state.user_id,
      admission.at,
      admission.dailyCount,
      submissionId,
      state.daily_count,
      state.last_admitted_at_raw,
    ],
  );
  if (rows.length !== 1 || rows[0].user_id !== state.user_id)
    throw new SubmissionQuotaUnavailableException();
}
