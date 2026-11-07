-- The platform is a tenant, and support's way into a school is a row.
--
-- `S2-WEB-06` needs a platform operator, and there is no such thing. The
-- obvious way to get one is a second identity system: an operators
-- table, its own passwords, its own sessions, its own guard. That is a
-- second copy of the most security-sensitive code in this repository,
-- and the copy is the one that would drift.
--
-- So the platform is a tenant. `tenant.kind` distinguishes a school from
-- the single tenant that is us, operators are ordinary `app_user` rows
-- inside it, and password hashing, OTP, sessions, row level security and
-- the permission matrix all keep working because they are the same code.
--
-- What is genuinely new is one table: the record that an operator opened
-- a school.

/*
 * What kind of tenant this is.
 *
 * Defaulted to 'school', so every existing row is one and no backfill is
 * needed. There is exactly one 'platform' row and a partial unique index
 * says so - two would mean two sets of people who can reach every
 * school, which is the kind of thing that is discovered rather than
 * decided.
 */
ALTER TABLE tenant ADD COLUMN kind text NOT NULL DEFAULT 'school';

ALTER TABLE tenant ADD CONSTRAINT tenant_kind_known
  CHECK (kind IN ('school', 'platform'));

CREATE UNIQUE INDEX tenant_one_platform ON tenant ((kind)) WHERE kind = 'platform';

COMMENT ON COLUMN tenant.kind IS
  'A school, or the single platform tenant whose users are the people who support them.';

-- ------------------------------------------------ opening somebody's school

/*
 * One support session: who opened which school, why, and for how long.
 *
 * A row rather than a claim inside a token, and that is the decision
 * this table exists to express. A token that carried "may act in school
 * X until 14:35" cannot be withdrawn - it is valid until it expires,
 * wherever it has got to. A row can be ended, and every request checks
 * it, so revoking a support session is an UPDATE and takes effect on the
 * next call rather than in fifteen minutes.
 *
 * It lives in the school's own tenant, not the platform's. That is
 * deliberate: this is a record of something done to that school, it is
 * covered by that school's row level security, and it appears in that
 * school's audit trail. A support session a school cannot see is
 * indistinguishable from a breach.
 */
CREATE TABLE impersonation_grant (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),

  -- The school being opened.
  tenant_id     uuid NOT NULL,

  /*
   * The operator, by id and by name.
   *
   * No foreign key, for the same reason audit_event has none: the
   * operator is a user of another tenant, and this record has to stay
   * readable after that account is gone. The label is what a head
   * teacher reads a year later when they ask who was in their data.
   */
  operator_user_id uuid NOT NULL,
  operator_label   text NOT NULL,

  /*
   * Why. Required, and not from a list.
   *
   * A support session with no stated reason is the one nobody can
   * justify afterwards, and a dropdown would produce "Other" on every
   * row. The person opening a school types a sentence.
   */
  reason        text NOT NULL,

  started_at    timestamptz NOT NULL DEFAULT now(),
  /*
   * When it stops working, whatever anybody does.
   *
   * The handoff's own assumption is an hour. It is a column rather than
   * a constant so that a deployment can be stricter, and so that the
   * length of a session that has already happened is a fact in the row
   * rather than whatever the code says today.
   */
  expires_at    timestamptz NOT NULL,
  -- Set when somebody ends it early, by either side.
  ended_at      timestamptz,
  ended_reason  text,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT impersonation_grant_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT impersonation_grant_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT impersonation_grant_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT impersonation_grant_label_present CHECK (btrim(operator_label) <> ''),
  CONSTRAINT impersonation_grant_expires_after_it_starts CHECK (expires_at > started_at),
  -- Ended means ended after it began. Not "and before it expired": a
  -- session closed a second after its expiry is ordinary.
  CONSTRAINT impersonation_grant_ended_after_it_started
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

/*
 * "Is this operator allowed in this school right now", which is the
 * question every impersonated request asks.
 */
CREATE INDEX impersonation_grant_live_idx
  ON impersonation_grant (tenant_id, operator_user_id, expires_at)
  WHERE ended_at IS NULL;

-- "Who has been in our data", the question a school asks.
CREATE INDEX impersonation_grant_history_idx
  ON impersonation_grant (tenant_id, started_at DESC);

COMMENT ON TABLE impersonation_grant IS
  'A platform operator opening a school: who, why, from when, until when. Checked on every impersonated request, and visible to the school.';

-- -------------------------------------------------------------------- RLS

ALTER TABLE impersonation_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE impersonation_grant FORCE  ROW LEVEL SECURITY;

CREATE POLICY impersonation_grant_isolation ON impersonation_grant
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE.
 *
 * "Show me every time somebody from the platform was in our data" is
 * the whole question this table answers, and a deleted grant is the one
 * answer that cannot be given. Ending a session is an UPDATE.
 */
GRANT SELECT, INSERT, UPDATE ON impersonation_grant TO campus_os_app;

-- ------------------------------------------- finding a school before there is one

/*
 * The operator's list of schools, and the one place that crosses tenants.
 *
 * Support cannot pick a school to open without seeing the schools, and
 * row level security correctly shows them none: they are signed into the
 * platform tenant, and that is not a school. This is the third and last
 * exception to "every statement declares its tenant", and it is built
 * like the other two - a SECURITY DEFINER function that takes nothing,
 * returns four columns, and reads one table.
 *
 * What it gives away is the list of schools on this deployment and how
 * recently each was created. Not a student, not a payment, not a name
 * beyond the school's own. Opening one is a separate act that writes a
 * row.
 *
 * It is granted to the application role rather than to a platform role,
 * because Postgres roles are not how this system models people - the
 * API checks that the caller is an operator before it calls this, and
 * that check is testable. What the function guarantees is the blast
 * radius: even called wrongly, it leaks a list of school names.
 */
CREATE FUNCTION app_list_schools()
  RETURNS TABLE (id uuid, slug text, name text, created_at timestamptz)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.slug, t.name, t.created_at
    FROM tenant t
   WHERE t.kind = 'school'
   ORDER BY t.name;
$$;

REVOKE ALL ON FUNCTION app_list_schools() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_list_schools() TO campus_os_app;

COMMENT ON FUNCTION app_list_schools() IS
  'Every school on this deployment, for a platform operator choosing one to open. Reads no other table and returns nothing about anybody inside them.';
