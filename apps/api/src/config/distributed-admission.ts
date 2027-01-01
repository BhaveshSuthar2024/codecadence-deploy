import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import {
  ServiceUnavailableException,
  HttpException,
  ConflictException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';

export async function controlQuery(
  database: DataSource,
  sql: string,
  parameters: unknown[],
): Promise<any[]> {
  return database.transaction(async (manager) => {
    await manager.query(
      "SELECT set_config('statement_timeout','5000',true),set_config('lock_timeout','1000',true)",
    );
    return manager.query(sql, parameters);
  });
}

export async function fencedAdmission<T>(
  database: DataSource,
  epoch: string,
  scope: string,
  action: 'RUN' | 'SUBMIT',
  operation: (flight: { id: string; token: string }) => Promise<T>,
  smoke?: {
    userId: string;
    launchId: string;
    activationId: string;
    idempotencyKey: string;
  },
  onUncertain?: () => void,
): Promise<T> {
  const id = randomUUID(),
    token = randomUUID();
  try {
    await controlQuery(
      database,
      smoke
        ? 'SELECT cc_execution_control.smoke_enter($1,$2,$3,$4,$5,$6,$7,$8,$9)'
        : 'SELECT cc_execution_control.enter($1,$2,$3,$4,$5)',
      [
        epoch,
        scope,
        id,
        token,
        action,
        ...(smoke
          ? [
              smoke.userId,
              smoke.launchId,
              smoke.activationId,
              smoke.idempotencyKey,
            ]
          : []),
      ],
    );
  } catch (error) {
    const detail =
      (error as { driverError?: { code?: string; message?: string } })
        ?.driverError ?? (error as { code?: string; message?: string });
    if (
      smoke &&
      detail?.code === 'P0001' &&
      detail.message === 'SMOKE_REQUEST_IN_PROGRESS'
    )
      throw new ConflictException({
        code: 'SMOKE_REQUEST_IN_PROGRESS',
        message: 'This request is still being admitted.',
      });
    if (
      smoke &&
      !(
        detail?.code === 'P0001' &&
        ['SMOKE_BUDGET_EXHAUSTED', 'SMOKE_ADMISSION_CLOSED'].includes(
          detail.message ?? '',
        )
      )
    )
      onUncertain?.();
    throw new ServiceUnavailableException({
      code: 'EXECUTION_ADMISSION_CLOSED',
      message: 'Execution admission is unavailable.',
    });
  }
  let uncertain = false;
  try {
    return await operation({ id, token });
  } catch (error) {
    const status =
      error instanceof HttpException ? error.getStatus() : undefined;
    // Only proven pre-admission/user rejections settle on failure. Never infer
    // rollback from network errors, worker retries or an ambiguous commit.
    uncertain = ![400, 404, 409, 429].includes(status ?? 0);
    throw error;
  } finally {
    try {
      await controlQuery(
        database,
        'SELECT cc_execution_control.finish($1,$2,$3,$4)',
        [epoch, id, token, uncertain],
      );
    } catch {
      onUncertain?.();
      throw new ServiceUnavailableException({
        code: 'EXECUTION_ADMISSION_UNCERTAIN',
        message: 'Admission outcome requires recovery.',
      });
    }
    if (uncertain) onUncertain?.();
  }
}
export function controlSignature(
  key: string,
  role: string,
  method: string,
  path: string,
  timestamp: string,
  nonce: string,
  body: string,
): string {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Control key unavailable.');
  return createHmac('sha256', Buffer.from(key, 'hex'))
    .update(
      JSON.stringify([
        'CC_EXECUTION_CONTROL_V1',
        role,
        method,
        path,
        timestamp,
        nonce,
        body,
      ]),
    )
    .digest('hex');
}
export function authenticateControl(
  key: string,
  role: string,
  method: string,
  path: string,
  headers: Record<string, unknown>,
  body: string,
  now = Date.now(),
): void {
  const timestamp = String(headers['x-cc-time'] ?? ''),
    nonce = String(headers['x-cc-nonce'] ?? ''),
    signature = String(headers['x-cc-signature'] ?? '');
  if (
    headers.origin ||
    headers.cookie ||
    !/^\d{13}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 30000 ||
    !/^[a-f0-9-]{36}$/i.test(nonce) ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    throw new Error('Control authentication rejected.');
  const expected = controlSignature(
    key,
    role,
    method,
    path,
    timestamp,
    nonce,
    body,
  );
  if (
    !timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(signature, 'hex'),
    )
  )
    throw new Error('Control authentication rejected.');
}
