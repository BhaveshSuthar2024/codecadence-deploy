import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Language } from '../../problem-catalog/entities/language.entity.js';
import {
  ExecutionInfrastructureError,
  isProviderReference,
  type ExecutionResult,
  type ExecutionStatus,
} from './execution-result.js';
import {
  ExecutionValidationError,
  type ExecutionRequest,
} from './execution-request.js';
import {
  EXECUTION_PROVIDER,
  type ExecutionProvider,
  type ExecutionProviderContext,
} from './execution-provider.js';

interface Judge0SubmissionResponse {
  token?: unknown;
  stdout?: unknown;
  stderr?: unknown;
  compile_output?: unknown;
  time?: unknown;
  memory?: unknown;
  status?: {
    id?: unknown;
    description?: unknown;
  };
}

interface Judge0LanguageResponse {
  id?: unknown;
  name?: unknown;
}

const SUPPORTED_LANGUAGE_SLUGS = new Set([
  'cpp',
  'python',
  'java',
  'javascript',
]);

@Injectable()
export class Judge0ExecutionProvider implements ExecutionProvider {
  private readonly logger = new Logger(Judge0ExecutionProvider.name);
  private readonly baseUrl: string;
  private readonly authToken: string;
  private readonly requestTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly pollTimeoutMs: number;
  // Share overlapping reads only, never cache a language between executions.
  private readonly languageLookups = new Map<number, Promise<number>>();

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Language)
    private readonly languagesRepository: Repository<Language>,
  ) {
    this.baseUrl = configService.getOrThrow<string>('JUDGE0_URL');
    this.authToken = configService.get<string>('JUDGE0_AUTH_TOKEN', '');
    this.requestTimeoutMs = configService.getOrThrow<number>(
      'JUDGE0_REQUEST_TIMEOUT_MS',
    );
    this.pollIntervalMs = configService.getOrThrow<number>(
      'JUDGE0_POLL_INTERVAL_MS',
    );
    this.pollTimeoutMs = configService.getOrThrow<number>(
      'JUDGE0_POLL_TIMEOUT_MS',
    );
  }

  async verifyConfiguration(): Promise<void> {
    const [languages, providerLanguages] = await Promise.all([
      this.languagesRepository.find({
        where: { is_enabled: true },
        select: {
          id: true,
          slug: true,
          version: true,
          judge_language_id: true,
        },
      }),
      this.request<Judge0LanguageResponse[]>('/languages', { method: 'GET' }),
    ]);

    for (const slug of SUPPORTED_LANGUAGE_SLUGS) {
      const language = languages.find((entry) => entry.slug === slug);

      if (!language) {
        throw new ExecutionValidationError(
          `No enabled database language is configured for "${slug}".`,
        );
      }

      const providerLanguage = providerLanguages.find(
        (entry) => entry.id === language.judge_language_id,
      );
      const expectedPrefix = this.expectedLanguagePrefix(slug);
      const expectedVersion =
        slug === 'java' && /^\d+$/.test(language.version)
          ? language.version
          : null;

      if (
        !providerLanguage ||
        typeof providerLanguage.name !== 'string' ||
        !providerLanguage.name.startsWith(expectedPrefix) ||
        (expectedVersion !== null &&
          !providerLanguage.name.includes(expectedVersion))
      ) {
        throw new ExecutionInfrastructureError(
          'JUDGE0_LANGUAGE_MAPPING_MISMATCH',
          `The configured Judge0 mapping for "${slug}" does not match the deployed runtime.`,
          false,
        );
      }

      this.logger.log(
        `Verified Judge0 runtime for ${slug}: ${providerLanguage.name}.`,
      );
    }
  }

  async execute(
    request: ExecutionRequest,
    context: ExecutionProviderContext = {},
  ): Promise<ExecutionResult> {
    const judgeLanguageId = await this.resolveLanguage(request.languageId);
    const token =
      context.providerSubmissionReference ??
      (await this.createSubmission(request, judgeLanguageId));
    if (!context.providerSubmissionReference) {
      await context.onSubmissionCreated?.(token);
    }
    return this.waitForResult(token);
  }

  async prepareSubmission(
    request: ExecutionRequest,
  ): Promise<() => Promise<string>> {
    const judgeLanguageId = await this.resolveLanguage(request.languageId);
    const prepared = { ...request };
    let issued = false;
    return async () => {
      if (issued)
        throw new Error('This provider submission was already attempted.');
      issued = true;
      return this.createSubmission(prepared, judgeLanguageId, true);
    };
  }

  async pollSubmission(
    reference: string,
    signal: AbortSignal,
  ): Promise<ExecutionResult> {
    if (!isProviderReference(reference))
      throw new ExecutionValidationError('Invalid provider reference.');
    return this.waitForResult(reference, signal);
  }

  private resolveLanguage(languageId: number): Promise<number> {
    const pending = this.languageLookups.get(languageId);
    if (pending) return pending;
    const lookup = this.loadLanguage(languageId).finally(() => {
      this.languageLookups.delete(languageId);
    });
    this.languageLookups.set(languageId, lookup);
    return lookup;
  }

  private async loadLanguage(languageId: number): Promise<number> {
    const language = await this.languagesRepository.findOne({
      where: { id: languageId, is_enabled: true },
      select: {
        id: true,
        slug: true,
        judge_language_id: true,
      },
    });

    if (!language || !SUPPORTED_LANGUAGE_SLUGS.has(language.slug)) {
      throw new ExecutionValidationError(
        'The requested language is not enabled for code execution.',
      );
    }

    return language.judge_language_id;
  }

  private async createSubmission(
    request: ExecutionRequest,
    judgeLanguageId: number,
    protectedSubmission = false,
  ): Promise<string> {
    const path = '/submissions?base64_encoded=true&wait=false';
    const body = JSON.stringify({
      language_id: judgeLanguageId,
      source_code: Buffer.from(request.sourceCode, 'utf8').toString('base64'),
      stdin: Buffer.from(request.stdin, 'utf8').toString('base64'),
      cpu_time_limit: request.cpuTimeLimitSeconds,
      wall_time_limit: request.wallTimeLimitSeconds,
      memory_limit: request.memoryLimitKb,
      enable_network: false,
    });
    const submission = protectedSubmission
      ? await this.postProtectedSubmission(path, body)
      : await this.request<Judge0SubmissionResponse>(path, {
          method: 'POST',
          body,
        });

    const token = submission?.token;
    if (
      typeof token !== 'string' ||
      token.length === 0 ||
      (protectedSubmission && !isProviderReference(token))
    ) {
      throw new ExecutionInfrastructureError(
        'JUDGE0_INVALID_RESPONSE',
        'Judge0 returned a submission without a reference token.',
        !protectedSubmission,
      );
    }

    return token;
  }

  private async postProtectedSubmission(
    path: string,
    body: string,
  ): Promise<Judge0SubmissionResponse> {
    // Native ClientRequest has no Fetch redirect, HTTP 421 replay, or
    // dispatcher retry middleware. Use a dedicated connection and write once.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const url = new URL(this.baseUrl + path);
      if (url.protocol !== 'http:' && url.protocol !== 'https:')
        throw new Error('Unsupported protocol.');
      const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        const outgoing = request(
          url,
          {
            method: 'POST',
            agent: false,
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
              ...(this.authToken ? { 'X-Auth-Token': this.authToken } : {}),
            },
          },
          resolve,
        );
        outgoing.once('error', reject);
        outgoing.end(body);
      });
      if (
        !response.statusCode ||
        response.statusCode < 200 ||
        response.statusCode >= 300
      ) {
        response.destroy();
        throw new ExecutionInfrastructureError(
          'JUDGE0_SUBMISSION_HTTP_FAILURE',
          'Judge0 did not confirm the submission.',
          false,
        );
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of response) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += data.length;
        if (bytes > 16_384) {
          response.destroy();
          throw new Error('Submission response exceeded its size limit.');
        }
        chunks.push(data);
      }
      if (!response.complete)
        throw new Error('Incomplete submission response.');
      return JSON.parse(
        Buffer.concat(chunks).toString('utf8'),
      ) as Judge0SubmissionResponse;
    } catch (error) {
      if (error instanceof ExecutionInfrastructureError) throw error;
      throw new ExecutionInfrastructureError(
        controller.signal.aborted
          ? 'JUDGE0_SUBMISSION_TIMEOUT'
          : 'JUDGE0_SUBMISSION_UNCONFIRMED',
        'Judge0 did not confirm the submission.',
        false,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async waitForResult(
    token: string,
    signal?: AbortSignal,
  ): Promise<ExecutionResult> {
    const deadline = Date.now() + this.pollTimeoutMs;
    let consecutiveFailures = 0;
    const firstInterval = Math.min(this.pollIntervalMs, 100);
    const maxInterval = Math.max(this.pollIntervalMs, 1000);
    let pendingInterval = firstInterval;
    let previousStatus: number | undefined;

    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      let submission: Judge0SubmissionResponse;
      try {
        submission = await this.request<Judge0SubmissionResponse>(
          `/submissions/${encodeURIComponent(token)}?base64_encoded=true&fields=status,stdout,stderr,compile_output,time,memory`,
          {
            method: 'GET',
            ...(signal ? { signal, redirect: 'error' as const } : {}),
          },
          Math.max(1, Math.min(this.requestTimeoutMs, deadline - Date.now())),
        );
      } catch (error) {
        if (
          !signal ||
          signal.aborted ||
          !(error instanceof ExecutionInfrastructureError) ||
          !error.retryable ||
          ++consecutiveFailures > 2
        )
          throw error;
        await delay(
          Math.min(
            1000,
            this.pollIntervalMs * 2 ** (consecutiveFailures - 1),
            Math.max(0, deadline - Date.now()),
          ),
          undefined,
          { signal },
        );
        continue;
      }
      consecutiveFailures = 0;

      const statusId = submission?.status?.id;
      if (
        signal &&
        (typeof statusId !== 'number' ||
          !Number.isSafeInteger(statusId) ||
          statusId < 1)
      ) {
        throw new ExecutionInfrastructureError(
          'JUDGE0_INVALID_RESPONSE',
          'Judge0 returned an invalid status while polling.',
          true,
        );
      }

      if (statusId === 1 || statusId === 2) {
        // Observe short runs promptly, then reduce requests for compilation or
        // queue waits. A queue-to-processing transition restores fast polling.
        if (statusId !== previousStatus) pendingInterval = firstInterval;
        previousStatus = statusId;
        await delay(
          Math.min(pendingInterval, Math.max(0, deadline - Date.now())),
          undefined,
          { signal },
        );
        pendingInterval = Math.min(pendingInterval * 2, maxInterval);
        continue;
      }

      return this.normalizeResult(submission, token);
    }

    throw new ExecutionInfrastructureError(
      'JUDGE0_POLL_TIMEOUT',
      'Judge0 did not complete the submission before the polling deadline.',
      true,
    );
  }

  private normalizeResult(
    submission: Judge0SubmissionResponse,
    token: string,
  ): ExecutionResult {
    const statusDescription = submission.status?.description;

    if (typeof statusDescription !== 'string') {
      throw new ExecutionInfrastructureError(
        'JUDGE0_INVALID_RESPONSE',
        'Judge0 returned a submission without a terminal status.',
        true,
      );
    }

    if (statusDescription === 'Internal Error') {
      throw new ExecutionInfrastructureError(
        'JUDGE0_INTERNAL_ERROR',
        'Judge0 reported an internal execution service error.',
        true,
      );
    }

    const status = this.mapStatus(statusDescription);

    return {
      status,
      stdout: this.decodeOutput(submission.stdout),
      stderr: this.decodeOutput(submission.stderr),
      compilationOutput: this.decodeOutput(submission.compile_output),
      executionTimeMs: this.toMilliseconds(submission.time),
      memoryKb: this.toNonNegativeInteger(submission.memory),
      providerSubmissionReference: token,
      providerError: null,
    };
  }

  private mapStatus(description: string): ExecutionStatus {
    if (description === 'Accepted' || description === 'Wrong Answer') {
      return 'COMPLETED';
    }

    if (description === 'Compilation Error') {
      return 'COMPILATION_ERROR';
    }

    if (description === 'Time Limit Exceeded') {
      return 'TIME_LIMIT_EXCEEDED';
    }

    if (description === 'Memory Limit Exceeded') {
      return 'MEMORY_LIMIT_EXCEEDED';
    }

    if (description === 'Output Limit Exceeded') {
      return 'OUTPUT_LIMIT_EXCEEDED';
    }

    if (
      description.startsWith('Runtime Error') ||
      description === 'Exec Format Error'
    ) {
      return 'RUNTIME_ERROR';
    }

    this.logger.error(
      `Judge0 returned an unsupported terminal status: ${description}`,
    );
    throw new ExecutionInfrastructureError(
      'JUDGE0_UNKNOWN_STATUS',
      'Judge0 returned an unsupported terminal status.',
      true,
    );
  }

  private expectedLanguagePrefix(slug: string): string {
    switch (slug) {
      case 'cpp':
        return 'C++ (';
      case 'python':
        return 'Python (';
      case 'java':
        return 'Java (';
      case 'javascript':
        return 'JavaScript (';
      default:
        throw new ExecutionValidationError(
          `Unsupported execution language: "${slug}".`,
        );
    }
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    timeoutMs = this.requestTimeoutMs,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = new Headers(init.headers);
      headers.set('content-type', 'application/json');

      if (this.authToken) {
        headers.set('X-Auth-Token', this.authToken);
      }

      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: init.signal
          ? AbortSignal.any([init.signal, controller.signal])
          : controller.signal,
      });

      if (!response.ok) {
        const retryable =
          response.status === 408 || response.status === 429
            ? true
            : response.status >= 500;
        throw new ExecutionInfrastructureError(
          `JUDGE0_HTTP_${response.status}`,
          `Judge0 returned HTTP ${response.status}.`,
          retryable,
        );
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof ExecutionInfrastructureError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new ExecutionInfrastructureError(
          'JUDGE0_REQUEST_TIMEOUT',
          'The request to Judge0 timed out.',
          true,
        );
      }

      throw new ExecutionInfrastructureError(
        'JUDGE0_UNAVAILABLE',
        'Judge0 could not be reached or returned invalid JSON.',
        true,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private decodeOutput(value: unknown): string {
    if (typeof value !== 'string') {
      return '';
    }

    return Buffer.from(value, 'base64').toString('utf8');
  }

  private toMilliseconds(value: unknown): number | null {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return null;
    }

    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0
      ? Math.round(seconds * 1000)
      : null;
  }

  private toNonNegativeInteger(value: unknown): number | null {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return null;
    }

    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : null;
  }
}

export const executionProviderProvider = {
  provide: EXECUTION_PROVIDER,
  useExisting: Judge0ExecutionProvider,
};
