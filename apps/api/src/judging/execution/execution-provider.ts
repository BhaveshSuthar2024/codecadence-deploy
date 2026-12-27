import type { ExecutionRequest } from './execution-request.js';
import type { ExecutionResult } from './execution-result.js';

export interface ExecutionProviderContext {
  providerSubmissionReference?: string;
  onSubmissionCreated?: (reference: string) => Promise<void>;
}

export interface ExecutionProvider {
  verifyConfiguration(): Promise<void>;
  execute(
    request: ExecutionRequest,
    context?: ExecutionProviderContext,
  ): Promise<ExecutionResult>;
  prepareSubmission(request: ExecutionRequest): Promise<() => Promise<string>>;
  pollSubmission(
    reference: string,
    signal: AbortSignal,
  ): Promise<ExecutionResult>;
}

export const EXECUTION_PROVIDER = Symbol('EXECUTION_PROVIDER');
