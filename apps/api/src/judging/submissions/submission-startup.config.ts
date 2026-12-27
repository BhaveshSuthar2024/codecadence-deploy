import {
  selectSubmissionBudgetProfile,
  DEPLOYMENT_BUDGET_PROFILE,
} from './submission-processing-budget.js';

type Source = { get(key: string, fallback?: any): any };
export function createSubmissionStartupConfig(source: Source) {
  const flag = (key: string) => {
    const v = source.get(key, false);
    if (![true, false, 'true', 'false'].includes(v))
      throw new Error(`Invalid ${key}.`);
    return v === true || v === 'true';
  };
  const interval = (key: string, fallback: number) => {
    const v = Number(source.get(key, fallback));
    if (!Number.isSafeInteger(v) || v < 250 || v > 60000)
      throw new Error(`Invalid ${key}.`);
    return v;
  };
  const local = flag('SUBMISSION_LOCAL_ENABLED'),
    dispatch = flag('SUBMISSION_DISPATCH_ENABLED'),
    reconciliation = flag('SUBMISSION_RECONCILIATION_ENABLED');
  const active =
    flag('SUBMISSION_ADMISSION_ENABLED') ||
    flag('SUBMISSION_WORKER_ENABLED') ||
    dispatch ||
    reconciliation;
  const profile = selectSubmissionBudgetProfile(
    source.get('SUBMISSION_CAPABILITY_PROFILE', ''),
  );
  const runtimeProfile = source.get('RUNTIME_PROFILE', 'DISABLED');
  if (
    runtimeProfile === 'PROTECTED_LOCAL' ||
    runtimeProfile === 'PROTECTED_PRODUCTION'
  ) {
    if (
      local ||
      source.get('NODE_ENV') !==
        (runtimeProfile === 'PROTECTED_LOCAL' ? 'development' : 'production')
    )
      throw new Error('Conflicting protected submission startup profile.');
    // Flags only restrict the independent runtime capabilities; they never authorize work.
  } else if (local || active) {
    if (
      !local ||
      source.get('NODE_ENV') !== 'development' ||
      profile === DEPLOYMENT_BUDGET_PROFILE
    )
      throw new Error(
        'Submission activation requires explicit local development mode and a selected capability profile.',
      );
    if (
      !['127.0.0.1', 'localhost', '::1'].includes(source.get('DB_HOST')) ||
      !['127.0.0.1', 'localhost', '::1'].includes(
        source.get('EXECUTION_REDIS_HOST'),
      )
    )
      throw new Error('Local submission resources must use loopback hosts.');
    const url = new URL(source.get('JUDGE0_URL'));
    if (
      url.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error('Local submission Judge0 must use the loopback tunnel.');
  }
  return Object.freeze({
    local,
    dispatch,
    reconciliation,
    dispatchIntervalMs: interval('SUBMISSION_DISPATCH_INTERVAL_MS', 1000),
    reconciliationIntervalMs: interval(
      'SUBMISSION_RECONCILIATION_INTERVAL_MS',
      5000,
    ),
  });
}
