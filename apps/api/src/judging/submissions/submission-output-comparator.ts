import type { ProblemOutputComparison } from '../../problem-catalog/entities/problem.entity.js';

import {
  resolveOutputPolicy,
  validOutputText,
  type SubmissionComparisonEvidence,
} from './submission-output-policy.js';
export type SubmissionComparisonOutput = SubmissionComparisonEvidence;

export interface SubmissionOutputComparisonInput {
  /** From Submission.output_comparison_snapshot after boundary validation. */
  readonly mode: ProblemOutputComparison;
  /** From SubmissionTestResult.expected_output_snapshot, never the live test case. */
  readonly expectedOutput: string | null;
  readonly actualOutput: SubmissionComparisonOutput;
}

export type SubmissionComparisonInvalidReason =
  | 'INVALID_COMPARISON_EVIDENCE'
  | 'OUTPUT_SIZE_INVALID'
  | 'EXPECTED_OUTPUT_SIZE_INVALID'
  | 'OUTPUT_STORAGE_UNSUPPORTED'
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_COMPARISON_MODE'
  | 'INVALID_EXPECTED_OUTPUT'
  | 'INVALID_ACTUAL_OUTPUT'
  | 'EXECUTION_NOT_SUCCESSFUL'
  | 'INVALID_DECODING'
  | 'OUTPUT_TRUNCATED'
  | 'UNCONFIRMED_TRUNCATION'
  | 'OUTPUT_NOT_COMPLETE'
  | 'MALFORMED_EXPECTED_UTF16'
  | 'MALFORMED_ACTUAL_UTF16';

export type SubmissionOutputComparisonResult =
  | { readonly kind: 'MATCH' }
  | { readonly kind: 'MISMATCH' }
  | {
      readonly kind: 'INVALID_INPUT';
      readonly reason: SubmissionComparisonInvalidReason;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ES2023-compatible validation: reject unpaired UTF-16 surrogates, never repair them.
// A well-formed string (including U+FFFD) cannot prove its original bytes decoded correctly.
function wellFormed(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function asciiWhitespace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

function normalize(value: string, trim: boolean): string {
  // Ordering matters: CRLF is one newline, then remaining CR becomes LF.
  const lines = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!trim) return lines;
  let start = 0;
  let end = lines.length;
  while (start < end && asciiWhitespace(lines.charCodeAt(start))) start++;
  while (end > start && asciiWhitespace(lines.charCodeAt(end - 1))) end--;
  return lines.slice(start, end);
}

/** Pure, linear-time comparison; no verdict assignment or public diagnostics.
 * EXACT preserves everything except CRLF/CR normalization.
 * TRIM_WHITESPACE additionally trims only whole-output boundaries, using
 * U+0020 and U+0009..U+000D. It never trims individual lines or folds tokens.
 * Unicode normalization, BOM removal, coercion and silent truncation are forbidden.
 * First failing validation wins; invalid results contain no output content.
 */
export function compareSubmissionOutput(
  input: SubmissionOutputComparisonInput,
): SubmissionOutputComparisonResult {
  const invalid = (
    reason: SubmissionComparisonInvalidReason,
  ): SubmissionOutputComparisonResult => ({ kind: 'INVALID_INPUT', reason });
  // Runtime checks remain necessary at provider/configuration boundaries, despite TS types.
  if (!isRecord(input)) return invalid('INVALID_REQUEST');
  if (input.mode !== 'EXACT' && input.mode !== 'TRIM_WHITESPACE')
    return invalid('UNSUPPORTED_COMPARISON_MODE');
  if (typeof input.expectedOutput !== 'string')
    return invalid('INVALID_EXPECTED_OUTPUT');
  const actual = input.actualOutput;
  if (!isRecord(actual) || typeof actual.text !== 'string')
    return invalid('INVALID_ACTUAL_OUTPUT');
  const policy = resolveOutputPolicy(actual.policyId);
  if (
    Object.keys(actual).some(
      (key) =>
        ![
          'kind',
          'policyId',
          'providerProfileId',
          'text',
          'rawByteLength',
          'streamCompleteness',
        ].includes(key),
    )
  )
    return invalid('INVALID_COMPARISON_EVIDENCE');
  if (
    !policy ||
    actual.kind !== policy.basis ||
    actual.providerProfileId !== policy.providerProfile ||
    actual.streamCompleteness !== 'UNKNOWN'
  )
    return invalid('INVALID_COMPARISON_EVIDENCE');
  if (!wellFormed(input.expectedOutput))
    return invalid('MALFORMED_EXPECTED_UTF16');
  if (!wellFormed(actual.text)) return invalid('MALFORMED_ACTUAL_UTF16');
  if (!validOutputText(input.expectedOutput) || !validOutputText(actual.text))
    return invalid('OUTPUT_STORAGE_UNSUPPORTED');
  if (Buffer.byteLength(input.expectedOutput, 'utf8') > policy.maxExpectedBytes)
    return invalid('EXPECTED_OUTPUT_SIZE_INVALID');
  const bytes = Buffer.byteLength(actual.text, 'utf8');
  if (
    !Number.isSafeInteger(actual.rawByteLength) ||
    bytes !== actual.rawByteLength ||
    bytes > policy.maxActualBytes
  )
    return invalid('OUTPUT_SIZE_INVALID');
  const trim = input.mode === 'TRIM_WHITESPACE';
  return {
    kind:
      normalize(input.expectedOutput, trim) === normalize(actual.text, trim)
        ? 'MATCH'
        : 'MISMATCH',
  };
}
