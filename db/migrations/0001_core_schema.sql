-- Core schema: tenant, branch, app_user, role, role_grant.
--
-- Two things about this file are load-bearing and easy to undo by accident.
--
-- First, every reference that crosses a table is a COMPOSITE foreign key that
-- carries tenant_id. That makes a row belonging to one school and pointing at a
-- row belonging to another a constraint violation, enforced by the database,
-- with no policy and no application code involved. Row level security
-- (S1-DAT-03) is a filter on what a session can see; this is an integrity rule
-- about what can exist at all. They are not substitutes for each other.
--
-- Second, `role` holds no permissions. Permissions are relationships in
-- OpenFGA, authored by each school. A `permissions jsonb` column here would be
-- the start of `if (role.key === 'teacher')` appearing in the API.

-- ---------------------------------------------------------------- identifiers

-- Time-ordered UUIDs. Two reasons this is worth a hand-written function rather
-- than gen_random_uuid():
--
--   Random v4 keys scatter inserts across a B-tree. On the tables that arrive
--   later - attendance_mark, audit_event, message - that is the difference
--   between appending to one page and dirtying a page per row.
--
--   The mobile apps generate ids offline, before the server ever sees the row,
--   so ids cannot come from a sequence. v7 is generatable on a phone and still
--   sorts by creation time.
--
-- Postgres 18 ships uuidv7(); this is the same thing for 16.
--
-- Layout: 48 bits of milliseconds, then the version nibble, then 12 bits that
-- RFC 9562 leaves free. Filling those 12 bits with sub-millisecond precision
-- rather than randomness - the RFC calls it method 3 - is what makes ids
-- generated inside the same millisecond still sort in the order they were
-- created. With random bits there, a burst of inserts is ordered only to the
-- millisecond, and anything paginating by id sees rows out of order.
CREATE FUNCTION uuid_generate_v7() RETURNS uuid AS $$
DECLARE
  epoch_us bigint := floor(extract(epoch FROM clock_timestamp()) * 1000000)::bigint;
  ms       bigint := epoch_us / 1000;
  -- The microseconds within this millisecond, scaled to 12 bits: ~244ns steps.
  sub      int    := ((epoch_us % 1000) * 4096) / 1000;
BEGIN
  RETURN encode(
    overlay(
      -- Bytes 1-6: the timestamp. int8send gives 8 bytes; the top two are zero
      -- for any date this side of the year 10889.
      overlay(
        uuid_send(gen_random_uuid())
        PLACING substring(int8send(ms) FROM 3)
        FROM 1 FOR 6
      )
      -- Bytes 7-8: version 7 in the high nibble, then the 12 sub-ms bits.
      PLACING set_byte(set_byte('\x0000'::bytea, 0, 112 + (sub >> 8)), 1, sub & 255)
      FROM 7 FOR 2
    ),
    'hex'
  )::uuid;
  -- Bytes 9-16 keep gen_random_uuid()'s output, including the variant bits.
END;
$$ LANGUAGE plpgsql VOLATILE;

COMMENT ON FUNCTION uuid_generate_v7() IS
  'Time-ordered UUID (RFC 9562 v7). Use for every primary key.';

-- ------------------------------------------------------------------- updated_at

CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------- tenant

-- One school, or one group that shares a subscription. The only table with no
-- tenant_id, because it is the thing tenant_id points at.
CREATE TABLE tenant (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  -- The subdomain a school's public site and console are served from
  -- (S2-PUB-01). Immutable in practice: changing it breaks every saved link.
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tenant_slug_shape CHECK (slug ~ '^[a-z][a-z0-9-]{1,62}$'),
  CONSTRAINT tenant_status_known CHECK (status IN ('active', 'suspended', 'closed'))
);

CREATE TRIGGER tenant_set_updated_at BEFORE UPDATE ON tenant
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------- branch

-- A campus. Most schools have one; the ones worth selling to have several, and
-- they run different timetables, fee structures and certificate series.
CREATE TABLE branch (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  -- Short, school-chosen, and printed on certificates and receipts.
  code        text NOT NULL,
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT branch_code_shape CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{0,15}$'),
  CONSTRAINT branch_status_known CHECK (status IN ('active', 'suspended', 'closed')),
  -- Two schools may both call a campus "MAIN".
  CONSTRAINT branch_code_unique_per_tenant UNIQUE (tenant_id, code),
  -- The target of composite foreign keys below. Redundant with the primary key
  -- on its own, and the reason a cross-tenant reference cannot be written.
  CONSTRAINT branch_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX branch_tenant_idx ON branch (tenant_id);

CREATE TRIGGER branch_set_updated_at BEFORE UPDATE ON branch
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------------- app_user

-- Named app_user because `user` is a reserved word in Postgres and would need
-- quoting in every statement forever.
--
-- A person who works at two schools is two rows. Sharing one row across tenants
-- would mean a login whose data spans schools, which is the one thing row level
-- security is here to make impossible.
--
-- There is no branch_id. A class teacher belongs to one campus and a trustee to
-- all of them, so branch scope is a property of what someone was granted, not
-- of who they are - it lives on role_grant.
CREATE TABLE app_user (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  full_name     text NOT NULL,
  -- Parents sign in with a phone number and an OTP; staff usually with email.
  -- Either is enough, and most people have both.
  email         text,
  phone         text,
  status        text NOT NULL DEFAULT 'invited',
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT app_user_has_an_identity CHECK (email IS NOT NULL OR phone IS NOT NULL),
  -- Normalised on the way in, so that uniqueness and lookup agree without every
  -- caller remembering to lower() first.
  CONSTRAINT app_user_email_normalised CHECK (email IS NULL OR email = lower(email)),
  CONSTRAINT app_user_email_shape CHECK (email IS NULL OR email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  -- E.164. Indian mobiles arrive written a dozen ways; one of them is stored.
  CONSTRAINT app_user_phone_shape CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT app_user_status_known CHECK (status IN ('invited', 'active', 'disabled')),
  CONSTRAINT app_user_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- Partial, because two users may both have no email.
CREATE UNIQUE INDEX app_user_email_unique_per_tenant
  ON app_user (tenant_id, email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX app_user_phone_unique_per_tenant
  ON app_user (tenant_id, phone) WHERE phone IS NOT NULL;
CREATE INDEX app_user_tenant_idx ON app_user (tenant_id);

CREATE TRIGGER app_user_set_updated_at BEFORE UPDATE ON app_user
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------------- role

-- A named job, authored by the school. Deliberately no permissions column:
-- permissions are relationships in OpenFGA, and a jsonb blob here is how
-- `if (role.key === 'teacher')` gets into the API.
--
-- is_system marks the roles the platform creates for every new school. They can
-- be renamed but not deleted, so that a school cannot lock itself out by
-- removing the role its own administrators hold.
CREATE TABLE role (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  -- Stable across renames. OpenFGA relations and seed data refer to this.
  key          text NOT NULL,
  name         text NOT NULL,
  description  text,
  is_system    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT role_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  CONSTRAINT role_key_unique_per_tenant UNIQUE (tenant_id, key),
  CONSTRAINT role_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX role_tenant_idx ON role (tenant_id);

CREATE TRIGGER role_set_updated_at BEFORE UPDATE ON role
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------- role_grant

-- Who holds which role, and where.
--
-- branch_id NULL means every branch in the tenant - a trustee or a group
-- principal. A value means that campus only.
--
-- Every foreign key here is composite and includes tenant_id. Granting a role
-- belonging to one school to a user belonging to another is therefore not a bug
-- to be caught in review; it is a constraint violation.
CREATE TABLE role_grant (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  user_id     uuid NOT NULL,
  role_id     uuid NOT NULL,
  branch_id   uuid,

  -- Substitute teachers, acting heads and exam-season access are all temporary.
  -- A grant that cannot expire becomes a grant nobody removes.
  valid_from  timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,

  granted_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT role_grant_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT role_grant_role_same_tenant
    FOREIGN KEY (tenant_id, role_id) REFERENCES role (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT role_grant_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT role_grant_granted_by_same_tenant
    FOREIGN KEY (tenant_id, granted_by) REFERENCES app_user (tenant_id, id) ON DELETE SET NULL (granted_by),

  CONSTRAINT role_grant_window_ordered
    CHECK (valid_until IS NULL OR valid_until > valid_from),

  -- NULLS NOT DISTINCT is the point: without it, "this role everywhere" could
  -- be granted to the same person any number of times, because two NULL
  -- branch_ids would count as different rows. Postgres 15+.
  CONSTRAINT role_grant_unique
    UNIQUE NULLS NOT DISTINCT (tenant_id, user_id, role_id, branch_id)
);

-- The lookup every authenticated request makes.
CREATE INDEX role_grant_user_idx ON role_grant (tenant_id, user_id);
CREATE INDEX role_grant_branch_idx ON role_grant (tenant_id, branch_id) WHERE branch_id IS NOT NULL;
-- Finding grants due to lapse, without scanning the permanent ones.
CREATE INDEX role_grant_expiry_idx ON role_grant (valid_until) WHERE valid_until IS NOT NULL;

CREATE TRIGGER role_grant_set_updated_at BEFORE UPDATE ON role_grant
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------- grants

-- The application role owns nothing and is granted only DML. It is exempt from
-- no policy, which is the entire reason it exists rather than the API
-- connecting as the owner. Row level security itself arrives in S1-DAT-03.
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant, branch, app_user, role, role_grant
  TO campus_os_app;
GRANT EXECUTE ON FUNCTION uuid_generate_v7() TO campus_os_app;
