-- A notice says so out loud the moment it is written. S4-API-80.
--
-- The console's bell asked GET /me/notices every few seconds, and every ask
-- from every open tab was a request whether or not anything had happened.
-- Owner, 2026-11-13: "why we need to polling for notifcations. it will send
-- more requests right ? instead why can we make it instant ?"
--
-- pg_notify on the channel 'user_notice' when a row is inserted. AFTER, so only
-- a row that was written says anything, and the notification waits for commit:
-- a notice whose transaction rolled back is never pushed. The payload is three
-- ids, never the title or the body - the listener tells the one person it names
-- that something arrived, and the person's own GET reads the text under RLS.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and one trigger.
-- Nothing is rewritten, and no writer of user_notice changes.

CREATE FUNCTION user_notice_notify() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_notify('user_notice', json_build_object(
    'tenantId', NEW.tenant_id, 'userId', NEW.user_id, 'id', NEW.id)::text);
  RETURN NULL;
END;
$$;

CREATE TRIGGER user_notice_notify
  AFTER INSERT ON user_notice
  FOR EACH ROW EXECUTE FUNCTION user_notice_notify();
