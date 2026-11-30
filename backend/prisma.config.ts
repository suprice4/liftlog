import "dotenv/config";
import { defineConfig, env } from "prisma/config";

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
  datasource: { url: env("DIRECT_URL") },
});