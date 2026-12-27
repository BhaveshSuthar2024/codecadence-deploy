import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DataSource,
  LessThan,
  MoreThan,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';

import {
  Problem,
  ProblemDifficulty,
  ProblemPublicationStatus,
} from './entities/problem.entity.js';
import { ProblemStat } from '../problem-statistics/entities/problem-stat.entity.js';
import { ProblemTag } from './entities/problem-tag.entity.js';
import { ProblemTagMapping } from './entities/problem-tag-mapping.entity.js';
import { UserProblemBookmark } from '../learner-activity/entities/user-problem-bookmark.entity.js';
import { ProblemTestCasesService } from '../problem-assessment/problem-test-cases.service.js';
import {
  UserProblemProgress,
  UserProblemStatus,
} from '../learner-activity/entities/user-problem-progress.entity.js';
import { ProblemsQueryDto } from './dto/problems-query.dto.js';

export interface ProblemListItem {
  id: string;
  problemNumber: number;
  slug: string;
  title: string;
  difficulty: 'beginner' | 'easy' | 'medium' | 'hard';
  topics: string[];
  acceptanceRate: number | null;
  status: 'todo' | 'attempted' | 'solved';
  isBookmarked: boolean;
  createdAt: string;
}

export interface ProblemsPage {
  items: ProblemListItem[];
  total: number;
  totalAvailable: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

@Injectable()
export class ProblemsService {
  constructor(
    @InjectRepository(Problem)
    private readonly problemsRepository: Repository<Problem>,
    @InjectRepository(ProblemTagMapping)
    private readonly problemTagMappingsRepository: Repository<ProblemTagMapping>,
    @InjectRepository(ProblemStat)
    private readonly problemStatsRepository: Repository<ProblemStat>,
    private readonly problemTestCasesService: ProblemTestCasesService,
    private readonly dataSource: DataSource,
  ) {}

  async listPublished(
    query: ProblemsQueryDto,
    userId?: string,
  ): Promise<ProblemsPage> {
    const builder = this.createPublishedQuery(query, userId);
    this.applySort(builder, query.sort);

    const pageSize = query.pageSize;
    const [total, totalAvailable] = await Promise.all([
      this.createPublishedQuery(query, userId).getCount(),
      this.problemsRepository.countBy({
        publication_status: ProblemPublicationStatus.PUBLISHED,
      }),
    ]);

    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(query.page, pageCount);
    const rows = await builder
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getRawMany<Record<string, unknown>>();

    return {
      items: rows.map((row) => this.toListItem(row)),
      total,
      totalAvailable,
      page,
      pageSize,
      pageCount,
    };
  }

  async findRandomPublished(
    query: ProblemsQueryDto,
    userId?: string,
  ): Promise<{ slug: string }> {
    const row = await this.createPublishedQuery(query, userId)
      .select('problem.slug', 'slug')
      .orderBy('RANDOM()')
      .limit(1)
      .getRawOne<{ slug: string }>();

    if (!row) {
      throw new NotFoundException('No published problems match these filters.');
    }

    return { slug: row.slug };
  }

  async setBookmark(
    userId: string,
    problemId: string,
    isBookmarked: boolean,
  ): Promise<{ isBookmarked: boolean }> {
    await this.dataSource.transaction(async (manager) => {
      const problem = await manager.getRepository(Problem).findOne({
        select: { id: true },
        where: {
          id: problemId,
          publication_status: ProblemPublicationStatus.PUBLISHED,
        },
      });

      if (!problem) {
        throw new NotFoundException('Published problem not found.');
      }

      const bookmarks = manager.getRepository(UserProblemBookmark);
      if (isBookmarked) {
        await bookmarks.upsert({ user_id: userId, problem_id: problemId }, [
          'user_id',
          'problem_id',
        ]);
      } else {
        await bookmarks.delete({ user_id: userId, problem_id: problemId });
      }
    });

    return { isBookmarked };
  }

  findPublishedBySlug(slug: string): Promise<Problem | null> {
    return this.problemsRepository.findOne({
      where: { slug, publication_status: ProblemPublicationStatus.PUBLISHED },
    });
  }

  findPublishedById(id: string): Promise<Problem | null> {
    return this.problemsRepository.findOne({
      where: { id, publication_status: ProblemPublicationStatus.PUBLISHED },
    });
  }

  async getPublishedWorkspaceProblem(slug: string) {
    const problem = await this.findPublishedBySlug(slug);
    if (!problem) {
      throw new NotFoundException('Published problem not found.');
    }

    const [tagMappings, stats, examples, previous, next] = await Promise.all([
      this.problemTagMappingsRepository.find({
        where: { problem_id: problem.id },
        relations: { tag: true },
      }),
      this.problemStatsRepository.findOne({
        where: { problem_id: problem.id },
      }),
      this.problemTestCasesService.findVisibleSamples(problem.id),
      this.problemsRepository.findOne({
        select: { slug: true },
        where: {
          publication_status: ProblemPublicationStatus.PUBLISHED,
          problem_number: LessThan(problem.problem_number),
        },
        order: { problem_number: 'DESC' },
      }),
      this.problemsRepository.findOne({
        select: { slug: true },
        where: {
          publication_status: ProblemPublicationStatus.PUBLISHED,
          problem_number: MoreThan(problem.problem_number),
        },
        order: { problem_number: 'ASC' },
      }),
    ]);

    const difficulty = {
      [ProblemDifficulty.BEGINNER]: 'beginner',
      [ProblemDifficulty.EASY]: 'easy',
      [ProblemDifficulty.MEDIUM]: 'medium',
      [ProblemDifficulty.HARD]: 'hard',
    }[problem.difficulty];

    return {
      problem: {
        id: problem.id,
        problemNumber: problem.problem_number,
        slug: problem.slug,
        title: problem.title,
        difficulty,
        topics: tagMappings
          .filter((mapping) => mapping.tag.tag_type === 'TOPIC')
          .map((mapping) => mapping.tag.slug)
          .sort(),
        acceptanceRate: stats?.acceptance_rate
          ? Number(stats.acceptance_rate)
          : null,
        description: problem.description_md,
        inputFormat: problem.input_format_md,
        outputFormat: problem.output_format_md,
        constraints: problem.constraints_md,
        examples: examples.map((testCase) => ({
          input: testCase.input,
          output: testCase.expected_output,
          explanation: testCase.explanation,
        })),
      },
      previousSlug: previous?.slug ?? null,
      nextSlug: next?.slug ?? null,
    };
  }

  private createPublishedQuery(
    query: ProblemsQueryDto,
    userId?: string,
  ): SelectQueryBuilder<Problem> {
    const builder = this.problemsRepository
      .createQueryBuilder('problem')
      .select('problem.id', 'id')
      .addSelect('problem.problem_number', 'problemNumber')
      .addSelect('problem.slug', 'slug')
      .addSelect('problem.title', 'title')
      .addSelect('LOWER(problem.difficulty::text)', 'difficulty')
      .addSelect('problem.created_at', 'createdAt')
      .addSelect(
        (subQuery) =>
          subQuery
            .select(
              'COALESCE(array_agg(DISTINCT topic.slug ORDER BY topic.slug), ARRAY[]::varchar[])',
            )
            .from(ProblemTagMapping, 'topicMapping')
            .innerJoin(
              ProblemTag,
              'topic',
              'topic.id = topicMapping.tag_id AND topic.tag_type = :topicType',
              { topicType: 'TOPIC' },
            )
            .where('topicMapping.problem_id = problem.id'),
        'topics',
      )
      .addSelect(
        (subQuery) =>
          subQuery
            .select('stat.acceptance_rate')
            .from(ProblemStat, 'stat')
            .where('stat.problem_id = problem.id'),
        'acceptanceRate',
      )
      .addSelect(
        userId
          ? `EXISTS (
              SELECT 1
              FROM user_problem_bookmarks bookmark
              WHERE bookmark.problem_id = problem.id
                AND bookmark.user_id = :userId
            )`
          : 'FALSE',
        'isBookmarked',
      )
      .where('problem.publication_status = :publishedStatus', {
        publishedStatus: ProblemPublicationStatus.PUBLISHED,
      });

    if (userId) {
      builder.setParameter('userId', userId);
      builder.addSelect(
        (subQuery) =>
          subQuery
            .select("COALESCE(LOWER(progress.status), 'todo')")
            .from(UserProblemProgress, 'progress')
            .where(
              'progress.problem_id = problem.id AND progress.user_id = :userId',
              { userId },
            ),
        'status',
      );
    } else {
      builder.addSelect("'todo'", 'status');
    }

    if (query.difficulty) {
      const difficulty = {
        beginner: ProblemDifficulty.BEGINNER,
        easy: ProblemDifficulty.EASY,
        medium: ProblemDifficulty.MEDIUM,
        hard: ProblemDifficulty.HARD,
      }[query.difficulty];
      builder.andWhere('problem.difficulty = :difficulty', { difficulty });
    }

    const topics = query.topic?.split(',') ?? [];
    if (topics.length > 0) {
      builder.andWhere(
        `EXISTS (
          SELECT 1
          FROM problem_tag_mappings selectedMapping
          INNER JOIN problem_tags selectedTopic
            ON selectedTopic.id = selectedMapping.tag_id
          WHERE selectedMapping.problem_id = problem.id
            AND selectedTopic.tag_type = 'TOPIC'
            AND selectedTopic.slug IN (:...topics)
        )`,
        { topics },
      );
    }

    if (query.status === 'todo') {
      builder.andWhere(
        userId
          ? `NOT EXISTS (
              SELECT 1 FROM user_problem_progress progressFilter
              WHERE progressFilter.problem_id = problem.id
                AND progressFilter.user_id = :userId
            )`
          : 'TRUE',
      );
    } else if (query.status && userId) {
      const status =
        query.status === 'solved'
          ? UserProblemStatus.SOLVED
          : UserProblemStatus.ATTEMPTED;
      builder.andWhere(
        `EXISTS (
          SELECT 1 FROM user_problem_progress progressFilter
          WHERE progressFilter.problem_id = problem.id
            AND progressFilter.user_id = :userId
            AND progressFilter.status = :progressStatus
        )`,
        { userId, progressStatus: status },
      );
    } else if (query.status) {
      builder.andWhere('FALSE');
    }

    if (query.bookmarked === '1') {
      builder.andWhere(
        userId
          ? `EXISTS (
              SELECT 1 FROM user_problem_bookmarks bookmarkFilter
              WHERE bookmarkFilter.problem_id = problem.id
                AND bookmarkFilter.user_id = :userId
            )`
          : 'FALSE',
      );
    }

    if (query.acceptMin !== undefined || query.acceptMax !== undefined) {
      const bounds: string[] = [];
      if (query.acceptMin !== undefined) {
        bounds.push('filterStat.acceptance_rate >= :acceptMin');
      }
      if (query.acceptMax !== undefined) {
        bounds.push('filterStat.acceptance_rate <= :acceptMax');
      }
      builder.andWhere(
        `EXISTS (
          SELECT 1 FROM problem_stats filterStat
          WHERE filterStat.problem_id = problem.id
            AND ${bounds.join(' AND ')}
        )`,
        {
          ...(query.acceptMin !== undefined
            ? { acceptMin: query.acceptMin }
            : {}),
          ...(query.acceptMax !== undefined
            ? { acceptMax: query.acceptMax }
            : {}),
        },
      );
    }

    const searchTokens = query.q
      .split(/\s+/)
      .map((token) => token.replace(/^#/, ''))
      .filter(Boolean);

    searchTokens.forEach((token, index) => {
      const escapedToken = token.replace(/[!%_]/g, '!$&');
      const conditions = [
        `problem.title ILIKE :search${index} ESCAPE '!'`,
        `problem.slug ILIKE :search${index} ESCAPE '!'`,
        `EXISTS (
          SELECT 1
          FROM problem_tag_mappings searchMapping${index}
          INNER JOIN problem_tags searchTag${index}
            ON searchTag${index}.id = searchMapping${index}.tag_id
          WHERE searchMapping${index}.problem_id = problem.id
            AND searchTag${index}.tag_type = 'TOPIC'
            AND (
              searchTag${index}.slug ILIKE :search${index} ESCAPE '!'
              OR searchTag${index}.name ILIKE :search${index} ESCAPE '!'
            )
        )`,
      ];
      const parameters: Record<string, string | number> = {
        [`search${index}`]: `%${escapedToken}%`,
      };

      if (/^\d+$/.test(token)) {
        const problemNumber = Number(token);
        if (
          Number.isSafeInteger(problemNumber) &&
          problemNumber <= 2_147_483_647
        ) {
          conditions.unshift(`problem.problem_number = :problemNumber${index}`);
          parameters[`problemNumber${index}`] = problemNumber;
        }
      }

      builder.andWhere(`(${conditions.join(' OR ')})`, parameters);
    });

    return builder;
  }

  private applySort(
    builder: SelectQueryBuilder<Problem>,
    sort: ProblemsQueryDto['sort'],
  ): void {
    switch (sort) {
      case 'id-desc':
        builder.orderBy('problem.problem_number', 'DESC');
        break;
      case 'acceptance':
        builder
          .orderBy(
            '(SELECT statSort.acceptance_rate FROM problem_stats statSort WHERE statSort.problem_id = problem.id)',
            'DESC',
            'NULLS LAST',
          )
          .addOrderBy('problem.problem_number', 'ASC');
        break;
      case 'difficulty':
        builder
          .orderBy(
            `CASE problem.difficulty
              WHEN '${ProblemDifficulty.BEGINNER}' THEN 0
              WHEN '${ProblemDifficulty.EASY}' THEN 1
              WHEN '${ProblemDifficulty.MEDIUM}' THEN 2
              ELSE 3
            END`,
          )
          .addOrderBy('problem.problem_number', 'ASC');
        break;
      case 'newest':
        builder
          .orderBy('problem.created_at', 'DESC')
          .addOrderBy('problem.problem_number', 'DESC');
        break;
      default:
        builder.orderBy('problem.problem_number', 'ASC');
    }
  }

  private toListItem(row: Record<string, unknown>): ProblemListItem {
    const topics = row.topics;
    const acceptanceRate = row.acceptanceRate;
    const createdAt = row.createdAt;
    const difficulty = row.difficulty;
    const status = row.status;
    const isBookmarked = row.isBookmarked;

    if (
      difficulty !== 'beginner' &&
      difficulty !== 'easy' &&
      difficulty !== 'medium' &&
      difficulty !== 'hard'
    ) {
      throw new Error('Problem query returned an unsupported difficulty.');
    }

    if (!Array.isArray(topics)) {
      throw new Error('Problem query returned malformed topic data.');
    }

    const normalizedStatus = status ?? 'todo';
    if (
      normalizedStatus !== 'todo' &&
      normalizedStatus !== 'attempted' &&
      normalizedStatus !== 'solved'
    ) {
      throw new Error('Problem query returned an unsupported progress status.');
    }

    if (
      typeof isBookmarked !== 'boolean' &&
      isBookmarked !== 'true' &&
      isBookmarked !== 'false'
    ) {
      throw new Error('Problem query returned malformed bookmark data.');
    }

    return {
      id: String(row.id),
      problemNumber: Number(row.problemNumber),
      slug: String(row.slug),
      title: String(row.title),
      difficulty,
      topics: topics.map(String),
      acceptanceRate:
        acceptanceRate === null || acceptanceRate === undefined
          ? null
          : Number(acceptanceRate),
      status: normalizedStatus,
      isBookmarked: isBookmarked === true || isBookmarked === 'true',
      createdAt:
        createdAt instanceof Date
          ? createdAt.toISOString()
          : new Date(String(createdAt)).toISOString(),
    };
  }
}
