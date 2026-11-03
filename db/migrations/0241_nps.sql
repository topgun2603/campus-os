-- NPS: how likely a principal or a parent is to recommend us (owner,
-- 2026-11-02, S4-PLT-41).
--
-- 0 to 10 and an optional comment, asked at most once a calendar quarter per
-- person: in the console of whoever may speak to the platform for the school
-- (the `support` cell, a principal by preset), and in the parent app of
-- whoever is a guardian. "Not now" is an answer too - a row with no score - so
-- a person who waved it away is not asked again until next quarter.
--
-- 1. nps_response: the school's data, in its tenant, under forced RLS. The
--    respondent is a user id, because "once a quarter per person" needs one.
--
-- 2. app_platform_nps(since): what the platform reads, across schools - the
--    score, the comment, the audience, the school's name, and a name and phone
--    only where the person ticked "you may contact me". Never the user id, and
--    nothing for a caller outside the platform tenant.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table and one
-- function.

CREATE TABLE nps_response (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  user_id       uuid NOT NULL,
  audience      text NOT NULL,
  -- '2026-Q4': the calendar quarter in India it was asked in.
  quarter       text NOT NULL,
  score         smallint,
  comment       text NOT NULL DEFAULT '',
  may_contact   boolean NOT NULL DEFAULT false,
  contact_name  text,
  contact_phone text,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT nps_response_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT nps_response_once_a_quarter UNIQUE (tenant_id, user_id, quarter),
  CONSTRAINT nps_response_audience_known CHECK (audience IN ('staff', 'parent')),
  CONSTRAINT nps_response_quarter_shape CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  CONSTRAINT nps_response_score_range CHECK (score IS NULL OR score BETWEEN 0 AND 10),
  CONSTRAINT nps_response_comment_length CHECK (length(comment) <= 1000),
  -- Dismissed is dismissed: no comment and no contact without a score.
  CONSTRAINT nps_response_dismissal_bare CHECK (score IS NOT NULL OR (comment = '' AND NOT may_contact)),
  -- A name and phone only with consent, and then always a name.
  CONSTRAINT nps_response_contact_by_consent
    CHECK (CASE WHEN may_contact THEN contact_name IS NOT NULL ELSE contact_name IS NULL AND contact_phone IS NULL END)
);

CREATE INDEX nps_response_by_time ON nps_response (tenant_id, created_at);

ALTER TABLE nps_response ENABLE ROW LEVEL SECURITY;
ALTER TABLE nps_response FORCE  ROW LEVEL SECURITY;
CREATE POLICY nps_response_isolation ON nps_response
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON nps_response TO ai_school_app;
CREATE POLICY nps_response_owner_reads ON nps_response
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_platform_nps(since timestamptz)
  RETURNS TABLE (
    id uuid, tenant_id uuid, school text, audience text, quarter text, score smallint, comment text,
    contact_name text, contact_phone text, created_at timestamptz
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT r.id, r.tenant_id, t.name, r.audience, r.quarter, r.score, r.comment,
         CASE WHEN r.may_contact THEN r.contact_name END,
         CASE WHEN r.may_contact THEN r.contact_phone END,
         r.created_at
    FROM nps_response r
    JOIN tenant t ON t.id = r.tenant_id
   WHERE r.created_at >= since
     AND r.score IS NOT NULL
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY r.created_at
$$;

REVOKE ALL ON FUNCTION app_platform_nps(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_nps(timestamptz) TO ai_school_app;
