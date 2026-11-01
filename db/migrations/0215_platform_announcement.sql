-- Announcements from the platform to every school (owner, 2026-11-01:
-- "announcements to schools: maintenance notices, new features and release
-- notes, shown as a banner in school consoles", S4-PLT-17).
--
-- The platform writes them in its own tenant, under its own policy, audited
-- there. A school reads only what is live - published, started, not ended,
-- not withdrawn - through one definer that returns the words and nothing
-- else: not who wrote it, not what was withdrawn, not what is scheduled.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table and one
-- function. No row changes.

CREATE TABLE platform_announcement (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  -- How the banner looks: a notice, planned downtime, or something new.
  tone        text NOT NULL DEFAULT 'info',
  starts_at   timestamptz NOT NULL DEFAULT now(),
  ends_at     timestamptz,
  -- Ended early by an operator; the row stays for the trail.
  withdrawn_at timestamptz,
  created_by_label text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_announcement_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_announcement_title_present CHECK (btrim(title) <> '' AND length(title) <= 120),
  CONSTRAINT platform_announcement_body_present CHECK (btrim(body) <> '' AND length(body) <= 1000),
  CONSTRAINT platform_announcement_tone_known CHECK (tone IN ('info', 'maintenance', 'feature')),
  CONSTRAINT platform_announcement_ends_after_start CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT platform_announcement_label_present CHECK (btrim(created_by_label) <> '')
);

CREATE INDEX platform_announcement_live ON platform_announcement (starts_at DESC) WHERE withdrawn_at IS NULL;

CREATE TRIGGER platform_announcement_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_announcement
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_announcement ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_announcement FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_announcement_isolation ON platform_announcement
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: withdrawing one is a column.
GRANT SELECT, INSERT, UPDATE ON platform_announcement TO ai_school_app;

-- The owner reads every live one for any caller, through the function below.
CREATE POLICY platform_announcement_owner_reads ON platform_announcement
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_live_announcements()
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
   ORDER BY a.starts_at DESC
   LIMIT 5
$$;

COMMENT ON FUNCTION app_live_announcements() IS
  'The platform''s live announcements, for any signed-in tenant: the words, the tone and when. S4-PLT-17.';

REVOKE ALL ON FUNCTION app_live_announcements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_live_announcements() TO ai_school_app;
