import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly frontendUrl: string;

  constructor(private readonly configService: ConfigService) {
    const port = Number(
      this.configService.getOrThrow<string | number>('MAIL_PORT'),
    );
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('MAIL_PORT must be a valid port.');

    this.from = this.configService.getOrThrow<string>('MAIL_FROM');
    this.frontendUrl = this.configService.getOrThrow<string>('FRONTEND_URL');

    this.transporter = nodemailer.createTransport({
      host: this.configService.getOrThrow<string>('MAIL_HOST'),
      port,
      secure: port === 465,
      ...(this.configService.get('NODE_ENV') === 'production'
        ? { requireTLS: true, tls: { minVersion: 'TLSv1.2' as const } }
        : {}),
      auth: {
        user: this.configService.getOrThrow<string>('MAIL_USER'),
        pass: this.configService.getOrThrow<string>('MAIL_PASSWORD'),
      },
    });
  }

  async sendVerificationEmail(email: string, rawToken: string): Promise<void> {
    const verificationUrl = new URL('/verify-email', this.frontendUrl);

    verificationUrl.searchParams.set('token', rawToken);

    await this.transporter.sendMail({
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

    await this.transporter.sendMail({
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
