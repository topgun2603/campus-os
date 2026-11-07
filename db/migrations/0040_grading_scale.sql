-- The grading scale: what a school calls 72 out of 80. S3-API-06.
--
-- 0038 left results with marks and a percentage and no grade, and said why:
-- nothing in the schema said what this school calls 72 out of 80, and putting
-- a CBSE nine-point scale in a migration would have decided it for every
-- school. So the scale is a row a school writes. The product ships a preset
-- (CBSE's nine-point CCE scale) as data in the API, which a school clones and
-- edits. It is never a default that applies when nobody chose it.
--
-- Three decisions worth saying out loud.
--
-- **A band is [min, max): the lower bound in, the upper bound out.** The one
-- exception is the top band, whose upper bound is 100 and includes it. Written
-- as half-open ranges, "no gaps and no overlaps" becomes exact: each band starts
-- where the one below it ends. With closed integer bands - CBSE prints "81-90"
-- and "91-100" - 90.5% belongs to no grade at all. Here it is A2, and 91.00%
-- is A1. The grade is looked up from the percentage a result shows (two
-- places), so a parent never reads "91.00%" next to an A2.
--
-- **A scale is not edited in place.** Changing a band writes a new revision
-- that supersedes the old one; the old one stays as it was. That is what makes
-- the next decision cheap.
--
-- **A published result keeps the scale it was published under.** Publishing a
-- mark sheet pins the scale in force at that moment, and the pin does not move
-- while the sheet stays published. A school that revises its scale in
-- February does not regrade September's results behind the parents' backs.
-- Grading published marks on a new scale is a reopen: a named HOD gives a
-- reason, the sheet is signed off again, and publishing it pins whatever is in
-- force then. That path exists already (0038), is audited, and is the only
-- one. A second "regrade" button would be another way to change what a parent
-- has already been shown, and fewer of those is better.
--
-- What is not here: subject-wise pass criteria (the prototype's "9-point scale
-- with subject-wise pass criteria"). A scale applies to a year and to a range
-- of classes. Whether a subject has its own pass mark is a question for the
-- report card (S3-DAT-03), and nobody has answered it yet.

-- ---------------------------------------------------------------- the bands

/*
 * What is wrong with a set of bands, in one sentence, or NULL if nothing is.
 *
 * A function rather than a string of CHECKs because the rule is about the set:
 * sorted by their lower bound, the bands start at 0, each one starts where the
 * previous one ended, and the last ends at 100. The API checks the same rules
 * first, with nicer words; this is the floor a psql session hits too.
 *
 * Passing is a threshold: once a band passes, every band above it passes. A
 * scale where 45% passes and 55% fails is not a scale anybody means.
 *
 * IMMUTABLE because it reads nothing but its argument, which is what a CHECK
 * needs.
 */
CREATE FUNCTION grading_bands_problem(bands jsonb) RETURNS text AS $$
DECLARE
  band       jsonb;
  prev_max   numeric;
  prev_pass  boolean := false;
  lo         numeric;
  hi         numeric;
  labels     text[] := ARRAY[]::text[];
BEGIN
  IF bands IS NULL OR jsonb_typeof(bands) <> 'array' OR jsonb_array_length(bands) = 0 THEN
    RETURN 'A grading scale has at least one band';
  END IF;
  IF jsonb_array_length(bands) > 20 THEN
    RETURN 'A grading scale has at most twenty bands';
  END IF;

  FOR band IN
    SELECT value FROM jsonb_array_elements(bands)
     ORDER BY CASE WHEN jsonb_typeof(value -> 'minPct') = 'number'
                   THEN (value ->> 'minPct')::numeric END NULLS FIRST
  LOOP
    IF jsonb_typeof(band) <> 'object'
       OR jsonb_typeof(band -> 'label') IS DISTINCT FROM 'string'
       OR btrim(band ->> 'label') = ''
       OR jsonb_typeof(band -> 'minPct') IS DISTINCT FROM 'number'
       OR jsonb_typeof(band -> 'maxPct') IS DISTINCT FROM 'number'
       OR jsonb_typeof(band -> 'passes') IS DISTINCT FROM 'boolean'
       OR (band ? 'gradePoint' AND jsonb_typeof(band -> 'gradePoint') NOT IN ('number', 'null')) THEN
      RETURN 'Every band has a label, a minPct, a maxPct and passes';
    END IF;

    lo := (band ->> 'minPct')::numeric;
    hi := (band ->> 'maxPct')::numeric;

    IF band ->> 'label' = ANY (labels) THEN
      RETURN format('Two bands are called %s', band ->> 'label');
    END IF;
    labels := labels || (band ->> 'label');

    IF lo >= hi THEN
      RETURN format('Band %s ends before it starts', band ->> 'label');
    END IF;
    IF prev_max IS NULL AND lo <> 0 THEN
      RETURN format('The lowest band starts at %s; a scale starts at 0', lo);
    END IF;
    IF prev_max IS NOT NULL AND lo > prev_max THEN
      RETURN format('Nothing grades %s%% to %s%%: the bands have a gap', prev_max, lo);
    END IF;
    IF prev_max IS NOT NULL AND lo < prev_max THEN
      RETURN format('Band %s starts at %s, inside the band below it', band ->> 'label', lo);
    END IF;
    IF prev_pass AND NOT (band ->> 'passes')::boolean THEN
      RETURN format('Band %s fails although a lower band passes', band ->> 'label');
    END IF;
    IF jsonb_typeof(band -> 'gradePoint') = 'number' AND (band ->> 'gradePoint')::numeric < 0 THEN
      RETURN format('Band %s has a negative grade point', band ->> 'label');
    END IF;

    prev_max  := hi;
    prev_pass := (band ->> 'passes')::boolean;
  END LOOP;

  IF prev_max <> 100 THEN
    RETURN format('The highest band ends at %s; a scale ends at 100', prev_max);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ---------------------------------------------------------------- the scale

/*
 * One revision of one scale.
 *
 * It applies to an academic year, the same "2026-27" string an exam and a
 * class carry, and to a range of classes by their ordinal: Grade 9 is ordinal
 * 9, so "classes 9 to 10" is a level, and a single class is a range of one.
 * No range means the whole school. A scale for a range wins over the
 * school-wide one, so a school can grade primary differently without writing
 * a scale per class.
 *
 * Per tenant and not per branch. The prototype offers the scale as a school
 * setting, and a child moving campus within one school should not change what
 * their 72% is called.
 */
CREATE TABLE grading_scale (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  name          text NOT NULL,
  academic_year text NOT NULL,

  min_class_ordinal int,
  max_class_ordinal int,

  /*
   * [{"label": "A1", "minPct": 91, "maxPct": 100, "gradePoint": 10,
   *   "passes": true, "remark": "Outstanding"}, ...]
   *
   * jsonb, as 0033's chapter weightage is: the bands are read and written as
   * one thing, nothing queries inside them, and the rule that matters - that
   * they tile 0 to 100 - is about the set, which a function can check and
   * separate rows could only check at commit.
   */
  bands         jsonb NOT NULL,

  -- The preset it was cloned from, if any: 'cbse_9_point'. A label, not a
  -- reference - the preset is data in the API, and this row is a copy.
  preset        text,

  revision      int NOT NULL DEFAULT 1,
  supersedes_id uuid,

  status        text NOT NULL DEFAULT 'active',

  created_by_label text NOT NULL,
  -- Who ended this revision - by revising it or retiring it - when and why.
  ended_by_label   text,
  ended_at         timestamptz,
  end_reason       text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT grading_scale_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT grading_scale_supersedes_same_tenant
    FOREIGN KEY (tenant_id, supersedes_id) REFERENCES grading_scale (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT grading_scale_tenant_scoped_key UNIQUE (tenant_id, id),
  -- A revision is superseded once: two people revising the same scale at
  -- once must not both succeed and leave two "next" revisions.
  CONSTRAINT grading_scale_superseded_once UNIQUE (tenant_id, supersedes_id),

  CONSTRAINT grading_scale_bands_tile CHECK (grading_bands_problem(bands) IS NULL),

  CONSTRAINT grading_scale_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT grading_scale_year_shape CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT grading_scale_range_whole
    CHECK ((min_class_ordinal IS NULL) = (max_class_ordinal IS NULL)),
  CONSTRAINT grading_scale_range_ordered
    CHECK (min_class_ordinal IS NULL OR min_class_ordinal <= max_class_ordinal),

  CONSTRAINT grading_scale_revision_positive CHECK (revision > 0),
  CONSTRAINT grading_scale_revision_has_a_predecessor
    CHECK ((revision = 1) = (supersedes_id IS NULL)),

  CONSTRAINT grading_scale_status_known
    CHECK (status IN ('active', 'superseded', 'retired')),
  CONSTRAINT grading_scale_end_names_a_person
    CHECK ((status = 'active') = (ended_at IS NULL AND ended_by_label IS NULL)),
  CONSTRAINT grading_scale_retirement_says_why
    CHECK (status <> 'retired' OR (end_reason IS NOT NULL AND btrim(end_reason) <> '')),
  CONSTRAINT grading_scale_created_by_present CHECK (btrim(created_by_label) <> ''),

  /*
   * One active scale per year for any class. Two active scales for Grade 9 in
   * 2026-27 would make a child's grade depend on which one a query found
   * first. Ranges are inclusive at both ends: 1-5 and 5-8 overlap at 5.
   */
  CONSTRAINT grading_scale_ranges_disjoint
    EXCLUDE USING gist (
      tenant_id WITH =,
      academic_year WITH =,
      int4range(min_class_ordinal, max_class_ordinal, '[]') WITH &&
    ) WHERE (status = 'active' AND min_class_ordinal IS NOT NULL)
);

-- And one school-wide one, which the exclusion above cannot see (NULL ranges).
CREATE UNIQUE INDEX grading_scale_one_school_wide
  ON grading_scale (tenant_id, academic_year)
  WHERE status = 'active' AND min_class_ordinal IS NULL;

CREATE INDEX grading_scale_year_idx ON grading_scale (tenant_id, academic_year, status);

CREATE TRIGGER grading_scale_set_updated_at BEFORE UPDATE ON grading_scale
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * A revision does not change. The only move is out of active - superseded by
 * a new revision, or retired - and out is for good.
 *
 * Column by column, not NEW.* against OLD.*, for 0033's reason: set_updated_at
 * has already moved updated_at by the time this runs.
 */
CREATE OR REPLACE FUNCTION grading_scale_guard() RETURNS trigger AS $$
BEGIN
  IF (NEW.tenant_id, NEW.name, NEW.academic_year, NEW.min_class_ordinal, NEW.max_class_ordinal,
      NEW.bands, NEW.preset, NEW.revision, NEW.supersedes_id, NEW.created_by_label, NEW.created_at)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.name, OLD.academic_year, OLD.min_class_ordinal, OLD.max_class_ordinal,
      OLD.bands, OLD.preset, OLD.revision, OLD.supersedes_id, OLD.created_by_label, OLD.created_at)
  THEN
    RAISE EXCEPTION 'A grading scale is not edited in place'
      USING ERRCODE = 'check_violation',
            HINT = 'Revise it: the new revision supersedes this one, and results published under this one keep it.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.status <> 'active' THEN
    RAISE EXCEPTION 'A % grading scale stays %', OLD.status, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER grading_scale_immutable
  BEFORE UPDATE ON grading_scale
  FOR EACH ROW EXECUTE FUNCTION grading_scale_guard();

/*
 * The scale in force for a paper's exam: its year, its class's ordinal. A
 * scale for a range of classes beats the school-wide one. NULL when the school
 * has not set one.
 *
 * Invoker's rights, deliberately. The caller is campus_os_app under row level
 * security and needs only its own school's scales; the joins also hold each
 * row to the paper's tenant, so the owner calling it (a superuser, past RLS)
 * gets the same answer.
 */
CREATE FUNCTION grading_scale_for_paper(p_paper_id uuid) RETURNS uuid AS $$
  SELECT g.id
    FROM exam_paper p
    JOIN exam e  ON e.tenant_id = p.tenant_id AND e.id = p.exam_id
    JOIN class c ON c.tenant_id = p.tenant_id AND c.id = e.class_id
    JOIN grading_scale g
      ON g.tenant_id = p.tenant_id
     AND g.academic_year = e.academic_year
     AND g.status = 'active'
     AND (g.min_class_ordinal IS NULL OR c.ordinal BETWEEN g.min_class_ordinal AND g.max_class_ordinal)
   WHERE p.id = p_paper_id
   ORDER BY (g.min_class_ordinal IS NULL), g.max_class_ordinal - g.min_class_ordinal
   LIMIT 1;
$$ LANGUAGE sql STABLE;

-- ------------------------------------------------- the pin on a mark sheet

/*
 * The scale a published sheet's grades were read from.
 *
 * Set when the sheet is published, to the scale in force then; NULL when the
 * school had none, and then the results say so rather than borrowing today's.
 * A reopen takes the sheet back to entering and clears it, and publishing
 * again pins whatever is in force at that point - the one way a published
 * result changes grade, and it carries a name and a reason.
 */
ALTER TABLE exam_mark_sheet ADD COLUMN grading_scale_id uuid;

ALTER TABLE exam_mark_sheet
  ADD CONSTRAINT exam_mark_sheet_scale_same_tenant
    FOREIGN KEY (tenant_id, grading_scale_id) REFERENCES grading_scale (tenant_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT exam_mark_sheet_scale_only_when_published
    CHECK (grading_scale_id IS NULL OR status = 'published');

CREATE OR REPLACE FUNCTION exam_mark_sheet_scale_guard() RETURNS trigger AS $$
DECLARE
  in_force uuid;
BEGIN
  IF OLD.status = 'published' AND NEW.status = 'published'
     AND NEW.grading_scale_id IS DISTINCT FROM OLD.grading_scale_id THEN
    RAISE EXCEPTION 'A published result keeps the grading scale it was published under'
      USING ERRCODE = 'check_violation',
            HINT = 'Reopen the marks with a reason; publishing them again grades them on the scale in force then.';
  END IF;

  IF NEW.status = 'published' AND OLD.status <> 'published' THEN
    in_force := grading_scale_for_paper(NEW.paper_id);
    IF NEW.grading_scale_id IS DISTINCT FROM in_force THEN
      RAISE EXCEPTION 'Marks are published under the grading scale in force for their exam'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exam_mark_sheet_scale_pin
  BEFORE UPDATE ON exam_mark_sheet
  FOR EACH ROW EXECUTE FUNCTION exam_mark_sheet_scale_guard();

CREATE INDEX exam_mark_sheet_scale_idx
  ON exam_mark_sheet (tenant_id, grading_scale_id)
  WHERE grading_scale_id IS NOT NULL;

-- -------------------------------------------------------------------- RLS

ALTER TABLE grading_scale ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_scale FORCE  ROW LEVEL SECURITY;

CREATE POLICY grading_scale_isolation ON grading_scale
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a published result points at its revision, and a revision nobody
-- used is retired like any other.
GRANT SELECT, INSERT, UPDATE ON grading_scale TO campus_os_app;

COMMENT ON TABLE grading_scale IS
  'One revision of a school-authored grading scale. Bands are [minPct, maxPct), the top band includes 100. Never edited in place.';
COMMENT ON COLUMN exam_mark_sheet.grading_scale_id IS
  'The scale pinned when the sheet was published. Does not move while published; a reopen clears it.';
