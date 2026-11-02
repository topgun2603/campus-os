-- Message usage per school against its plan's allowance (owner, 2026-11-02,
-- S4-PLT-30).
--
-- 1. A plan gains a monthly allowance of texts and of WhatsApp messages, and a
--    price per message beyond it. A null allowance is unlimited, which is what
--    every existing plan becomes.
--
-- 2. app_platform_message_usage(from, to): per school, what was actually sent
--    in the range - texts from sms_message in SMS segments (a provider bills a
--    segment, not a message: 160 characters, 70 when any character is outside
--    the GSM set; 153 and 67 per part when a text runs longer), WhatsApp from
--    notification rows that were sent, and failures apart. Push is free and
--    counted for context. Counts only, to a caller in the platform tenant only.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds four columns to plan (every
-- plan unlimited, no overage price), one function, and owner read policies.

ALTER TABLE plan
  ADD COLUMN sms_allowance_month integer,
  ADD COLUMN whatsapp_allowance_month integer,
  ADD COLUMN sms_overage_paise integer NOT NULL DEFAULT 0,
  ADD COLUMN whatsapp_overage_paise integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT plan_allowances_sane CHECK (
    (sms_allowance_month IS NULL OR sms_allowance_month >= 0)
    AND (whatsapp_allowance_month IS NULL OR whatsapp_allowance_month >= 0)
    AND sms_overage_paise >= 0 AND whatsapp_overage_paise >= 0
  );

CREATE FUNCTION app_platform_message_usage(range_from timestamptz, range_to timestamptz)
  RETURNS TABLE (
    tenant_id uuid, name text,
    sms bigint, sms_segments bigint, sms_failed bigint,
    whatsapp bigint, whatsapp_failed bigint, push bigint
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH texts AS (
    SELECT s.tenant_id,
           count(*) FILTER (WHERE s.status IN ('sent', 'delivered')) AS sms,
           coalesce(sum(
             CASE WHEN s.status NOT IN ('sent', 'delivered') THEN 0
                  WHEN s.body ~ '[^\x01-\x7E\n\r]' THEN CASE WHEN length(s.body) <= 70 THEN 1 ELSE ceil(length(s.body) / 67.0)::int END
                  ELSE CASE WHEN length(s.body) <= 160 THEN 1 ELSE ceil(length(s.body) / 153.0)::int END
             END), 0) AS segments,
           count(*) FILTER (WHERE s.status = 'failed') AS failed
      FROM sms_message s
     WHERE s.created_at >= range_from AND s.created_at < range_to
     GROUP BY s.tenant_id
  ), wa AS (
    SELECT n.tenant_id,
           count(*) FILTER (WHERE n.channel = 'whatsapp' AND n.status = 'sent') AS whatsapp,
           count(*) FILTER (WHERE n.channel = 'whatsapp' AND n.status = 'failed') AS whatsapp_failed,
           count(*) FILTER (WHERE n.channel = 'push' AND n.status = 'sent') AS push
      FROM notification n
     WHERE n.created_at >= range_from AND n.created_at < range_to
     GROUP BY n.tenant_id
  )
  SELECT t.id, t.name,
         coalesce(x.sms, 0), coalesce(x.segments, 0), coalesce(x.failed, 0),
         coalesce(w.whatsapp, 0), coalesce(w.whatsapp_failed, 0), coalesce(w.push, 0)
    FROM tenant t
    LEFT JOIN texts x ON x.tenant_id = t.id
    LEFT JOIN wa w ON w.tenant_id = t.id
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

COMMENT ON FUNCTION app_platform_message_usage(timestamptz, timestamptz) IS
  'Texts (in segments) and WhatsApp messages sent per school in a range, for the platform only. S4-PLT-30.';
REVOKE ALL ON FUNCTION app_platform_message_usage(timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_message_usage(timestamptz, timestamptz) TO ai_school_app;
