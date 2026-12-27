import { apiRequest } from "@/lib/api/client";
import type {
  ExecutionResponse,
  ExecutionStartResponse,
  RunExecutionRequest,
} from "../types/workspace.types";

export function startExecution(
  request: RunExecutionRequest,
  key: string,
  signal?: AbortSignal,
): Promise<ExecutionStartResponse> {
  return apiRequest<ExecutionStartResponse>("/executions", {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: request,
    signal,
  });
}

export function getExecution(
  executionId: string,
  signal?: AbortSignal,
): Promise<ExecutionResponse> {
  return apiRequest<ExecutionResponse>(
    `/executions/${encodeURIComponent(executionId)}`,
    { signal },
  );
}
