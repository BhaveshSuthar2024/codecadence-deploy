import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

export interface VerifiedGoogleIdentity {
  googleId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

type GoogleVerificationFailure =
  | 'audience-mismatch'
  | 'expired'
  | 'signature-failure'
  | 'invalid-payload'
  | 'certificate-retrieval'
  | 'network'
  | 'verification-failure';

class InvalidGooglePayloadError extends Error {
  constructor() {
    super('Google ID token payload did not satisfy the required identity fields.');
  }
}

@Injectable()
export class GoogleIdentityService {
  private readonly logger = new Logger(GoogleIdentityService.name);
  private readonly client: OAuth2Client;
  private readonly clientId: string;

  constructor(private readonly configService: ConfigService) {
    this.clientId = this.configService.getOrThrow<string>('GOOGLE_CLIENT_ID');

    this.client = new OAuth2Client(this.clientId);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.clientId,
      });

      const payload = ticket.getPayload();

      if (
        !payload ||
        !payload.sub ||
        !payload.email ||
        payload.email_verified !== true
      ) {
        throw new InvalidGooglePayloadError();
      }

      return {
        googleId: payload.sub,
        email: payload.email.trim().toLowerCase(),
        displayName: payload.name?.trim() || payload.email,
        avatarUrl: payload.picture ?? null,
      };
    } catch (error: unknown) {
      const failure = this.classifyFailure(error);
      this.logger.warn(`Google ID token verification failed: ${failure}.`);

      throw new UnauthorizedException(
        'Invalid or expired Google authentication token.',
      );
    }
  }

  private classifyFailure(error: unknown): GoogleVerificationFailure {
    if (error instanceof InvalidGooglePayloadError) {
      return 'invalid-payload';
    }

    const message = error instanceof Error ? error.message : '';
    const safeCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;

    if (/Wrong recipient|audience/i.test(message)) {
      return 'audience-mismatch';
    }

    if (/Invalid token signature/i.test(message)) {
      return 'signature-failure';
    }

    if (/Failed to retrieve verification certificates/i.test(message)) {
      return 'certificate-retrieval';
    }

    if (
      /Wrong number of segments|parse token|No issue time|No expiration time|invalid format|Invalid issuer/i.test(
        message,
      )
    ) {
      return 'invalid-payload';
    }

    if (
      /Token used too late|Token used too early|Expiration time too far in future|token expired|expiration.*past/i.test(
        message,
      )
    ) {
      return 'expired';
    }

    if (
      typeof safeCode === 'string' &&
      /^(ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE)$/.test(
        safeCode,
      )
    ) {
      return 'network';
    }

    return 'verification-failure';
  }
}
