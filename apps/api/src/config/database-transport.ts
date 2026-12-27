/** Shared by the application and migration CLI; never disable certificate checks. */
export function databaseTlsOptions(
  mode: unknown,
): false | { rejectUnauthorized: true; minVersion: 'TLSv1.2' } {
  if (mode === undefined || mode === '' || mode === 'DISABLED') return false;
  if (mode === 'VERIFY_FULL')
    return { rejectUnauthorized: true, minVersion: 'TLSv1.2' };
  throw new Error('DB_TLS_MODE must be DISABLED or VERIFY_FULL.');
}
