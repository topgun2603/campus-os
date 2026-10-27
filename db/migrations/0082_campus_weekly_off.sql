-- Each campus sets its weekly off days (S3-API-46).
--
-- Owner question D41. Until now the phone guessed which weekdays are school
-- days from the days that happened to carry an attendance mark, which makes a
-- Sunday look like a missed day the first week a register is skipped, and makes
-- a streak break over a weekend. The school_calendar_entry table (0070) says
-- which DATES are shut; this says which WEEKDAYS never open, once, per campus.
--
-- One row per campus that has said so. ISO weekdays, Monday 1 to Sunday 7.
-- A campus with no row is a campus nobody has configured, and it reads as the
-- country's default, Sunday off ({7}), through campus_off_days() below - so the
-- answer is the same everywhere it is read (the streak, the timetable, the
-- calendar response) and a school is never one query away from disagreeing
-- with itself. An EMPTY array is a real answer too: a campus that sits all
-- seven days.
--
-- At most six off days: a campus with every weekday off has no school day to
-- count anything against, and the streak would never end.
--
-- Writing it is a permission cell and a reach (attendance W on a grant that
-- reaches the whole campus, like the calendar's entries), and every change is
-- audited with what it said before, in the transaction that made it. This
-- migration adds no cell: the preset roles that may close the school may also
-- say which weekdays it is shut.

-- A CHECK cannot hold a subquery, so "sorted and without duplicates" lives in a
-- function the constraint calls.
CREATE FUNCTION weekdays_are_normal(p_days smallint[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT p_days = coalesce(
    (SELECT array_agg(DISTINCT d ORDER BY d) FROM unnest(p_days) AS d),
    ARRAY[]::smallint[]
  )
$$;

CREATE TABLE campus_weekly_off (
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,

  off_days         smallint[] NOT NULL DEFAULT ARRAY[7]::smallint[],

  updated_by_label text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, branch_id),
  CONSTRAINT campus_weekly_off_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT campus_weekly_off_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,

  -- Weekdays that exist, no duplicates, sorted: two spellings of one answer
  -- would make "did anything change" a comparison nobody could trust.
  CONSTRAINT campus_weekly_off_valid_days
    CHECK (off_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
           AND cardinality(off_days) <= 6
           AND weekdays_are_normal(off_days)),
  CONSTRAINT campus_weekly_off_label_present CHECK (btrim(updated_by_label) <> '')
);

CREATE TRIGGER campus_weekly_off_set_updated_at BEFORE UPDATE ON campus_weekly_off
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE campus_weekly_off ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_weekly_off FORCE  ROW LEVEL SECURITY;

CREATE POLICY campus_weekly_off_isolation ON campus_weekly_off
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: putting a campus back to the default is an UPDATE to {7}, which
-- keeps the row and the history on it.
GRANT SELECT, INSERT, UPDATE ON campus_weekly_off TO ai_school_app;

-- The one place the default lives. SECURITY INVOKER (the default) on purpose:
-- it reads through the caller's row level security, so a campus of another
-- school is just a campus with no row and answers with the default - it
-- reveals nothing, because the default is public knowledge.
CREATE FUNCTION campus_off_days(p_branch_id uuid) RETURNS smallint[]
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(
    (SELECT w.off_days FROM campus_weekly_off w WHERE w.branch_id = p_branch_id),
    ARRAY[7]::smallint[]
  )
$$;

COMMENT ON TABLE campus_weekly_off IS
  'The ISO weekdays (Monday 1 .. Sunday 7) a campus never opens. No row means the default, Sunday; read it through campus_off_days().';
