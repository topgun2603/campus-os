-- The school calendar: the days a campus does not sit, and the days it marks
-- (S3-API-34).
--
-- Found by the parent app (S3-MOB-06): a holiday with no register was drawn as
-- "not marked" in a child's attendance calendar, because nothing anywhere said
-- the school was shut. "Not marked" is a sentence about a teacher; on Diwali
-- it is a false one. This table is where a school says which days it is not
-- open, so that every attendance view can tell the two apart.
--
-- One row is one entry on one campus's calendar, over one day or a run of
-- them. Per campus, because campuses of one school close on different days -
-- a local holiday in one city, a polling station in one building - and a
-- school-wide holiday is one entry per campus, written together.
--
-- Four kinds, and the only distinction the attendance views need is the one
-- the generated column makes:
--
--   holiday      a declared holiday: Diwali, Independence Day, the summer break
--   non_working  a closure that is not a holiday: rain, an election, a strike
--   exam         an exam day - the school is open, the register may be taken
--   event        a sports meet, a PTM - open, and on the calendar so the apps
--                can say so
--
-- An entry never refuses a register. A school that holds a remedial class on
-- a holiday marks it, and the mark stands: the calendar says what the school
-- planned, the register what happened.

CREATE TABLE school_calendar_entry (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  kind          text NOT NULL,
  title         text NOT NULL,
  note          text,

  -- Inclusive at both ends: a one-day holiday starts and ends on the day.
  starts_on     date NOT NULL,
  ends_on       date NOT NULL,

  -- Whether the campus is shut on these days. Generated, so "a holiday the
  -- register should have been taken on" is not a state a row can be in.
  school_closed boolean GENERATED ALWAYS AS (kind IN ('holiday', 'non_working')) STORED,

  -- Labels rather than foreign keys to app_user, for audit_event's reason:
  -- the record outlives the account.
  created_by_label text NOT NULL,
  updated_by_label text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT school_calendar_entry_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT school_calendar_entry_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_calendar_entry_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT school_calendar_entry_kind_known
    CHECK (kind IN ('holiday', 'non_working', 'exam', 'event')),
  CONSTRAINT school_calendar_entry_title_present
    CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT school_calendar_entry_note_length
    CHECK (note IS NULL OR (btrim(note) <> '' AND char_length(note) <= 500)),
  CONSTRAINT school_calendar_entry_ordered CHECK (ends_on >= starts_on),
  -- A year at most. The longest real entry is a summer break of about two
  -- months; a run of a decade is 2026 typed as 2036, and worth refusing.
  CONSTRAINT school_calendar_entry_span_plausible CHECK (ends_on - starts_on < 366),
  CONSTRAINT school_calendar_entry_labels_present
    CHECK (btrim(created_by_label) <> '' AND btrim(updated_by_label) <> '')
);

CREATE TRIGGER school_calendar_entry_set_updated_at BEFORE UPDATE ON school_calendar_entry
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "What is on this campus's calendar between these days", which is the only
-- question anything asks: the apps for a window around today, the register
-- for one day.
CREATE INDEX school_calendar_entry_campus_days
  ON school_calendar_entry (tenant_id, branch_id, starts_on, ends_on);

ALTER TABLE school_calendar_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_calendar_entry FORCE  ROW LEVEL SECURITY;

CREATE POLICY school_calendar_entry_isolation ON school_calendar_entry
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- DELETE, unlike most tables here: a holiday that is called off is not on the
-- calendar any more, and the audit_event written with the removal keeps what
-- it said.
GRANT SELECT, INSERT, UPDATE, DELETE ON school_calendar_entry TO campus_os_app;

COMMENT ON TABLE school_calendar_entry IS
  'One campus''s calendar: holidays and closures (school_closed) and the exam days and events the apps show. Never refuses a register.';
