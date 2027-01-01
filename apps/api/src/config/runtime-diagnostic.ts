// Operator diagnostics only: never serialize exceptions, URLs, SQL or settings.
const startupCauses = new WeakMap<
  Error,
  Readonly<{ primary: unknown; dependencies: readonly unknown[] }>
>();
export function protectedStartupError(
  primary: unknown,
  dependencies: readonly unknown[] = [],
): Error {
  const error = new Error('Protected runtime startup failed closed.');
  // Do not use Error.cause: Node prints that chain on an uncaught exception.
  startupCauses.set(
    error,
    Object.freeze({ primary, dependencies: Object.freeze([...dependencies]) }),
  );
  return error;
}
/** Internal inspection only. Never log or serialize the returned originals. */
export function preservedStartupCauses(error: Error) {
  return startupCauses.get(error);
}
const nativeCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENOENT',
  'EACCES',
  'EPERM',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_OSSL_PEM_NO_START_LINE',
  '42501',
  '28P01',
  '53300',
  '57P03',
  '42883',
]);
const messages = new Map([
  ['Runtime readiness deadline exceeded.', 'READINESS_DEADLINE'],
  [
    'Required actual DI Redis clients are missing or unexpected.',
    'REDIS_DI_GRAPH',
  ],
  ['Runtime database pool unavailable.', 'POSTGRES_POOL'],
  ['Runtime verification pins required.', 'POSTGRES_PINS'],
  ['Actual PostgreSQL resource identity mismatch.', 'POSTGRES_IDENTITY'],
  ['Migration receipt reader identity mismatch.', 'MIGRATION_RECEIPT_READER'],
  ['Migrations are incomplete or unexpected.', 'MIGRATION_RECEIPTS'],
  [
    'Migrations are duplicated, incomplete, unexpected or out of order.',
    'MIGRATION_RECEIPTS',
  ],
  [
    'Migration receipt timestamp does not match its identity.',
    'MIGRATION_RECEIPTS',
  ],
  ['Invalid migration identity.', 'MIGRATION_RECEIPTS'],
  ['Invalid migration timestamp.', 'MIGRATION_RECEIPTS'],
  ['Required runtime schema definition mismatch.', 'POSTGRES_SCHEMA'],
  ['Incompatible database client process exists.', 'POSTGRES_CLIENTS'],
  ['Runtime cutover or quota ownership is inconsistent.', 'POSTGRES_CUTOVER'],
  ['Database binding changed during verification.', 'POSTGRES_BINDING'],
  ['Verified database binding changed.', 'POSTGRES_BINDING'],
  ['Protected control authentication required.', 'CONTROL_AUTHENTICATION'],
  ['Protected control definitions mismatch.', 'CONTROL_DEFINITIONS'],
  ['Protected control identity unavailable.', 'CONTROL_IDENTITY'],
  ['Runtime release artifact mismatch.', 'RELEASE_IDENTITY'],
  ['Redis identity pins/clients required.', 'REDIS_PINS'],
  ['Redis manifest transport agreement failed.', 'REDIS_MANIFEST_TRANSPORT'],
  ['Actual DI Redis client configuration mismatch.', 'REDIS_CLIENT_OPTIONS'],
  ['DI Redis client identity changed.', 'REDIS_CLIENT_BINDING'],
  ['Actual Redis resource identity mismatch.', 'REDIS_RESOURCE_IDENTITY'],
  [
    'Redis TLS configuration does not match the verified transport.',
    'REDIS_TLS_OPTIONS',
  ],
  [
    'Redis TLS socket certificate/hostname verification failed.',
    'REDIS_TLS_IDENTITY',
  ],
  ['Invalid Redis trust bundle.', 'REDIS_CA_FORMAT'],
  ['Invalid Redis CA authority.', 'REDIS_CA_AUTHORITY'],
  ['TLS Redis requires an exact DNS hostname.', 'REDIS_TLS_HOSTNAME'],
  ['Protected production Redis requires TLS.', 'REDIS_TLS_REQUIRED'],
  ['Provider readiness failed.', 'PROVIDER_HTTP'],
  ['Provider identity/capabilities mismatch.', 'PROVIDER_IDENTITY'],
  ['Runtime dependencies not verified.', 'DEPENDENCIES_UNVERIFIED'],
  ['Runtime startup cancelled.', 'STARTUP_CANCELLED'],
]);
const clients = new Set([
  'run-quota',
  'run-queue',
  'submission-queue',
  'run-worker',
  'run-worker-blocking',
  'submission-worker',
  'submission-worker-blocking',
]);
for (const code of [
  'SMOKE_POLICY_REJECTED',
  'SMOKE_POLICY_MOUNT_REJECTED',
  'SMOKE_POLICY_MOUNT_CHANGED',
  'SMOKE_POLICY_KEY_MISMATCH',
  'SMOKE_SCHEMA_MISMATCH',
  'SMOKE_PRIVILEGES_REJECTED',
])
  messages.set(code, code);
export type RuntimeCheck = Readonly<{ stage: string; client?: string }>;
export function runtimeCheck(stage: string, client?: string): RuntimeCheck {
  return Object.freeze({
    stage: /^[A-Z_]{1,48}$/.test(stage) ? stage : 'UNKNOWN_CHECK',
    ...(client && clients.has(client) ? { client } : {}),
  });
}
export function runtimeFailureCode(error: unknown): string {
  const seen = new Set<unknown>();
  let value = error;
  for (
    let depth = 0;
    depth < 4 && value && typeof value === 'object';
    depth++
  ) {
    if (seen.has(value)) break;
    seen.add(value);
    try {
      const item = value as {
        code?: unknown;
        message?: unknown;
        name?: unknown;
        cause?: unknown;
        driverError?: unknown;
      };
      if (typeof item.code === 'string' && nativeCodes.has(item.code))
        return item.code;
      if (typeof item.message === 'string') {
        const known = messages.get(item.message);
        if (known) return known;
        for (const reply of ['WRONGPASS', 'NOAUTH', 'NOPERM'])
          if (item.message === reply || item.message.startsWith(reply + ' '))
            return reply;
      }
      if (item.name === 'TimeoutError') return 'REQUEST_TIMEOUT';
      if (item.name === 'AbortError') return 'REQUEST_ABORTED';
      if (value instanceof SyntaxError) return 'INVALID_JSON';
      value = item.cause ?? item.driverError;
    } catch {
      return 'UNCLASSIFIED';
    }
  }
  return 'UNCLASSIFIED';
}
export function runtimeFailure(check: RuntimeCheck, error: unknown) {
  return Object.freeze({
    ...runtimeCheck(check.stage, check.client),
    code: runtimeFailureCode(error),
  });
}
