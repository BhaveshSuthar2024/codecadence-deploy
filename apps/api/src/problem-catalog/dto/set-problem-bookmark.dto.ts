import { IsBoolean } from 'class-validator';

export class SetProblemBookmarkDto {
  @IsBoolean()
  isBookmarked: boolean;
}
