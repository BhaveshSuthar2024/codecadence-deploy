/** Client safety bounds, not user-code output limits. Never truncate to fit. */
export const SUBMISSION_PROVIDER_RESPONSE_BYTES = 16 * 1024 * 1024;
export const SUBMISSION_STDOUT_BYTES = 4 * 1024 * 1024;
export const SUBMISSION_DIAGNOSTIC_BYTES = 1024 * 1024;
export type DecodedProviderField =
  | {
      kind: 'DECODED';
      text: string;
      rawByteLength: number;
      representation?: 'SUCCESSFUL_NULL_STDOUT';
    }
  | { kind: 'MISSING' | 'NULL' }
  | { kind: 'INVALID'; code: 'BASE64' | 'UTF8' | 'SIZE' | 'TYPE' };

/** Accept only canonical unwrapped Base64 OR Ruby encode64's canonical grammar:
 * empty string, or LF-terminated lines of 60 characters followed by one final
 * line of 4..60 characters (a multiple of four). Padding appears only at the end.
 * Nonempty Ruby output always has a final LF, including a full 60-character line.
 * No other whitespace, mixed formats, blank lines or noncanonical pad bits.
 */
export function decodeSubmissionField(
  value: unknown,
  present: boolean,
  maxBytes: number,
): DecodedProviderField {
  if (!present) return { kind: 'MISSING' };
  if (value === null) return { kind: 'NULL' };
  if (typeof value !== 'string') return { kind: 'INVALID', code: 'TYPE' };
  // C encoded characters plus at most ceil(C/60) LF bytes. Check before copying.
  const maxCharacters = 4 * Math.ceil(maxBytes / 3);
  if (value.length > maxCharacters + Math.ceil(maxCharacters / 60))
    return { kind: 'INVALID', code: 'SIZE' };
  let encoded = value;
  if (value.includes('\n')) {
    if (!value.endsWith('\n')) return { kind: 'INVALID', code: 'BASE64' };
    for (let start = 0; start < value.length;) {
      const end = value.indexOf('\n', start);
      const length = end - start;
      const final = end === value.length - 1;
      if (
        length < 4 ||
        length > 60 ||
        length % 4 !== 0 ||
        (!final && length !== 60)
      )
        return { kind: 'INVALID', code: 'BASE64' };
      start = end + 1;
    }
    // Only LF at structurally verified positions is removed; never trim whitespace.
    encoded = value.replace(/\n/g, '');
  }
  if (encoded.length > maxCharacters) return { kind: 'INVALID', code: 'SIZE' };
  // Standard padded Base64 only. Round-trip also rejects nonzero unused pad bits.
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const content = encoded.slice(0, encoded.length - padding);
  if (encoded.length % 4 || /[^A-Za-z0-9+/]/.test(content))
    return { kind: 'INVALID', code: 'BASE64' };
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > maxBytes) return { kind: 'INVALID', code: 'SIZE' };
  if (bytes.toString('base64') !== encoded)
    return { kind: 'INVALID', code: 'BASE64' };
  try {
    return {
      kind: 'DECODED',
      rawByteLength: bytes.length,
      text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      ),
    };
  } catch {
    return { kind: 'INVALID', code: 'UTF8' };
  }
}

export function validProviderReference(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Strictly decode JSON transport too; no replacement of malformed response bytes. */
export function decodeProviderJson(bytes: Uint8Array): unknown {
  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
  ) as unknown;
}
