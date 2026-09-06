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

CREATE ROLE ai_school_app LOGIN PASSWORD 'ai_school_dev' NOBYPASSRLS;

GRANT CONNECT ON DATABASE ai_school TO ai_school_app;
GRANT USAGE ON SCHEMA public TO ai_school_app;

-- Table privileges are granted by the migrations that create the tables.
-- This default covers anything `postgres` creates from here on.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ai_school_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ai_school_app;

-- Needed in slice 4 for question embeddings. Created now because the image
-- ships it and enabling it later means a migration nobody remembers to run.
CREATE EXTENSION IF NOT EXISTS vector;
