export type SubmissionStatus = "QUEUED" | "RUNNING" | "COMPLETED";
export type SubmissionVerdict =
  | "ACCEPTED"
  | "WRONG_ANSWER"
  | "COMPILE_ERROR"
  | "RUNTIME_ERROR"
  | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED"
  | "OUTPUT_LIMIT_EXCEEDED"
  | "INTERNAL_ERROR"
  | "INFRASTRUCTURE_ERROR";
export interface SubmissionRequest {
  problemId: string;
  languageId: number;
  sourceCode: string;
}
export interface SubmissionCreated {
  submissionId: string;
  status: SubmissionStatus;
  replayed: boolean;
}
export interface SubmissionSummary {
  id: string;
  problem: { id: string; number: number; slug: string; title: string };
  language: { id: number; slug: string; name: string; version: string };
  status: SubmissionStatus;
  verdict: SubmissionVerdict | null;
  passedTestCount: number | null;
  totalTestCount: number | null;
  runtimeMs: number | null;
  memoryKb: number | null;
  createdAt: string;
  judgedAt: string | null;
}
export type SubmissionTest =
  | {
      kind: "SAMPLE";
      ordinal: number;
      verdict: SubmissionVerdict | "NOT_RUN" | null;
      input: string;
      expectedOutput: string;
      actualOutput: string | null;
      runtimeMs: number | null;
      memoryKb: number | null;
      truncated: {
        input: boolean;
        expectedOutput: boolean;
        actualOutput: boolean;
      };
    }
  | { kind: "REVEAL_ON_FAIL"; ordinal: number; verdict: SubmissionVerdict };
export interface SubmissionDetail extends SubmissionSummary {
  judgeMessage: string | null;
  tests: SubmissionTest[];
  testsTruncated: boolean;
  sourceCode?: string;
}
export interface SubmissionHistoryPage {
  items: SubmissionSummary[];
  nextCursor: string | null;
}
