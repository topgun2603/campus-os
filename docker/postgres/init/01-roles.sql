-- Runs once, when the data directory is first created.
--
-- The point of this file is that the application must NOT connect as the
-- table owner. Postgres exempts both superusers and a table's owner from row
-- level security, so an application connected as `postgres` would pass every
-- tenant-isolation test while enforcing nothing at all. That failure is
-- invisible: queries return the right rows in development because there is
-- only one tenant, and leak in production because there are many.
--
-- So: `postgres` owns the schema and runs migrations. `ai_school_app` is what
-- the API connects as, owns nothing, and is subject to every policy.
-- S1-DAT-01 additionally sets FORCE ROW LEVEL SECURITY on each table so that
-- even the owner is covered.
--
-- db/test/grants.test.mjs runs the statements below against a scratch
-- database (every one except CREATE ROLE, with the database name swapped), so
-- keep them one per semicolon and free of DO blocks.

CREATE ROLE ai_school_app LOGIN PASSWORD 'ai_school_dev' NOBYPASSRLS;

GRANT CONNECT ON DATABASE ai_school TO ai_school_app;
GRANT USAGE ON SCHEMA public TO ai_school_app;

-- The door and nothing behind it. Table privileges are granted by the
-- migration that creates each table, and only by it: no ALTER DEFAULT
-- PRIVILEGES, so a table no migration grants on is closed to this role.
-- There was one here until S1-DAT-11. It handed the role SELECT, INSERT,
-- UPDATE and DELETE on every table as it was created - DELETE on the ledger,
-- UPDATE on the audit trail, and every school's rows through each partition,
-- which carries no policy of its own - while the migrations said otherwise.
-- Migration 0071 takes it back out of a data directory that still has it.
-- db/test/grants.test.mjs runs this file and holds the result to what the
-- migrations grant.

-- The AI service's role (S4-AI-01). It may write ai_proposal and nothing
-- else: migration 0055 grants it SELECT and INSERT on that one table, and a
-- table created after it is closed to it until a migration says otherwise. A
-- data directory created before this line has the role from 0055 instead,
-- without a login - README, "The AI service", says how to give it one.
CREATE ROLE ai_school_ai LOGIN PASSWORD 'ai_school_ai_dev' NOBYPASSRLS;

GRANT CONNECT ON DATABASE ai_school TO ai_school_ai;
GRANT USAGE ON SCHEMA public TO ai_school_ai;

-- Needed in slice 4 for question embeddings. Created now because the image
-- ships it and enabling it later means a migration nobody remembers to run.
CREATE EXTENSION IF NOT EXISTS vector;
