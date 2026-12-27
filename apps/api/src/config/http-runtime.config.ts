import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import express from 'express';

export function frontendOrigin(config: { get(key: string): unknown }): string {
  const raw = config.get('FRONTEND_URL');
  if (typeof raw !== 'string' || !raw)
    throw new Error('FRONTEND_URL is not configured.');
  const url = new URL(raw);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (config.get('NODE_ENV') === 'production' && url.protocol !== 'https:')
  )
    throw new Error(
      'FRONTEND_URL must be a valid trusted HTTP(S) frontend URL.',
    );
  return url.origin;
}
export function submissionEnvelopeBytes(sourceBytes: number): number {
  if (
    !Number.isSafeInteger(sourceBytes) ||
    sourceBytes < 1 ||
    sourceBytes > 16_777_216
  )
    throw new Error('Invalid submission source-size policy.');
  return sourceBytes * 6 + 65_536;
}
export function configureRuntimeHttp(
  app: INestApplication,
  config: ConfigService,
): void {
  // Includes auth/errors: externally rewritten API responses must never be cached.
  app.use(
    '/api/v1',
    (
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      res.setHeader('Cache-Control', 'private, no-store');
      next();
    },
  );
  const parser = express.json({
    limit: submissionEnvelopeBytes(
      config.getOrThrow<number>('SUBMISSION_MAX_SOURCE_CODE_BYTES'),
    ),
  });
  app.use(
    '/api/v1/submissions',
    (req: express.Request, res: express.Response, next: express.NextFunction) =>
      parser(req, res, next),
  );
  // Nest retains its default global 100 KiB parser for Run Code and other routes.
  app.enableCors({
    origin: [frontendOrigin(config)],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    exposedHeaders: ['Retry-After'],
  });
}
