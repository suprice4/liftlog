/**
 * `npm run db:prod:deploy` - apply migrations and seed the default exercise
 * library against the **production** database.
 *
 * Run from a laptop, never from a build. A build command that migrates is a
 * build command that can run again at any time Render decides to retry it,
 * against whatever schema happens to be live.
 *
 * ## How the env loading works (the subtle part)
 *
 * `prisma.config.ts` starts with `import "dotenv/config"` and then takes its
 * datasource from `env("DIRECT_URL")`. So by default the Prisma CLI reads
 * `backend/.env` - the dev database. There is no `--env-file` flag that
 * would redirect it.
 *
 * The lever is that **dotenv never overwrites a variable that is already
 * set**. So this script parses `backend/.env.production` itself and passes
 * DIRECT_URL and DATABASE_URL into the child process's environment. By the
 * time `dotenv/config` runs inside prisma.config.ts, both are already
 * populated, `.env` is loaded over the top as a no-op for those two keys,
 * and `env("DIRECT_URL")` resolves to production.
 *
 * `dotenv.parse` is used rather than `dotenv.config`, so the production
 * credentials are never written into *this* process's `process.env` either -
 * they exist as a local object and go straight to the child.
 *
 * ## Why DIRECT_URL and not DATABASE_URL
 *
 * Migrations need the **session** pooler on port 5432. The transaction
 * pooler on 6543 multiplexes statements across connections and cannot hold
 * the session-level state that DDL and advisory locks require; Prisma's
 * migration engine fails or hangs against it. DATABASE_URL is passed along
 * too because the seed falls back to it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import dotenv from 'dotenv';

// __dirname, not import.meta.dirname: package.json has no "type": "module",
// so under "module": "nodenext" these .ts files are CommonJS - the same
// reason prisma/seed.ts avoids top-level await.
const BACKEND_ROOT = resolve(__dirname, '..');
const PROD_ENV_FILE = resolve(BACKEND_ROOT, '.env.production');
const DEV_ENV_FILE = resolve(BACKEND_ROOT, '.env');

/** What we are willing to say out loud about a connection string. */
interface Target {
  host: string;
  port: string;
  database: string;
  user: string;
  /** The Supabase project ref, if one can be recognised. */
  projectRef: string | undefined;
}

function fail(message: string): never {
  console.error(`\n  x ${message}\n`);
  process.exit(1);
}

function parseEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) {
    return {};
  }
  return dotenv.parse(readFileSync(path));
}

/**
 * Pulls apart a Postgres URL without ever touching the password.
 *
 * Supabase names the pooler user `postgres.<project-ref>`, and a direct
 * (non-pooled) host is `db.<project-ref>.supabase.co`. Either form gives us
 * the ref, which is the thing worth confirming: it identifies the *project*,
 * unlike the host.
 */
function describe(connectionString: string, label: string): Target {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return fail(`${label} is not a valid URL. Check ${PROD_ENV_FILE}.`);
  }

  const user = decodeURIComponent(url.username);
  const fromUser = user.startsWith('postgres.')
    ? user.slice('postgres.'.length)
    : undefined;
  const fromHost = /^db\.([a-z0-9]+)\.supabase\.(co|com)$/i.exec(
    url.hostname,
  )?.[1];

  return {
    host: url.hostname,
    port: url.port || '5432',
    database: url.pathname.replace(/^\//, '') || 'postgres',
    user,
    projectRef: fromUser ?? fromHost,
  };
}

/**
 * The guard against the accident this script exists to prevent: running a
 * production migration, or a seed, against the development database.
 *
 * It compares **project refs**, not hosts. Comparing hosts would be wrong in
 * both directions: every Supabase project in a given region shares one
 * pooler hostname (`aws-1-ap-southeast-1.pooler.supabase.com`), so two
 * genuinely different projects in the same region look identical by host -
 * and a dev project in Singapore would block a prod project in Singapore
 * forever. The ref is the project's actual identity.
 *
 * If neither URL yields a ref (a self-hosted Postgres, say), it falls back
 * to host + port + user, which is the best available identity.
 */
function assertNotTheDevDatabase(prod: Target, dev: Target | undefined): void {
  if (!dev) {
    console.log(
      '  !  No backend/.env found, so there is no dev database to compare\n' +
        '     against. Read the target below especially carefully.',
    );
    return;
  }

  if (prod.projectRef && dev.projectRef) {
    if (prod.projectRef === dev.projectRef) {
      fail(
        `.env.production points at the SAME Supabase project as .env ` +
          `(${prod.projectRef}).\n` +
          `     This script will not migrate or seed the dev database. Put the ` +
          `liftlog-prod\n     connection strings in ${PROD_ENV_FILE}.`,
      );
    }
    return;
  }

  const identity = (target: Target) =>
    `${target.user}@${target.host}:${target.port}/${target.database}`;
  if (identity(prod) === identity(dev)) {
    fail(
      `.env.production and .env describe the same database ` +
        `(${identity(prod)}).\n     Refusing to continue.`,
    );
  }
}

async function confirm(expected: string): Promise<void> {
  if (!process.stdin.isTTY) {
    fail(
      'This script needs an interactive terminal to confirm the target.\n' +
        '     It will not run unattended - that is the point.',
    );
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `  Type the project ref (${expected.length} chars) to confirm: `,
    );
    if (answer.trim() !== expected) {
      fail('That does not match the target project ref. Nothing was run.');
    }
  } finally {
    rl.close();
  }
}

/**
 * Runs a command with the production credentials injected, inheriting stdio
 * so Prisma's own output is the output.
 *
 * `shell: true` is needed for `npx`/`npm` to resolve on Windows. Nothing
 * user-supplied reaches the command string - the arguments are literals in
 * this file - so there is no injection surface.
 */
function run(command: string, env: Record<string, string>): void {
  console.log(`\n  $ ${command}`);
  const result = spawnSync(command, {
    cwd: BACKEND_ROOT,
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });

  if (result.error) {
    fail(`Could not start "${command}": ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`"${command}" exited with code ${result.status ?? 'unknown'}.`);
  }
}

async function main(): Promise<void> {
  if (!existsSync(PROD_ENV_FILE)) {
    fail(
      `No ${PROD_ENV_FILE}.\n` +
        '     Create it with the liftlog-prod connection strings (it is\n' +
        '     gitignored). DIRECT_URL must be the session pooler on port 5432.',
    );
  }

  const prodEnv = parseEnvFile(PROD_ENV_FILE);
  const devEnv = parseEnvFile(DEV_ENV_FILE);

  const directUrl = prodEnv.DIRECT_URL;
  if (!directUrl) {
    fail(
      `${PROD_ENV_FILE} has no DIRECT_URL.\n` +
        '     Migrations need the session pooler (port 5432); the transaction\n' +
        '     pooler on 6543 cannot hold the session state DDL requires.',
    );
  }

  const prod = describe(directUrl, 'DIRECT_URL');
  const dev = devEnv.DIRECT_URL
    ? describe(devEnv.DIRECT_URL, 'dev DIRECT_URL')
    : devEnv.DATABASE_URL
      ? describe(devEnv.DATABASE_URL, 'dev DATABASE_URL')
      : undefined;

  if (prod.port !== '5432') {
    console.log(
      `  !  DIRECT_URL points at port ${prod.port}, not 5432. Migrations need\n` +
        '     the session pooler; expect the migration engine to hang or fail.',
    );
  }

  console.log('\n  Production database deploy');
  console.log('  --------------------------');
  console.log(`  env file     ${PROD_ENV_FILE}`);
  console.log(`  host         ${prod.host}`);
  console.log(`  port         ${prod.port}`);
  console.log(`  database     ${prod.database}`);
  console.log(`  user         ${prod.user}`);
  console.log(`  project ref  ${prod.projectRef ?? '(not recognised)'}`);
  // Never printed, never logged, never passed as a CLI argument where it
  // would land in a shell history or a process list.
  console.log('  password     (withheld)');
  console.log('');

  assertNotTheDevDatabase(prod, dev);

  const childEnv: Record<string, string> = { DIRECT_URL: directUrl };
  // The seed falls back to DATABASE_URL, and passing it keeps the child's
  // view of the world consistent with .env.production rather than half-dev.
  if (prodEnv.DATABASE_URL) {
    childEnv.DATABASE_URL = prodEnv.DATABASE_URL;
  }

  // Shown before the prompt so the confirmation is informed: this prints
  // which migrations are already applied and which are about to be. It exits
  // non-zero when anything is pending, which is the normal case here, so its
  // status is deliberately not treated as a failure.
  console.log('  Current migration state:');
  spawnSync('npx prisma migrate status', {
    cwd: BACKEND_ROOT,
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, ...childEnv },
  });

  if (!prod.projectRef) {
    fail(
      'Could not work out the Supabase project ref from DIRECT_URL, so the\n' +
        '     confirmation step has nothing to check. Expected a user of the\n' +
        '     form postgres.<project-ref>.',
    );
  }

  console.log(
    '\n  This applies every pending migration and upserts the 35 default\n' +
      '  exercises. Migrations are not reversible by this script.',
  );
  await confirm(prod.projectRef);

  run('npx prisma migrate deploy', childEnv);
  run('npm run db:seed', childEnv);

  console.log('\n  Done. Migrations applied and the default library seeded.');
  console.log(
    '  Verify with:  npx prisma migrate diff --from-config-datasource ' +
      '--to-schema prisma/schema.prisma --script --exit-code\n' +
      '  (run it with the same env; empty output means no drift)\n',
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
