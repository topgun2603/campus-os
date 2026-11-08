-- A careers profile in entries, 2026-11-08. S4-API-58.
--
--   Owner: "we need to get the qualification separately, and experience one
--   by one, because teacher may be working in multiple schools, then option
--   to select working to current school", and whatever else a job portal
--   needs for applicants and schools to filter on.
--
--   The profile keeps three lists, each one entry per thing:
--
--     education    each degree: level, degree, specialisation, institution,
--                  university, year, score, regular or distance.
--     training     each teacher-training course or eligibility test: B.Ed.,
--                  D.El.Ed., NTT, Montessori, B.P.Ed., M.Ed., CTET paper I or
--                  II, a state TET, NET or SET. Kept apart from degrees because
--                  that is what a school's requirement names.
--     experience   each job: school, city, designation, employment type,
--                  boards, subjects, classes, from and to month. At most one
--                  is current (owner); the database holds that rule too.
--
--   The service checks each entry's shape. The columns it derives from them -
--   years of experience with an overlap counted once, the current school, the
--   highest level, the kinds of training - are plain columns, because they are
--   what filters read.
--
--   Gender and date of birth are optional (owner). A school sees them on an
--   application and filters on neither; the API offers no such filter.
--
--   Applying copies all of it onto the application, as the profile was copied
--   before (0267): the guard already holds every column it does not name as
--   what was sent, so none of these can change after.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds columns to careers_candidate and careers_application, all with
--     defaults; no existing column changes.
--   * Turns each candidate's free-text qualifications into education entries
--     at level 'other', so nothing a candidate wrote is lost. They re-sort them
--     on their next save. Applications already sent keep their text as it was.

ALTER TABLE careers_candidate
  ADD COLUMN education            jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN training             jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN experience           jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN gender               text,
  ADD COLUMN date_of_birth        date,
  ADD COLUMN languages            text[] NOT NULL DEFAULT '{}',
  ADD COLUMN skills               text[] NOT NULL DEFAULT '{}',
  ADD COLUMN preferred_roles      text[] NOT NULL DEFAULT '{}',
  ADD COLUMN preferred_job_types  text[] NOT NULL DEFAULT '{}',
  ADD COLUMN preferred_cities     text[] NOT NULL DEFAULT '{}',
  ADD COLUMN willing_to_relocate  boolean NOT NULL DEFAULT false,
  ADD COLUMN current_monthly      integer,
  -- Derived by the service from the entries, on every save.
  ADD COLUMN highest_education    text,
  ADD COLUMN training_kinds       text[] NOT NULL DEFAULT '{}',
  ADD COLUMN current_school       text,
  ADD COLUMN current_title        text,
  ADD CONSTRAINT careers_candidate_entries_arrays CHECK (
    jsonb_typeof(education) = 'array' AND jsonb_array_length(education) <= 15
    AND jsonb_typeof(training) = 'array' AND jsonb_array_length(training) <= 15
    AND jsonb_typeof(experience) = 'array' AND jsonb_array_length(experience) <= 30),
  ADD CONSTRAINT careers_candidate_one_current CHECK (
    jsonb_array_length(jsonb_path_query_array(experience, '$[*] ? (@.current == true)')) <= 1),
  ADD CONSTRAINT careers_candidate_gender_known CHECK (gender IS NULL OR gender IN ('female', 'male', 'other')),
  ADD CONSTRAINT careers_candidate_born CHECK (date_of_birth IS NULL OR date_of_birth >= DATE '1940-01-01'),
  ADD CONSTRAINT careers_candidate_job_types_known CHECK (preferred_job_types <@ ARRAY['full_time', 'part_time', 'contract']::text[]),
  ADD CONSTRAINT careers_candidate_current_pay CHECK (current_monthly IS NULL OR current_monthly BETWEEN 1000 AND 1000000),
  ADD CONSTRAINT careers_candidate_highest_known CHECK (highest_education IS NULL OR highest_education IN (
    'secondary', 'higher_secondary', 'diploma', 'bachelor', 'master', 'mphil', 'phd', 'other'));

ALTER TABLE careers_application
  ADD COLUMN applicant_education           jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN applicant_training            jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN applicant_experience_entries  jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN applicant_gender              text,
  ADD COLUMN applicant_date_of_birth       date,
  ADD COLUMN applicant_languages           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN applicant_skills              text[] NOT NULL DEFAULT '{}',
  ADD COLUMN applicant_preferred_cities    text[] NOT NULL DEFAULT '{}',
  ADD COLUMN applicant_relocate            boolean NOT NULL DEFAULT false,
  ADD COLUMN applicant_current_monthly     integer,
  ADD COLUMN applicant_highest_education   text,
  ADD COLUMN applicant_training_kinds      text[] NOT NULL DEFAULT '{}',
  ADD COLUMN applicant_current_school      text,
  ADD COLUMN applicant_current_title       text,
  ADD CONSTRAINT careers_application_entries_arrays CHECK (
    jsonb_typeof(applicant_education) = 'array'
    AND jsonb_typeof(applicant_training) = 'array'
    AND jsonb_typeof(applicant_experience_entries) = 'array'),
  ADD CONSTRAINT careers_application_gender_known CHECK (applicant_gender IS NULL OR applicant_gender IN ('female', 'male', 'other'));

-- What the pipeline filters on, inside one school's postings.
CREATE INDEX careers_application_training ON careers_application USING gin (applicant_training_kinds);

-- The old free text, kept as entries. Only rows that have some.
UPDATE careers_candidate c
   SET education = (
         SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'level', 'other', 'degree', q, 'specialisation', '', 'institution', '', 'university', '',
                  'year', NULL, 'pursuing', false, 'score', '', 'mode', NULL) ORDER BY n), '[]'::jsonb)
           FROM unnest(c.qualifications) WITH ORDINALITY AS u(q, n)
          WHERE btrim(q) <> '' ),
       highest_education = 'other'
 WHERE cardinality(c.qualifications) > 0;

COMMENT ON COLUMN careers_candidate.experience IS
  'Each job the candidate has held, as entries; at most one current. experience_years, current_school and current_title are derived from it by the API. S4-API-58.';
COMMENT ON COLUMN careers_candidate.training IS
  'Teacher-training courses and eligibility tests (B.Ed., D.El.Ed., CTET, a state TET, NET/SET), one entry each. training_kinds is derived from it. S4-API-58.';
COMMENT ON COLUMN careers_candidate.date_of_birth IS
  'Optional, by the owner''s decision. Shown to a school on an application; never a filter. S4-API-58.';
COMMENT ON COLUMN careers_application.applicant_experience_entries IS
  'The candidate''s jobs as they stood when they applied. S4-API-58.';
