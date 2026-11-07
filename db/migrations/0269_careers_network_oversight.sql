-- Our side of the careers network: postings across schools, taking one down,
-- and a candidate's report of a posting. S4-PLT-04.
--
-- Where each thing lives, because that is what keeps a reporter from a school:
--
--   careers_posting         gains a fourth status, taken_down, with who, when and
--                           why. The board and the application guard already ask
--                           for status = 'published', so a posting taken down
--                           leaves both with nothing changed there. It is final:
--                           the trigger below refuses every later write, whoever
--                           asks. There is no reinstating, as there is none for a
--                           delisted course (0170). Applications stay, untouched.
--   careers_posting_report  the open tenant, beside the candidate who filed it. A
--                           school's session has no policy that reaches a row of
--                           it, and no route or definer here returns the reporter
--                           to anybody: reporter_user_id exists to hold one open
--                           report per person per posting.
--
-- Reading across schools is two definers, which answer only a session in the
-- platform tenant, and the owner's policies say so as well (0268). A draft is
-- never in reach: it is the school's until it publishes.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds three nullable columns to
-- careers_posting and widens its status check, adds one trigger, one empty table,
-- two functions and three owner policies. No row changes.

-- ------------------------------------------------------------ the take-down

ALTER TABLE careers_posting
  ADD COLUMN taken_down_at       timestamptz,
  ADD COLUMN taken_down_reason   text,
  ADD COLUMN taken_down_by_label text,
  DROP CONSTRAINT careers_posting_status_known,
  ADD CONSTRAINT careers_posting_status_known
    CHECK (status IN ('draft', 'published', 'closed', 'taken_down')),
  ADD CONSTRAINT careers_posting_taken_down_whole CHECK (
    (status = 'taken_down') = (taken_down_at IS NOT NULL)
    AND (status = 'taken_down') = (taken_down_reason IS NOT NULL)
    AND (status = 'taken_down') = (taken_down_by_label IS NOT NULL)
  ),
  ADD CONSTRAINT careers_posting_taken_down_reason
    CHECK (taken_down_reason IS NULL OR (btrim(taken_down_reason) <> '' AND length(taken_down_reason) <= 500));

/*
 * A take-down stands, at the database and not only in the service: no republish,
 * no edit, no close. The constraint name is how the service tells this refusal
 * from any other check.
 */
CREATE FUNCTION careers_posting_take_down_stands() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF OLD.status = 'taken_down' THEN
    RAISE EXCEPTION 'This posting was taken down by Campus OS and does not change.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'careers_posting_taken_down';
  END IF;
  IF NEW.status = 'taken_down' AND OLD.status NOT IN ('published', 'closed') THEN
    RAISE EXCEPTION 'A draft has reached nobody, so there is nothing to take down.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER careers_posting_take_down_guarded
  BEFORE UPDATE ON careers_posting
  FOR EACH ROW EXECUTE FUNCTION careers_posting_take_down_stands();

-- ------------------------------------------------------------- the report

CREATE TABLE careers_posting_report (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  -- The open tenant, and the candidate in it.
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  reporter_user_id uuid NOT NULL,
  -- The school that posted. Which school is ours to know; it names nobody there.
  school_tenant_id uuid NOT NULL,
  posting_id       uuid NOT NULL,
  reason           text NOT NULL,
  details          text,
  status           text NOT NULL DEFAULT 'open',
  decided_at       timestamptz,
  decided_by_label text,
  decision_note    text,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT careers_posting_report_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_posting_report_reporter_same_tenant
    FOREIGN KEY (tenant_id, reporter_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_posting_report_posting_of_school
    FOREIGN KEY (school_tenant_id, posting_id) REFERENCES careers_posting (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_posting_report_reason_known
    CHECK (reason IN ('misleading', 'fake_job', 'asks_for_money', 'discriminatory', 'inappropriate', 'other')),
  CONSTRAINT careers_posting_report_details_length CHECK (details IS NULL OR char_length(details) <= 1000),
  CONSTRAINT careers_posting_report_status_known CHECK (status IN ('open', 'dismissed', 'actioned')),
  CONSTRAINT careers_posting_report_decided_whole CHECK (
    (status = 'open') = (decided_at IS NULL)
    AND (status = 'open') = (decided_by_label IS NULL)
    AND (status = 'open') = (decision_note IS NULL)
  )
);

CREATE UNIQUE INDEX careers_posting_report_one_open_per_reporter
  ON careers_posting_report (tenant_id, posting_id, reporter_user_id) WHERE status = 'open';
CREATE INDEX careers_posting_report_queue ON careers_posting_report (tenant_id, status, created_at);
CREATE INDEX careers_posting_report_of_posting ON careers_posting_report (posting_id) WHERE status = 'open';

CREATE TRIGGER careers_posting_report_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON careers_posting_report
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE careers_posting_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_posting_report FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_posting_report_isolation ON careers_posting_report
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: closing one is a status, and the row is the record of the decision.
GRANT SELECT, INSERT, UPDATE ON careers_posting_report TO campus_os_app;

COMMENT ON TABLE careers_posting_report IS
  'A candidate''s report of a posting, in the open tenant, where no school can read it. The platform''s market_moderation cell closes it. S4-PLT-04.';

-- ---------------------------------------------- what the platform reads across

CREATE POLICY careers_posting_owner_platform_reads ON careers_posting
  FOR SELECT TO CURRENT_USER
  USING (status <> 'draft' AND (SELECT app_owner_acts_for_platform()));

CREATE POLICY careers_application_owner_counts ON careers_application
  FOR SELECT TO CURRENT_USER
  USING ((SELECT app_owner_acts_for_platform()));

CREATE POLICY careers_posting_report_owner_queue ON careers_posting_report
  FOR SELECT TO CURRENT_USER
  USING ((SELECT app_owner_acts_for_platform()));

/*
 * Postings across schools, for a session in the platform tenant and nobody else.
 * p_id finds one posting that is past draft, whatever its state; otherwise
 * p_status is live (published and unexpired) or taken_down. Live does not mean on
 * the board: on_board says whether the school is on the network right now.
 *
 * Counts, and what a posting says publicly. Never an applicant.
 */
CREATE FUNCTION app_platform_careers_postings(
    p_id uuid, p_status text, p_q text, p_limit integer, p_offset integer, p_include_sandbox boolean)
  RETURNS TABLE (
    id uuid, tenant_id uuid, branch_id uuid, school_slug text, school_name text, school_city text,
    slug text, title text, role text, family text, subject text, job_type text,
    salary_min integer, salary_max integer, openings integer, status text,
    published_at timestamptz, closes_at timestamptz, created_at timestamptz,
    taken_down_at timestamptz, taken_down_reason text, taken_down_by_label text,
    applicants bigint, open_reports bigint, on_board boolean, total bigint
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT p.id, p.tenant_id, p.branch_id, t.slug, t.name, t.city,
         p.slug, p.title, p.role, p.family, p.subject, p.job_type,
         p.salary_min, p.salary_max, p.openings, p.status,
         p.published_at, p.closes_at, p.created_at,
         p.taken_down_at, p.taken_down_reason, p.taken_down_by_label,
         (SELECT count(*) FROM careers_application a WHERE a.posting_id = p.id AND a.status <> 'withdrawn'),
         (SELECT count(*) FROM careers_posting_report r WHERE r.posting_id = p.id AND r.status = 'open'),
         (p.status = 'published' AND (p.closes_at IS NULL OR p.closes_at > now()) AND n.tenant_id IS NOT NULL),
         count(*) OVER ()
    FROM careers_posting p
    JOIN tenant t ON t.id = p.tenant_id
    LEFT JOIN app_careers_schools(p_include_sandbox) n ON n.tenant_id = p.tenant_id
   WHERE (SELECT app_owner_acts_for_platform())
     AND p.status <> 'draft'
     AND CASE
           WHEN p_id IS NOT NULL THEN p.id = p_id
           WHEN p_status = 'taken_down' THEN p.status = 'taken_down'
           ELSE p.status = 'published' AND (p.closes_at IS NULL OR p.closes_at > now())
         END
     AND NOT EXISTS (
       SELECT 1 FROM regexp_split_to_table(lower(btrim(coalesce(p_q, ''))), '\s+') AS w(word)
        WHERE w.word <> ''
          AND position(w.word IN lower(concat_ws(' ', p.title, p.slug, p.role, p.subject, t.name, t.city))) = 0
     )
   ORDER BY coalesce(p.taken_down_at, p.published_at, p.created_at) DESC, p.id DESC
   LIMIT p_limit OFFSET p_offset
$$;

COMMENT ON FUNCTION app_platform_careers_postings(uuid, text, text, integer, integer, boolean) IS
  'Postings past draft across schools, with school and counts, to a caller in the platform tenant only. Reads only. S4-PLT-04.';

REVOKE ALL ON FUNCTION app_platform_careers_postings(uuid, text, text, integer, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_careers_postings(uuid, text, text, integer, integer, boolean) TO campus_os_app;

/*
 * The report queue with the posting and its school, for a session in the platform
 * tenant and nobody else. Oldest first while open, newest first once closed.
 *
 * It does not return reporter_user_id, so no route built on it can. Who reported
 * stays with the report, as it does for a course (0170).
 */
CREATE FUNCTION app_platform_careers_reports(p_id uuid, p_status text, p_limit integer, p_offset integer)
  RETURNS TABLE (
    id uuid, posting_id uuid, posting_slug text, posting_title text, posting_status text,
    school_tenant_id uuid, school_name text, reason text, details text, status text,
    created_at timestamptz, decided_at timestamptz, decided_by_label text, decision_note text,
    total bigint
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT r.id, r.posting_id, p.slug, p.title, p.status,
         r.school_tenant_id, t.name, r.reason, r.details, r.status,
         r.created_at, r.decided_at, r.decided_by_label, r.decision_note,
         count(*) OVER ()
    FROM careers_posting_report r
    JOIN careers_posting p ON p.id = r.posting_id
    JOIN tenant t ON t.id = r.school_tenant_id
   WHERE (SELECT app_owner_acts_for_platform())
     AND CASE WHEN p_id IS NOT NULL THEN r.id = p_id ELSE r.status = p_status END
   ORDER BY CASE WHEN r.status = 'open' THEN r.created_at END ASC,
            r.created_at DESC, r.id
   LIMIT p_limit OFFSET p_offset
$$;

COMMENT ON FUNCTION app_platform_careers_reports(uuid, text, integer, integer) IS
  'Candidates'' reports of postings, without who filed them, to a caller in the platform tenant only. Reads only. S4-PLT-04.';

REVOKE ALL ON FUNCTION app_platform_careers_reports(uuid, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_careers_reports(uuid, text, integer, integer) TO campus_os_app;
