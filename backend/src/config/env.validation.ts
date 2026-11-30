import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  /** Runtime connection: Supabase transaction pooler (port 6543). */
  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  /**
   * Session pooler (port 5432), used only by the Prisma CLI for migrations.
   * Optional so the app still boots on Render, where only DATABASE_URL is set.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  DIRECT_URL?: string;

  /**
   * Signing key for access tokens. 32 chars is the floor: anything shorter
   * is brute-forceable, and leaking it lets anyone mint a token for any user.
   * Generate one with:
   *   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   */
  @IsString()
  @MinLength(32)
  JWT_SECRET!: string;

  /**
   * Access-token lifetime in the ms/vercel format jsonwebtoken accepts
   * ("7d", "15m"). Long on purpose: there is no refresh token yet, and
   * being logged out mid-workout is worse than a long-lived token here.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_EXPIRES_IN: string = '7d';
}

export function validate(config: Record<string, unknown>) {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, {
    validationError: { target: false, value: false },
  });
  if (errors.length > 0) {
    throw new Error(errors.toString());
  }
  return validated;
}
