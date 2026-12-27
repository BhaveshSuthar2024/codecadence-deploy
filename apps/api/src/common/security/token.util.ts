import { createHash, randomBytes } from 'node:crypto';

/**
 * Generates a cryptographically secure random token.
 * Returns the raw token and its SHA-256 hash.
 */
export function generateSecureToken(): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = randomBytes(32).toString('base64url');

  const tokenHash = hashToken(rawToken);

  return {
    rawToken,
    tokenHash,
  };
}

/**
 * Creates a SHA-256 hash of a token.
 * Store this hash instead of the original token.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
