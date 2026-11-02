-- An internal note is not an answer (S4-PLT-35 on S4-PLT-33).
--
-- app_platform_support_times took a ticket's first operator message as its
-- first reply. Once operators could write internal notes (0233), a note -
-- which the school never sees - counted as answering it, so a ticket nobody
-- had replied to read as answered and was never flagged late. The first reply
-- is now the first operator message the school can see.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: replaces one function. No row
-- changes.

CREATE OR REPLACE FUNCTION app_platform_support_times(range_from timestamptz, range_to timestamptz)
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
           WHERE m.tenant_id = s.tenant_id AND m.ticket_id = s.id AND m.side = 'operator' AND NOT m.internal),
         s.closed_at, s.rating, s.rating_comment
    FROM support_ticket s
    JOIN tenant t ON t.id = s.tenant_id
   WHERE s.created_at >= range_from AND s.created_at < range_to
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY s.created_at
$$;
