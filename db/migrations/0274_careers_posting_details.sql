-- What a posting says about the school and the job, 2026-11-08. S4-API-59.
--
--   Owner: "a posting says its medium of instruction, campus kind, the school's
--   pupils, the training and tests it requires, and the perks in a form the
--   board can filter on".
--
--   careers_posting gains five columns, each a short closed list the board
--   filters and counts on:
--
--     mediums           english, hindi, regional: one to three.
--     required_training the teacher-training kinds of a candidate's profile
--                       (0273) that the job asks for. Empty asks for none.
--     campus_kind       day, residential or day_boarding.
--     pupils            co_ed, girls or boys.
--     perk_keys         pf, esi, gratuity, medical, housing, meals, transport,
--                       child_fee_waiver, paid_leave. The free-text perks column
--                       stays: a school can still say anything it likes there.
--
--   The board reads postings through app_careers_open_postings (0267), whose
--   return type has to grow with them. A return type cannot change in place, so
--   the function is dropped and created again with the same body, comment and
--   grants. Nothing else depends on it (the owner test lists it by name only).
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds the five columns with defaults (english, none required, day, co_ed,
--     no perk keys), so every existing posting reads as a co-ed English-medium
--     day school asking for nothing. Each carries a CHECK; the defaults pass.
--   * Replaces app_careers_open_postings(boolean) with one that also returns
--     the five. Same rows, same REVOKE and GRANT.

ALTER TABLE careers_posting
  ADD COLUMN mediums           text[] NOT NULL DEFAULT '{english}',
  ADD COLUMN required_training text[] NOT NULL DEFAULT '{}',
  ADD COLUMN campus_kind       text   NOT NULL DEFAULT 'day',
  ADD COLUMN pupils            text   NOT NULL DEFAULT 'co_ed',
  ADD COLUMN perk_keys         text[] NOT NULL DEFAULT '{}';

ALTER TABLE careers_posting
  ADD CONSTRAINT careers_posting_mediums_known CHECK (
    cardinality(mediums) BETWEEN 1 AND 3 AND mediums <@ ARRAY['english', 'hindi', 'regional']::text[]),
  ADD CONSTRAINT careers_posting_training_known CHECK (
    required_training <@ ARRAY['bed', 'deled', 'ntt', 'montessori', 'bped', 'med', 'ctet_1', 'ctet_2', 'state_tet', 'net', 'set', 'other']::text[]),
  ADD CONSTRAINT careers_posting_campus_known CHECK (campus_kind IN ('day', 'residential', 'day_boarding')),
  ADD CONSTRAINT careers_posting_pupils_known CHECK (pupils IN ('co_ed', 'girls', 'boys')),
  ADD CONSTRAINT careers_posting_perk_keys_known CHECK (
    perk_keys <@ ARRAY['pf', 'esi', 'gratuity', 'medical', 'housing', 'meals', 'transport', 'child_fee_waiver', 'paid_leave']::text[]);

DROP FUNCTION app_careers_open_postings(boolean);

CREATE FUNCTION app_careers_open_postings(p_include_sandbox boolean)
  RETURNS TABLE (
    id uuid, tenant_id uuid, branch_id uuid, slug text, title text, role text, family text,
    subject text, level text, job_type text, salary_min integer, salary_max integer,
    experience_min integer, experience_max integer, openings integer, perks text[],
    urgent boolean, summary text, about text[], responsibilities text[], requirements text[],
    benefits text[], hours text, start_date text, questions jsonb, closes_at timestamptz,
    published_at timestamptz, mediums text[], required_training text[], campus_kind text,
    pupils text, perk_keys text[]
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT p.id, p.tenant_id, p.branch_id, p.slug, p.title, p.role, p.family,
         p.subject, p.level, p.job_type, p.salary_min, p.salary_max,
         p.experience_min, p.experience_max, p.openings, p.perks,
         p.urgent, p.summary, p.about, p.responsibilities, p.requirements,
         p.benefits, p.hours, p.start_date, p.questions, p.closes_at, p.published_at,
         p.mediums, p.required_training, p.campus_kind, p.pupils, p.perk_keys
    FROM careers_posting p
    JOIN app_careers_schools(p_include_sandbox) s ON s.tenant_id = p.tenant_id
   WHERE p.status = 'published'
     AND (p.closes_at IS NULL OR p.closes_at > now())
$$;

COMMENT ON FUNCTION app_careers_open_postings(boolean) IS
  'Published, unexpired postings of schools holding Careers now: public columns only, with medium, campus, pupils, required training and perk keys. Reads only. S4-API-49, S4-API-59.';

REVOKE ALL ON FUNCTION app_careers_open_postings(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_careers_open_postings(boolean) TO campus_os_app;
