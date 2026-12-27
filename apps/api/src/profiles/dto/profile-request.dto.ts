import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';

function OptionalHttpsUrl(hosts?: readonly string[]): PropertyDecorator {
  return (target, property) => {
    registerDecorator({
      name: 'optionalHttpsUrl',
      target: target.constructor,
      propertyName: String(property),
      options: {
        message: '$property must be a permitted HTTPS URL without credentials.',
      },
      validator: {
        validate(value: unknown) {
          if (value === null || value === undefined) return true;
          if (
            typeof value !== 'string' ||
            value.length > 2048 ||
            /[\s\\\u0000-\u001f\u007f]/.test(value)
          )
            return false;
          try {
            const url = new URL(value);
            return (
              /^https:\/\//i.test(value) &&
              url.protocol === 'https:' &&
              !url.username &&
              !url.password &&
              !url.port &&
              (!hosts || hosts.includes(url.hostname.toLowerCase()))
            );
          } catch {
            return false;
          }
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} is invalid.`;
        },
      },
    });
  };
}

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const clear = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class UpdateProfileDto {
  @Transform(trim)
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 100)
  displayName?: string;

  @Transform(clear)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  bio?: string | null;

  @Transform(clear)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string | null;

  @Transform(clear)
  @OptionalHttpsUrl(['github.com', 'www.github.com'])
  githubUrl?: string | null;

  @Transform(clear)
  @OptionalHttpsUrl(['linkedin.com', 'www.linkedin.com'])
  linkedinUrl?: string | null;

  @Transform(clear)
  @OptionalHttpsUrl()
  websiteUrl?: string | null;
}

export class ProfileActivityQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(10)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  to?: string;
}

export class ProfileSubmissionQueryDto {
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  )
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsString()
  @Length(1, 1024)
  cursor?: string;
}
