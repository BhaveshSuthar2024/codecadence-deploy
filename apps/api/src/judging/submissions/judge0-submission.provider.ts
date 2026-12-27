import type {
  SenderIdentity,
  NonTransmissionEvidence,
} from './submission-judging.contract.js';
import { request as httpRequest, globalAgent as httpAgent } from 'node:http';
import { request as httpsRequest, globalAgent as httpsAgent } from 'node:https';
import type { ConfigService } from '@nestjs/config';
import {
  JUDGE0_CAPTURE_PROFILE,
  resolveOutputPolicy,
  JUDGE0_MLE1_FINAL_FILE_V1,
} from './submission-output-policy.js';
import type {
  SubmissionExecutionProvider,
  SubmissionExecutionSnapshot,
  SubmissionPreparation,
} from './submission-execution-provider.js';
import {
  decodeProviderJson,
  record,
  validProviderReference,
  SUBMISSION_PROVIDER_RESPONSE_BYTES,
} from './submission-provider-decoder.js';
import {
  inspectSubmissionProviderResult,
  type SubmissionPollResult,
} from './submission-provider-result.js';

const nonTransmissionReceipts = new WeakMap<
  object,
  Readonly<{ sender: Readonly<SenderIdentity>; code: string }>
>();
export function inspectNonTransmission(evidence: unknown) {
  return evidence !== null && typeof evidence === 'object'
    ? (nonTransmissionReceipts.get(evidence) ?? null)
    : null;
}
type HttpObservation =
  | { kind: 'RESPONSE'; status: number; body: unknown }
  | { kind: 'NOT_SENT'; code: string }
  | { kind: 'UNCERTAIN'; code: string };

export class SubmissionProviderConfigurationError extends Error {
  readonly code = 'SUBMISSION_PROVIDER_CONFIGURATION_INVALID';
  constructor() {
    super('Invalid submission provider configuration.');
    this.name = 'SubmissionProviderConfigurationError';
  }
}

/** Submission-only native transport. No redirects, automatic POST retries or provider calls at startup. */
export class Judge0SubmissionProvider implements SubmissionExecutionProvider {
  private readonly base: URL;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly limits = JUDGE0_CAPTURE_PROFILE;
  private readonly captureProfile: string;
  constructor(
    config: ConfigService,
    providerProfileId: unknown = JUDGE0_MLE1_FINAL_FILE_V1,
  ) {
    try {
      this.base = new URL(config.getOrThrow<string>('JUDGE0_URL'));
      if (
        !['http:', 'https:'].includes(this.base.protocol) ||
        this.base.username ||
        this.base.password ||
        this.base.search ||
        this.base.hash
      )
        throw new Error('Invalid submission provider URL.');
      this.token = config.get<string>('JUDGE0_AUTH_TOKEN', '');
      if (/[\r\n]/.test(this.token))
        throw new Error('Invalid submission provider authentication.');
      this.timeoutMs = config.getOrThrow<number>('JUDGE0_REQUEST_TIMEOUT_MS');
      if (
        !Number.isSafeInteger(this.timeoutMs) ||
        this.timeoutMs < 1 ||
        this.timeoutMs > 120000
      )
        throw new Error('Invalid submission provider timeout.');
      if (providerProfileId !== JUDGE0_MLE1_FINAL_FILE_V1)
        throw new Error('Unsupported capture profile.');
      this.captureProfile = providerProfileId;
    } catch {
      throw new SubmissionProviderConfigurationError();
    }
  }
  prepare(snapshot: SubmissionExecutionSnapshot): SubmissionPreparation {
    const local = (code: string): SubmissionPreparation => ({
      kind: 'LOCAL_FAILURE',
      code,
    });
    if (!record(snapshot) || snapshot.judge_mode_snapshot !== 'STDIO')
      return local('SNAPSHOT_JUDGE_MODE');
    const s = snapshot;
    if (!resolveOutputPolicy(s.output_policy_snapshot))
      return local('SNAPSHOT_OUTPUT_POLICY');
    const validText = (v: unknown, max: number) =>
      typeof v === 'string' &&
      Buffer.byteLength(v, 'utf8') <= max &&
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        Buffer.from(v, 'utf8'),
      ) === v;
    if (
      s.source_code === '' ||
      !validText(s.source_code, this.limits.maxSourceBytes) ||
      !validText(s.input_snapshot, this.limits.maxInputBytes)
    )
      return local('SNAPSHOT_TEXT');
    const integer = (v: number, min: number, max: number) =>
      Number.isSafeInteger(v) && v >= min && v <= max;
    if (
      ![54, 62, 63, 71].includes(s.provider_language_id_snapshot) ||
      !integer(
        s.cpu_time_limit_ms_snapshot,
        this.limits.minCpuMs,
        this.limits.maxCpuMs,
      ) ||
      !integer(
        s.wall_time_limit_ms_snapshot,
        this.limits.minWallMs,
        this.limits.maxWallMs,
      ) ||
      s.wall_time_limit_ms_snapshot < s.cpu_time_limit_ms_snapshot ||
      !integer(
        s.memory_limit_mb_snapshot,
        this.limits.minMemoryMb,
        this.limits.maxMemoryMb,
      )
    )
      return local('SNAPSHOT_LIMITS');
    let body: string;
    try {
      body = JSON.stringify({
        language_id: s.provider_language_id_snapshot,
        source_code: Buffer.from(s.source_code, 'utf8').toString('base64'),
        stdin: Buffer.from(s.input_snapshot, 'utf8').toString('base64'),
        cpu_time_limit: s.cpu_time_limit_ms_snapshot / 1000,
        wall_time_limit: s.wall_time_limit_ms_snapshot / 1000,
        memory_limit: s.memory_limit_mb_snapshot * 1024,
        enable_network: false,
      });
    } catch {
      return local('PREPARATION_FAILED');
    }
    let used = false;
    return {
      kind: 'PREPARED',
      transmit: async (authority, attemptId, deadlineAt, sender) => {
        const notTransmitted = (code: string) => {
          let evidence: NonTransmissionEvidence | undefined;
          if (
            sender &&
            sender.attemptId === attemptId &&
            sender.submissionId === authority.claim?.submissionId &&
            sender.senderToken === authority.claim.token &&
            sender.senderVersion === authority.claim.version
          ) {
            evidence = Object.freeze({
              kind: 'CONFIRMED_NOT_TRANSMITTED' as const,
            });
            nonTransmissionReceipts.set(
              evidence,
              Object.freeze({ sender: Object.freeze({ ...sender }), code }),
            );
          }
          return {
            kind: 'NOT_TRANSMITTED' as const,
            code,
            ...(evidence ? { evidence } : {}),
          };
        };
        if (used)
          return {
            kind: 'LOCAL_FAILURE',
            code: 'PREPARED_REQUEST_ALREADY_USED',
          };
        used = true;
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            attemptId,
          ) ||
          !Number.isSafeInteger(deadlineAt)
        )
          return notTransmitted('INVALID_OPERATION');
        if (authority.signal.aborted || deadlineAt <= Date.now())
          return notTransmitted('CANCELLED_OR_DEADLINE');
        try {
          // This must be the bound processing-context operation: it commits fenced durable intent.
          if (
            (await authority.authorizeProviderIntent(attemptId)).kind !==
            'CONFIRMED'
          )
            return {
              kind: 'AUTHORIZATION_UNCONFIRMED',
              code: 'DURABLE_INTENT_UNCONFIRMED',
            };
          if (
            authority.signal.aborted ||
            !(await authority.confirmAuthority()) ||
            authority.signal.aborted
          )
            return notTransmitted('AUTHORITY_LOST_BEFORE_SEND');
        } catch {
          return {
            kind: 'AUTHORIZATION_UNCONFIRMED',
            code: 'DURABLE_INTENT_UNCONFIRMED',
          };
        }
        const response = await this.http(
          'POST',
          '/submissions?base64_encoded=true&wait=false',
          authority.signal,
          deadlineAt,
          body,
          16384,
        );
        if (response.kind === 'NOT_SENT') return notTransmitted(response.code);
        if (response.kind === 'UNCERTAIN')
          return { kind: 'AMBIGUOUS_ACCEPTANCE', code: response.code };
        if (response.status < 200 || response.status >= 300)
          return {
            kind: 'AMBIGUOUS_ACCEPTANCE',
            code: 'SUBMISSION_HTTP_STATUS',
          };
        if (
          !record(response.body) ||
          !validProviderReference(response.body.token)
        )
          return {
            kind: 'AMBIGUOUS_ACCEPTANCE',
            code: 'SUBMISSION_REFERENCE_INVALID',
          };
        let authorityUncertain: boolean = authority.signal.aborted as boolean;
        try {
          authorityUncertain =
            authorityUncertain ||
            !(await authority.confirmAuthority()) ||
            authority.signal.aborted;
        } catch {
          authorityUncertain = true;
        }
        // Do not discard a real reference because ownership changed while HTTP was in flight.
        return {
          kind: 'REFERENCE_ACQUIRED',
          reference: response.body.token,
          authorityUncertain,
        };
      },
    };
  }
  async observe(
    reference: string,
    signal: AbortSignal,
    deadlineAt: number,
  ): Promise<SubmissionPollResult> {
    if (!validProviderReference(reference))
      return { kind: 'PERMANENT_FAILURE', code: 'REFERENCE_INVALID' };
    if (!Number.isSafeInteger(deadlineAt))
      return { kind: 'PERMANENT_FAILURE', code: 'DEADLINE_INVALID' };
    if (signal.aborted) return { kind: 'CANCELLED', code: 'POLL_CANCELLED' };
    const response = await this.http(
      'GET',
      `/submissions/${encodeURIComponent(reference)}?base64_encoded=true`,
      signal,
      deadlineAt,
      undefined,
      SUBMISSION_PROVIDER_RESPONSE_BYTES,
    );
    if (signal.aborted) return { kind: 'CANCELLED', code: 'POLL_CANCELLED' };
    if (response.kind !== 'RESPONSE')
      return signal.aborted
        ? { kind: 'CANCELLED', code: 'POLL_CANCELLED' }
        : ['RESPONSE_INVALID', 'RESPONSE_SIZE', 'RESPONSE_INCOMPLETE'].includes(
              response.code,
            )
          ? { kind: 'INVALID_RESPONSE', code: response.code }
          : { kind: 'POLL_RETRYABLE', code: response.code };
    if (response.status < 200 || response.status >= 300) {
      if ([408, 429].includes(response.status) || response.status >= 500)
        return { kind: 'POLL_RETRYABLE', code: 'POLL_HTTP_TEMPORARY' };
      return {
        kind: 'PERMANENT_FAILURE',
        code:
          response.status === 404
            ? 'REFERENCE_UNAVAILABLE'
            : 'POLL_HTTP_REJECTED',
      };
    }
    if (
      record(response.body) &&
      Object.hasOwn(response.body, 'token') &&
      response.body.token !== reference
    )
      return { kind: 'INVALID_RESPONSE', code: 'REFERENCE_MISMATCH' };
    return inspectSubmissionProviderResult(response.body, this.captureProfile);
  }
  private async http(
    method: 'GET' | 'POST',
    path: string,
    signal: AbortSignal,
    deadlineAt: number,
    body: string | undefined,
    maxBytes: number,
  ): Promise<HttpObservation> {
    if (signal.aborted || deadlineAt <= Date.now())
      return { kind: 'NOT_SENT', code: 'CANCELLED_OR_DEADLINE' };
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(this.timeoutMs, deadlineAt - Date.now()),
    );
    const combined = AbortSignal.any([signal, controller.signal]);
    let mayHaveSent = false;
    try {
      const url = new URL(this.base.toString().replace(/\/$/, '') + path);
      const bytes = await new Promise<{ status: number; bytes: Buffer }>(
        (resolve, reject) => {
          const request =
            url.protocol === 'https:' ? httpsRequest : httpRequest;
          const outgoing = request(
            url,
            {
              method,
              // Reuse Node's existing pool for read-only observations only.
              // POST retains its dedicated connection and write-once boundary.
              agent:
                method === 'POST'
                  ? false
                  : url.protocol === 'https:'
                    ? httpsAgent
                    : httpAgent,
              signal: combined,
              headers: {
                Accept: 'application/json',
                ...(this.token ? { 'X-Auth-Token': this.token } : {}),
                ...(body === undefined
                  ? {}
                  : {
                      'Content-Type': 'application/json',
                      'Content-Length': Buffer.byteLength(body),
                    }),
              },
            },
            (response) => {
              void (async () => {
                const chunks: Buffer[] = [];
                let count = 0;
                try {
                  for await (const chunk of response) {
                    const data = Buffer.isBuffer(chunk)
                      ? chunk
                      : Buffer.from(chunk);
                    count += data.length;
                    if (count > maxBytes) {
                      response.destroy();
                      throw new Error('RESPONSE_SIZE');
                    }
                    chunks.push(data);
                  }
                  if (!response.complete)
                    throw new Error('RESPONSE_INCOMPLETE');
                  resolve({
                    status: response.statusCode ?? 0,
                    bytes: Buffer.concat(chunks),
                  });
                } catch (error) {
                  reject(error);
                }
              })();
            },
          );
          outgoing.once('error', reject);
          if (combined.aborted) {
            outgoing.destroy();
            reject(new Error('CANCELLED_BEFORE_END'));
            return;
          }
          // Conservative boundary: even an immediate end() failure is potentially transmitted.
          mayHaveSent = true;
          outgoing.end(body);
        },
      );
      if (bytes.status < 200 || bytes.status >= 300)
        return { kind: 'RESPONSE', status: bytes.status, body: undefined };
      try {
        return {
          kind: 'RESPONSE',
          status: bytes.status,
          body: decodeProviderJson(bytes.bytes),
        };
      } catch {
        return { kind: 'UNCERTAIN', code: 'RESPONSE_INVALID' };
      }
    } catch (error) {
      const code = controller.signal.aborted
        ? 'HTTP_TIMEOUT'
        : signal.aborted
          ? 'HTTP_CANCELLED'
          : error instanceof Error &&
              ['RESPONSE_SIZE', 'RESPONSE_INCOMPLETE'].includes(error.message)
            ? error.message
            : 'HTTP_OR_RESPONSE_INVALID';
      return { kind: mayHaveSent ? 'UNCERTAIN' : 'NOT_SENT', code };
    } finally {
      clearTimeout(timer);
    }
  }
}
