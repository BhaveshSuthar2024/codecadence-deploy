import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateSubmissionDto {
  @IsUUID() problemId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(32767) languageId!: number;
  // Keep transport validation compatible with durable replay's absolute bound.
  // Mutable admission limits remain exclusively in SubmissionCreationService.
  @IsString() @IsNotEmpty() @MaxLength(8 * 1024 * 1024) sourceCode!: string;
}
export class SubmissionHistoryQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
  @IsOptional() @IsString() @MaxLength(1024) cursor?: string;
}
export class SubmissionDetailQueryDto {
  @IsOptional() @IsIn(['true', 'false']) includeSource?: string;
}
