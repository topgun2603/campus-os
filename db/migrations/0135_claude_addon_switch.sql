-- The Claude add-on: the platform switches it on or off from a date, the
-- school chooses the model and a monthly cap. S4-API-03.
--
-- 0119 built ai_addon_setting as one row per school - `claude_enabled` and
-- `claude_tier` - read by the AI gateway and written by nobody. ADR 0016 and
-- ADR 0017 split the two halves between two people:
--
--   * Switching it on is a billing act, and the platform's. It happens from a
--     moment (a contract starts on the 1st), and switching it off happens the
--     same way. That is a history, not a boolean: what was a school paying for
--     last March is a question a bill dispute asks.
--   * Which model, and how much a month at most, is the school's choice, made
--     by whoever holds its claude_addon cell (0136).
--
-- So the boolean leaves ai_addon_setting and becomes ai_addon_switch: an
-- insert-only list of "on" and "off" from a moment, per school. What is in
-- force is the latest row whose moment has passed - the same rule as
-- tenant_plan_change (0128), so there is no job that can fail to run.
--
-- **Where the rows live.** In the school's own tenant, not the platform's.
-- The gateway reads whether a school bought the add-on "through the existing
-- path": as ai_school_ai, under a SELECT policy keyed on the transaction's
-- tenant (0119). It holds no SECURITY DEFINER function and must not
-- (db/test/ai-proposal.test.mjs), so a platform-tenant row would be
-- invisible to it. A school-tenant row is readable by the gateway and by the
-- school - who can see what it has been switched on for - and by no one else.
--
-- **Who writes them.** ai_school_app holds INSERT under the tenant policy,
-- so a write has to be made inside the school's transaction, which only the
-- platform route does (`mutateAsTenant` with the school's id, after
-- PlatformPermissionGuard has checked the platform_ai_addon cell). No school
-- route writes this table; claude-addon-api.test.mjs proves a school
-- principal holding every cell cannot. No UPDATE, no DELETE: correcting a
-- switch is a later switch.
--
-- **The gate.** `app_tenant_has_module(t, 'claude_addon')` answers from this
-- table and from nothing else: an add-on is bought beside a plan, not inside
-- one, so neither the plan nor modules_enabled speaks for it. That keeps the
-- API (which asks the gate) and the gateway (which reads the switch) giving
-- the same answer, and keeps it one gate with one more flag rather than a
-- second gate.
--
-- **The cap.** ai_addon_setting gains monthly_cap_usd. Cost is already
-- recorded on every proposal (0119: cost_usd, at list price, in US dollars),
-- so a month's spend is a sum; the cap is in the same unit because there is
-- no exchange rate anywhere in this product to convert it with. The month is
-- the Indian calendar month (Asia/Kolkata), app_billing_month_start().
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates ai_addon_switch. Every ai_addon_setting row with
--     claude_enabled = true becomes one "on" switch from the moment it was
--     last changed, labelled as carried over by this migration; a false row
--     needs no switch (no switch is off).
--   * Drops ai_addon_setting.claude_enabled. A column that no longer decides
--     anything would be read by somebody, sooner or later, as if it did.
--   * Adds ai_addon_setting.monthly_cap_usd, NULL (no cap) on existing rows.
--   * Gives ai_school_app INSERT and UPDATE on ai_addon_setting (the school's
--     choice) and SELECT, INSERT on ai_addon_switch; ai_school_ai SELECT on
--     ai_addon_switch. The AI role still writes ai_proposal and nothing else.
--   * Replaces app_tenant_has_module, keeping its signature and every caller.

-- --------------------------------------------------------- the switch

CREATE TABLE ai_addon_switch (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  /*
   * The school. No branch_id, for 0119's reason: the add-on is bought by the
   * school, and a campus does not have a different contract.
   */
  tenant_id         uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  enabled           boolean NOT NULL,
  effective_from    timestamptz NOT NULL,
  reason            text NOT NULL,
  -- A platform operator, by id and by name, as tenant_plan_change records
  -- one: no foreign key (the user is in the platform tenant), so it stays
  -- readable when the account goes.
  switched_by       uuid,
  switched_by_label text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  -- Two switches at one moment would make "in force" ambiguous; the second
  -- loses, which is also what makes a double click safe.
  CONSTRAINT ai_addon_switch_one_per_moment UNIQUE (tenant_id, effective_from),
  CONSTRAINT ai_addon_switch_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT ai_addon_switch_label_present CHECK (btrim(switched_by_label) <> '')
);

CREATE INDEX ai_addon_switch_in_force ON ai_addon_switch (tenant_id, effective_from DESC);

-- A school's add-on, never the platform's or an open learner's.
CREATE TRIGGER ai_addon_switch_in_school
  BEFORE INSERT ON ai_addon_switch
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

COMMENT ON TABLE ai_addon_switch IS
  'The Claude add-on switched on or off for a school from a moment, by the platform. Insert-only; the latest row whose moment has passed is in force; none is off. S4-API-03.';

ALTER TABLE ai_addon_switch ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_addon_switch FORCE  ROW LEVEL SECURITY;

CREATE POLICY ai_addon_switch_isolation ON ai_addon_switch
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY ai_addon_switch_ai_read ON ai_addon_switch
  FOR SELECT TO ai_school_ai
  USING (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON ai_addon_switch TO ai_school_app;
GRANT SELECT ON ai_addon_switch TO ai_school_ai;

-- -------------------------------------------- carry the boolean over

-- 0072: the owner sees no row of a FORCEd table. This transaction only.
ALTER TABLE ai_addon_setting NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_addon_switch  NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant           NO FORCE ROW LEVEL SECURITY;

INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, switched_by, switched_by_label)
SELECT s.tenant_id, true, s.updated_at,
       'On before the add-on had a route: carried over from ai_addon_setting.claude_enabled',
       NULL, 'migration 0135'
  FROM ai_addon_setting s
  JOIN tenant t ON t.id = s.tenant_id AND t.kind = 'school'
 WHERE s.claude_enabled;

ALTER TABLE ai_addon_setting FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_addon_switch  FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant           FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------ the school's choice

ALTER TABLE ai_addon_setting DROP COLUMN claude_enabled;

ALTER TABLE ai_addon_setting
  ADD COLUMN monthly_cap_usd numeric(10, 2),
  ADD CONSTRAINT ai_addon_setting_cap_positive
    CHECK (monthly_cap_usd IS NULL OR monthly_cap_usd > 0);

COMMENT ON TABLE ai_addon_setting IS
  'The school''s choice for the Claude add-on: the tier (NULL is Sonnet) and an optional monthly cap in US dollars. Whether it is bought is ai_addon_switch.';
COMMENT ON COLUMN ai_addon_setting.monthly_cap_usd IS
  'At most this much a calendar month (Asia/Kolkata), summed from ai_proposal.cost_usd. NULL is no cap.';

-- The school writes its own row (tier and cap), under 0119's tenant policy.
GRANT INSERT, UPDATE ON ai_addon_setting TO ai_school_app;

-- A month's spend, summed by the gateway before every paid call and by the
-- API for the school's screen, without scanning every proposal ever filed.
CREATE INDEX ai_proposal_paid_by_month
  ON ai_proposal (tenant_id, created_at)
  WHERE cost_usd IS NOT NULL;

-- --------------------------------------------------- the billing month

/*
 * The start of the current calendar month in India, as a moment. One
 * definition, used by the gateway and the API alike, so the cap and the
 * screen never disagree about which month it is. Invoker rights: it reads no
 * table.
 */
CREATE FUNCTION app_billing_month_start() RETURNS timestamptz
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
$$;

GRANT EXECUTE ON FUNCTION app_billing_month_start() TO ai_school_app, ai_school_ai;

-- ------------------------------------------------------------ the gate

/*
 * Whether the add-on is switched on for a school now: the latest switch whose
 * moment has passed says on. No switch is off (owner decision G3).
 *
 * Invoker rights, like app_tenant_has_module which calls it: the gate is
 * asked about a school from inside that school's transaction, where the
 * tenant policy shows its own switches. Asked from any other tenant it sees
 * no row and answers off - zero rows, never another school's answer. The AI
 * role reads the table itself, under its own policy, in store.py.
 */
CREATE FUNCTION app_tenant_claude_on(p_tenant_id uuid) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(
    (SELECT w.enabled
       FROM ai_addon_switch w
      WHERE w.tenant_id = p_tenant_id
        AND w.effective_from <= now()
      ORDER BY w.effective_from DESC
      LIMIT 1),
    false
  )
$$;

REVOKE ALL ON FUNCTION app_tenant_claude_on(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_tenant_claude_on(uuid) TO ai_school_app;

/*
 * The one gate, with the add-on as one more flag in it.
 *
 * Every module but claude_addon: exactly as 0128 - the school's switch AND
 * the plan in force. claude_addon: the platform's add-on switch, and only
 * that. CREATE OR REPLACE keeps the grant, the signature and every caller.
 */
CREATE OR REPLACE FUNCTION app_tenant_has_module(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE
    WHEN p_module = 'claude_addon' THEN
      EXISTS (SELECT 1 FROM tenant t WHERE t.id = p_tenant_id) AND app_tenant_claude_on(p_tenant_id)
    ELSE coalesce(
      (SELECT (t.modules_enabled IS NULL OR t.modules_enabled ? p_module)
              AND coalesce(app_tenant_plan_modules(t.id) ? p_module, true)
         FROM tenant t WHERE t.id = p_tenant_id),
      false
    )
  END
$$;
