-- Following up overdue platform invoices (owner, 2026-11-02, S4-PLT-32).
--
-- platform_dunning_policy: one row - remind a school once its oldest unpaid
-- invoice is this many days past due, again every so many days, and propose
-- suspending it after so many; and whether the reminders go out on their own.
-- Suspension is never automatic: a person confirms it.
--
-- platform_dunning_event: what was done about a school's overdue invoices -
-- reminded (by hand or on schedule), snoozed with a note, suspended - in the
-- platform tenant, appended to and never edited.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables.

CREATE TABLE platform_dunning_policy (
  tenant_id            uuid PRIMARY KEY,
  branch_id            uuid NOT NULL,
  remind_after_days    integer NOT NULL DEFAULT 3,
  remind_every_days    integer NOT NULL DEFAULT 7,
  suspend_after_days   integer NOT NULL DEFAULT 45,
  auto_remind          boolean NOT NULL DEFAULT false,
  updated_by_label     text NOT NULL,
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_dunning_policy_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_dunning_policy_days_sane CHECK (
    remind_after_days BETWEEN 0 AND 365 AND remind_every_days BETWEEN 1 AND 90
    AND suspend_after_days BETWEEN 1 AND 365 AND suspend_after_days > remind_after_days
  )
);

CREATE TRIGGER platform_dunning_policy_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_dunning_policy
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_dunning_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_dunning_policy FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_dunning_policy_isolation ON platform_dunning_policy
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_dunning_policy TO ai_school_app;
CREATE POLICY platform_dunning_policy_owner_reads ON platform_dunning_policy
  FOR SELECT TO CURRENT_USER USING (true);

CREATE TABLE platform_dunning_event (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  school_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  kind        text NOT NULL,
  overdue_paise bigint NOT NULL,
  days_overdue  integer NOT NULL,
  note        text NOT NULL DEFAULT '',
  snooze_until timestamptz,
  automatic   boolean NOT NULL DEFAULT false,
  by_label    text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_dunning_event_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_dunning_event_kind_known CHECK (kind IN ('reminded', 'snoozed', 'suspended')),
  CONSTRAINT platform_dunning_event_snooze_whole CHECK ((kind = 'snoozed') = (snooze_until IS NOT NULL)),
  CONSTRAINT platform_dunning_event_snooze_says_why CHECK (kind <> 'snoozed' OR btrim(note) <> ''),
  CONSTRAINT platform_dunning_event_amounts_sane CHECK (overdue_paise >= 0 AND days_overdue >= 0)
);

CREATE INDEX platform_dunning_event_latest ON platform_dunning_event (tenant_id, school_id, at DESC);

CREATE TRIGGER platform_dunning_event_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_dunning_event
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_dunning_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_dunning_event FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_dunning_event_isolation ON platform_dunning_event
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON platform_dunning_event TO ai_school_app;
CREATE POLICY platform_dunning_event_owner_reads ON platform_dunning_event
  FOR SELECT TO CURRENT_USER USING (true);
