import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * The session-pooler URL (port 5432) that the Prisma CLI uses for
 * migrations. Deliberately read with `process.env` rather than the `env()`
 * helper from `prisma/config`: `env()` *throws* when the variable is
 * missing, and this config file is loaded by every Prisma command -
 * including `prisma generate`, which never opens a connection.
 *
 * That difference broke the first Render build. Render sets only
 * DATABASE_URL (migrations are a deliberate local step, so DIRECT_URL has no
 * reason to exist there), the build runs `npm run build` -> `prisma
 * generate`, and the config file threw before generation could start:
 *
 *   PrismaConfigEnvError: Cannot resolve environment variable: DIRECT_URL
 *
 * CI did not catch it because backend-ci.yml sets a dummy DIRECT_URL.
 *
 * So the datasource is attached only when the variable is actually present.
 * `generate` then works with no datasource at all, while the commands that
 * genuinely need one - `migrate deploy`, `migrate diff`, `migrate status` -
 * fail loudly if it is missing.
 *
 * There is deliberately **no fallback to DATABASE_URL**. That would make a
 * missing DIRECT_URL silently route migrations through the transaction
 * pooler on 6543, which cannot hold the session state DDL and advisory locks
 * require - producing a hang or a confusing error instead of a clear one.
 * `scripts/deploy-prod-db.ts` injects DIRECT_URL explicitly and warns when
 * it is not on port 5432.
 */
const migrationUrl = process.env.DIRECT_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // Run by `prisma migrate reset` and `prisma db seed`. tsx rather than
    // ts-node because the generated Prisma client imports its own files with
    // ".js" specifiers while the files on disk are ".ts" (the same mismatch
    // jest.config.ts works around with moduleNameMapper); tsx resolves that,
    // ts-node does not.
    seed: "tsx prisma/seed.ts",
  },
  ...(migrationUrl ? { datasource: { url: migrationUrl } } : {}),
});
