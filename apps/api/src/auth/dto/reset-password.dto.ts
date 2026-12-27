import { IsString, Length, Matches } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message: 'Invalid reset token format',
  })
  token: string;

  @IsString()
  @Length(12, 128)
  newPassword: string;
}
