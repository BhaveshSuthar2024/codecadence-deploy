import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class GoogleAuthDto {
  @IsString()
  @MaxLength(4096)
  idToken: string;

  @IsOptional()
  @IsBoolean()
  acceptTerms?: boolean;
}
