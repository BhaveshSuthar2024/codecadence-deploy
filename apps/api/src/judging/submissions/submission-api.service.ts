import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  SubmissionStatus,
  SubmissionVerdict,
  SubmissionTestVerdict,
} from '../entities/submission.entity.js';
import type { SubmissionHistoryQueryDto } from './dto/submission-request.dto.js';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const selection = `s.id,s.problem_id,s.language_id,s.status,s.verdict,s.runtime_ms,s.memory_kb,
  s.passed_test_count,s.total_test_count,s.created_at,s.judged_at,
  p.problem_number,p.slug AS problem_slug,p.title AS problem_title,
  l.slug AS language_slug,l.name AS language_name,l.version AS language_version`;
const joins =
  'FROM submissions s JOIN problems p ON p.id=s.problem_id JOIN languages l ON l.id=s.language_id';
const verdicts = new Set<string>(Object.values(SubmissionVerdict));
const testVerdicts = new Set<string>(Object.values(SubmissionTestVerdict));
const date = (value: Date | string | null) =>
  value === null ? null : new Date(value).toISOString();
const metric = (value: number | null) => (value === null ? null : value);
export function publicSubmissionSummary(row: any) {
  return {
    id: row.id,
    problem: {
      id: row.problem_id,
      number: row.problem_number,
      slug: row.problem_slug,
      title: row.problem_title,
    },
    language: {
      id: row.language_id,
      slug: row.language_slug,
      name: row.language_name,
      version: row.language_version,
    },
    status: row.status as SubmissionStatus,
    verdict:
      row.status === SubmissionStatus.COMPLETED && verdicts.has(row.verdict)
        ? (row.verdict as SubmissionVerdict)
        : null,
    passedTestCount: row.passed_test_count ?? null,
    totalTestCount: row.total_test_count ?? null,
    runtimeMs: metric(row.runtime_ms ?? null),
    memoryKb: metric(row.memory_kb ?? null),
    createdAt: date(row.created_at)!,
    judgedAt: date(row.judged_at ?? null),
  };
}
export type PublicSubmissionTest =
  | {
      kind: 'SAMPLE';
      ordinal: number;
      verdict: SubmissionTestVerdict | null;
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
  | { kind: 'REVEAL_ON_FAIL'; ordinal: number; verdict: SubmissionTestVerdict };
export function publicSubmissionTests(rows: any[]): PublicSubmissionTest[] {
  return rows.slice(0, 50).flatMap<PublicSubmissionTest>((row) => {
    const verdict = testVerdicts.has(row.verdict)
      ? (row.verdict as SubmissionTestVerdict)
      : null;
    if (row.visibility === 'SAMPLE')
      return [
        {
          kind: 'SAMPLE' as const,
          ordinal: row.ordinal,
          verdict,
          input: row.input,
          expectedOutput: row.expected_output,
          actualOutput: row.actual_output ?? null,
          runtimeMs: row.runtime_ms ?? null,
          memoryKb: row.memory_kb ?? null,
          truncated: {
            input: !!row.input_truncated,
            expectedOutput: !!row.expected_truncated,
            actualOutput: !!row.actual_truncated,
          },
        },
      ];
    if (
      row.visibility === 'REVEAL_ON_FAIL' &&
      verdict &&
      verdict !== 'NOT_RUN' &&
      verdict !== 'ACCEPTED'
    )
      return [
        { kind: 'REVEAL_ON_FAIL' as const, ordinal: row.ordinal, verdict },
      ];
    return [];
  });
}
function safeJudgeMessage(code: unknown): string | null {
  if (code === 'PROCESSING_DEADLINE_EXHAUSTED')
    return 'Judging could not finish within its processing window.';
  if (code === 'INTERNAL_ERROR' || code === 'INFRASTRUCTURE_ERROR')
    return 'Judging could not complete. Please try again later.';
  // No provider/compiler messages or arbitrary historical judge_message text.
  return null;
}
function cursorError(): never {
  throw new BadRequestException({
    code: 'SUBMISSION_CURSOR_INVALID',
    message: 'The submission page cursor is invalid.',
  });
}
function decodeCursor(
  raw: string | undefined,
  userId: string,
  problemId?: string,
) {
  if (!raw) return null;
  try {
    if (raw.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(raw))
      return cursorError();
    const decoded = Buffer.from(raw, 'base64url');
    if (decoded.toString('base64url') !== raw) return cursorError();
    const x = JSON.parse(decoded.toString('utf8'));
    if (
      x.v !== 1 ||
      x.user !== userId ||
      x.problem !== (problemId ?? null) ||
      typeof x.id !== 'string' ||
      !uuid.test(x.id) ||
      typeof x.at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(x.at) ||
      !Number.isFinite(Date.parse(x.at)) ||
      new Date(x.at).toISOString().slice(0, 19) !== x.at.slice(0, 19)
    )
      return cursorError();
    return { id: x.id, at: x.at };
  } catch {
    return cursorError();
  }
}
@Injectable()
export class SubmissionApiService {
  constructor(private readonly database: DataSource) {}
  async detail(userId: string, id: string, includeSource = false) {
    const rows = await this.database.query(
      `SELECT ${selection},s.judge_message,
      ${includeSource ? 's.source_code' : 'NULL::text'} AS source_code,samples.items AS tests
      ${joins}
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(r ORDER BY r.ordinal),'[]'::json) AS items FROM (
          SELECT t.ordinal,t.visibility,t.verdict,
            CASE WHEN t.visibility='SAMPLE' THEN left(t.input_snapshot,8192) END AS input,
            CASE WHEN t.visibility='SAMPLE' THEN left(t.expected_output_snapshot,8192) END AS expected_output,
            CASE WHEN t.visibility='SAMPLE' THEN left(t.actual_output,8192) END AS actual_output,
            CASE WHEN t.visibility='SAMPLE' THEN t.runtime_ms END AS runtime_ms,
            CASE WHEN t.visibility='SAMPLE' THEN t.memory_kb END AS memory_kb,
            CASE WHEN t.visibility='SAMPLE' THEN char_length(t.input_snapshot)>8192 END AS input_truncated,
            CASE WHEN t.visibility='SAMPLE' THEN char_length(t.expected_output_snapshot)>8192 END AS expected_truncated,
            CASE WHEN t.visibility='SAMPLE' THEN char_length(t.actual_output)>8192 END AS actual_truncated
          FROM submission_test_results t WHERE t.submission_id=s.id
            AND (t.visibility='SAMPLE' OR (t.visibility='REVEAL_ON_FAIL' AND s.status='COMPLETED' AND t.verdict NOT IN ('ACCEPTED','NOT_RUN')))
          ORDER BY t.ordinal LIMIT 51
        ) r
      ) samples ON true WHERE s.id=$1 AND s.user_id=$2`,
      [id, userId],
    );
    const row = rows[0];
    if (!row)
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found.',
      });
    return {
      ...publicSubmissionSummary(row),
      judgeMessage: safeJudgeMessage(row.judge_message),
      tests: publicSubmissionTests(row.tests ?? []),
      testsTruncated: (row.tests?.length ?? 0) > 50,
      ...(includeSource ? { sourceCode: row.source_code } : {}),
    };
  }
  async history(
    userId: string,
    query: SubmissionHistoryQueryDto,
    problemId?: string,
  ) {
    const limit = query.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
      throw new BadRequestException('Invalid submission page size.');
    const cursor = decodeCursor(query.cursor, userId, problemId);
    const rows = await this.database.query(
      `SELECT ${selection},to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS page_created
      ${joins} WHERE s.user_id=$1 AND ($2::uuid IS NULL OR s.problem_id=$2)
        AND ($3::timestamptz IS NULL OR (s.created_at,s.id)<($3::timestamptz,$4::uuid))
      ORDER BY s.created_at DESC,s.id DESC LIMIT $5`,
      [
        userId,
        problemId ?? null,
        cursor?.at ?? null,
        cursor?.id ?? null,
        limit + 1,
      ],
    );
    const visible = rows.slice(0, limit),
      last = visible.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? Buffer.from(
            JSON.stringify({
              v: 1,
              user: userId,
              problem: problemId ?? null,
              at: last.page_created,
              id: last.id,
            }),
          ).toString('base64url')
        : null;
    return { items: visible.map(publicSubmissionSummary), nextCursor };
  }
}
