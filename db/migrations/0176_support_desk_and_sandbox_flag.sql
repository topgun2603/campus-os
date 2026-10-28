-- The support desk, and the flag that says which tenants are sandboxes.
-- S4-API-22 (registered by S4-PLT-02).
--
-- A school raises a ticket from its own console; the platform's operators
-- triage, assign, reply and close it. And a tenant that exists to be played
-- with - the demo school - can be put back to its seed data by an operator,
-- which must be impossible for any other tenant.
--
-- THE TICKET LIVES IN THE SCHOOL
--
--   support_ticket          one request for help: a subject, a category, a
--                           priority, a status, who raised it, who it is
--                           assigned to.
--   support_message         what was said on it, by the school or by the
--                           platform. Insert-only: a thread is a record.
--
-- Both carry the school's tenant_id and the ordinary tenant policy, so a
-- school reads its own tickets and zero rows of any other school's - the
-- floor is the database, not a WHERE in the API. There is no branch_id: help
-- is asked for by the school, not by a campus (ai_addon_switch, 0135, is the
-- same). The operator's side opens a transaction in the school's tenant, as
-- the add-on switch does, and every change lands in that school's audit trail
-- under the operator's name, in the same transaction.
--
-- The one thing a school's tenant cannot give the platform is a queue across
-- schools. app_platform_support_queue answers it: the ticket headers (no
-- message text), for a caller in the platform tenant and for nobody else.
--
-- THE SANDBOX FLAG
--
-- tenant.is_sandbox. It is fixed at the moment the tenant is created: a
-- trigger refuses any change to it afterwards. So the application role - the
-- only role the API connects as - can never flag a real school as a sandbox,
-- and an operator cannot unlock a reset by flagging first. The flag is set by
-- whoever provisions the tenant (the seed script does, for the demo school),
-- and a platform or open-learning tenant can never carry it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds tenant.is_sandbox, false everywhere except the demo school the seed
--     builds (slug greenwood-public), if this database has it.
--   * Creates the two tables, their policies and grants, and one definer.
--     No existing row changes.

-- ------------------------------------------------------------ the flag

ALTER TABLE tenant NO FORCE ROW LEVEL SECURITY;

ALTER TABLE tenant ADD COLUMN is_sandbox boolean NOT NULL DEFAULT false;
ALTER TABLE tenant ADD CONSTRAINT tenant_sandbox_is_a_school
  CHECK (NOT is_sandbox OR kind = 'school');

UPDATE tenant SET is_sandbox = true WHERE slug = 'greenwood-public' AND kind = 'school';

ALTER TABLE tenant FORCE ROW LEVEL SECURITY;

CREATE FUNCTION tenant_sandbox_flag_is_fixed() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.is_sandbox IS DISTINCT FROM OLD.is_sandbox THEN
    RAISE EXCEPTION 'Whether a tenant is a sandbox is fixed when it is created.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tenant_sandbox_flag_is_fixed
  BEFORE UPDATE OF is_sandbox ON tenant
  FOR EACH ROW EXECUTE FUNCTION tenant_sandbox_flag_is_fixed();

COMMENT ON COLUMN tenant.is_sandbox IS
  'A demo or sandbox school that the platform may reset to its seed data. Fixed at creation. S4-API-22.';

-- ------------------------------------------------------------ the ticket

CREATE TABLE support_ticket (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  -- What a person quotes on the phone: 1, 2, 3 ... within the school.
  number            int NOT NULL,
  subject           text NOT NULL,
  category          text NOT NULL DEFAULT 'other',
  priority          text NOT NULL DEFAULT 'normal',
  status            text NOT NULL DEFAULT 'open',
  -- A user of the school, by id and by name: no foreign key, so the ticket
  -- stays readable when the account goes (audit_event does the same).
  raised_by         uuid NOT NULL,
  raised_by_label   text NOT NULL,
  -- A user of the platform tenant. By id and name, never a foreign key.
  assigned_to       uuid,
  assigned_to_label text,
  last_activity_at  timestamptz NOT NULL DEFAULT now(),
  closed_at         timestamptz,
  closed_by_label   text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT support_ticket_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT support_ticket_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT support_ticket_subject_present CHECK (btrim(subject) <> '' AND char_length(subject) <= 200),
  CONSTRAINT support_ticket_category_known
    CHECK (category IN ('billing', 'bug', 'how_to', 'data', 'other')),
  CONSTRAINT support_ticket_priority_known CHECK (priority IN ('low', 'normal', 'urgent')),
  CONSTRAINT support_ticket_status_known
    CHECK (status IN ('open', 'in_progress', 'waiting_on_school', 'closed')),
  CONSTRAINT support_ticket_closed_together
    CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  CONSTRAINT support_ticket_assignee_named
    CHECK ((assigned_to IS NULL) = (assigned_to_label IS NULL))
);

CREATE INDEX support_ticket_school_idx ON support_ticket (tenant_id, last_activity_at DESC);
CREATE INDEX support_ticket_queue_idx ON support_ticket (last_activity_at DESC);

CREATE TRIGGER support_ticket_touch BEFORE UPDATE ON support_ticket
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------- the thread

CREATE TABLE support_message (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  ticket_id     uuid NOT NULL,
  -- Who spoke: the school, or the platform's support.
  side          text NOT NULL,
  author_id     uuid NOT NULL,
  author_label  text NOT NULL,
  body          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT support_message_ticket_same_tenant
    FOREIGN KEY (tenant_id, ticket_id) REFERENCES support_ticket (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT support_message_side_known CHECK (side IN ('school', 'operator')),
  CONSTRAINT support_message_body_present CHECK (btrim(body) <> '' AND char_length(body) <= 5000)
);

CREATE INDEX support_message_thread_idx ON support_message (tenant_id, ticket_id, created_at, id);

-- ---------------------------------------------------------------- RLS

ALTER TABLE support_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_ticket FORCE  ROW LEVEL SECURITY;
CREATE POLICY support_ticket_isolation ON support_ticket
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- A ticket is closed, never deleted.
GRANT SELECT, INSERT, UPDATE ON support_ticket TO ai_school_app;

ALTER TABLE support_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_message FORCE  ROW LEVEL SECURITY;
CREATE POLICY support_message_isolation ON support_message
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON support_message TO ai_school_app;

COMMENT ON TABLE support_ticket IS
  'A school''s request for help, in the school''s own tenant. The platform''s queue reads it through app_platform_support_queue. S4-API-22.';
COMMENT ON TABLE support_message IS
  'What was said on a ticket, by the school or the platform. Insert-only. S4-API-22.';

-- -------------------------------------------------- the operator's queue

/*
 * Every school's ticket headers, most recently active first, for the
 * platform console.
 *
 * SECURITY DEFINER because the rows are the schools' and the caller is the
 * platform. It returns headers only - no message text - and returns no row at
 * all unless the caller's own tenant is the platform: the zero rows a missing
 * filter means everywhere else. An owner that is not a superuser reads
 * support_ticket through the policy below, which holds to the same test.
 */
CREATE POLICY support_ticket_owner_reads_queue ON support_ticket
  FOR SELECT TO CURRENT_USER
  USING (EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform'));

CREATE FUNCTION app_platform_support_queue(p_limit int)
  RETURNS TABLE (
    id uuid, school_id uuid, school_name text, school_slug text, number int, subject text,
    category text, priority text, status text, raised_by_label text,
    assigned_to uuid, assigned_to_label text,
    last_activity_at timestamptz, created_at timestamptz
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT s.id, s.tenant_id, t.name, t.slug, s.number, s.subject,
         s.category, s.priority, s.status, s.raised_by_label,
         s.assigned_to, s.assigned_to_label,
         s.last_activity_at, s.created_at
    FROM support_ticket s
    JOIN tenant t ON t.id = s.tenant_id
   WHERE EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY s.last_activity_at DESC, s.id
   LIMIT least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

REVOKE ALL ON FUNCTION app_platform_support_queue(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_support_queue(int) TO ai_school_app;
