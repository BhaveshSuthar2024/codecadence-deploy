import type { FinalizationRequirement } from './submission-judging.contract.js';
import type {
  SubmissionWorkerClaim,
  WorkerMutationOutcome,
} from './submission-worker.persistence.js';
export const SUBMISSION_PROCESSING = Symbol('SUBMISSION_PROCESSING');
export type SubmissionProcessingMode =
  'EXECUTE' | 'WAIT_REFERENCE' | 'POLL_REFERENCE' | 'FINALIZATION_REQUIRED';
export interface SubmissionProcessingContext {
  claim: Readonly<SubmissionWorkerClaim>;
  origin: 'INITIAL' | 'RESUME';
  mode: SubmissionProcessingMode;
  signal: AbortSignal;
  confirmAuthority(): Promise<boolean>;
  authorizeProviderIntent(attemptId: string): Promise<WorkerMutationOutcome>;
}
export interface SubmissionProcessingImplementation {
  kind: 'JUDGING' | 'SYNTHETIC';
  implementationId: string;
  process(
    context: SubmissionProcessingContext,
  ): Promise<
    | { kind: 'AUTHORITATIVE_TERMINAL' | 'DEFERRED' }
    | { kind: 'FINALIZATION_REQUIRED'; requirement: FinalizationRequirement }
  >;
}
export function assertProductionSubmissionProcessing(
  value: SubmissionProcessingImplementation | undefined,
): asserts value is SubmissionProcessingImplementation {
  if (
    !value ||
    value.kind !== 'JUDGING' ||
    !value.implementationId?.trim() ||
    /placeholder|synthetic/i.test(value.implementationId) ||
    typeof value.process !== 'function'
  )
    throw new Error(
      'An explicit production judging implementation is required before submission consumption.',
    );
}
