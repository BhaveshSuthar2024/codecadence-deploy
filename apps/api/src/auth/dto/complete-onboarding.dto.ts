import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';

export const ONBOARDING_EXPERIENCE_LEVELS = [
  'beginner',
  'intermediate',
  'advanced',
] as const;

export const ONBOARDING_LANGUAGES = ['python', 'cpp', 'javascript'] as const;

export const ONBOARDING_GOALS = [
  'problem-solving',
  'interviews',
  'daily-habit',
  'competitive',
] as const;

export class CompleteOnboardingDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  displayName: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(300)
  bio?: string;

  @IsIn(ONBOARDING_EXPERIENCE_LEVELS)
  experienceLevel: (typeof ONBOARDING_EXPERIENCE_LEVELS)[number];

  @IsIn(ONBOARDING_LANGUAGES)
  primaryLanguage: (typeof ONBOARDING_LANGUAGES)[number];

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(2)
  @IsIn(ONBOARDING_LANGUAGES, { each: true })
  additionalLanguages: (typeof ONBOARDING_LANGUAGES)[number][];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(ONBOARDING_GOALS, { each: true })
  goals: (typeof ONBOARDING_GOALS)[number][];
}
