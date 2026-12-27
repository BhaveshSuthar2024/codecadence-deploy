import { createHash } from 'node:crypto';

export const SUBMISSION_FINGERPRINT_VERSION = 1 as const;

export interface SubmissionFingerprintInput {
  problemId: string;
  languageId: number;
  sourceCode: string;
}

export function canonicalizeSubmissionFingerprintInput(
  input: SubmissionFingerprintInput,
): string {
  return JSON.stringify({
    version: SUBMISSION_FINGERPRINT_VERSION,
    problemId: input.problemId.toLowerCase(),
    languageId: input.languageId,
    sourceCode: input.sourceCode,
  });
}

export function createSubmissionFingerprint(
  input: SubmissionFingerprintInput,
): string {
  return createHash('sha256')
    .update(canonicalizeSubmissionFingerprintInput(input), 'utf8')
    .digest('hex');
}
