import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type {
  ProfileActivityQueryDto,
  ProfileSubmissionQueryDto,
  UpdateProfileDto,
} from './dto/profile-request.dto.js';
import type {
  DifficultyCounts,
  EligibleProfileVerdict,
  ProfileActivityDto,
  ProfileDifficulty,
  ProfileIdentityDto,
  ProfileSubmissionsDto,
  ProfileSummaryDto,
  OwnerProfileSubmissionsDto,
} from './dto/profile-response.dto.js';
import {
  activityRange,
  activityStreaks,
  calendarDate,
  PROFILE_ELIGIBLE_CTE,
  validIanaTimezone,
} from './profile-statistics.js';

interface ProfileRow {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  github_url: string | null;
  linkedin_url: string | null;
  website_url: string | null;
  timezone: string;
  joined_at: Date;
}
interface DailyRow {
  date: string;
  eligible: number;
  accepted: number;
}
const identitySelection = `pr.user_id,pr.username,pr.display_name,pr.avatar_url,pr.bio,
  pr.location,pr.github_url,pr.linkedin_url,pr.website_url,pr.timezone,u.created_at AS joined_at`;
const available = `u.status='ACTIVE' AND u.deleted_at IS NULL
  AND u.email_verified_at IS NOT NULL AND pr.onboarding_completed_at IS NOT NULL
  AND pr.username::text ~ '^[a-zA-Z0-9_]{3,30}$'`;
const emptyDifficulties = (): DifficultyCounts => ({
  BEGINNER: 0,
  EASY: 0,
  MEDIUM: 0,
  HARD: 0,
});
function identity(row: ProfileRow): ProfileIdentityDto {
  return {
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    location: row.location,
    githubUrl: row.github_url,
    linkedinUrl: row.linkedin_url,
    websiteUrl: row.website_url,
    joinedAt: row.joined_at.toISOString(),
  };
}
function missing(): never {
  throw new NotFoundException('Profile not found.');
}
function invalidCursor(): never {
  throw new BadRequestException('Invalid profile submission cursor.');
}
function decodeCursor(
  raw: string | undefined,
  username: string,
): { at: string; id: string } | null {
  if (raw === undefined) return null;
  try {
    if (raw.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(raw))
      return invalidCursor();
    const bytes = Buffer.from(raw, 'base64url');
    if (bytes.toString('base64url') !== raw) return invalidCursor();
    const x = JSON.parse(bytes.toString('utf8'));
    if (
      !x ||
      x.v !== 1 ||
      x.profile !== username.toLowerCase() ||
      typeof x.id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x.id) ||
      typeof x.at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(x.at) ||
      x.at < '0001-01-01T00:00:00.000000Z' ||
      !Number.isFinite(Date.parse(x.at)) ||
      new Date(x.at).toISOString().slice(0, 19) !== x.at.slice(0, 19)
    )
      return invalidCursor();
    return { at: x.at, id: x.id };
  } catch {
    return invalidCursor();
  }
}

@Injectable()
export class ProfileApiService {
  constructor(private readonly database: DataSource) {}

  private async find(
    manager: EntityManager,
    value: string,
    owner = false,
  ): Promise<ProfileRow> {
    if (!owner && !/^[a-zA-Z0-9_]{3,30}$/.test(value)) return missing();
    const rows: ProfileRow[] = await manager.query(
      `SELECT ${identitySelection}
      FROM profiles pr JOIN users u ON u.id=pr.user_id
      WHERE ${owner ? 'pr.user_id=$1::uuid' : 'pr.username=$1'} AND ${available}`,
      [value],
    );
    return rows[0] ?? missing();
  }

  // All summary aggregates and their as-of clock share one PostgreSQL snapshot.
  private async read<T>(
    work: (manager: EntityManager, asOf: Date) => Promise<T>,
  ): Promise<T> {
    return this.database.transaction('REPEATABLE READ', async (manager) => {
      await manager.query('SET TRANSACTION READ ONLY');
      const [clock]: { at: Date }[] = await manager.query(
        'SELECT transaction_timestamp() AS at',
      );
      return work(manager, clock.at);
    });
  }

  private async timezone(
    manager: EntityManager,
    stored: string,
  ): Promise<string> {
    if (validIanaTimezone(stored)) {
      const [row]: { valid: boolean }[] = await manager.query(
        'SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=$1) AS valid',
        [stored],
      );
      if (row.valid) return stored;
    }
    return 'Asia/Kolkata';
  }

  private async today(
    manager: EntityManager,
    asOf: Date,
    timezone: string,
  ): Promise<string> {
    const [row]: { today: string }[] = await manager.query(
      `SELECT to_char($1::timestamptz AT TIME ZONE $2,'YYYY-MM-DD') AS today`,
      [asOf, timezone],
    );
    return row.today;
  }

  async owner(userId: string): Promise<ProfileIdentityDto> {
    return this.read(async (manager) =>
      identity(await this.find(manager, userId, true)),
    );
  }

  async update(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<ProfileIdentityDto> {
    return this.database.transaction(async (manager) => {
      // Serialize edits with existing onboarding/profile operations. Session identity is authoritative.
      await manager.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [
        userId,
      ]);
      const row = await this.find(manager, userId, true);
      const mappings = {
        displayName: 'display_name',
        bio: 'bio',
        location: 'location',
        githubUrl: 'github_url',
        linkedinUrl: 'linkedin_url',
        websiteUrl: 'website_url',
      } as const;
      const assignments: string[] = [];
      const values: (string | null)[] = [userId];
      for (const key of Object.keys(mappings) as (keyof typeof mappings)[]) {
        if (dto[key] !== undefined) {
          values.push(dto[key]!);
          assignments.push(`"${mappings[key]}"=$${values.length}`);
        }
      }
      if (assignments.length) {
        await manager.query(
          `UPDATE profiles SET ${assignments.join(',')},updated_at=clock_timestamp() WHERE user_id=$1`,
          values,
        );
        return identity(await this.find(manager, userId, true));
      }
      return identity(row);
    });
  }

  summary(username: string): Promise<ProfileSummaryDto> {
    return this.summaryFor(username, false);
  }

  ownerSummary(userId: string): Promise<ProfileSummaryDto> {
    return this.summaryFor(userId, true);
  }

  private async summaryFor(
    value: string,
    owner: boolean,
  ): Promise<ProfileSummaryDto> {
    return this.read(async (manager, asOf) => {
      const profile = await this.find(manager, value, owner);
      const timezone = await this.timezone(manager, profile.timezone);
      const params = [profile.user_id, asOf];
      const [counts]: { eligible: number; accepted: number }[] =
        await manager.query(
          `${PROFILE_ELIGIBLE_CTE}
        SELECT count(*)::int AS eligible,count(*) FILTER(WHERE verdict='ACCEPTED')::int AS accepted FROM eligible`,
          params,
        );
      const solvedRows: { difficulty: ProfileDifficulty; count: number }[] =
        await manager.query(
          `${PROFILE_ELIGIBLE_CTE}
        SELECT p.difficulty,count(*)::int AS count FROM user_problem_progress up JOIN problems p ON p.id=up.problem_id
        WHERE up.user_id=$1 AND up.status='SOLVED' AND p.publication_status='PUBLISHED'
          AND EXISTS(SELECT 1 FROM eligible e WHERE e.problem_id=up.problem_id AND e.verdict='ACCEPTED')
        GROUP BY p.difficulty`,
          params,
        );
      const publishedRows: { difficulty: ProfileDifficulty; count: number }[] =
        await manager.query(
          `SELECT difficulty,count(*)::int AS count FROM problems WHERE publication_status='PUBLISHED' GROUP BY difficulty`,
        );
      const languages: { name: string; slug: string; uniqueSolved: number }[] =
        await manager.query(
          `${PROFILE_ELIGIBLE_CTE}
        SELECT l.name,l.slug,count(DISTINCT e.problem_id)::int AS "uniqueSolved"
        FROM eligible e JOIN languages l ON l.id=e.language_id WHERE e.verdict='ACCEPTED'
        GROUP BY l.id,l.name,l.slug ORDER BY "uniqueSolved" DESC,l.slug`,
          params,
        );
      const days: DailyRow[] = await manager.query(
        `${PROFILE_ELIGIBLE_CTE}
        SELECT to_char(created_at AT TIME ZONE $3,'YYYY-MM-DD') AS date,
          count(*)::int AS eligible,count(*) FILTER(WHERE verdict='ACCEPTED')::int AS accepted
        FROM eligible GROUP BY 1 ORDER BY 1`,
        [...params, timezone],
      );
      const solvedByDifficulty = emptyDifficulties(),
        publishedProblemsByDifficulty = emptyDifficulties();
      for (const row of solvedRows)
        solvedByDifficulty[row.difficulty] = row.count;
      for (const row of publishedRows)
        publishedProblemsByDifficulty[row.difficulty] = row.count;
      return {
        profile: identity(profile),
        activityTimezone: timezone,
        calculationPolicy: 'PUBLISHED_ELIGIBLE_V1',
        asOf: asOf.toISOString(),
        statistics: {
          uniqueSolved: Object.values(solvedByDifficulty).reduce(
            (a, b) => a + b,
            0,
          ),
          solvedByDifficulty,
          publishedProblemsByDifficulty,
          eligibleSubmissions: counts.eligible,
          acceptedSubmissions: counts.accepted,
          acceptanceRatePercent: counts.eligible
            ? (100 * counts.accepted) / counts.eligible
            : null,
          ...activityStreaks(
            days.map((day) => day.date),
            await this.today(manager, asOf, timezone),
          ),
          languages,
        },
      };
    });
  }

  activity(
    username: string,
    query: ProfileActivityQueryDto,
  ): Promise<ProfileActivityDto> {
    return this.activityFor(username, query, false);
  }

  ownerActivity(
    userId: string,
    query: ProfileActivityQueryDto,
  ): Promise<ProfileActivityDto> {
    return this.activityFor(userId, query, true);
  }

  private async activityFor(
    value: string,
    query: ProfileActivityQueryDto,
    owner: boolean,
  ): Promise<ProfileActivityDto> {
    return this.read(async (manager, asOf) => {
      const profile = await this.find(manager, value, owner);
      const timezone = await this.timezone(manager, profile.timezone);
      const { start, end } = activityRange(
        await this.today(manager, asOf, timezone),
        query.from,
        query.to,
      );
      const rows: DailyRow[] = await manager.query(
        `${PROFILE_ELIGIBLE_CTE}
        SELECT to_char(created_at AT TIME ZONE $3,'YYYY-MM-DD') AS date,
          count(*)::int AS eligible,count(*) FILTER(WHERE verdict='ACCEPTED')::int AS accepted
        FROM eligible WHERE (created_at AT TIME ZONE $3)::date BETWEEN $4::date AND $5::date
        GROUP BY 1 ORDER BY 1`,
        [
          profile.user_id,
          asOf,
          timezone,
          calendarDate(start),
          calendarDate(end),
        ],
      );
      const counts = new Map(rows.map((row) => [row.date, row]));
      return {
        activityTimezone: timezone,
        calculationPolicy: 'PUBLISHED_ELIGIBLE_V1',
        asOf: asOf.toISOString(),
        from: calendarDate(start),
        to: calendarDate(end),
        days: Array.from({ length: end - start + 1 }, (_, index) => {
          const date = calendarDate(start + index),
            row = counts.get(date);
          return {
            date,
            eligibleSubmissions: row?.eligible ?? 0,
            acceptedSubmissions: row?.accepted ?? 0,
          };
        }),
      };
    });
  }

  async submissions(
    username: string,
    query: ProfileSubmissionQueryDto,
  ): Promise<ProfileSubmissionsDto> {
    const page = await this.submissionPage(username, query, false);
    // Public history never returns the private identifiers used by owner navigation.
    return {
      ...page,
      items: page.items.map(({ problem, language, verdict, createdAt }) => ({
        problem,
        language,
        verdict,
        createdAt,
      })),
    };
  }

  ownerSubmissions(
    userId: string,
    query: ProfileSubmissionQueryDto,
  ): Promise<OwnerProfileSubmissionsDto> {
    return this.submissionPage(userId, query, true);
  }

  private async submissionPage(
    value: string,
    query: ProfileSubmissionQueryDto,
    owner: boolean,
  ): Promise<OwnerProfileSubmissionsDto> {
    const limit = query.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
      throw new BadRequestException('Invalid profile submission page size.');
    return this.read(async (manager, asOf) => {
      const profile = await this.find(manager, value, owner),
        cursor = decodeCursor(query.cursor, profile.username);
      const [count]: { total: number }[] = await manager.query(
        `${PROFILE_ELIGIBLE_CTE} SELECT count(*)::int AS total FROM eligible`,
        [profile.user_id, asOf],
      );
      const rows: {
        id: string;
        page_created: string;
        created_at: Date;
        title: string;
        slug: string;
        difficulty: ProfileDifficulty;
        language_name: string;
        language_slug: string;
        verdict: EligibleProfileVerdict;
      }[] = await manager.query(
        `${PROFILE_ELIGIBLE_CTE}
        SELECT e.id,e.created_at,to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS page_created,
          p.title,p.slug,p.difficulty,l.name AS language_name,l.slug AS language_slug,e.verdict
        FROM eligible e JOIN problems p ON p.id=e.problem_id JOIN languages l ON l.id=e.language_id
        WHERE ($3::timestamptz IS NULL OR (e.created_at,e.id)<($3::timestamptz,$4::uuid))
        ORDER BY e.created_at DESC,e.id DESC LIMIT $5`,
        [
          profile.user_id,
          asOf,
          cursor?.at ?? null,
          cursor?.id ?? null,
          limit + 1,
        ],
      );
      const items = rows.slice(0, limit),
        last = items.at(-1);
      return {
        items: items.map((row) => ({
          id: row.id,
          problem: {
            title: row.title,
            slug: row.slug,
            difficulty: row.difficulty,
          },
          language: { name: row.language_name, slug: row.language_slug },
          verdict: row.verdict,
          createdAt: row.created_at.toISOString(),
        })),
        nextCursor:
          rows.length > limit && last
            ? Buffer.from(
                JSON.stringify({
                  v: 1,
                  profile: profile.username.toLowerCase(),
                  at: last.page_created,
                  id: last.id,
                }),
              ).toString('base64url')
            : null,
        totalEligibleSubmissions: count.total,
        asOf: asOf.toISOString(),
      };
    });
  }
}
