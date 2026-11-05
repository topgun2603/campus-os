-- The careers network: postings, candidates and applications. S4-API-49.
--
-- ADR-0026 as amended by META-90: the network is ours, candidates are teachers
-- and school staff, and only a school holding the Careers product posts.
--
-- Where each thing lives, because that is what keeps schools apart:
--
--   careers_candidate   the open learning tenant, beside the LMS identity the
--                       candidate signs in with. Not the platform tenant, which
--                       holds our operators: a stranger who signs up should not
--                       share a tenant with the people who run the platform.
--                       No school can read this table at all.
--   careers_posting     the school's own tenant and campus. Another school sees
--                       none of its rows, drafts above all.
--   careers_application both sides see it: tenant_id is the school that posted,
--                       candidate_tenant_id is the open tenant. It carries a
--                       copy of what the candidate chose to send, taken when
--                       they applied, so a school reads an applicant from its
--                       own application and never reaches the profile.
--
-- Open tenant sessions can see every candidate's applications at the row level,
-- as with everything else in that tenant: row level security separates tenants,
-- and ownership inside the open tenant is checked by the service on every row
-- (OpenLearningGuard says so). Nothing here widens that.
--
-- The board is public, so it needs to read across schools. That is one definer,
-- app_careers_open_postings, returning only the public columns of postings that
-- are published, unexpired, and whose school holds the product right now. When a
-- school lets Careers go, its postings leave the board at that moment with no
-- write anywhere.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds careers_candidate, careers_school_profile, careers_posting,
--     careers_application and careers_application_step, all empty.
--   * app_product_modules('careers') now answers ["careers"]. A school already
--     holding the product gains the module; no preset grants it until
--     `authz:sync` runs, as for every new module.
--   * Adds open_careers to the open tenant's modules and W on it to the
--     open_adult preset. Additive: a cell someone set or tightened is left alone.
--   * Adds one narrow owner policy so the board can see who holds Careers.

-- ------------------------------------------------------------ the candidate

CREATE TABLE careers_candidate (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  user_id            uuid NOT NULL,
  headline           text NOT NULL DEFAULT '',
  city               text NOT NULL DEFAULT '',
  experience_years   integer NOT NULL DEFAULT 0,
  subjects           text[] NOT NULL DEFAULT '{}',
  boards             text[] NOT NULL DEFAULT '{}',
  qualifications     text[] NOT NULL DEFAULT '{}',
  about              text NOT NULL DEFAULT '',
  expected_monthly   integer,
  notice_days        integer NOT NULL DEFAULT 0,
  resume_key         text,
  resume_file_name   text,
  resume_type        text,
  resume_size_bytes  integer,
  resume_uploaded_at timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT careers_candidate_one_per_user UNIQUE (tenant_id, user_id),
  CONSTRAINT careers_candidate_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_candidate_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_candidate_experience CHECK (experience_years BETWEEN 0 AND 50),
  CONSTRAINT careers_candidate_notice CHECK (notice_days BETWEEN 0 AND 180),
  CONSTRAINT careers_candidate_expected CHECK (expected_monthly IS NULL OR expected_monthly BETWEEN 5000 AND 1000000),
  CONSTRAINT careers_candidate_boards_known CHECK (boards <@ ARRAY['cbse', 'icse', 'state']::text[]),
  CONSTRAINT careers_candidate_resume_whole CHECK (
    (resume_key IS NULL) = (resume_file_name IS NULL)
    AND (resume_key IS NULL) = (resume_type IS NULL)
    AND (resume_key IS NULL) = (resume_size_bytes IS NULL)
    AND (resume_key IS NULL) = (resume_uploaded_at IS NULL)
  )
);

CREATE TRIGGER careers_candidate_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON careers_candidate
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE careers_candidate ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_candidate FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_candidate_isolation ON careers_candidate
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: closing an account is its own piece of work, with its own record.
GRANT SELECT, INSERT, UPDATE ON careers_candidate TO ai_school_app;

COMMENT ON TABLE careers_candidate IS
  'A teacher or staff member looking for work, in the open learning tenant. No school can read this table; a school reads an applicant from careers_application. S4-API-49.';

-- ------------------------------------------- what a school says about itself

CREATE TABLE careers_school_profile (
  tenant_id     uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE RESTRICT,
  tagline       text NOT NULL DEFAULT '',
  about         text[] NOT NULL DEFAULT '{}',
  founded       integer,
  students      integer,
  staff         integer,
  classes       text NOT NULL DEFAULT '',
  address       text NOT NULL DEFAULT '',
  state         text NOT NULL DEFAULT '',
  facts         jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT careers_school_profile_facts_array CHECK (jsonb_typeof(facts) = 'array'),
  CONSTRAINT careers_school_profile_founded CHECK (founded IS NULL OR founded BETWEEN 1700 AND 2100),
  CONSTRAINT careers_school_profile_counts CHECK (coalesce(students, 0) >= 0 AND coalesce(staff, 0) >= 0)
);

CREATE TRIGGER careers_school_profile_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON careers_school_profile
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

ALTER TABLE careers_school_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_school_profile FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_school_profile_isolation ON careers_school_profile
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON careers_school_profile TO ai_school_app;

-- Everything on this row is written to be public; the board's definer reads it.
CREATE POLICY careers_school_profile_owner_reads ON careers_school_profile
  FOR SELECT TO CURRENT_USER
  USING (true);

COMMENT ON TABLE careers_school_profile IS
  'What a school chooses to say about itself on the careers network. Self-declared and public; never counted from its own records. S4-API-49.';

-- ---------------------------------------------------------------- a posting

CREATE TABLE careers_posting (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  slug            text NOT NULL,
  status          text NOT NULL DEFAULT 'draft',
  title           text NOT NULL,
  role            text NOT NULL,
  family          text NOT NULL,
  subject         text,
  level           text,
  job_type        text NOT NULL,
  -- Monthly, whole rupees. Required: every salary is on show (META-90).
  salary_min      integer NOT NULL,
  salary_max      integer NOT NULL,
  experience_min  integer NOT NULL DEFAULT 0,
  experience_max  integer,
  openings        integer NOT NULL DEFAULT 1,
  perks           text[] NOT NULL DEFAULT '{}',
  urgent          boolean NOT NULL DEFAULT false,
  summary         text NOT NULL DEFAULT '',
  about           text[] NOT NULL DEFAULT '{}',
  responsibilities text[] NOT NULL DEFAULT '{}',
  requirements    text[] NOT NULL DEFAULT '{}',
  benefits        text[] NOT NULL DEFAULT '{}',
  hours           text NOT NULL DEFAULT '',
  start_date      text NOT NULL DEFAULT '',
  questions       jsonb NOT NULL DEFAULT '[]'::jsonb,
  closes_at       timestamptz,
  published_at    timestamptz,
  closed_at       timestamptz,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT careers_posting_tenant_scoped UNIQUE (tenant_id, id),
  CONSTRAINT careers_posting_slug_unique UNIQUE (slug),
  CONSTRAINT careers_posting_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_posting_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 120),
  CONSTRAINT careers_posting_status_known CHECK (status IN ('draft', 'published', 'closed')),
  CONSTRAINT careers_posting_title_present CHECK (btrim(title) <> '' AND length(title) <= 140),
  CONSTRAINT careers_posting_role_known CHECK (role IN (
    'pgt', 'tgt', 'prt', 'pre-primary', 'special-educator', 'sports-coach', 'coordinator',
    'vice-principal', 'counsellor', 'librarian', 'lab-assistant', 'accountant',
    'transport-manager', 'front-office')),
  CONSTRAINT careers_posting_family_known CHECK (family IN ('teaching', 'leadership', 'support', 'operations')),
  CONSTRAINT careers_posting_type_known CHECK (job_type IN ('full_time', 'part_time', 'contract')),
  CONSTRAINT careers_posting_salary_band CHECK (salary_min >= 5000 AND salary_max >= salary_min AND salary_max <= 1000000),
  CONSTRAINT careers_posting_experience CHECK (
    experience_min BETWEEN 0 AND 50 AND (experience_max IS NULL OR experience_max BETWEEN experience_min AND 50)),
  CONSTRAINT careers_posting_openings CHECK (openings BETWEEN 1 AND 500),
  CONSTRAINT careers_posting_questions_array CHECK (jsonb_typeof(questions) = 'array'),
  CONSTRAINT careers_posting_published_stamped CHECK (status <> 'published' OR published_at IS NOT NULL),
  CONSTRAINT careers_posting_closed_stamped CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

CREATE INDEX careers_posting_school ON careers_posting (tenant_id, status, created_at DESC);
CREATE INDEX careers_posting_board ON careers_posting (published_at DESC) WHERE status = 'published';

CREATE TRIGGER careers_posting_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON careers_posting
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

ALTER TABLE careers_posting ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_posting FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_posting_isolation ON careers_posting
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a posting people applied to is a record. A draft is closed instead.
GRANT SELECT, INSERT, UPDATE ON careers_posting TO ai_school_app;

-- The definers below read published postings only, whoever is asking.
CREATE POLICY careers_posting_owner_reads_published ON careers_posting
  FOR SELECT TO CURRENT_USER
  USING (status = 'published');

COMMENT ON TABLE careers_posting IS
  'A job a school offers, on its own campus. Reaches the public board only while published, unexpired, and while the school holds the Careers product. S4-API-49.';

-- ----------------------------------------------------------- an application

CREATE TABLE careers_application (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  -- The school that posted, and the campus the posting is on.
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  posting_id          uuid NOT NULL,
  -- The open tenant, and the candidate in it.
  candidate_tenant_id uuid NOT NULL,
  candidate_id        uuid NOT NULL REFERENCES careers_candidate(id) ON DELETE RESTRICT,
  idempotency_key     text NOT NULL,
  status              text NOT NULL DEFAULT 'submitted',
  status_note         text,
  interview_at        timestamptz,
  cover_note          text NOT NULL DEFAULT '',
  expected_monthly    integer,
  notice_days         integer NOT NULL DEFAULT 0,
  answers             jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- What the candidate sent, as it stood when they applied. A later profile
  -- edit does not reach a school they already applied to.
  applicant_name      text NOT NULL,
  applicant_email     text,
  applicant_phone     text,
  applicant_headline  text NOT NULL DEFAULT '',
  applicant_city      text NOT NULL DEFAULT '',
  applicant_experience integer NOT NULL DEFAULT 0,
  applicant_subjects  text[] NOT NULL DEFAULT '{}',
  applicant_boards    text[] NOT NULL DEFAULT '{}',
  applicant_qualifications text[] NOT NULL DEFAULT '{}',
  applicant_about     text NOT NULL DEFAULT '',
  -- The job as it was offered. A candidate cannot read a posting once it closes,
  -- and still needs to see what they applied to, at what salary.
  job                 jsonb NOT NULL,
  resume_key          text,
  resume_file_name    text,
  resume_type         text,
  submitted_at        timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT careers_application_posting_same_tenant
    FOREIGN KEY (tenant_id, posting_id) REFERENCES careers_posting (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_application_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT careers_application_key_once UNIQUE (candidate_id, idempotency_key),
  CONSTRAINT careers_application_key_shape CHECK (idempotency_key ~ '^[A-Za-z0-9-]{8,100}$'),
  CONSTRAINT careers_application_status_known CHECK (status IN (
    'submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired', 'not_selected', 'withdrawn')),
  CONSTRAINT careers_application_answers_object CHECK (jsonb_typeof(answers) = 'object'),
  CONSTRAINT careers_application_notice CHECK (notice_days BETWEEN 0 AND 180),
  CONSTRAINT careers_application_expected CHECK (expected_monthly IS NULL OR expected_monthly BETWEEN 5000 AND 1000000)
);

-- One live application per candidate per posting; withdrawing frees the place.
CREATE UNIQUE INDEX careers_application_one_live
  ON careers_application (posting_id, candidate_id) WHERE status <> 'withdrawn';
CREATE INDEX careers_application_by_posting ON careers_application (tenant_id, posting_id, submitted_at DESC);
CREATE INDEX careers_application_by_candidate ON careers_application (candidate_tenant_id, candidate_id, submitted_at DESC);

/*
 * Who may do what to an application, held here rather than in the service.
 *
 * Only the open tenant files one, naming itself and a posting that is published
 * now. After that the two sides hold different verbs: a school moves the
 * pipeline and cannot withdraw for somebody; a candidate withdraws, while it is
 * still open to, and can do nothing else. What was sent never changes.
 *
 * SECURITY DEFINER because an open tenant session cannot read a school's
 * posting; it reads one row of careers_posting through the owner policy above.
 */
CREATE FUNCTION careers_application_guard() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  caller uuid := app_current_tenant_id();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF caller IS NULL OR NEW.candidate_tenant_id IS DISTINCT FROM caller
       OR NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = caller AND t.kind = 'open') THEN
      RAISE EXCEPTION 'An application is filed from the open learning tenant.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM careers_posting p
       WHERE p.id = NEW.posting_id AND p.tenant_id = NEW.tenant_id AND p.branch_id = NEW.branch_id
         AND p.status = 'published' AND (p.closes_at IS NULL OR p.closes_at > now())
    ) THEN
      RAISE EXCEPTION 'That posting is not open.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'An application starts as submitted.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - ARRAY['status', 'status_note', 'interview_at', 'updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'status_note', 'interview_at', 'updated_at']) THEN
    RAISE EXCEPTION 'What an applicant sent does not change.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('hired', 'withdrawn') THEN
      RAISE EXCEPTION 'A % application does not move.', OLD.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'submitted' THEN
      RAISE EXCEPTION 'An application does not go back to submitted.' USING ERRCODE = 'check_violation';
    END IF;
    IF caller = OLD.candidate_tenant_id THEN
      IF NEW.status <> 'withdrawn' OR OLD.status NOT IN ('submitted', 'viewed', 'shortlisted', 'interview') THEN
        RAISE EXCEPTION 'A candidate can only withdraw an application still in progress.'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF caller = OLD.tenant_id THEN
      IF NEW.status = 'withdrawn' THEN
        RAISE EXCEPTION 'Only the candidate withdraws an application.'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSE
      RAISE EXCEPTION 'Not permitted.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF caller = OLD.candidate_tenant_id THEN
    -- A candidate's only verb is the withdrawal above.
    IF NEW.status_note IS DISTINCT FROM OLD.status_note OR NEW.interview_at IS DISTINCT FROM OLD.interview_at THEN
      RAISE EXCEPTION 'Not permitted.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION careers_application_guard() FROM PUBLIC;

CREATE TRIGGER careers_application_guarded
  BEFORE INSERT OR UPDATE ON careers_application
  FOR EACH ROW EXECUTE FUNCTION careers_application_guard();

ALTER TABLE careers_application ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_application FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_application_school ON careers_application
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY careers_application_candidate ON careers_application
  FOR ALL TO ai_school_app
  USING (candidate_tenant_id = app_current_tenant_id())
  WITH CHECK (candidate_tenant_id = app_current_tenant_id());
-- No DELETE: an application is a record on both sides.
GRANT SELECT, INSERT, UPDATE ON careers_application TO ai_school_app;

COMMENT ON TABLE careers_application IS
  'A candidate''s application to a posting, seen by that school and by the open tenant. Carries a copy of what was sent, so a school never reads careers_candidate. S4-API-49.';

-- --------------------------------------------------------------- the timeline

CREATE TABLE careers_application_step (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  candidate_tenant_id uuid NOT NULL,
  application_id      uuid NOT NULL REFERENCES careers_application(id) ON DELETE RESTRICT,
  status              text NOT NULL,
  note                text,
  at                  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX careers_application_step_of ON careers_application_step (application_id, at);

ALTER TABLE careers_application_step ENABLE ROW LEVEL SECURITY;
ALTER TABLE careers_application_step FORCE  ROW LEVEL SECURITY;
CREATE POLICY careers_application_step_school ON careers_application_step
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY careers_application_step_candidate ON careers_application_step
  FOR ALL TO ai_school_app
  USING (candidate_tenant_id = app_current_tenant_id())
  WITH CHECK (candidate_tenant_id = app_current_tenant_id());
-- A record: written once, by the trigger below, never changed.
GRANT SELECT, INSERT ON careers_application_step TO ai_school_app;

-- Written here rather than by the service, so a status cannot change unrecorded.
CREATE FUNCTION careers_application_record_step() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO careers_application_step (tenant_id, candidate_tenant_id, application_id, status, note)
    VALUES (NEW.tenant_id, NEW.candidate_tenant_id, NEW.id, NEW.status, NEW.status_note);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER careers_application_steps
  AFTER INSERT OR UPDATE OF status ON careers_application
  FOR EACH ROW EXECUTE FUNCTION careers_application_record_step();

COMMENT ON TABLE careers_application_step IS
  'Each status an application has held, written by trigger. The candidate''s timeline and the school''s history. S4-API-49.';

-- --------------------------------------------------- the product opens a module

CREATE OR REPLACE FUNCTION app_product_modules(p_product text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_product
    WHEN 'school_erp' THEN '["student_records", "attendance", "exams_grading", "fee_structure",
                             "invoicing_payments", "staff_hr_payroll", "ai_student_insights",
                             "fee_payments", "homework_submissions", "library", "hostel",
                             "facilities", "appraisal", "events", "consent", "alumni", "donations",
                             "group_benchmarking", "support", "group_finance", "roles_audit"]'::jsonb
    WHEN 'lms'         THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'   THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'marketplace' THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'     THEN '["careers"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

-- The optional-module list holds the same fact once more (0236), and a test
-- holds the two to the code's.
CREATE OR REPLACE FUNCTION app_plug_in_module_keys(p_module text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_module
    WHEN 'administrative' THEN '["student_records", "staff_hr_payroll", "roles_audit", "consent", "support",
                                 "alumni", "donations", "group_benchmarking"]'::jsonb
    WHEN 'academics'      THEN '["attendance", "homework_submissions", "ai_student_insights", "appraisal"]'::jsonb
    WHEN 'examinations'   THEN '["exams_grading"]'::jsonb
    WHEN 'accounts'       THEN '["fee_structure", "invoicing_payments", "fee_payments", "group_finance"]'::jsonb
    WHEN 'library'        THEN '["library"]'::jsonb
    WHEN 'hostel'         THEN '["hostel", "facilities"]'::jsonb
    WHEN 'events'         THEN '["events"]'::jsonb
    WHEN 'learning'       THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'      THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'store'          THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'        THEN '["careers"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

-- ------------------------------------------------------------------ the board

-- Who holds Careers is not a secret: holding it is what puts a school on a
-- public board. This policy reads that one product and no other.
CREATE POLICY tenant_product_change_owner_reads_careers ON tenant_product_change
  FOR SELECT TO CURRENT_USER
  USING (product_key = 'careers');

/*
 * The schools on the network right now: active, with the module still on, and
 * whose latest careers change in force is held. A sandbox school is a demo with
 * invented children; it stays off a real board unless the caller says otherwise,
 * which the API does only outside production.
 */
CREATE FUNCTION app_careers_schools(p_include_sandbox boolean)
  RETURNS TABLE (
    tenant_id uuid, slug text, name text, city text, board text,
    tagline text, about text[], founded integer, students integer, staff integer,
    classes text, address text, state text, facts jsonb
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.slug, t.name, t.city, t.board,
         coalesce(s.tagline, ''), coalesce(s.about, '{}'), s.founded, s.students, s.staff,
         coalesce(s.classes, ''), coalesce(s.address, ''), coalesce(s.state, ''), coalesce(s.facts, '[]'::jsonb)
    FROM tenant t
    LEFT JOIN careers_school_profile s ON s.tenant_id = t.id
   WHERE t.kind = 'school'
     AND t.status = 'active'
     AND (coalesce(p_include_sandbox, false) OR NOT t.is_sandbox)
     AND (t.modules_enabled IS NULL OR t.modules_enabled ? 'careers')
     AND coalesce((
       SELECT c.held
         FROM tenant_product_change c
        WHERE c.school_id = t.id AND c.product_key = 'careers' AND c.effective_from <= now()
        ORDER BY c.effective_from DESC
        LIMIT 1
     ), false)
$$;

COMMENT ON FUNCTION app_careers_schools(boolean) IS
  'The schools on the careers network now, with only what is public about them. Reads only. S4-API-49.';

REVOKE ALL ON FUNCTION app_careers_schools(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_careers_schools(boolean) TO ai_school_app;

/*
 * The board. Named columns only: never a draft, never who made it, never an
 * applicant count. The service searches and counts facets over this; at the size
 * the network will be for a long while that is cheaper than the SQL for it.
 */
CREATE FUNCTION app_careers_open_postings(p_include_sandbox boolean)
  RETURNS TABLE (
    id uuid, tenant_id uuid, branch_id uuid, slug text, title text, role text, family text,
    subject text, level text, job_type text, salary_min integer, salary_max integer,
    experience_min integer, experience_max integer, openings integer, perks text[],
    urgent boolean, summary text, about text[], responsibilities text[], requirements text[],
    benefits text[], hours text, start_date text, questions jsonb, closes_at timestamptz,
    published_at timestamptz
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
         p.benefits, p.hours, p.start_date, p.questions, p.closes_at, p.published_at
    FROM careers_posting p
    JOIN app_careers_schools(p_include_sandbox) s ON s.tenant_id = p.tenant_id
   WHERE p.status = 'published'
     AND (p.closes_at IS NULL OR p.closes_at > now())
$$;

COMMENT ON FUNCTION app_careers_open_postings(boolean) IS
  'Published, unexpired postings of schools holding Careers now: public columns only. Reads only. S4-API-49.';

REVOKE ALL ON FUNCTION app_careers_open_postings(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_careers_open_postings(boolean) TO ai_school_app;

-- ------------------------------------------------------- the candidate's cell

-- tenant is FORCEd and no owner policy updates the open tenant's row, so this
-- lifts FORCE for the statement. Without it a non-superuser owner updates no row
-- and says nothing, and every candidate route then refuses in production alone.
ALTER TABLE tenant NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["open_careers"]'::jsonb
 WHERE kind = 'open'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'open_careers';

ALTER TABLE tenant FORCE ROW LEVEL SECURITY;

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'open_careers', 'W'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'open'
 WHERE r.key = 'open_adult' AND r.is_system
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
