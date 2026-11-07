-- Renewals (owner, 2026-11-02, S4-PLT-27).
--
-- 1. A notice to one school. platform_announcement gains school_id: null is
--    every school, as before; set, only that school sees the banner. It is how
--    the platform reminds a school its renewal is due (and, later, that an
--    invoice is overdue) while there is no email sender. A school still learns
--    nothing about any other school's notices: app_live_announcements now
--    filters on the caller.
--
-- 2. platform_renewal_touch: the outreach log for a school's renewal -
--    contacted, committed, at risk, lost, or a note - in the platform tenant,
--    appended to and never edited.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one nullable column (existing
-- announcements stay for every school), replaces one function with a stricter
-- one, adds one empty table.

ALTER TABLE platform_announcement
  ADD COLUMN school_id uuid REFERENCES tenant (id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION app_live_announcements()
  RETURNS TABLE (id uuid, title text, body text, tone text, starts_at timestamptz, ends_at timestamptz)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT a.id, a.title, a.body, a.tone, a.starts_at, a.ends_at
    FROM platform_announcement a
   WHERE a.withdrawn_at IS NULL
     AND a.starts_at <= now()
     AND (a.ends_at IS NULL OR a.ends_at > now())
     AND app_current_tenant_id() IS NOT NULL
     AND (a.school_id IS NULL OR a.school_id = app_current_tenant_id())
   ORDER BY a.starts_at DESC
   LIMIT 5
$$;

CREATE TABLE platform_renewal_touch (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  school_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  renewal_on  date NOT NULL,
  outcome     text NOT NULL,
  note        text NOT NULL DEFAULT '',
  by_label    text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_renewal_touch_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_renewal_touch_outcome_known
    CHECK (outcome IN ('contacted', 'committed', 'at_risk', 'lost', 'reminded', 'note')),
  CONSTRAINT platform_renewal_touch_note_length CHECK (length(note) <= 1000),
  CONSTRAINT platform_renewal_touch_note_for_a_note CHECK (outcome <> 'note' OR btrim(note) <> '')
);

CREATE INDEX platform_renewal_touch_latest ON platform_renewal_touch (tenant_id, school_id, at DESC);

CREATE TRIGGER platform_renewal_touch_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_renewal_touch
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_renewal_touch ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_renewal_touch FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_renewal_touch_isolation ON platform_renewal_touch
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON platform_renewal_touch TO campus_os_app;
CREATE POLICY platform_renewal_touch_owner_reads ON platform_renewal_touch
  FOR SELECT TO CURRENT_USER
  USING (true);
