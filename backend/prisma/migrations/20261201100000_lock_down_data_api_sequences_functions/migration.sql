-- Finish the Data API lockdown: sequences and functions.
--
-- Migration 20261201090000_lock_down_data_api closed the *tables* in
-- `public` - revoked the grants, enabled RLS, and stopped future tables
-- inheriting grants. It deliberately stopped there, and left a gap recorded
-- in docs/SECURITY.md: Supabase's default privileges on the older project
-- also grant the Data API roles
--
--     sequences  anon=rwU  (SELECT, UPDATE, USAGE)
--     functions  anon=X    (EXECUTE)
--
-- Nothing is exposed by that today. Both projects were inventoried before
-- this migration was written: zero sequences in `public` (every primary key
-- is a UUID, so there is no serial anywhere) and zero functions in `public`
-- (every installed extension - pgcrypto, uuid-ossp, pg_stat_statements,
-- supabase_vault - lives in `extensions`, `pg_catalog` or `vault`, never in
-- `public`). So the two REVOKE statements below are no-ops right now.
--
-- They are here for what happens next. The default privileges are the real
-- payload: without them, the first `serial`/`bigserial` column or SQL
-- function added in a later migration would be granted to `anon` and
-- `authenticated` automatically. A function matters more than it looks,
-- because PostgREST publishes functions as callable RPC endpoints - so an
-- auto-granted helper function is a reachable endpoint, and RLS on the
-- tables would not necessarily stop it (a SECURITY DEFINER function runs as
-- its owner).
--
-- Separate migration rather than an edit to 20261201090000, which has
-- already been applied: Prisma records a checksum per migration and editing
-- an applied one makes it fail its integrity check on every later deploy.
--
-- Safe for the application for the same reason as before: Prisma connects as
-- `postgres`, which has the BYPASSRLS attribute and is the owner of
-- everything it creates, so revoking privileges from `anon` and
-- `authenticated` cannot affect it.

-- 1. Revoke from whatever exists now (nothing, on both projects - but this
--    makes the migration correct rather than merely sufficient, and it is
--    what fixes a database where something was added before this ran).
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

-- 2. The part that matters: stop future sequences and functions created by
--    `postgres` - the role Prisma runs migrations as - inheriting grants.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

-- Not covered, on purpose:
--
--   * Default privileges whose grantor is `supabase_admin`. Those apply only
--     to objects created *by supabase_admin*, which is Supabase's own
--     platform plumbing; Prisma never creates anything as that role. They
--     also cannot be changed from here - `postgres` is not a superuser on
--     Supabase (verified: pg_roles.rolsuper is false), so it may only alter
--     default privileges for roles it is a member of.
--
--   * TYPES. `ALTER DEFAULT PRIVILEGES ... ON TYPES` governs USAGE on custom
--     types and domains, which expose no data - and the audit found no TYPES
--     entry for `postgres` in `public` to begin with. The project's two
--     enums (MuscleGroup, Equipment) are values, not readable rows.
--
--   * Schema-level USAGE on `public`, which `anon` and `authenticated` still
--     hold. Revoking it would be the bluntest lock of all, but Supabase's
--     platform tooling assumes it, and it grants nothing on its own: USAGE
--     lets a role *name* objects in the schema, not read them. With no table,
--     sequence or function privileges left, there is nothing to name.
