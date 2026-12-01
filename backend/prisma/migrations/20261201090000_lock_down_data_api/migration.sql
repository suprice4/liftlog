-- Close the Supabase Data API as a route into this database.
--
-- WHY THIS EXISTS
--
-- Supabase auto-generates a REST API (PostgREST) over the `public` schema,
-- reachable with the project's `anon` key. LiftLog never uses it: NestJS
-- talks to Postgres directly through Prisma, and authorisation lives in the
-- service layer, which scopes every query to the user id in the verified
-- JWT. Nothing in the database itself restricts rows per user, because
-- nothing was ever supposed to read the database except the API.
--
-- That makes the Data API a second front door with no lock on it. Measured
-- on the development project before this migration, every table - including
-- "User" and its passwordHash column - granted full INSERT/SELECT/UPDATE/
-- DELETE to `anon` and `authenticated`, with row level security disabled:
--
--     User  anon  DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE
--
-- The Data API can be switched off in the Supabase dashboard, and has been.
-- But a dashboard toggle is not version-controlled, is invisible in review,
-- and can be flipped back by anyone with dashboard access - at which point
-- those grants are live again. This migration puts the protection in the
-- database, where it travels with the schema.
--
-- WHY THIS IS SAFE FOR THE APPLICATION
--
-- Enabling RLS with no policies denies all rows to any role subject to it.
-- Prisma is not subject to it: it connects as `postgres`, which carries the
-- BYPASSRLS attribute. Verified on both projects before writing this:
--
--     postgres  superuser=false  bypassrls=true
--
-- BYPASSRLS is a stronger guarantee than table ownership, which also
-- bypasses RLS but would stop applying if a table were ever reassigned. No
-- FORCE ROW LEVEL SECURITY is set anywhere, which is what would override it.
--
-- The production project already refuses these grants by default (Supabase
-- changed the platform default to opt-in), so parts 2 and 3 are no-ops
-- there. Part 1 still matters on both: it is what survives a future grant.

-- 1. Row level security on every table in `public`, with no policies, so
--    `anon` and `authenticated` can read and write nothing even if the Data
--    API is re-enabled and the grants below are somehow restored.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Split" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SplitDay" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SplitDayExercise" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Exercise" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkoutSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SetLog" ENABLE ROW LEVEL SECURITY;

-- Prisma's own migration ledger. It holds no user data - migration names,
-- checksums and timestamps - but it lives in `public` and `anon` held the
-- same grants on it as on everything else, so it gets the same treatment.
-- Prisma reads and writes it as `postgres`, which bypasses RLS, including
-- while applying this very migration.
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

-- 2. Remove the grants the older project issued automatically. Covers every
--    table in the schema, `_prisma_migrations` included. A no-op on the
--    production project, which never issued them.
--
--    `service_role` is deliberately left alone: reaching it requires the
--    secret key, which never ships to a client, it carries BYPASSRLS so RLS
--    would not constrain it anyway, and revoking it can break the Supabase
--    dashboard's own table browser.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- 3. Stop *future* tables inheriting those grants, so a later migration
--    cannot silently reopen the door on the older project. This rewrites the
--    default privileges that applied to objects created by `postgres`, which
--    is the role Prisma creates tables as.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
