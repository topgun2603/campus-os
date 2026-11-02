-- Support response times and satisfaction (owner, 2026-11-02, S4-PLT-33).
--
-- 1. support_ticket gains a rating: 1 to 5, with an optional comment, given
--    by the school once the ticket is closed, once.
-- 2. platform_support_target: how fast the platform means to reply to and to
--    resolve a ticket of each priority. No row is the default the API holds.
-- 3. app_platform_support_times(from, to): every ticket raised in a range,
--    with when it was raised, first answered by an operator, and closed, and
--    its rating - to a caller in the platform tenant only. No message text.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds three nullable columns to
-- support_ticket (no ticket is rated), one empty table, one function.

ALTER TABLE support_ticket
  ADD COLUMN rating smallint,
  ADD COLUMN rating_comment text,
  ADD COLUMN rated_at timestamptz,
  ADD CONSTRAINT support_ticket_rating_range CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  ADD CONSTRAINT support_ticket_rating_whole CHECK ((rating IS NULL) = (rated_at IS NULL) AND (rating IS NOT NULL OR rating_comment IS NULL)),
  ADD CONSTRAINT support_ticket_rated_when_closed CHECK (rating IS NULL OR status = 'closed'),
  ADD CONSTRAINT support_ticket_rating_comment_length CHECK (rating_comment IS NULL OR length(rating_comment) <= 1000);

CREATE TABLE platform_support_target (
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  priority    text NOT NULL,
  first_reply_minutes integer NOT NULL,
  resolve_minutes     integer NOT NULL,
  updated_by_label    text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, priority),
  CONSTRAINT platform_support_target_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_support_target_priority_known CHECK (priority IN ('low', 'normal', 'urgent')),
  CONSTRAINT platform_support_target_sane CHECK (
    first_reply_minutes BETWEEN 5 AND 43200 AND resolve_minutes BETWEEN 15 AND 129600 AND resolve_minutes >= first_reply_minutes
  )
);

CREATE TRIGGER platform_support_target_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_support_target
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_support_target ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_support_target FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_support_target_isolation ON platform_support_target
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_support_target TO ai_school_app;
CREATE POLICY platform_support_target_owner_reads ON platform_support_target
  FOR SELECT TO CURRENT_USER USING (true);

CREATE POLICY support_ticket_owner_times ON support_ticket FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY support_message_owner_times ON support_message FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_support_times(range_from timestamptz, range_to timestamptz)
  RETURNS TABLE (
    ticket_id uuid, tenant_id uuid, school text, number integer, subject text, priority text, category text, status text,
    assigned_to_label text, created_at timestamptz, first_reply_at timestamptz, closed_at timestamptz,
    rating smallint, rating_comment text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT s.id, s.tenant_id, t.name, s.number, s.subject, s.priority, s.category, s.status,
         s.assigned_to_label, s.created_at,
         (SELECT min(m.created_at) FROM support_message m
           WHERE m.tenant_id = s.tenant_id AND m.ticket_id = s.id AND m.side = 'operator'),
         s.closed_at, s.rating, s.rating_comment
    FROM support_ticket s
    JOIN tenant t ON t.id = s.tenant_id
   WHERE s.created_at >= range_from AND s.created_at < range_to
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY s.created_at
$$;

COMMENT ON FUNCTION app_platform_support_times(timestamptz, timestamptz) IS
  'Tickets raised in a range: raised, first answered, closed, rated. Platform only. S4-PLT-33.';
REVOKE ALL ON FUNCTION app_platform_support_times(timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_support_times(timestamptz, timestamptz) TO ai_school_app;
