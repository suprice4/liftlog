import { plainToInstance } from 'class-transformer';
import {
  IsBoolean,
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

  /**
   * Comma-separated list of browser origins allowed to call the API, e.g.
   * "https://liftlog.example,http://localhost:5173".
   *
   * Unset means "allow any origin" in development and "allow none" in
   * production, so forgetting it on Render fails closed. It has no effect
   * on the Expo app: React Native is not a browser and sends no preflight.
   */
  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;

  /**
   * Serve Swagger UI at /api/docs. Default true, including in production,
   * because the live docs are this project's demo. Set it to false to turn
   * them off without redeploying code.
   */
  @IsOptional()
  @IsBoolean()
  SWAGGER_ENABLED: boolean = true;

  /**
   * Maximum Postgres connections in the pg pool behind Prisma.
   *
   * Deliberately small: Supabase's pooler has a connection ceiling for the
   * whole project, and every instance of this API claims DB_POOL_MAX of it.
   * 5 is plenty for one Render instance - requests are short - and leaves
   * room for migrations, the Supabase dashboard and a second instance.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  DB_POOL_MAX: number = 5;

  /**
   * How many proxy hops to trust when deriving req.ip, applied only when
   * NODE_ENV=production. The per-IP throttler keys on req.ip, so this is a
   * security-relevant number: too low and every client shares one rate-limit
   * bucket, too high and a client can forge X-Forwarded-For to get a fresh
   * one.
   *
   * 3 is the measured value for Render, whose chain is
   * loopback -> Render LB -> Cloudflare -> client. It lives here rather than
   * in the code because it describes the platform: if Render changes its
   * architecture this becomes a dashboard edit, not a release. See
   * src/bootstrap.ts for the full derivation and docs/DEPLOY.md for how to
   * re-measure it.
   *
   * 0 disables trusting the header entirely.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  TRUST_PROXY_HOPS: number = 3;
}

export function validate(config: Record<string, unknown>) {
  // enableImplicitConversion turns "3000" into 3000 for @IsInt fields. It
  // does NOT turn "false" into false, and a non-empty string is truthy, so
  // SWAGGER_ENABLED is coerced by hand before validation would reject it.
  const validated = plainToInstance(
    EnvironmentVariables,
    { ...config, ...coerceBooleans(config) },
    { enableImplicitConversion: true },
  );
  const errors = validateSync(validated, {
    validationError: { target: false, value: false },
  });
  if (errors.length > 0) {
    throw new Error(errors.toString());
  }
  return validated;
}

const BOOLEAN_KEYS = ['SWAGGER_ENABLED'] as const;

function coerceBooleans(config: Record<string, unknown>) {
  const coerced: Record<string, boolean> = {};
  for (const key of BOOLEAN_KEYS) {
    const raw = config[key];
    if (typeof raw === 'string') {
      // Anything other than one of these four words is treated as on, so a
      // typo cannot silently disable a documented feature.
      coerced[key] = !['false', '0', 'no', 'off'].includes(
        raw.trim().toLowerCase(),
      );
    }
  }
  return coerced;
}
