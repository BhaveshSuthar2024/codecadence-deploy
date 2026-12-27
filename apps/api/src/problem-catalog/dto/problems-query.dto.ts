import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const difficulties = ['beginner', 'easy', 'medium', 'hard'] as const;
const statuses = ['todo', 'attempted', 'solved'] as const;
const sorts = [
  'default',
  'id-desc',
  'acceptance',
  'difficulty',
  'newest',
] as const;

export class ProblemsQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  q = '';

  @IsOptional()
  @IsIn(difficulties)
  difficulty?: (typeof difficulties)[number];

  @IsOptional()
  @IsIn(statuses)
  status?: (typeof statuses)[number];

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(1000)
  @Matches(/^[a-z0-9-]+(?:,[a-z0-9-]+)*$/)
  topic?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @Type(() => Number)
  @Min(0)
  @Max(100)
  acceptMin?: number;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @Type(() => Number)
  @Min(0)
  @Max(100)
  acceptMax?: number;

  @IsOptional()
  @IsIn(['0', '1'])
  bookmarked?: string;

  @IsOptional()
  @IsIn(sorts)
  sort: (typeof sorts)[number] = 'default';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsIn([25, 50, 100])
  pageSize = 25;
}
