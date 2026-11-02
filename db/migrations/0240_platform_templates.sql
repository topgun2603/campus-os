-- Board templates and state holiday calendars (owner, 2026-11-02, S4-PLT-38).
--
-- So a new school is set up in an hour: the platform keeps, per board, the
-- classes, the subjects each class takes and a grading scale, and per state
-- the public holidays of each academic year. Opening a school (S4-PLT-10)
-- applies its board's template and its state's holidays; an operator can
-- re-apply them to a school later, after a preview of what would be added.
--
-- 1. platform_board_template: one row per board, written the first time an
--    operator edits that board. Until then the API's built-in template stands,
--    the way grading presets are data in the API (0040). The report-card terms
--    are kept here too, but nothing applies them: a school has no term table
--    yet (me.service: "it arrives with the timetable schema").
--
-- 2. platform_state_holiday: one row per state, day and holiday. The three
--    national holidays are the API's, for every state; these rows are each
--    state's own.
--
-- Both are the platform's: forced RLS on the platform tenant. Applying writes
-- into the school's own tables, in the school's own tenant, and only adds -
-- an existing class, subject, scale or calendar entry is never changed.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables.

CREATE TABLE platform_board_template (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  board            text NOT NULL,
  -- {subjects: [{code, name}], classes: [{name, ordinal, subjects: [code]}],
  --  grading: {name, bands: [...]}, terms: [name]}. Read and written whole,
  --  and checked by the API before it is stored, as grading bands are.
  body             jsonb NOT NULL,
  updated_by_label text NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_board_template_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_board_template_board_known CHECK (board IN ('cbse', 'icse', 'state', 'ib', 'igcse', 'other')),
  CONSTRAINT platform_board_template_one_per_board UNIQUE (tenant_id, board),
  CONSTRAINT platform_board_template_body_shape
    CHECK (coalesce(jsonb_typeof(body -> 'subjects') = 'array' AND jsonb_typeof(body -> 'classes') = 'array'
       AND jsonb_typeof(body -> 'grading') = 'object' AND jsonb_typeof(body -> 'terms') = 'array', false))
);

CREATE TRIGGER platform_board_template_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_board_template
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_board_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_board_template FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_board_template_isolation ON platform_board_template
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_board_template TO ai_school_app;
CREATE POLICY platform_board_template_owner_reads ON platform_board_template
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE TABLE platform_state_holiday (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  state_code       text NOT NULL,
  on_date          date NOT NULL,
  title            text NOT NULL,
  updated_by_label text NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_state_holiday_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_state_holiday_state_shape CHECK (state_code ~ '^[0-9]{2}$'),
  CONSTRAINT platform_state_holiday_title_present CHECK (length(btrim(title)) BETWEEN 2 AND 120),
  CONSTRAINT platform_state_holiday_one_a_day UNIQUE (tenant_id, state_code, on_date)
);

CREATE TRIGGER platform_state_holiday_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_state_holiday
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_state_holiday ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_state_holiday FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_state_holiday_isolation ON platform_state_holiday
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_state_holiday TO ai_school_app;
CREATE POLICY platform_state_holiday_owner_reads ON platform_state_holiday
  FOR SELECT TO CURRENT_USER
  USING (true);
