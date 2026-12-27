import type {
  SenderIdentity,
  NonTransmissionEvidence,
} from './submission-judging.contract.js';
import type { SubmissionWorkerClaim } from './submission-worker.persistence.js';
import type { SubmissionProcessingContext } from './submission-processing.contract.js';
import type { SubmissionPollResult } from './submission-provider-result.js';
export const SUBMISSION_EXECUTION_PROVIDER = Symbol(
  'SUBMISSION_EXECUTION_PROVIDER',
);

export interface SubmissionExecutionSnapshot {
  readonly output_policy_snapshot: string | null;
  readonly source_code: string;
  readonly input_snapshot: string;
  readonly provider_language_id_snapshot: number;
  readonly cpu_time_limit_ms_snapshot: number;
  readonly wall_time_limit_ms_snapshot: number;
  readonly memory_limit_mb_snapshot: number;
  readonly judge_mode_snapshot: 'STDIO';
}
export type SubmissionProviderAuthority = {
  readonly claim?: Readonly<SubmissionWorkerClaim>;
} & Pick<
  SubmissionProcessingContext,
  'signal' | 'authorizeProviderIntent' | 'confirmAuthority'
>;
export type SubmissionTransmissionResult =
  | {
      kind: 'REFERENCE_ACQUIRED';
      reference: string;
      authorityUncertain: boolean;
    }
  | {
      kind: 'NOT_TRANSMITTED';
      code: string;
      evidence?: NonTransmissionEvidence;
    }
  | { kind: 'AMBIGUOUS_ACCEPTANCE'; code: string }
  | { kind: 'AUTHORIZATION_UNCONFIRMED'; code: string }
  | { kind: 'LOCAL_FAILURE'; code: string };
export type SubmissionPreparation =
  | { kind: 'LOCAL_FAILURE'; code: string }
  | {
      kind: 'PREPARED';
      transmit(
        authority: SubmissionProviderAuthority,
        attemptId: string,
        deadlineAt: number,
        sender?: SenderIdentity,
      ): Promise<SubmissionTransmissionResult>;
    };
export interface SubmissionExecutionProvider {
  /** Captures exact snapshots. No network or language/problem lookup is performed. */
  prepare(snapshot: SubmissionExecutionSnapshot): SubmissionPreparation;
  /** One GET observation only. Stage 5.3 owns polling budgets and fenced persistence. */
  observe(
    reference: string,
    signal: AbortSignal,
    deadlineAt: number,
  ): Promise<SubmissionPollResult>;
}
