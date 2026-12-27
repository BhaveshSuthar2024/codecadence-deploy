import { createHash } from 'node:crypto';
import type { SubmissionTerminalEvidence } from './submission-provider-result.js';
import {
  comparatorOutputFromEvidence,
  consistentTerminalClassification,
} from './submission-provider-result.js';
import { compareSubmissionOutput } from './submission-output-comparator.js';
import {
  validOutputText,
  resolveOutputPolicy,
} from './submission-output-policy.js';
import { ProblemOutputComparison } from '../../problem-catalog/entities/problem.entity.js';
import { safeJudgingCode } from './submission-judging.contract.js';
export interface PersistedTestDecision {
  origin: 'TERMINAL' | 'SYSTEM';
  statusId: number | null;
  comparisonBasis: string | null;
  verdict:
    | 'ACCEPTED'
    | 'WRONG_ANSWER'
    | 'COMPILE_ERROR'
    | 'RUNTIME_ERROR'
    | 'TIME_LIMIT_EXCEEDED'
    | 'MEMORY_LIMIT_EXCEEDED'
    | 'OUTPUT_LIMIT_EXCEEDED'
    | 'INTERNAL_ERROR'
    | 'INFRASTRUCTURE_ERROR';
  actualOutput: string | null;
  runtimeMs: number | null;
  memoryKiB: number | null;
  code: string;
  stdout:
    | { kind: 'MISSING' | 'NULL' }
    | { kind: 'INVALID'; code: string }
    | {
        kind: 'DECODED';
        bytes: number;
        sha256: string;
        representation: 'ENCODED' | 'SUCCESSFUL_NULL_STDOUT';
      };
}
export function systemTestDecision(
  code: string,
  verdict: 'INTERNAL_ERROR' | 'INFRASTRUCTURE_ERROR' = 'INFRASTRUCTURE_ERROR',
): PersistedTestDecision {
  if (!safeJudgingCode(code)) throw new Error('Invalid diagnostic code.');
  return {
    origin: 'SYSTEM',
    statusId: null,
    comparisonBasis: null,
    verdict,
    actualOutput: null,
    runtimeMs: null,
    memoryKiB: null,
    code,
    stdout: { kind: 'MISSING' },
  };
}
export function terminalTestDecision(
  policy: unknown,
  comparison: 'EXACT' | 'TRIM_WHITESPACE',
  expected: string,
  evidence: SubmissionTerminalEvidence,
): PersistedTestDecision {
  if (!consistentTerminalClassification(evidence))
    throw new Error('Invalid terminal evidence.');
  const stdout: PersistedTestDecision['stdout'] =
    evidence.stdout.kind === 'DECODED'
      ? {
          kind: 'DECODED' as const,
          bytes: evidence.stdout.rawByteLength,
          representation: evidence.stdout.representation ?? 'ENCODED',
          sha256: createHash('sha256')
            .update(evidence.stdout.text, 'utf8')
            .digest('hex'),
        }
      : evidence.stdout.kind === 'NULL'
        ? { kind: 'NULL' as const }
        : evidence.stdout.kind === 'INVALID'
          ? { kind: 'INVALID' as const, code: evidence.stdout.code }
          : { kind: 'MISSING' as const };
  let verdict: PersistedTestDecision['verdict'];
  let actualOutput: string | null = null;
  if (evidence.outcome === 'SUCCESS') {
    const output = comparatorOutputFromEvidence(evidence, policy);
    if (output.kind === 'INELIGIBLE')
      return {
        ...systemTestDecision('OUTPUT_EVIDENCE_INVALID'),
        origin: 'TERMINAL',
        statusId: evidence.providerStatusId,
        runtimeMs: evidence.runtimeMs,
        memoryKiB: evidence.memoryKiB,
        stdout,
      };
    if (output.kind === 'APPLICATION_OUTPUT_LIMIT_EXCEEDED')
      verdict = 'OUTPUT_LIMIT_EXCEEDED';
    else {
      const result = compareSubmissionOutput({
        mode: comparison as ProblemOutputComparison,
        expectedOutput: expected,
        actualOutput: output.output,
      });
      if (result.kind === 'INVALID_INPUT')
        return systemTestDecision(
          'COMPARISON_EVIDENCE_INVALID',
          'INTERNAL_ERROR',
        );
      verdict = result.kind === 'MATCH' ? 'ACCEPTED' : 'WRONG_ANSWER';
      actualOutput = output.output.text;
    }
  } else {
    const mapping = {
      COMPILATION_ERROR: 'COMPILE_ERROR',
      RUNTIME_ERROR: 'RUNTIME_ERROR',
      TIME_LIMIT_EXCEEDED: 'TIME_LIMIT_EXCEEDED',
      MEMORY_LIMIT_EXCEEDED: 'MEMORY_LIMIT_EXCEEDED',
      PROVIDER_INTERNAL_FAILURE: 'INTERNAL_ERROR',
    } as const;
    if (!(evidence.outcome in mapping))
      throw new Error('Unsupported provider classification.');
    verdict = mapping[evidence.outcome as keyof typeof mapping];
  }
  return {
    origin: 'TERMINAL',
    statusId: evidence.providerStatusId,
    comparisonBasis: createHash('sha256')
      .update(expected, 'utf8')
      .digest('hex'),
    verdict,
    actualOutput,
    runtimeMs: evidence.runtimeMs,
    memoryKiB: evidence.memoryKiB,
    code: 'PROVIDER_STATUS_' + evidence.providerStatusId,
    stdout,
  };
}
export function resultFingerprint(
  identity: {
    submissionId: string;
    ordinal: number;
    attemptId: string;
    providerAttemptId: string;
  },
  policy: string,
  comparison: string,
  decision: PersistedTestDecision,
): string {
  // Fixed keys; explicit nulls and tagged stdout preserve null/missing/empty/zero.
  const hash = /^[0-9a-f]{64}$/;
  const stdout =
    decision.stdout?.kind === 'DECODED'
      ? {
          kind: 'DECODED',
          bytes: decision.stdout.bytes,
          sha256: decision.stdout.sha256,
          representation: decision.stdout.representation,
        }
      : decision.stdout?.kind === 'INVALID'
        ? { kind: 'INVALID', code: decision.stdout.code }
        : { kind: decision.stdout?.kind };
  if (
    !resolveOutputPolicy(policy) ||
    !['EXACT', 'TRIM_WHITESPACE'].includes(comparison) ||
    !['TERMINAL', 'SYSTEM'].includes(decision.origin) ||
    !(
      decision.statusId === null ||
      (Number.isSafeInteger(decision.statusId) && decision.statusId > 2)
    ) ||
    !(
      decision.comparisonBasis === null ||
      (typeof decision.comparisonBasis === 'string' &&
        hash.test(decision.comparisonBasis))
    ) ||
    !['MISSING', 'NULL', 'INVALID', 'DECODED'].includes(stdout.kind ?? '') ||
    (stdout.kind === 'DECODED' &&
      (!Number.isSafeInteger(stdout.bytes) ||
        stdout.bytes! < 0 ||
        !hash.test(stdout.sha256!) ||
        !['ENCODED', 'SUCCESSFUL_NULL_STDOUT'].includes(
          stdout.representation!,
        ))) ||
    (stdout.kind === 'INVALID' &&
      !['BASE64', 'UTF8', 'SIZE', 'TYPE'].includes(stdout.code!)) ||
    ![
      'ACCEPTED',
      'WRONG_ANSWER',
      'COMPILE_ERROR',
      'RUNTIME_ERROR',
      'TIME_LIMIT_EXCEEDED',
      'MEMORY_LIMIT_EXCEEDED',
      'OUTPUT_LIMIT_EXCEEDED',
      'INTERNAL_ERROR',
      'INFRASTRUCTURE_ERROR',
    ].includes(decision.verdict) ||
    (['ACCEPTED', 'WRONG_ANSWER'].includes(decision.verdict) &&
      decision.actualOutput === null) ||
    !safeJudgingCode(decision.code) ||
    ![decision.runtimeMs, decision.memoryKiB].every(
      (v) =>
        v === null || (Number.isSafeInteger(v) && v >= 0 && v <= 2147483647),
    ) ||
    (decision.actualOutput !== null && !validOutputText(decision.actualOutput))
  )
    throw new Error('Invalid result decision.');
  return createHash('sha256')
    .update(
      JSON.stringify({
        version: 1,
        submissionId: identity.submissionId,
        ordinal: identity.ordinal,
        attemptId: identity.attemptId,
        providerAttemptId: identity.providerAttemptId,
        policy,
        comparison,
        origin: decision.origin,
        statusId: decision.statusId,
        comparisonBasis: decision.comparisonBasis,
        stdout,
        verdict: decision.verdict,
        actualOutput: decision.actualOutput,
        runtimeMs: decision.runtimeMs,
        memoryKiB: decision.memoryKiB,
        code: decision.code,
      }),
      'utf8',
    )
    .digest('hex');
}
