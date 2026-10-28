-- School events: what a campus puts on for a class, a section or the whole
-- campus, and publishes to the parent and student apps (S4-API-04).
--
-- Not school_calendar_entry (0070). That table is the calendar's own record of
-- the days the school is open or shut, and it never refuses a register; it
-- has no audience and no draft, and every member of a campus reads all of it.
-- An event is the opposite sort of thing: it is written first and shown later,
-- it is for somebody in particular (Grade 8 B's trip, not the school's), and
-- calling it off is something the people it was shown to must hear about.
-- Holidays and closures therefore stay where they are - they are what the
-- attendance views and D39's "skip closed days" already read - and the events
-- screen draws both on one grid.
--
-- One row is one event on one campus. Its audience is exactly one of:
--
--   the whole campus      class_id and section_id both null
--   one class             class_id set
--   one section           section_id set
--
-- and the audience decides who is told and who syncs it: a guardian or pupil
-- with a child in the audience, staff whose grants reach it.
--
-- Three states, one way through them:
--
--   draft      written, visible to the people who write events, and to nobody else
--   published  in the change feed of everyone the audience reaches; they were told
--   cancelled  was called off. Terminal. A published event that is cancelled
--              leaves every phone as a removal, via sync_tombstone, and the
--              people it was shown to are told once more.
--
-- Nothing is deleted. A draft nobody wants is cancelled, which keeps what it
-- said, and the audit trail beside it.

CREATE TABLE school_event (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  title         text NOT NULL,
  description   text,
  location      text,

  -- Inclusive at both ends. Times are the school's own clock (Asia/Kolkata),
  -- both or neither: no times is an all-day event.
  starts_on     date NOT NULL,
  ends_on       date NOT NULL,
  starts_at     time,
  ends_at       time,

  -- The audience. At most one of the two is set; neither is the whole campus.
  class_id      uuid,
  section_id    uuid,

  status        text NOT NULL DEFAULT 'draft',
  published_at  timestamptz,
  cancelled_at  timestamptz,
  cancel_reason text,

  -- Labels rather than foreign keys to app_user, for audit_event's reason:
  -- the record outlives the account.
  created_by_label   text NOT NULL,
  updated_by_label   text NOT NULL,
  published_by_label text,
  cancelled_by_label text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  -- The change feed's position (0041), stamped by sync_stamp below.
  sync_xid      xid8   NOT NULL DEFAULT pg_current_xact_id(),
  sync_seq      bigint NOT NULL DEFAULT nextval('sync_change_seq'),

  CONSTRAINT school_event_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT school_event_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_event_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_event_section_same_tenant
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_event_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT school_event_title_present
    CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT school_event_description_length
    CHECK (description IS NULL OR (btrim(description) <> '' AND char_length(description) <= 2000)),
  CONSTRAINT school_event_location_length
    CHECK (location IS NULL OR (btrim(location) <> '' AND char_length(location) <= 120)),
  CONSTRAINT school_event_ordered CHECK (ends_on >= starts_on),
  CONSTRAINT school_event_span_plausible CHECK (ends_on - starts_on < 366),
  CONSTRAINT school_event_times_together CHECK ((starts_at IS NULL) = (ends_at IS NULL)),
  -- Within a day the end is after the start; across days any pair is fine.
  CONSTRAINT school_event_times_ordered
    CHECK (starts_at IS NULL OR ends_on > starts_on OR ends_at > starts_at),
  CONSTRAINT school_event_one_audience CHECK (class_id IS NULL OR section_id IS NULL),
  CONSTRAINT school_event_status_known CHECK (status IN ('draft', 'published', 'cancelled')),
  CONSTRAINT school_event_status_stamps CHECK (
    (status = 'draft' AND published_at IS NULL AND cancelled_at IS NULL)
    OR (status = 'published' AND published_at IS NOT NULL AND cancelled_at IS NULL
        AND published_by_label IS NOT NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_label IS NOT NULL)
  ),
  CONSTRAINT school_event_cancel_reason_length
    CHECK (cancel_reason IS NULL OR (btrim(cancel_reason) <> '' AND char_length(cancel_reason) <= 500)),
  CONSTRAINT school_event_labels_present
    CHECK (btrim(created_by_label) <> '' AND btrim(updated_by_label) <> '')
);

CREATE TRIGGER school_event_set_updated_at BEFORE UPDATE ON school_event
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The change feed's own index: everything since a cursor, for one school.
ALTER TABLE school_event ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON school_event
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE INDEX school_event_sync_idx ON school_event (tenant_id, sync_xid, sync_seq);

-- "What is on this campus between these days", which is the console's month
-- grid, and what a phone asks for a window around today.
CREATE INDEX school_event_campus_days
  ON school_event (tenant_id, branch_id, starts_on, ends_on);

ALTER TABLE school_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_event FORCE  ROW LEVEL SECURITY;

CREATE POLICY school_event_isolation ON school_event
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: an event is cancelled, never removed.
GRANT SELECT, INSERT, UPDATE ON school_event TO ai_school_app;

COMMENT ON TABLE school_event IS
  'An event a campus puts on for the whole campus, a class or a section: draft, published to the parent and student apps, or cancelled. See 0123.';

/*
 * Leaving the feed. An event leaves a phone by being cancelled, or by moving
 * to an audience that phone does not reach. A tombstone records where the
 * event WAS - campus, class, section - and nothing about it; who is told is
 * decided at read time by the reach rule the event is read under, as for every
 * other feed (0041, 0086). Only an event that had been published ever reached
 * a phone, so only that writes one.
 */
ALTER TABLE sync_tombstone ADD COLUMN class_id uuid;

ALTER TABLE sync_tombstone DROP CONSTRAINT sync_tombstone_table_known;
ALTER TABLE sync_tombstone ADD CONSTRAINT sync_tombstone_table_known
  CHECK (table_name IN ('student', 'attendance_mark', 'timetable_entry', 'exam_mark',
                        'content_item', 'content_progress', 'school_event'));

CREATE FUNCTION sync_school_event_left() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id, class_id, section_id)
  VALUES (OLD.tenant_id, 'school_event', OLD.id, 'moved', OLD.branch_id, OLD.class_id, OLD.section_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_school_event_left AFTER UPDATE OF status, branch_id, class_id, section_id
  ON school_event
  FOR EACH ROW
  WHEN (OLD.status = 'published'
        AND (NEW.status IS DISTINCT FROM 'published'
             OR OLD.branch_id IS DISTINCT FROM NEW.branch_id
             OR OLD.class_id IS DISTINCT FROM NEW.class_id
             OR OLD.section_id IS DISTINCT FROM NEW.section_id))
  EXECUTE FUNCTION sync_school_event_left();
