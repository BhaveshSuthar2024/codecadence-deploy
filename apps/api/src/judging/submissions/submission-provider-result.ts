import {
  validOutputText,
  evaluateSubmissionOutput,
  JUDGE0_MLE1_FINAL_FILE_V1,
  type SubmissionCaptureEvidence,
} from './submission-output-policy.js';
import type { SubmissionComparisonOutput } from './submission-output-comparator.js';
import {
  decodeSubmissionField,
  record,
  SUBMISSION_DIAGNOSTIC_BYTES,
  SUBMISSION_STDOUT_BYTES,
  type DecodedProviderField,
} from './submission-provider-decoder.js';

export type SubmissionExecutionOutcome =
  | 'SUCCESS'
  | 'COMPILATION_ERROR'
  | 'RUNTIME_ERROR'
  | 'TIME_LIMIT_EXCEEDED'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'PROVIDER_INTERNAL_FAILURE';
export interface SubmissionTerminalEvidence {
  readonly kind: 'TERMINAL';
  readonly providerStatusId: number;
  readonly providerStatusDescription: string;
  readonly outcome: SubmissionExecutionOutcome;
  readonly stdout: DecodedProviderField;
  readonly capture: SubmissionCaptureEvidence;
  readonly stderr: DecodedProviderField;
  readonly compileOutput: DecodedProviderField;
  readonly message: DecodedProviderField;
  readonly runtimeMs: number | null;
  readonly memoryKiB: number | null;
  readonly outputCompleteness: 'CONFIRMED' | 'INCOMPLETE' | 'UNKNOWN';
  readonly outputTruncation: 'EXCLUDED' | 'CONFIRMED' | 'UNKNOWN';
}
export type SubmissionPollResult =
  | SubmissionTerminalEvidence
  | {
      kind: 'NONTERMINAL';
      providerStatusId: 1 | 2;
      state: 'QUEUED' | 'PROCESSING';
    }
  | {
      kind:
        | 'POLL_RETRYABLE'
        | 'PERMANENT_FAILURE'
        | 'INVALID_RESPONSE'
        | 'CANCELLED';
      code: string;
    };

// Names/IDs for Judge0 CE; custom 15 is documented in the AWS MLE handoff.
// No output-limit ID is established in this repository. Unknown IDs stay invalid.
const statuses: Readonly<
  Record<
    number,
    readonly [string, SubmissionExecutionOutcome | 'QUEUED' | 'PROCESSING']
  >
> = {
  1: ['In Queue', 'QUEUED'],
  2: ['Processing', 'PROCESSING'],
  3: ['Accepted', 'SUCCESS'],
  5: ['Time Limit Exceeded', 'TIME_LIMIT_EXCEEDED'],
  6: ['Compilation Error', 'COMPILATION_ERROR'],
  7: ['Runtime Error (SIGSEGV)', 'RUNTIME_ERROR'],
  8: ['Runtime Error (SIGXFSZ)', 'RUNTIME_ERROR'],
  9: ['Runtime Error (SIGFPE)', 'RUNTIME_ERROR'],
  10: ['Runtime Error (SIGABRT)', 'RUNTIME_ERROR'],
  11: ['Runtime Error (NZEC)', 'RUNTIME_ERROR'],
  12: ['Runtime Error (Other)', 'RUNTIME_ERROR'],
  13: ['Internal Error', 'PROVIDER_INTERNAL_FAILURE'],
  14: ['Exec Format Error', 'RUNTIME_ERROR'],
  15: ['Memory Limit Exceeded', 'MEMORY_LIMIT_EXCEEDED'],
};
function metric(value: unknown, runtime: boolean): number | null | 'INVALID' {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))
  )
    return 'INVALID';
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    number < 0 ||
    (!runtime && !Number.isInteger(number))
  )
    return 'INVALID';
  const converted = runtime ? Math.round(number * 1000) : number;
  return Number.isSafeInteger(converted) && converted <= 2_147_483_647
    ? converted
    : 'INVALID';
}

export function inspectSubmissionProviderResult(
  value: unknown,
  providerProfileId: unknown = null,
): SubmissionPollResult {
  const invalid = (code: string): SubmissionPollResult => ({
    kind: 'INVALID_RESPONSE',
    code,
  });
  if (
    !record(value) ||
    !record(value.status) ||
    !Number.isSafeInteger(value.status.id)
  )
    return invalid('STATUS_STRUCTURE');
  const id = value.status.id as number;
  if (id === 4) return invalid('UNEXPECTED_WRONG_ANSWER');
  const status = statuses[id];
  if (!status) return invalid('UNKNOWN_STATUS');
  if (value.status.description !== status[0])
    return invalid('STATUS_INCONSISTENT');
  if (id === 1 || id === 2)
    return {
      kind: 'NONTERMINAL',
      providerStatusId: id,
      state: id === 1 ? 'QUEUED' : 'PROCESSING',
    };
  const runtimeMs = metric(value.time, true),
    memoryKiB = metric(value.memory, false);
  if (runtimeMs === 'INVALID' || memoryKiB === 'INVALID')
    return invalid('METRIC_INVALID');
  const field = (name: string, limit: number) =>
    decodeSubmissionField(value[name], Object.hasOwn(value, name), limit);
  const capturedStdout = field('stdout', SUBMISSION_STDOUT_BYTES);
  // Verified 1.13.1-mle1 verify(): empty File.read becomes nil, then JSON null.
  // Scope this interpretation to validated successful terminal execution only.
  // Preserve its provenance; this says nothing about capture completeness.
  const stdout: DecodedProviderField =
    id === 3 && capturedStdout.kind === 'NULL'
      ? {
          kind: 'DECODED',
          text: '',
          rawByteLength: 0,
          representation: 'SUCCESSFUL_NULL_STDOUT',
        }
      : capturedStdout;
  // Diagnostic nulls can mean empty capture, no compilation, or execution not run.
  // Retain NULL; do not invent a decoded diagnostic or successful execution.
  const stderr = field('stderr', SUBMISSION_DIAGNOSTIC_BYTES);
  const compileOutput = field('compile_output', SUBMISSION_DIAGNOSTIC_BYTES);
  // Verified SubmissionSerializer#message also encodes in Base64 response mode.
  const message = field('message', 16384);
  if (
    [stdout, stderr, compileOutput, message].some((f) => f.kind === 'INVALID')
  )
    return invalid('OUTPUT_INVALID');
  if (
    [stdout, stderr, compileOutput, message].some(
      (f) => f.kind === 'DECODED' && f.text.includes('\0'),
    )
  )
    return invalid('OUTPUT_TEXT_STORAGE_UNSUPPORTED');
  return {
    kind: 'TERMINAL',
    providerStatusId: id,
    providerStatusDescription: status[0],
    outcome: status[1] as SubmissionExecutionOutcome,
    stdout,
    capture:
      providerProfileId === JUDGE0_MLE1_FINAL_FILE_V1 &&
      id === 3 &&
      stdout.kind === 'DECODED'
        ? {
            kind: 'VALIDATED_FINAL_FILE',
            providerProfileId,
            text: stdout.text,
            rawByteLength: stdout.rawByteLength,
            representation: stdout.representation ?? 'ENCODED',
            streamCompleteness: 'UNKNOWN',
          }
        : { kind: 'UNVERIFIED_CAPTURE', code: 'CAPTURE_NOT_ESTABLISHED' },
    stderr,
    compileOutput,
    message,
    runtimeMs,
    memoryKiB,
    outputCompleteness: 'UNKNOWN',
    outputTruncation: 'UNKNOWN',
  };
}

/** Policy comes from the immutable submission, never schema inference. */
export function comparatorOutputFromEvidence(
  evidence: SubmissionTerminalEvidence,
  policyId: unknown = null,
):
  | { kind: 'ELIGIBLE'; output: SubmissionComparisonOutput }
  | { kind: 'INELIGIBLE'; code: string }
  | { kind: 'APPLICATION_OUTPUT_LIMIT_EXCEEDED'; rawByteLength: number } {
  if (
    evidence.outputCompleteness === 'INCOMPLETE' ||
    evidence.outputTruncation === 'CONFIRMED'
  )
    return { kind: 'INELIGIBLE', code: 'KNOWN_CAPTURE_LOSS' };
  if (
    evidence.outputCompleteness !== 'UNKNOWN' ||
    evidence.outputTruncation !== 'UNKNOWN'
  )
    return { kind: 'INELIGIBLE', code: 'CAPTURE_CONTRADICTORY' };
  if (evidence.stdout.kind !== 'DECODED')
    return { kind: 'INELIGIBLE', code: 'STDOUT_NOT_DECODED' };
  if (
    evidence.capture.kind === 'VALIDATED_FINAL_FILE' &&
    (evidence.stdout.text !== evidence.capture.text ||
      evidence.stdout.rawByteLength !== evidence.capture.rawByteLength)
  )
    return { kind: 'INELIGIBLE', code: 'CAPTURE_CONTRADICTORY' };
  const decision = evaluateSubmissionOutput(
    policyId,
    evidence.outcome,
    evidence.capture,
  );
  return decision.kind === 'COMPARABLE'
    ? { kind: 'ELIGIBLE', output: decision.output }
    : decision;
}

export function consistentTerminalClassification(
  evidence: SubmissionTerminalEvidence,
): boolean {
  if (
    !evidence ||
    evidence.kind !== 'TERMINAL' ||
    !evidence.stdout ||
    !evidence.capture
  )
    return false;
  if (
    evidence.stdout.kind === 'DECODED' &&
    (!validOutputText(evidence.stdout.text) ||
      Buffer.byteLength(evidence.stdout.text) !==
        evidence.stdout.rawByteLength ||
      evidence.stdout.rawByteLength > SUBMISSION_STDOUT_BYTES)
  )
    return false;
  if (!['DECODED', 'MISSING', 'NULL', 'INVALID'].includes(evidence.stdout.kind))
    return false;
  const entry = statuses[evidence.providerStatusId];
  return (
    !!entry &&
    evidence.providerStatusId > 2 &&
    entry[0] === evidence.providerStatusDescription &&
    entry[1] === evidence.outcome &&
    [evidence.runtimeMs, evidence.memoryKiB].every(
      (v) =>
        v === null || (Number.isSafeInteger(v) && v >= 0 && v <= 2147483647),
    )
  );
}
