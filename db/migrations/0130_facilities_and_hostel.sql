-- Facilities and hostel: blocks, rooms, beds, allotments, maintenance tickets,
-- bookable spaces and their bookings. S4-API-05.
--
-- The handoff's screen map has "Facilities & hostel - bed grid allotment,
-- maintenance, spaces" at /facilities, and the prototype draws it: a grid of
-- beds in a boys' hostel block (green occupied, outline free, peach in
-- maintenance), a maintenance list and a card of bookable spaces. Nothing in
-- the schema could hold any of it: S4-WEB-04 found no block, bed, allotment,
-- ticket or space.
--
-- Seven tables:
--
--   hostel_block        a building or wing, for boys, girls or either
--   hostel_room         a room on a floor of a block
--   hostel_bed          one bed in a room
--   hostel_allotment    one pupil in one bed from a day until a day
--   facility_space      a hall, lab or field that can be booked
--   facility_booking    one space for one stretch of time
--   facility_ticket     a maintenance job on a hostel room or a space
--
-- Five decisions this file makes.
--
-- **A bed holds one pupil and a pupil holds one bed, and the database says
-- so.** Two partial unique indexes on open allotments (vacated_on IS NULL):
-- one per bed, one per pupil. Two wardens allotting at once cannot both
-- succeed whatever the service checks first.
--
-- **Who sleeps where is child-safety data.** Every table carries tenant_id and
-- branch_id and is forced under RLS, so another school reads nothing. The
-- service then reads allotments only for the hostel permission (0131) and
-- only at the campuses the caller reaches. A parent holds no hostel cell.
--
-- **Closed is closed.** An allotment's bed, pupil and start day are fixed once
-- written; vacating is one-way. A mistaken allotment is vacated and a new one
-- made - the audit trail (0003) has both. The same holds for a ticket that is
-- closed and a booking that is cancelled.
--
-- **No two bookings overlap.** An exclusion constraint on live bookings of one
-- space: the half-open range [starts_at, ends_at) may not overlap another
-- booked range. Back-to-back is fine; cancelled bookings do not count.
--
-- **A room is out of use because a ticket says so.** A ticket on a room may be
-- raised with closes_room; while it is open the room is in maintenance (peach
-- in the grid) and no bed in it is allotted. There is no flag on the room to
-- forget to clear. The campus on a room, a bed and an allotment must agree
-- with its parent, enforced by composite foreign keys that carry branch_id.
--
-- Hostel fees are not modelled here. When a school bills them it does so
-- through its own fee flow; this schema holds no money.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- --------------------------------------------------------------- blocks

CREATE TABLE hostel_block (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,

  name        text NOT NULL,
  -- boys and girls blocks take only that gender; mixed takes any.
  kind        text NOT NULL DEFAULT 'mixed',

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hostel_block_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT hostel_block_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT hostel_block_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT hostel_block_name_unique UNIQUE (tenant_id, branch_id, name),
  CONSTRAINT hostel_block_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 80),
  CONSTRAINT hostel_block_kind_known CHECK (kind IN ('boys', 'girls', 'mixed'))
);

CREATE TRIGGER hostel_block_touch BEFORE UPDATE ON hostel_block
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- rooms

CREATE TABLE hostel_room (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  block_id    uuid NOT NULL,

  label       text NOT NULL,
  floor       int  NOT NULL DEFAULT 0,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hostel_room_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT hostel_room_block_fk
    FOREIGN KEY (tenant_id, block_id, branch_id) REFERENCES hostel_block (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT hostel_room_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT hostel_room_label_unique UNIQUE (tenant_id, block_id, label),
  CONSTRAINT hostel_room_label_present CHECK (btrim(label) <> '' AND char_length(label) <= 40),
  CONSTRAINT hostel_room_floor_sane CHECK (floor BETWEEN -2 AND 50)
);

CREATE TRIGGER hostel_room_touch BEFORE UPDATE ON hostel_room
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX hostel_room_by_block ON hostel_room (tenant_id, block_id, floor, label);

-- ----------------------------------------------------------------- beds

CREATE TABLE hostel_bed (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  room_id     uuid NOT NULL,

  label       text NOT NULL,
  -- active: can be allotted. retired: taken out of use, kept for history.
  status      text NOT NULL DEFAULT 'active',

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hostel_bed_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT hostel_bed_room_fk
    FOREIGN KEY (tenant_id, room_id, branch_id) REFERENCES hostel_room (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT hostel_bed_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT hostel_bed_label_unique UNIQUE (tenant_id, room_id, label),
  CONSTRAINT hostel_bed_label_present CHECK (btrim(label) <> '' AND char_length(label) <= 40),
  CONSTRAINT hostel_bed_status_known CHECK (status IN ('active', 'retired'))
);

CREATE TRIGGER hostel_bed_touch BEFORE UPDATE ON hostel_bed
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX hostel_bed_by_room ON hostel_bed (tenant_id, room_id, label);

-- ----------------------------------------------------------- allotments

CREATE TABLE hostel_allotment (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  bed_id      uuid NOT NULL,
  student_id  uuid NOT NULL,

  allotted_on date NOT NULL,
  vacated_on  date,
  vacate_note text,

  allotted_by_label text NOT NULL,
  vacated_by_label  text,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hostel_allotment_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT hostel_allotment_bed_fk
    FOREIGN KEY (tenant_id, bed_id, branch_id) REFERENCES hostel_bed (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT hostel_allotment_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT hostel_allotment_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT hostel_allotment_vacated_after CHECK (vacated_on IS NULL OR vacated_on >= allotted_on),
  CONSTRAINT hostel_allotment_closed_together CHECK (
    (vacated_on IS NULL AND vacated_by_label IS NULL)
    OR (vacated_on IS NOT NULL AND vacated_by_label IS NOT NULL)
  )
);

CREATE TRIGGER hostel_allotment_touch BEFORE UPDATE ON hostel_allotment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The rules: a bed holds one pupil, and a pupil holds one bed.
CREATE UNIQUE INDEX hostel_allotment_one_open_per_bed
  ON hostel_allotment (tenant_id, bed_id) WHERE vacated_on IS NULL;
CREATE UNIQUE INDEX hostel_allotment_one_open_per_student
  ON hostel_allotment (tenant_id, student_id) WHERE vacated_on IS NULL;
CREATE INDEX hostel_allotment_by_campus
  ON hostel_allotment (tenant_id, branch_id) WHERE vacated_on IS NULL;

CREATE OR REPLACE FUNCTION hostel_allotment_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.bed_id IS DISTINCT FROM OLD.bed_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.allotted_on IS DISTINCT FROM OLD.allotted_on THEN
    RAISE EXCEPTION 'A hostel allotment cannot change its bed, pupil, campus or start day'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.vacated_on IS NOT NULL AND (
       NEW.vacated_on IS DISTINCT FROM OLD.vacated_on
       OR NEW.vacate_note IS DISTINCT FROM OLD.vacate_note) THEN
    RAISE EXCEPTION 'A vacated hostel allotment cannot be reopened or changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER hostel_allotment_fixed
  BEFORE UPDATE ON hostel_allotment
  FOR EACH ROW EXECUTE FUNCTION hostel_allotment_is_fixed();

-- --------------------------------------------------------------- spaces

CREATE TABLE facility_space (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,

  name        text NOT NULL,
  kind        text,
  capacity    int,
  -- A space can be listed (and have jobs raised on it) without being bookable.
  bookable    boolean NOT NULL DEFAULT true,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT facility_space_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT facility_space_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT facility_space_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT facility_space_name_unique UNIQUE (tenant_id, branch_id, name),
  CONSTRAINT facility_space_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT facility_space_capacity_sane CHECK (capacity IS NULL OR capacity BETWEEN 0 AND 100000)
);

CREATE TRIGGER facility_space_touch BEFORE UPDATE ON facility_space
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------- bookings

CREATE TABLE facility_booking (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  space_id    uuid NOT NULL,

  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  purpose     text NOT NULL,

  -- booked: holds the space. cancelled: released, kept for history.
  status      text NOT NULL DEFAULT 'booked',
  booked_by_label    text NOT NULL,
  cancelled_by_label text,
  cancelled_at       timestamptz,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT facility_booking_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT facility_booking_space_fk
    FOREIGN KEY (tenant_id, space_id, branch_id) REFERENCES facility_space (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT facility_booking_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT facility_booking_ends_after_start CHECK (ends_at > starts_at),
  CONSTRAINT facility_booking_purpose_present CHECK (btrim(purpose) <> '' AND char_length(purpose) <= 200),
  CONSTRAINT facility_booking_status_known CHECK (status IN ('booked', 'cancelled')),
  CONSTRAINT facility_booking_cancelled_together CHECK (
    (status = 'booked' AND cancelled_at IS NULL AND cancelled_by_label IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_label IS NOT NULL)
  ),
  -- The rule: one space is not booked twice at once. [starts_at, ends_at) is
  -- half open, so a booking may start the instant another ends.
  CONSTRAINT facility_booking_no_overlap EXCLUDE USING gist (
    tenant_id WITH =,
    space_id WITH =,
    tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status = 'booked')
);

CREATE TRIGGER facility_booking_touch BEFORE UPDATE ON facility_booking
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX facility_booking_by_space ON facility_booking (tenant_id, space_id, starts_at);

CREATE OR REPLACE FUNCTION facility_booking_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.space_id IS DISTINCT FROM OLD.space_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
     OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN
    RAISE EXCEPTION 'A booking cannot change its space or its time; cancel it and book again'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A cancelled booking cannot be revived'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER facility_booking_fixed
  BEFORE UPDATE ON facility_booking
  FOR EACH ROW EXECUTE FUNCTION facility_booking_is_fixed();

-- -------------------------------------------------------------- tickets

CREATE TABLE facility_ticket (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,

  -- A job is on one hostel room or one space, never both and never neither.
  room_id     uuid,
  space_id    uuid,

  title       text NOT NULL,
  detail      text,
  priority    text NOT NULL DEFAULT 'normal',
  -- Room only: while open, the room is in maintenance and takes no allotment.
  closes_room boolean NOT NULL DEFAULT false,

  -- open: raised. assigned: someone is on it. closed: done.
  status      text NOT NULL DEFAULT 'open',
  assigned_staff_id uuid,
  assigned_at timestamptz,
  closed_at   timestamptz,
  resolution  text,

  raised_by_label    text NOT NULL,
  assigned_by_label  text,
  closed_by_label    text,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT facility_ticket_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT facility_ticket_room_fk
    FOREIGN KEY (tenant_id, room_id, branch_id) REFERENCES hostel_room (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT facility_ticket_space_fk
    FOREIGN KEY (tenant_id, space_id, branch_id) REFERENCES facility_space (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT facility_ticket_staff_fk
    FOREIGN KEY (tenant_id, assigned_staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT facility_ticket_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT facility_ticket_one_target CHECK ((room_id IS NULL) <> (space_id IS NULL)),
  CONSTRAINT facility_ticket_closes_room_only_on_rooms CHECK (NOT closes_room OR room_id IS NOT NULL),
  CONSTRAINT facility_ticket_title_present CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  CONSTRAINT facility_ticket_priority_known CHECK (priority IN ('low', 'normal', 'urgent')),
  CONSTRAINT facility_ticket_status_known CHECK (status IN ('open', 'assigned', 'closed')),
  CONSTRAINT facility_ticket_state_matches CHECK (
    (status = 'open' AND assigned_staff_id IS NULL AND closed_at IS NULL)
    OR (status = 'assigned' AND assigned_staff_id IS NOT NULL AND assigned_at IS NOT NULL AND closed_at IS NULL)
    OR (status = 'closed' AND closed_at IS NOT NULL AND closed_by_label IS NOT NULL
        AND btrim(coalesce(resolution, '')) <> '')
  )
);

CREATE TRIGGER facility_ticket_touch BEFORE UPDATE ON facility_ticket
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX facility_ticket_by_campus ON facility_ticket (tenant_id, branch_id, status, created_at DESC);
CREATE INDEX facility_ticket_open_room ON facility_ticket (tenant_id, room_id)
  WHERE status <> 'closed' AND room_id IS NOT NULL;
CREATE INDEX facility_ticket_open_space ON facility_ticket (tenant_id, space_id)
  WHERE status <> 'closed' AND space_id IS NOT NULL;

CREATE OR REPLACE FUNCTION facility_ticket_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.room_id IS DISTINCT FROM OLD.room_id
     OR NEW.space_id IS DISTINCT FROM OLD.space_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.title IS DISTINCT FROM OLD.title THEN
    RAISE EXCEPTION 'A maintenance ticket cannot change what it is about or where'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'A closed maintenance ticket cannot be reopened or changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER facility_ticket_fixed
  BEFORE UPDATE ON facility_ticket
  FOR EACH ROW EXECUTE FUNCTION facility_ticket_is_fixed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE hostel_block      ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_block      FORCE  ROW LEVEL SECURITY;
ALTER TABLE hostel_room       ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_room       FORCE  ROW LEVEL SECURITY;
ALTER TABLE hostel_bed        ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_bed        FORCE  ROW LEVEL SECURITY;
ALTER TABLE hostel_allotment  ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_allotment  FORCE  ROW LEVEL SECURITY;
ALTER TABLE facility_space    ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_space    FORCE  ROW LEVEL SECURITY;
ALTER TABLE facility_booking  ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_booking  FORCE  ROW LEVEL SECURITY;
ALTER TABLE facility_ticket   ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility_ticket   FORCE  ROW LEVEL SECURITY;

CREATE POLICY hostel_block_isolation ON hostel_block
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY hostel_room_isolation ON hostel_room
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY hostel_bed_isolation ON hostel_bed
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY hostel_allotment_isolation ON hostel_allotment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY facility_space_isolation ON facility_space
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY facility_booking_isolation ON facility_booking
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY facility_ticket_isolation ON facility_ticket
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE anywhere: a bed leaves use by being retired, an allotment is
-- history once vacated, a booking is cancelled and a ticket is closed.
GRANT SELECT, INSERT, UPDATE ON hostel_block     TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON hostel_room      TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON hostel_bed       TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON hostel_allotment TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON facility_space   TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON facility_booking TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON facility_ticket  TO ai_school_app;

COMMENT ON TABLE hostel_allotment IS
  'One pupil in one bed. Child-safety data: read only through the hostel permission and the caller''s campus reach.';
