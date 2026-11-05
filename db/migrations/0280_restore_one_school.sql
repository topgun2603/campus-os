-- Restoring one school from a copy of the database. S4-PLT-45.
--
-- A role for the tool, two platform tables, and a permission.
--
-- THE ROLE. ai_school_restore holds a policy on every tenant table that says
-- `tenant_id = app_current_tenant_id()`, so the tool, set to one school, cannot
-- see or write another's row whatever it is told to do. NOLOGIN: the operator
-- connects as the migration role and steps down into it inside the transaction.
-- It holds SELECT and INSERT on audit_event and nothing more: the school's trail
-- is appended to and cannot be overwritten.
--
-- A table added later has no policy for this role until a migration gives it one.
-- The tool checks and refuses, rather than reading such a table as empty.
--
-- THE TABLES. A restore is two operators' decision, and a rehearsal only counts
-- if it is written down. Both belong to the platform tenant.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one role, one policy per tenant
-- table, copies of them on partitions, two empty tables, and platform_restore on
-- the platform tenant and its operator role. No school's row changes.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_school_restore') THEN
    BEGIN
      CREATE ROLE ai_school_restore NOLOGIN NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END;
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ai_school_restore', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO ai_school_restore;
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO ai_school_restore;

-- ---------------------------------------------------------- the two operators

CREATE TABLE school_restore_request (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  -- The school being restored. Not this row's tenant: this row is the platform's.
  target_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  target_name         text NOT NULL,
  restore_point       timestamptz NOT NULL,
  reason              text NOT NULL,
  status              text NOT NULL DEFAULT 'requested',

  requested_by        uuid NOT NULL,
  requested_by_label  text NOT NULL,

  -- The dry run the tool attached: what the approver is agreeing to.
  plan                jsonb,
  plan_fingerprint    text,
  money_changes       integer,
  planned_at          timestamptz,

  approved_by         uuid,
  approved_by_label   text,
  approved_at         timestamptz,
  money_acknowledged  boolean NOT NULL DEFAULT false,

  rejected_reason     text,
  result              jsonb,
  failure             text,
  completed_at        timestamptz,

  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT school_restore_request_status_known
    CHECK (status IN ('requested', 'planned', 'approved', 'rejected', 'completed', 'failed')),
  CONSTRAINT school_restore_request_says_why CHECK (btrim(reason) <> ''),
  CONSTRAINT school_restore_request_requester_same_tenant
    FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_restore_request_approver_same_tenant
    FOREIGN KEY (tenant_id, approved_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  -- The rule in the one place nothing can route around.
  CONSTRAINT school_restore_request_two_operators
    CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT school_restore_request_approved_has_a_plan
    CHECK (status NOT IN ('approved', 'completed') OR (approved_by IS NOT NULL AND plan_fingerprint IS NOT NULL)),
  CONSTRAINT school_restore_request_rejected_says_why
    CHECK (status <> 'rejected' OR btrim(coalesce(rejected_reason, '')) <> '')
);

CREATE INDEX school_restore_request_recent ON school_restore_request (tenant_id, created_at DESC);

CREATE TRIGGER school_restore_request_set_updated_at BEFORE UPDATE ON school_restore_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------- the rehearsals

CREATE TABLE school_restore_rehearsal (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  rehearsed_on       date NOT NULL,
  -- Which proof this is. A throwaway database proves the tool; only a real
  -- point-in-time restore proves we can recover.
  kind               text NOT NULL,
  outcome            text NOT NULL,
  source_label       text NOT NULL,
  tables_checked     integer,
  rows_compared      bigint,
  notes              text,
  recorded_by        uuid NOT NULL,
  recorded_by_label  text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT school_restore_rehearsal_kind_known
    CHECK (kind IN ('throwaway_postgres', 'rds_point_in_time')),
  CONSTRAINT school_restore_rehearsal_outcome_known CHECK (outcome IN ('passed', 'failed')),
  CONSTRAINT school_restore_rehearsal_recorder_same_tenant
    FOREIGN KEY (tenant_id, recorded_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX school_restore_rehearsal_recent ON school_restore_rehearsal (tenant_id, rehearsed_on DESC);

ALTER TABLE school_restore_request   ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_restore_request   FORCE  ROW LEVEL SECURITY;
ALTER TABLE school_restore_rehearsal ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_restore_rehearsal FORCE  ROW LEVEL SECURITY;

CREATE POLICY school_restore_request_isolation ON school_restore_request
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY school_restore_rehearsal_isolation ON school_restore_rehearsal
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON school_restore_request TO ai_school_app;
-- A rehearsal is what happened on a day. It is not edited afterwards.
GRANT SELECT, INSERT ON school_restore_rehearsal TO ai_school_app;

-- --------------------------------------------------------- the role's reach

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname AS name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND NOT c.relispartition
       AND EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
     ORDER BY 1
  LOOP
    EXECUTE format(
      'CREATE POLICY restore_one_school ON %I FOR ALL TO ai_school_restore
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      t.name);
    IF t.name = 'audit_event' THEN
      EXECUTE format('GRANT SELECT, INSERT ON %I TO ai_school_restore', t.name);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ai_school_restore', t.name);
    END IF;
  END LOOP;
END
$$;

-- The partitions say what their parents say (0079).
SELECT app_secure_partitions('audit_event');
SELECT app_secure_partitions('attendance_mark');

-- ------------------------------------------------------------- the permission

UPDATE tenant
   SET modules_enabled = modules_enabled || '["platform_restore"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'platform_restore';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'platform_restore', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
