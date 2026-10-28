-- Plans, dated plan assignments, and the module gate that reads them.
-- S4-API-07 (registered by S4-PLT-01).
--
-- 0009 gave a tenant `modules_enabled` and a function that asks it, and the
-- permission check has asked that function ever since: a module the school
-- does not have is refused whatever its roles say, and /me never offers it.
-- What was missing is the thing that decides the list. Today it is a column a
-- developer edits by hand. This is the commercial layer on top of it:
--
--   plan                  what we sell: a name, a monthly list price, an
--                         optional student cap, and the modules it includes.
--   tenant_plan_change    a school is put on a plan from a date. Insert-only,
--                         so what a school was on last March is still a fact.
--
-- The gate is `app_tenant_has_module`, the one every grant lookup already goes
-- through. It is now an AND of two things: the school's own switch
-- (modules_enabled) and the plan in force. It is never an OR with role_grant
-- and never a substitute for it - a module the plan includes still needs a
-- role_permission cell, and a cell never reaches a module the plan lacks.
--
-- A school with no plan change on file is on no plan: nothing is closed, and
-- every school that exists today behaves exactly as before.
--
-- Both tables live in the PLATFORM tenant, behind the ordinary tenant policy,
-- so a school reads zero rows from either. The gate and the operator's roster
-- cross tenants through SECURITY DEFINER functions that each read one thing,
-- the way app_list_schools (0025) does.

-- ---------------------------------------------------------------------- plan

/*
 * One thing we sell.
 *
 * `key` is the stable handle ("standard"); `name` is what a person reads and
 * may be edited. Money is paise in a bigint, never a float. The price is a
 * LIST price per month: nothing here is an invoice, a discount, a contract or
 * a tax, and the MRR the console shows is the sum of these and says so.
 *
 * `modules` is the explicit list of module keys the plan includes. There is no
 * "all" shorthand: a plan that silently included a module added next year is
 * a plan whose price nobody agreed to.
 *
 * `student_cap` is recorded and shown. Nothing enforces it yet.
 */
CREATE TABLE plan (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  key           text NOT NULL,
  name          text NOT NULL,
  monthly_paise bigint NOT NULL DEFAULT 0,
  student_cap   int,
  modules       jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- retired: no school can be put on it any more; schools already on it stay.
  state         text NOT NULL DEFAULT 'active',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT plan_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT plan_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT plan_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT plan_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT plan_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT plan_price_not_negative CHECK (monthly_paise >= 0),
  CONSTRAINT plan_student_cap_positive CHECK (student_cap IS NULL OR student_cap > 0),
  CONSTRAINT plan_modules_shape CHECK (jsonb_typeof(modules) = 'array'),
  CONSTRAINT plan_state_known CHECK (state IN ('active', 'retired'))
);

CREATE TRIGGER plan_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON plan
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER plan_touch BEFORE UPDATE ON plan
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------- tenant_plan_change

/*
 * A school is put on a plan, from a moment.
 *
 * The plan in force for a school is its latest row whose effective_from has
 * passed. A row in the future is a scheduled change: nothing applies it, the
 * gate simply starts to read it when the moment arrives, so there is no job
 * that can fail to run.
 *
 * Insert-only. Changing one's mind is a new row at a later moment. Two rows
 * for one school at one moment would make "the plan in force" ambiguous, so
 * the second loses on a unique key - that is also what makes a double click
 * on "change plan" safe.
 *
 * `school_id` is a school, not the platform and not an open tenant (checked
 * below). It names the school; `tenant_id` is where the row lives - the
 * platform - so a school's own session reads nothing of it.
 *
 * `acknowledged_modules` records the modules this change closed while the
 * school still held data in them, and that the operator said so. The data is
 * never deleted by a plan change; it waits, unreachable, for an upgrade.
 */
CREATE TABLE tenant_plan_change (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  school_id             uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  plan_id               uuid NOT NULL,
  effective_from        timestamptz NOT NULL,
  reason                text NOT NULL,
  acknowledged_modules  jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- A user of the platform tenant, by id and by name, as the other platform
  -- records do it: no foreign key, so it stays readable when the account goes.
  assigned_by           uuid NOT NULL,
  assigned_by_label     text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tenant_plan_change_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT tenant_plan_change_plan_fk
    FOREIGN KEY (tenant_id, plan_id) REFERENCES plan (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT tenant_plan_change_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT tenant_plan_change_one_per_moment UNIQUE (school_id, effective_from),
  CONSTRAINT tenant_plan_change_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT tenant_plan_change_label_present CHECK (btrim(assigned_by_label) <> ''),
  CONSTRAINT tenant_plan_change_acknowledged_shape CHECK (jsonb_typeof(acknowledged_modules) = 'array')
);

CREATE INDEX tenant_plan_change_school_idx ON tenant_plan_change (school_id, effective_from DESC);

CREATE FUNCTION tenant_plan_change_for_a_school() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE actual text;
BEGIN
  SELECT kind INTO actual FROM tenant WHERE id = NEW.school_id;
  IF actual IS DISTINCT FROM 'school' THEN
    RAISE EXCEPTION 'A plan is assigned to a school, not to a tenant of kind %', coalesce(actual, 'an unknown one')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tenant_plan_change_in_platform_tenant
  BEFORE INSERT ON tenant_plan_change
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER tenant_plan_change_for_a_school
  BEFORE INSERT ON tenant_plan_change
  FOR EACH ROW EXECUTE FUNCTION tenant_plan_change_for_a_school();

-- ---------------------------------------------------------------------- RLS

ALTER TABLE plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan FORCE  ROW LEVEL SECURITY;
CREATE POLICY plan_isolation ON plan
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a plan a school was ever on stays; retiring it is a state.
GRANT SELECT, INSERT, UPDATE ON plan TO ai_school_app;

ALTER TABLE tenant_plan_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_plan_change FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_plan_change_isolation ON tenant_plan_change
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON tenant_plan_change TO ai_school_app;

COMMENT ON TABLE plan IS
  'What the platform sells: price, optional student cap, included modules. In the platform tenant. S4-API-07.';
COMMENT ON TABLE tenant_plan_change IS
  'A school put on a plan from a moment. Insert-only; the latest row whose moment has passed is in force. In the platform tenant. S4-API-07.';

-- ------------------------------------------------------------- the gate

/*
 * The modules the plan in force allows a school, or NULL when the school has
 * no plan on file (which closes nothing).
 *
 * SECURITY DEFINER because the rows are the platform's and the caller is a
 * school: it reads two tables, takes a tenant id, and returns the module list
 * of that tenant's own plan - which the school's users may know. It is
 * granted to the application role like app_tenant_has_module, which calls it.
 */
CREATE FUNCTION app_tenant_plan_modules(p_tenant_id uuid) RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT p.modules
    FROM tenant_plan_change c
    JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id
   WHERE c.school_id = p_tenant_id
     AND c.effective_from <= now()
   ORDER BY c.effective_from DESC
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION app_tenant_plan_modules(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_tenant_plan_modules(uuid) TO ai_school_app;

/*
 * Whether the plan, and only the plan, has closed a module for a school.
 * What the API asks to say WHY a call was refused.
 */
CREATE FUNCTION app_tenant_plan_closes(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(NOT (app_tenant_plan_modules(p_tenant_id) ? p_module), false)
$$;

REVOKE ALL ON FUNCTION app_tenant_plan_closes(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_tenant_plan_closes(uuid, text) TO ai_school_app;

/*
 * The one gate, now asking the plan as well.
 *
 * CREATE OR REPLACE keeps the grant, the signature and every caller. The
 * school's own switch AND the plan: a module is reachable only when both say
 * yes. NULL from the plan (no plan on file) is "no opinion", so a school that
 * has never been put on a plan is exactly as before.
 */
CREATE OR REPLACE FUNCTION app_tenant_has_module(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(
    (SELECT (t.modules_enabled IS NULL OR t.modules_enabled ? p_module)
            AND coalesce(app_tenant_plan_modules(t.id) ? p_module, true)
       FROM tenant t WHERE t.id = p_tenant_id),
    false
  )
$$;

-- ------------------------------------------------------ the operator's roster

/*
 * Every school with the switch it carries, for the platform console.
 *
 * Built like app_list_schools (0025): no arguments, one table, columns that
 * are the school's own commercial configuration. No student, no payment, no
 * person. The API checks that the caller is a platform operator holding the
 * cell before calling it.
 */
CREATE FUNCTION app_platform_school_roster()
  RETURNS TABLE (id uuid, slug text, name text, created_at timestamptz, modules_enabled jsonb)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.slug, t.name, t.created_at, t.modules_enabled
    FROM tenant t
   WHERE t.kind = 'school'
   ORDER BY t.name, t.id
$$;

REVOKE ALL ON FUNCTION app_platform_school_roster() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_roster() TO ai_school_app;

/*
 * Whether a school holds any rows behind a module. A boolean, not a count and
 * not a row, so the console can warn before a downgrade without reading a
 * school's data. Modules with no table of their own (transport, roles_audit)
 * answer false: there is nothing a plan change could strand.
 */
CREATE FUNCTION app_school_holds_data(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  relation text;
  found boolean;
BEGIN
  relation := CASE p_module
    WHEN 'student_records'      THEN 'student'
    WHEN 'attendance'           THEN 'attendance_mark'
    WHEN 'exams_grading'        THEN 'exam_mark'
    WHEN 'fee_structure'        THEN 'fee_structure'
    WHEN 'invoicing_payments'   THEN 'invoice'
    WHEN 'staff_hr_payroll'     THEN 'staff'
    WHEN 'ai_student_insights'  THEN 'ai_proposal'
    WHEN 'smart_lms'            THEN 'course'
    WHEN 'learning_progress'    THEN 'content_progress'
    WHEN 'course_purchases'     THEN 'course_order'
    WHEN 'fee_payments'         THEN 'payment'
    WHEN 'homework_submissions' THEN 'homework_submission'
    WHEN 'library'              THEN 'library_title'
    WHEN 'hostel'               THEN 'hostel_allotment'
    WHEN 'facilities'           THEN 'facility_booking'
    WHEN 'events'               THEN 'school_event'
    ELSE NULL
  END;
  IF relation IS NULL THEN RETURN false; END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE tenant_id = $1)', relation)
     INTO found USING p_tenant_id;
  RETURN found;
END;
$$;

REVOKE ALL ON FUNCTION app_school_holds_data(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_school_holds_data(uuid, text) TO ai_school_app;
