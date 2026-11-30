import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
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
