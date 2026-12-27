import {
  JUDGE0_CAPTURE_PROFILE,
  JUDGE0_MLE1_FINAL_FILE_V1,
} from './submission-output-policy.js';
export const SUBMISSION_BUDGET_PROFILE = Symbol('SUBMISSION_BUDGET_PROFILE');
/** Admission planning only, never a promise that provider queues will complete. */
export interface CompilationCapability {
  readonly kind: 'VERIFIED';
  readonly compilationWallMs: number;
  readonly evidence: string;
}
export interface ProcessingBudgetProfile {
  readonly languageMappings?: Readonly<Record<string, number>>;
  readonly languages: Readonly<
    Record<number, CompilationCapability | undefined>
  >;
}
/** Unselected deployments remain ineligible. Selection is operator evidence,
 * never automatic image attestation or production activation. */
export const DEPLOYMENT_BUDGET_PROFILE: ProcessingBudgetProfile = Object.freeze(
  { languages: Object.freeze({}) },
);
export const OPERATOR_MLE1_PROFILE = 'JUDGE0_MLE1_OPERATOR_20261211_V1';
export const VERIFIED_MLE1_BUDGET_PROFILE = Object.freeze({
  id: OPERATOR_MLE1_PROFILE,
  providerProfile: JUDGE0_MLE1_FINAL_FILE_V1,
  image:
    'sha256:46396258c188275f831a47caf0961e2a7abbbdd480be07b5030ebabf7e4731cb',
  verification: 'OPERATOR_VERIFIED_2026_12_11',
  // Inspected isolate_job.rb: compile_cmd NULL skips compilation; otherwise
  // compile CPU=5s, extra=0, wall=10s, memory=262144 KiB, stack=128000 KiB,
  // processes=32, file=1024 KiB. Runtime CPU extra=1s; number_of_runs=1.
  languageMappings: Object.freeze({
    cpp: 54,
    java: 62,
    javascript: 63,
    python: 71,
  }),
  languages: Object.freeze(
    Object.fromEntries(
      [
        [54, 10000],
        [62, 10000],
        [63, 0],
        [71, 0],
      ].map(([id, compilationWallMs]) => [
        id,
        Object.freeze({
          kind: 'VERIFIED' as const,
          compilationWallMs,
          evidence:
            'OPERATOR_INSPECTED_ISOLATE_JOB_AND_LANGUAGE_COMPILE_CMD_2026_12_11',
        }),
      ]),
    ),
  ),
});
export function selectSubmissionBudgetProfile(
  id: unknown,
  providerProfile: unknown = JUDGE0_MLE1_FINAL_FILE_V1,
): ProcessingBudgetProfile {
  if (id === undefined || id === '') return DEPLOYMENT_BUDGET_PROFILE;
  if (
    id !== OPERATOR_MLE1_PROFILE ||
    providerProfile !== VERIFIED_MLE1_BUDGET_PROFILE.providerProfile ||
    JUDGE0_CAPTURE_PROFILE.index !== VERIFIED_MLE1_BUDGET_PROFILE.image
  )
    throw new Error('Unsupported submission capability profile.');
  return VERIFIED_MLE1_BUDGET_PROFILE;
}
export function calculateSubmissionBudget(
  input: {
    testCount: number;
    runtimeWallMs: number;
    maxDurationMs: number;
    workerLeaseMs: number;
    providerLanguageId: number;
  },
  profile: ProcessingBudgetProfile = DEPLOYMENT_BUDGET_PROFILE,
):
  | { kind: 'SUPPORTED'; estimatedRequiredMs: number }
  | {
      kind: 'REJECTED';
      code: 'UNKNOWN_CAPABILITY' | 'INVALID_BUDGET' | 'BUDGET_EXCEEDED';
    } {
  const values = [
    input.testCount,
    input.runtimeWallMs,
    input.maxDurationMs,
    input.workerLeaseMs,
    input.providerLanguageId,
  ];
  if (values.some((v) => !Number.isSafeInteger(v) || v <= 0))
    return { kind: 'REJECTED', code: 'INVALID_BUDGET' };
  const capability = profile.languages[input.providerLanguageId];
  if (!capability || capability.kind !== 'VERIFIED' || !capability.evidence)
    return { kind: 'REJECTED', code: 'UNKNOWN_CAPABILITY' };
  if (
    !Number.isSafeInteger(capability.compilationWallMs) ||
    capability.compilationWallMs < 0
  )
    return { kind: 'REJECTED', code: 'INVALID_BUDGET' };
  const perTest = input.runtimeWallMs + capability.compilationWallMs + 1000;
  const work = input.testCount * perTest;
  const estimate = Math.max(60000, input.workerLeaseMs) + work;
  if (
    !Number.isSafeInteger(perTest) ||
    !Number.isSafeInteger(work) ||
    !Number.isSafeInteger(estimate)
  )
    return { kind: 'REJECTED', code: 'INVALID_BUDGET' };
  return estimate <= input.maxDurationMs
    ? { kind: 'SUPPORTED', estimatedRequiredMs: estimate }
    : { kind: 'REJECTED', code: 'BUDGET_EXCEEDED' };
}
