-- Transport: vehicles, crew, routes, stops with geofences, pupils assigned to
-- stops, and boarding events. S4-TRA-01.
--
-- The handoff's screen map has "Smart Transport - /transport - route select,
-- timeline, safety signals", its student entity carries transport_route_id,
-- and its attendance note says "bus boarding pre-fills but teacher wins".
-- Nothing in the schema could hold a route, a stop, a bus or a tap of a card.
-- S4-TRA-02 (live positions), S4-TRA-03 (route optimisation) and S4-TRA-04
-- (safety signals) all build on these six tables; none of their work is here.
--
--   transport_vehicle     a bus or van: registration, seats, and the three
--                         papers that expire (fitness, permit, insurance)
--   transport_crew        a member of staff on duty as a driver or attendant
--   transport_route       a route at one campus, its vehicle and its crew
--   transport_stop        a stop on a route: a point and a geofence radius
--   transport_assignment  one pupil on one route, boarding at one stop
--   transport_boarding    one board or alight, at a stop, as a device saw it
--
-- Six decisions this file makes.
--
-- **No PostGIS.** The image is pgvector/pgvector:pg16, which ships no
-- postgis extension (checked: pg_available_extensions has none). A stop is
-- lat/lng numeric plus a radius in metres, and geo_distance_m() below is the
-- haversine distance. A radius, not a polygon: a polygon without PostGIS is
-- a point-in-polygon routine we would own. ADR-0019 records the fallback and
-- what moving to PostGIS costs.
--
-- **Where a child is, and when, is child-safety data.** Every table carries
-- tenant_id and branch_id and is forced under RLS, so another school reads
-- nothing. The service reads a pupil's stop and boardings only through the
-- transport permission: a campus grant for the office, own_children for a
-- guardian, and own_route (0149) for a driver or attendant, who sees only the
-- manifest of the route they crew, for today.
--
-- **A bus does not carry more pupils than it has seats.** A trigger on
-- assignment locks the route and counts its open assignments against the
-- vehicle's capacity; a trigger on the route refuses a vehicle smaller than
-- the load already on it. Two clerks assigning at once serialise on the
-- route row. A route with no vehicle yet has no seat limit to break.
--
-- **A replayed tap is one event.** A device offline in a hill-road dead zone
-- queues boardings and sends them again; (tenant_id, idempotency_key) is
-- unique, so a replay finds the row it already wrote.
--
-- **A boarding is never edited.** No UPDATE grant and a trigger that refuses
-- one: a wrong tap is answered by the next tap, not by rewriting history.
--
-- **Location history expires.** transport_location_retention() is 90 days.
-- A boarding older than that, and an assignment that ended more than that
-- long ago, may be deleted by transport_purge_expired(); anything younger
-- may not be deleted by anybody, which a trigger enforces. Nothing here runs
-- the purge on a schedule - that is the scheduler's (see ADR-0019).

-- ------------------------------------------------------------ geography

-- Great-circle distance in metres, by the haversine formula on a sphere of
-- the mean Earth radius. Good to well under 0.5% at a bus stop's scale, which
-- is far inside a phone's GPS error. Immutable, so it may sit in an index.
CREATE FUNCTION geo_distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
RETURNS float8
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT 2 * 6371008.8 * asin(sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2)
           + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
         ))
$$;

GRANT EXECUTE ON FUNCTION geo_distance_m(float8, float8, float8, float8) TO ai_school_app;

-- How long where-a-child-was is kept. One place, so the purge and the delete
-- guard cannot disagree.
CREATE FUNCTION transport_location_retention() RETURNS interval
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT interval '90 days' $$;

GRANT EXECUTE ON FUNCTION transport_location_retention() TO ai_school_app;

-- ------------------------------------------------------------- vehicles

CREATE TABLE transport_vehicle (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,

  -- Stored without spaces or hyphens, upper case: "KA 01 AB 1234" is KA01AB1234.
  registration_no       text NOT NULL,
  kind                  text NOT NULL DEFAULT 'bus',
  capacity              int  NOT NULL,

  -- The three papers a school bus cannot run without. A lapsed one is flagged,
  -- never silently allowed: see the service's compliance view.
  fitness_expires_on    date NOT NULL,
  permit_expires_on     date NOT NULL,
  insurance_expires_on  date NOT NULL,

  status                text NOT NULL DEFAULT 'active',

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_vehicle_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_vehicle_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_vehicle_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT transport_vehicle_registration_unique UNIQUE (tenant_id, registration_no),
  CONSTRAINT transport_vehicle_registration_shape CHECK (registration_no ~ '^[A-Z0-9]{4,15}$'),
  CONSTRAINT transport_vehicle_kind_known CHECK (kind IN ('bus', 'van', 'car')),
  CONSTRAINT transport_vehicle_capacity_sane CHECK (capacity BETWEEN 1 AND 120),
  CONSTRAINT transport_vehicle_status_known CHECK (status IN ('active', 'retired'))
);

CREATE TRIGGER transport_vehicle_touch BEFORE UPDATE ON transport_vehicle
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------- crew

CREATE TABLE transport_crew (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  staff_id            uuid NOT NULL,

  duty                text NOT NULL,
  licence_no          text,
  licence_expires_on  date,
  status              text NOT NULL DEFAULT 'active',

  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_crew_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_crew_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_crew_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_crew_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT transport_crew_duty_key UNIQUE (tenant_id, id, duty),
  CONSTRAINT transport_crew_one_duty_each UNIQUE (tenant_id, staff_id, duty),
  CONSTRAINT transport_crew_duty_known CHECK (duty IN ('driver', 'attendant')),
  CONSTRAINT transport_crew_status_known CHECK (status IN ('active', 'retired')),
  -- A driver carries a licence and its expiry; an attendant needs neither.
  CONSTRAINT transport_crew_driver_licensed CHECK (
    duty <> 'driver' OR (btrim(coalesce(licence_no, '')) <> '' AND licence_expires_on IS NOT NULL)
  )
);

CREATE TRIGGER transport_crew_touch BEFORE UPDATE ON transport_crew
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- routes

CREATE TABLE transport_route (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  code          text NOT NULL,
  name          text NOT NULL,
  vehicle_id    uuid,
  driver_id     uuid,
  attendant_id  uuid,
  -- The duty each crew column must hold, so the foreign keys below can say it.
  driver_duty     text NOT NULL DEFAULT 'driver' CHECK (driver_duty = 'driver'),
  attendant_duty  text NOT NULL DEFAULT 'attendant' CHECK (attendant_duty = 'attendant'),
  status        text NOT NULL DEFAULT 'active',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_route_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_route_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- A route's bus and crew are at the route's own campus.
  CONSTRAINT transport_route_vehicle_fk
    FOREIGN KEY (tenant_id, vehicle_id, branch_id) REFERENCES transport_vehicle (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_route_driver_campus_fk
    FOREIGN KEY (tenant_id, driver_id, branch_id) REFERENCES transport_crew (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_route_attendant_campus_fk
    FOREIGN KEY (tenant_id, attendant_id, branch_id) REFERENCES transport_crew (tenant_id, id, branch_id) ON DELETE RESTRICT,
  -- And a driver is a driver, an attendant an attendant.
  CONSTRAINT transport_route_driver_duty_fk
    FOREIGN KEY (tenant_id, driver_id, driver_duty) REFERENCES transport_crew (tenant_id, id, duty) ON DELETE RESTRICT,
  CONSTRAINT transport_route_attendant_duty_fk
    FOREIGN KEY (tenant_id, attendant_id, attendant_duty) REFERENCES transport_crew (tenant_id, id, duty) ON DELETE RESTRICT,
  CONSTRAINT transport_route_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT transport_route_code_unique UNIQUE (tenant_id, branch_id, code),
  CONSTRAINT transport_route_code_present CHECK (btrim(code) <> '' AND char_length(code) <= 20),
  CONSTRAINT transport_route_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT transport_route_status_known CHECK (status IN ('active', 'retired'))
);

CREATE TRIGGER transport_route_touch BEFORE UPDATE ON transport_route
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX transport_route_by_driver ON transport_route (tenant_id, driver_id) WHERE driver_id IS NOT NULL;
CREATE INDEX transport_route_by_attendant ON transport_route (tenant_id, attendant_id) WHERE attendant_id IS NOT NULL;

-- ---------------------------------------------------------------- stops

CREATE TABLE transport_stop (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  route_id    uuid NOT NULL,

  seq         int  NOT NULL,
  name        text NOT NULL,
  -- WGS84 degrees, to about 11 cm. See ADR-0019 for why not a geography point.
  lat         numeric(9, 6) NOT NULL,
  lng         numeric(9, 6) NOT NULL,
  -- The geofence: a circle of this many metres around the point.
  radius_m    int NOT NULL DEFAULT 100,
  pickup_at   time,
  drop_at     time,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_stop_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_route_fk
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_route_key UNIQUE (tenant_id, id, route_id),
  CONSTRAINT transport_stop_seq_unique UNIQUE (tenant_id, route_id, seq),
  CONSTRAINT transport_stop_seq_sane CHECK (seq BETWEEN 1 AND 200),
  CONSTRAINT transport_stop_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT transport_stop_lat_sane CHECK (lat BETWEEN -90 AND 90),
  CONSTRAINT transport_stop_lng_sane CHECK (lng BETWEEN -180 AND 180),
  CONSTRAINT transport_stop_radius_sane CHECK (radius_m BETWEEN 20 AND 1000)
);

CREATE TRIGGER transport_stop_touch BEFORE UPDATE ON transport_stop
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------- assignments

CREATE TABLE transport_assignment (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  student_id  uuid NOT NULL,
  route_id    uuid NOT NULL,
  stop_id     uuid NOT NULL,

  starts_on   date NOT NULL,
  ends_on     date,

  assigned_by_label text NOT NULL,
  ended_by_label    text,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_assignment_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_assignment_route_fk
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  -- The stop is on the route.
  CONSTRAINT transport_assignment_stop_fk
    FOREIGN KEY (tenant_id, stop_id, route_id) REFERENCES transport_stop (tenant_id, id, route_id) ON DELETE RESTRICT,
  CONSTRAINT transport_assignment_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_assignment_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT transport_assignment_ends_after CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT transport_assignment_closed_together CHECK ((ends_on IS NULL) = (ended_by_label IS NULL))
);

CREATE TRIGGER transport_assignment_touch BEFORE UPDATE ON transport_assignment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A pupil rides one route at a time.
CREATE UNIQUE INDEX transport_assignment_one_open_per_student
  ON transport_assignment (tenant_id, student_id) WHERE ends_on IS NULL;
CREATE INDEX transport_assignment_open_by_route
  ON transport_assignment (tenant_id, route_id, stop_id) WHERE ends_on IS NULL;

-- The seat rule, on insert: lock the route, count its riders, compare.
CREATE FUNCTION transport_assignment_has_a_seat() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  seats int;
  riders int;
BEGIN
  IF NEW.ends_on IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT v.capacity INTO seats
    FROM transport_route r
    LEFT JOIN transport_vehicle v ON v.tenant_id = r.tenant_id AND v.id = r.vehicle_id
   WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.route_id
     FOR UPDATE OF r;
  IF seats IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO riders
    FROM transport_assignment a
   WHERE a.tenant_id = NEW.tenant_id AND a.route_id = NEW.route_id AND a.ends_on IS NULL;
  IF riders >= seats THEN
    RAISE EXCEPTION 'transport_vehicle_capacity: the route''s vehicle has % seats and % are taken', seats, riders
      USING ERRCODE = 'check_violation', CONSTRAINT = 'transport_vehicle_capacity';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_assignment_seat
  BEFORE INSERT ON transport_assignment
  FOR EACH ROW EXECUTE FUNCTION transport_assignment_has_a_seat();

-- An assignment's pupil, route, stop and start are fixed; ending is one-way.
CREATE FUNCTION transport_assignment_is_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.route_id IS DISTINCT FROM OLD.route_id
     OR NEW.stop_id IS DISTINCT FROM OLD.stop_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.starts_on IS DISTINCT FROM OLD.starts_on THEN
    RAISE EXCEPTION 'A transport assignment cannot change its pupil, route, stop or start; end it and assign again'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.ends_on IS NOT NULL THEN
    RAISE EXCEPTION 'An ended transport assignment cannot be reopened or changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_assignment_fixed
  BEFORE UPDATE ON transport_assignment
  FOR EACH ROW EXECUTE FUNCTION transport_assignment_is_fixed();

-- Swapping a route's vehicle for one with fewer seats than riders is refused.
CREATE FUNCTION transport_route_vehicle_fits() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  seats int;
  riders int;
BEGIN
  IF NEW.vehicle_id IS NULL OR NEW.vehicle_id IS NOT DISTINCT FROM OLD.vehicle_id THEN
    RETURN NEW;
  END IF;
  SELECT capacity INTO seats FROM transport_vehicle
   WHERE tenant_id = NEW.tenant_id AND id = NEW.vehicle_id;
  SELECT count(*) INTO riders FROM transport_assignment
   WHERE tenant_id = NEW.tenant_id AND route_id = NEW.id AND ends_on IS NULL;
  IF riders > seats THEN
    RAISE EXCEPTION 'transport_vehicle_capacity: that vehicle has % seats and the route has % riders', seats, riders
      USING ERRCODE = 'check_violation', CONSTRAINT = 'transport_vehicle_capacity';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_route_vehicle_fits
  BEFORE UPDATE OF vehicle_id ON transport_route
  FOR EACH ROW EXECUTE FUNCTION transport_route_vehicle_fits();

-- ------------------------------------------------------------ boardings

CREATE TABLE transport_boarding (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  route_id         uuid NOT NULL,
  stop_id          uuid NOT NULL,
  student_id       uuid NOT NULL,

  kind             text NOT NULL,
  -- When the device saw it, which may be long before it reached us.
  occurred_at      timestamptz NOT NULL,
  -- The school's calendar day of occurred_at (Asia/Kolkata), set below.
  service_date     date NOT NULL,
  recorded_at      timestamptz NOT NULL DEFAULT now(),

  -- The device's key for this one tap. A replay carries the same key.
  idempotency_key  text NOT NULL,
  source           text NOT NULL DEFAULT 'device',

  -- Where the device was, if it knew, and whether that was inside the stop's
  -- geofence. NULL position, NULL answer: unknown is not "outside".
  device_lat       numeric(9, 6),
  device_lng       numeric(9, 6),
  inside_geofence  boolean,

  recorded_by_label text NOT NULL,

  CONSTRAINT transport_boarding_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_boarding_route_fk
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_boarding_stop_fk
    FOREIGN KEY (tenant_id, stop_id, route_id) REFERENCES transport_stop (tenant_id, id, route_id) ON DELETE RESTRICT,
  CONSTRAINT transport_boarding_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_boarding_idempotency_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT transport_boarding_idempotency_key_present
    CHECK (btrim(idempotency_key) <> '' AND char_length(idempotency_key) <= 100),
  CONSTRAINT transport_boarding_kind_known CHECK (kind IN ('board', 'alight')),
  CONSTRAINT transport_boarding_source_known CHECK (source IN ('device', 'manual')),
  CONSTRAINT transport_boarding_position_together CHECK ((device_lat IS NULL) = (device_lng IS NULL)),
  CONSTRAINT transport_boarding_lat_sane CHECK (device_lat IS NULL OR device_lat BETWEEN -90 AND 90),
  CONSTRAINT transport_boarding_lng_sane CHECK (device_lng IS NULL OR device_lng BETWEEN -180 AND 180),
  -- A device clock a little ahead is tolerated; a tap from tomorrow is not.
  CONSTRAINT transport_boarding_not_future CHECK (occurred_at <= recorded_at + interval '10 minutes')
);

CREATE INDEX transport_boarding_by_route_day ON transport_boarding (tenant_id, route_id, service_date, occurred_at);
CREATE INDEX transport_boarding_by_student ON transport_boarding (tenant_id, student_id, occurred_at DESC);
CREATE INDEX transport_boarding_by_age ON transport_boarding (tenant_id, occurred_at);

-- The school's day, and the geofence answer, are the database's to work out:
-- a device cannot claim to have been inside a fence it was not.
CREATE FUNCTION transport_boarding_derive() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stop transport_stop%ROWTYPE;
BEGIN
  NEW.service_date := (NEW.occurred_at AT TIME ZONE 'Asia/Kolkata')::date;
  NEW.inside_geofence := NULL;
  IF NEW.device_lat IS NOT NULL THEN
    SELECT * INTO stop FROM transport_stop WHERE tenant_id = NEW.tenant_id AND id = NEW.stop_id;
    IF FOUND THEN
      NEW.inside_geofence :=
        geo_distance_m(NEW.device_lat::float8, NEW.device_lng::float8, stop.lat::float8, stop.lng::float8)
        <= stop.radius_m;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_boarding_derived
  BEFORE INSERT ON transport_boarding
  FOR EACH ROW EXECUTE FUNCTION transport_boarding_derive();

CREATE FUNCTION transport_boarding_is_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A boarding event is never changed; record the next one'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER transport_boarding_fixed
  BEFORE UPDATE ON transport_boarding
  FOR EACH ROW EXECUTE FUNCTION transport_boarding_is_history();

-- ------------------------------------------------------------ retention

-- Delete is allowed only past the horizon, so the purge is the one way a
-- row about where a child was can leave, and it cannot take a recent one.
CREATE FUNCTION transport_boarding_past_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.occurred_at > now() - transport_location_retention() THEN
    RAISE EXCEPTION 'A boarding event is kept for % and this one is younger', transport_location_retention()
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER transport_boarding_retention
  BEFORE DELETE ON transport_boarding
  FOR EACH ROW EXECUTE FUNCTION transport_boarding_past_retention();

CREATE FUNCTION transport_assignment_past_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ends_on IS NULL OR OLD.ends_on > current_date - transport_location_retention() THEN
    RAISE EXCEPTION 'A transport assignment is kept while open and for % after it ends', transport_location_retention()
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER transport_assignment_retention
  BEFORE DELETE ON transport_assignment
  FOR EACH ROW EXECUTE FUNCTION transport_assignment_past_retention();

-- The purge. SECURITY INVOKER: it runs as the caller, under row level
-- security, so it removes the expired rows of the school in the transaction's
-- tenant and of no other. Returns how many of each went.
CREATE FUNCTION transport_purge_expired(OUT boardings bigint, OUT assignments bigint)
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM transport_boarding WHERE occurred_at <= now() - transport_location_retention();
  GET DIAGNOSTICS boardings = ROW_COUNT;
  DELETE FROM transport_assignment
   WHERE ends_on IS NOT NULL AND ends_on <= current_date - transport_location_retention();
  GET DIAGNOSTICS assignments = ROW_COUNT;
END;
$$;

GRANT EXECUTE ON FUNCTION transport_purge_expired() TO ai_school_app;

-- -------------------------------------------------------------------- RLS

ALTER TABLE transport_vehicle    ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_vehicle    FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_crew       ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_crew       FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_route      ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_route      FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_stop       ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_stop       FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_assignment FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_boarding   ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_boarding   FORCE  ROW LEVEL SECURITY;

CREATE POLICY transport_vehicle_isolation ON transport_vehicle
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_crew_isolation ON transport_crew
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_route_isolation ON transport_route
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_stop_isolation ON transport_stop
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_assignment_isolation ON transport_assignment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_boarding_isolation ON transport_boarding
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Structure is retired, never deleted. Assignments and boardings may be
-- deleted only past the retention horizon (the triggers above), and a
-- boarding is never updated.
GRANT SELECT, INSERT, UPDATE         ON transport_vehicle    TO ai_school_app;
GRANT SELECT, INSERT, UPDATE         ON transport_crew       TO ai_school_app;
GRANT SELECT, INSERT, UPDATE         ON transport_route      TO ai_school_app;
GRANT SELECT, INSERT, UPDATE         ON transport_stop       TO ai_school_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport_assignment TO ai_school_app;
GRANT SELECT, INSERT, DELETE         ON transport_boarding   TO ai_school_app;

COMMENT ON TABLE transport_assignment IS
  'Which stop a pupil boards at. Child-safety data: read only through the transport permission, within reach. Kept while open and 90 days after it ends.';
COMMENT ON TABLE transport_boarding IS
  'Where a pupil boarded or alighted, and when. Child-safety data: read only through the transport permission, within reach. Kept 90 days (transport_location_retention).';
