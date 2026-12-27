import type { Difficulty } from "@/features/problems/types/problem.types";

export type MobileTab = "description" | "code" | "testcases";
export type WorkspaceAction = "run" | "submit";

export interface ExecutionNotice {
  action: WorkspaceAction;
  message: string;
}

export type ExecutionStatus =
  | "COMPLETED"
  | "COMPILATION_ERROR"
  | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED"
  | "RUNTIME_ERROR"
  | "OUTPUT_LIMIT_EXCEEDED"
  | "INFRASTRUCTURE_ERROR";

export interface RunExecutionRequest {
  languageId: number;
  sourceCode: string;
  stdin?: string;
}

export interface ExecutionStartResponse {
  executionId: string;
  state: "QUEUED";
}

export interface ExecutionResult {
  status: ExecutionStatus;
  stdout: string;
  stderr: string;
  compilationOutput: string;
  executionTimeMs: number | null;
  memoryKb: number | null;
}

export interface ExecutionError {
  message: string;
}

export interface ExecutionResponse {
  executionId: string;
  state: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  result?: ExecutionResult;
  error?: ExecutionError;
}

export interface ProblemExample {
  input: string;
  output: string;
  explanation?: string;
}

/** Data shown by the problem workspace. */
export interface WorkspaceProblem {
  databaseId?: string;
  id: number; // problem number, e.g. 12 for "#12"
  slug: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  acceptanceRate: number | null;
  statement: string[]; // Paragraphs split from the stored problem description.
  inputFormat: string | null;
  outputFormat: string | null;
  examples: ProblemExample[];
  constraints: string[];
}

export interface ProblemWorkspaceData {
  problem: WorkspaceProblem;
  previousSlug: string | null;
  nextSlug: string | null;
}
