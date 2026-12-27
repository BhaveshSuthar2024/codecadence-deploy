/** Immutable admission/judging contract. Changes require a NEW policy identifier. */
export const FINAL_STDOUT_512K_V1 = 'FINAL_STDOUT_512K_V1' as const;
export const JUDGE0_MLE1_FINAL_FILE_V1 = 'JUDGE0_MLE1_FINAL_FILE_V1' as const;
export const OUTPUT_POLICIES = Object.freeze({
  [FINAL_STDOUT_512K_V1]: Object.freeze({
    id: FINAL_STDOUT_512K_V1,
    basis: 'FINAL_FILE' as const,
    maxActualBytes: 524288,
    maxExpectedBytes: 524288,
    normalization: 'CRLF_CR_TO_LF_ASCII_BOUNDARY_TRIM_V1' as const,
    providerProfile: JUDGE0_MLE1_FINAL_FILE_V1,
  }),
});

/** Application-side selection, NOT runtime deployment attestation or activation.
 * Operational activation must independently verify these identities/capabilities.
 * The program may handle rejected writes, seek, overwrite or buffer its output.
 * Final retained-file evidence never attests every attempted stdout write.
 */
export const JUDGE0_CAPTURE_PROFILE = Object.freeze({
  id: JUDGE0_MLE1_FINAL_FILE_V1,
  version: '1.13.1',
  index:
    'sha256:46396258c188275f831a47caf0961e2a7abbbdd480be07b5030ebabf7e4731cb',
  manifest:
    'sha256:696ca9d5b4fad3f0d8e01c1c2f7b72c84c99d208acb5ad62c34862ee835ceeec',
  configuration:
    'sha256:8afba3bab244cce57e8b67a6272267db4b148475a26f5a6058239374d8f9ea10',
  isolateSource:
    'be258b30dbb246e405fcbcb871539271ae2fd75d895f7ecbf441ef7e0f0c9901',
  statusSource:
    'b581f3ad563799f677ac5e2759add0fc9cbae96b4a4397aafdd95fb9e775f35f',
  base64Source:
    'cecc74e5cb4d9ca8fa5662f6a9345e7ba0dbccaeb4794acdb63d7ec67e68da8a',
  serializerSource:
    '6c03eba8f58a06a9c19edb46aa5db48f12446dca816f76ce5d307c272d7cabdc',
  fileBytes: 1048576,
  base64: 'CANONICAL_RUBY_60_LF',
  successfulNullStdout: 'EMPTY_FINAL_FILE',
  // Capabilities, not mutable admission configuration. Source/input bounds are
  // the existing maximum supported admission ceilings, never new admission grants.
  maxSourceBytes: 16777216,
  maxInputBytes: 67108864,
  minCpuMs: 100,
  maxCpuMs: 5000,
  cpuExtraMs: 1000,
  minWallMs: 1000,
  maxWallMs: 10000,
  minMemoryMb: 64,
  maxMemoryMb: 256,
});

export function resolveOutputPolicy(id: unknown) {
  return id === FINAL_STDOUT_512K_V1 ? OUTPUT_POLICIES[id] : null;
}

export function isSubmissionPolicyEligible(
  schema: unknown,
  policy: unknown,
): boolean {
  return schema === 1 && resolveOutputPolicy(policy) !== null;
}

export function validOutputText(value: unknown): value is string {
  if (typeof value !== 'string' || value.includes('\0')) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

export function validateExpectedOutput(
  policyId: unknown,
  text: unknown,
): boolean {
  const policy = resolveOutputPolicy(policyId);
  return (
    !!policy &&
    validOutputText(text) &&
    Buffer.byteLength(text, 'utf8') <= policy.maxExpectedBytes
  );
}

export type SubmissionCaptureEvidence =
  | {
      readonly kind: 'VALIDATED_FINAL_FILE';
      readonly providerProfileId: string;
      readonly text: string;
      readonly rawByteLength: number;
      readonly representation: 'ENCODED' | 'SUCCESSFUL_NULL_STDOUT';
      readonly streamCompleteness: 'UNKNOWN';
    }
  | {
      readonly kind: 'KNOWN_CAPTURE_LOSS';
      readonly reason: 'TRUNCATED' | 'INCOMPLETE';
    }
  | { readonly kind: 'UNVERIFIED_CAPTURE' | 'INVALID'; readonly code: string };

export interface SubmissionComparisonEvidence {
  readonly kind: 'FINAL_FILE';
  readonly policyId: typeof FINAL_STDOUT_512K_V1;
  readonly providerProfileId: typeof JUDGE0_MLE1_FINAL_FILE_V1;
  readonly text: string;
  readonly rawByteLength: number;
  readonly streamCompleteness: 'UNKNOWN';
}
export type SubmissionOutputPolicyDecision =
  | { kind: 'COMPARABLE'; output: SubmissionComparisonEvidence }
  | { kind: 'APPLICATION_OUTPUT_LIMIT_EXCEEDED'; rawByteLength: number }
  | { kind: 'INELIGIBLE'; code: string };

export function evaluateSubmissionOutput(
  policyId: unknown,
  outcome: unknown,
  capture: SubmissionCaptureEvidence,
): SubmissionOutputPolicyDecision {
  const invalid = (code: string): SubmissionOutputPolicyDecision => ({
    kind: 'INELIGIBLE',
    code,
  });
  const policy = resolveOutputPolicy(policyId);
  if (!policy) return invalid('OUTPUT_POLICY_UNSUPPORTED');
  if (outcome !== 'SUCCESS') return invalid('EXECUTION_NOT_SUCCESSFUL');
  if (!capture || capture.kind !== 'VALIDATED_FINAL_FILE')
    return invalid('CAPTURE_NOT_VALIDATED');
  if (
    Object.keys(capture).some(
      (key) =>
        ![
          'kind',
          'providerProfileId',
          'text',
          'rawByteLength',
          'representation',
          'streamCompleteness',
        ].includes(key),
    )
  )
    return invalid('CAPTURE_CONTRADICTORY');
  if (capture.providerProfileId !== policy.providerProfile)
    return invalid('CAPTURE_PROFILE_UNSUPPORTED');
  if (
    capture.streamCompleteness !== 'UNKNOWN' ||
    !['ENCODED', 'SUCCESSFUL_NULL_STDOUT'].includes(capture.representation)
  )
    return invalid('CAPTURE_CONTRADICTORY');
  if (!validOutputText(capture.text)) return invalid('OUTPUT_TEXT_INVALID');
  const bytes = Buffer.byteLength(capture.text, 'utf8');
  if (
    !Number.isSafeInteger(capture.rawByteLength) ||
    bytes !== capture.rawByteLength ||
    (capture.representation === 'SUCCESSFUL_NULL_STDOUT' && bytes !== 0)
  )
    return invalid('OUTPUT_BYTES_INCONSISTENT');
  if (bytes > policy.maxActualBytes)
    return { kind: 'APPLICATION_OUTPUT_LIMIT_EXCEEDED', rawByteLength: bytes };
  return {
    kind: 'COMPARABLE',
    output: {
      kind: 'FINAL_FILE',
      policyId: policy.id,
      providerProfileId: policy.providerProfile,
      text: capture.text,
      rawByteLength: bytes,
      streamCompleteness: 'UNKNOWN',
    },
  };
}

/** Applies only at admission; existing wall snapshots are never recomputed. */
export function deriveSubmissionWallTime(
  cpuTimeMs: number,
  minWallTimeMs: number,
): number {
  if (
    !Number.isSafeInteger(cpuTimeMs) ||
    cpuTimeMs <= 0 ||
    !Number.isSafeInteger(minWallTimeMs) ||
    minWallTimeMs <= 0
  )
    return NaN;
  const value = Math.max(minWallTimeMs, 2 * cpuTimeMs, cpuTimeMs + 1000);
  return Number.isSafeInteger(value) ? value : NaN;
}
