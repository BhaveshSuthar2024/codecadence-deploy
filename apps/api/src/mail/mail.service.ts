import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

export const BREVO_REQUEST_TIMEOUT_MS = 10000;
type MailFailureCode =
  | 'MAIL_BREVO_REJECTED'
  | 'MAIL_BREVO_TIMEOUT'
  | 'MAIL_BREVO_OUTCOME_UNKNOWN'
  | 'MAIL_SMTP_OUTCOME_UNKNOWN';
class MailDeliveryError extends Error {
  constructor(readonly code: MailFailureCode) {
    super(code);
  }
}
export function mailFailureCode(
  error: unknown,
): MailFailureCode | 'MAIL_DELIVERY_FAILED' {
  return error instanceof MailDeliveryError
    ? error.code
    : 'MAIL_DELIVERY_FAILED';
}
interface OutgoingMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class MailService {
  private readonly transporter: Transporter | null;
  private readonly transport: 'smtp' | 'brevo';
  private readonly brevoKey: string | null;
  private readonly sender: { email: string; name?: string } | null;
  private readonly from: string;
  private readonly frontendUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.from = this.configService.getOrThrow<string>('MAIL_FROM');
    this.frontendUrl = this.configService.getOrThrow<string>('FRONTEND_URL');
    const transport = this.configService.get<string>('MAIL_TRANSPORT', 'smtp');
    if (transport !== 'smtp' && transport !== 'brevo')
      throw new Error('MAIL_TRANSPORT must be smtp or brevo.');
    this.transport = transport;
    this.brevoKey = null;
    this.sender = null;
    this.transporter = null;
    if (transport === 'brevo') {
      const key = this.configService.getOrThrow<string>('BREVO_API_KEY');
      if (
        !key.trim() ||
        /[\r\n\0]/.test(key) ||
        /REPLACE|PLACEHOLDER|^<.*>$/.test(key)
      )
        throw new Error('BREVO_API_KEY must be configured privately.');
      const named = /^([^<>\r\n]+)\s*<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>$/.exec(
        this.from,
      );
      if (named)
        this.sender = {
          name: named[1].trim().replace(/^"(.*)"$/, '$1'),
          email: named[2],
        };
      else if (/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(this.from))
        this.sender = { email: this.from };
      else
        throw new Error(
          'MAIL_FROM must be one sender address with an optional display name.',
        );
      this.brevoKey = key;
      return;
    }
    const port = Number(
      this.configService.getOrThrow<string | number>('MAIL_PORT'),
    );
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('MAIL_PORT must be a valid port.');

    const host = this.configService.getOrThrow<string>('MAIL_HOST');
    const user = this.configService.getOrThrow<string>('MAIL_USER');
    const pass = this.configService.getOrThrow<string>('MAIL_PASSWORD');
    if (!host || !user || !pass)
      throw new Error(
        'MAIL_HOST, MAIL_USER and MAIL_PASSWORD are required for SMTP.',
      );
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      ...(this.configService.get('NODE_ENV') === 'production'
        ? { requireTLS: true, tls: { minVersion: 'TLSv1.2' as const } }
        : {}),
      auth: {
        user,
        pass,
      },
    });
  }

  private async sendMail(message: OutgoingMail): Promise<void> {
    if (this.transport === 'smtp') {
      try {
        await this.transporter!.sendMail(message);
      } catch {
        throw new MailDeliveryError('MAIL_SMTP_OUTCOME_UNKNOWN');
      }
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      BREVO_REQUEST_TIMEOUT_MS,
    );
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'api-key': this.brevoKey!,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: this.sender,
          to: [{ email: message.to }],
          subject: message.subject,
          textContent: message.text,
          htmlContent: message.html,
        }),
      });
      // Status 201 means provider acceptance, not confirmed inbox delivery.
      // Do not parse untrusted bodies or resend after uncertain outcomes.
      void response.body?.cancel().catch(() => undefined);
      if (response.status !== 201)
        throw new MailDeliveryError(
          response.status >= 400 && response.status < 500
            ? 'MAIL_BREVO_REJECTED'
            : 'MAIL_BREVO_OUTCOME_UNKNOWN',
        );
    } catch (error) {
      if (error instanceof MailDeliveryError) throw error;
      throw new MailDeliveryError(
        controller.signal.aborted
          ? 'MAIL_BREVO_TIMEOUT'
          : 'MAIL_BREVO_OUTCOME_UNKNOWN',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async sendVerificationEmail(email: string, rawToken: string): Promise<void> {
    const verificationUrl = new URL('/verify-email', this.frontendUrl);

    verificationUrl.searchParams.set('token', rawToken);

    await this.sendMail({
      from: this.from,
      to: email,
      subject: 'Verify your CodeCadence account',
      text: [
        'Welcome to CodeCadence!',
        '',
        'Please verify your email address using this link:',
        verificationUrl.toString(),
        '',
        'This link expires in 24 hours.',
        'If you did not create this account, you can ignore this email.',
      ].join('\n'),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: auto; color: #202020;">
          <h2>Welcome to CodeCadence</h2>
          <p>Please verify your email address to activate your account.</p>
          <p>
            <a href="${verificationUrl.toString()}"
               style="display: inline-block; padding: 12px 20px; background: #F28C28; color: white; text-decoration: none; border-radius: 6px;">
              Verify email address
            </a>
          </p>
          <p>This link expires in 24 hours.</p>
          <p>If you did not create this account, you can ignore this email.</p>
        </div>
      `,
    });
  }

  async sendPasswordResetEmail(email: string, rawToken: string): Promise<void> {
    const resetUrl = new URL(
      '/reset-password',
      this.configService.getOrThrow<string>('FRONTEND_URL'),
    );

    resetUrl.searchParams.set('token', rawToken);

    await this.sendMail({
      from: this.configService.getOrThrow<string>('MAIL_FROM'),
      to: email,
      subject: 'Reset your CodeCadence password',
      text: `
We received a request to reset your CodeCadence password.

Use this link to reset your password:
${resetUrl.toString()}

This link expires in 30 minutes.

If you did not request this, you can safely ignore this email.
    `,
      html: `
      <h2>Password reset requested</h2>
      <p>We received a request to reset your CodeCadence password.</p>
      <p>
        <a href="${resetUrl.toString()}">Reset your password</a>
      </p>
      <p>This link expires in 30 minutes.</p>
      <p>If you did not request this, you can safely ignore this email.</p>
    `,
    });
  }
}
