-- Trips and live positions: a bus's run from start to end, and where the
-- crew's phone said the bus was while it ran. S4-TRA-02, ADR-0028.
--
-- The tracker is the crew's phone or iPad (ADR-0026), which posts positions
-- over HTTPS every few seconds while a trip runs. The latest position lives
-- in Redis for the live map; these rows are the history behind it, kept for
-- the same 90 days as boardings (ADR-0019).
--
--   transport_trip      one run of a route: to school or home, started and
--                       ended by its crew, each once
--   transport_position  one fix from the crew's phone during a trip
--
-- Four decisions this file makes.
--
-- **Location is shared only while a trip runs.** A position belongs to a
-- trip and must fall inside it (started_at to ended_at, with a minute's grace
-- for a phone clock). There is no position without a trip, so a driver's
-- phone after work says nothing about the driver.
--
-- **A replayed fix is one row.** A phone in a dead zone queues fixes and
-- sends them again; (tenant_id, trip_id, recorded_at) is unique, so a replay
-- adds nothing. A trip's start carries the device's idempotency key for the
-- same reason, and ending is one-way and repeatable.
--
-- **Positions are telemetry, not records, and write no audit_event.** Starting
-- and ending a trip are audited like every other mutation; the fixes between
-- them are the second exception after watch progress (0034), for the same
-- reason: a bus sends a fix every few seconds, and an audit row for each is
-- millions of rows nobody reads. Each row keeps when the phone took it, when
-- we heard it and whose session sent it. ADR-0028 records the trade.
--
-- **History expires with boardings.** transport_location_retention() still
-- holds the horizon; a trip or position younger than it cannot be deleted,
-- and transport_purge_expired() now takes positions and trips too.

-- ---------------------------------------------------------------- trips

CREATE TABLE transport_trip (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  route_id           uuid NOT NULL,

  direction          text NOT NULL,
  -- When the crew pressed Start and End, by the phone's clock.
  started_at         timestamptz NOT NULL,
  ended_at           timestamptz,
  -- The school's calendar day of started_at (Asia/Kolkata), set below.
  service_date       date NOT NULL,

  -- The device's key for the Start press. A replay finds this trip.
  start_key          text NOT NULL,
  started_by_label   text NOT NULL,
  ended_by_label     text,

  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_trip_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_trip_route_fk
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_trip_route_key UNIQUE (tenant_id, id, route_id),
  CONSTRAINT transport_trip_start_key_unique UNIQUE (tenant_id, start_key),
  CONSTRAINT transport_trip_start_key_present CHECK (btrim(start_key) <> '' AND char_length(start_key) <= 100),
  CONSTRAINT transport_trip_direction_known CHECK (direction IN ('to_school', 'from_school')),
  CONSTRAINT transport_trip_ends_after CHECK (ended_at IS NULL OR ended_at >= started_at),
  CONSTRAINT transport_trip_ended_together CHECK ((ended_at IS NULL) = (ended_by_label IS NULL)),
  CONSTRAINT transport_trip_not_future CHECK (started_at <= created_at + interval '10 minutes')
);

-- A route runs one trip at a time.
CREATE UNIQUE INDEX transport_trip_one_running_per_route
  ON transport_trip (tenant_id, route_id) WHERE ended_at IS NULL;
CREATE INDEX transport_trip_by_route_day ON transport_trip (tenant_id, route_id, service_date, started_at);
CREATE INDEX transport_trip_by_age ON transport_trip (tenant_id, started_at);

CREATE FUNCTION transport_trip_derive() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.service_date := (NEW.started_at AT TIME ZONE 'Asia/Kolkata')::date;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_trip_derived
  BEFORE INSERT ON transport_trip
  FOR EACH ROW EXECUTE FUNCTION transport_trip_derive();

-- A trip's route, direction and start are fixed; ending is one-way.
CREATE FUNCTION transport_trip_is_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.route_id IS DISTINCT FROM OLD.route_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.direction IS DISTINCT FROM OLD.direction
     OR NEW.started_at IS DISTINCT FROM OLD.started_at
     OR NEW.start_key IS DISTINCT FROM OLD.start_key
     OR NEW.started_by_label IS DISTINCT FROM OLD.started_by_label THEN
    RAISE EXCEPTION 'A trip cannot change its route, direction or start'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'An ended trip cannot be reopened or changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_trip_fixed
  BEFORE UPDATE ON transport_trip
  FOR EACH ROW EXECUTE FUNCTION transport_trip_is_fixed();

-- ------------------------------------------------------------ positions

CREATE TABLE transport_position (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  route_id      uuid NOT NULL,
  trip_id       uuid NOT NULL,

  -- When the phone took the fix, and when it reached us.
  recorded_at   timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),

  lat           numeric(9, 6) NOT NULL,
  lng           numeric(9, 6) NOT NULL,
  speed_kmh     numeric(5, 1),
  heading       smallint,
  accuracy_m    int,

  -- Whose session sent it: the record a fix keeps in place of an audit row.
  sent_by_label text NOT NULL,

  CONSTRAINT transport_position_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_position_trip_fk
    FOREIGN KEY (tenant_id, trip_id, route_id) REFERENCES transport_trip (tenant_id, id, route_id) ON DELETE RESTRICT,
  CONSTRAINT transport_position_once UNIQUE (tenant_id, trip_id, recorded_at),
  CONSTRAINT transport_position_lat_sane CHECK (lat BETWEEN -90 AND 90),
  CONSTRAINT transport_position_lng_sane CHECK (lng BETWEEN -180 AND 180),
  CONSTRAINT transport_position_speed_sane CHECK (speed_kmh IS NULL OR speed_kmh BETWEEN 0 AND 250),
  CONSTRAINT transport_position_heading_sane CHECK (heading IS NULL OR heading BETWEEN 0 AND 359),
  CONSTRAINT transport_position_accuracy_sane CHECK (accuracy_m IS NULL OR accuracy_m BETWEEN 0 AND 10000),
  CONSTRAINT transport_position_not_future CHECK (recorded_at <= received_at + interval '10 minutes')
);

CREATE INDEX transport_position_by_trip ON transport_position (tenant_id, trip_id, recorded_at);
CREATE INDEX transport_position_by_age ON transport_position (tenant_id, recorded_at);

-- A fix falls inside its trip: no position from before Start or after End.
-- A minute's grace either side for a phone clock that drifts.
CREATE FUNCTION transport_position_in_trip() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  trip transport_trip%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM transport_trip WHERE tenant_id = NEW.tenant_id AND id = NEW.trip_id;
  IF NEW.recorded_at < trip.started_at - interval '1 minute'
     OR (trip.ended_at IS NOT NULL AND NEW.recorded_at > trip.ended_at + interval '1 minute') THEN
    RAISE EXCEPTION 'transport_position_outside_trip: a position is shared only while its trip runs'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'transport_position_outside_trip';
  END IF;
  NEW.branch_id := trip.branch_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_position_inside_trip
  BEFORE INSERT ON transport_position
  FOR EACH ROW EXECUTE FUNCTION transport_position_in_trip();

-- ------------------------------------------------------------ retention

CREATE FUNCTION transport_trip_past_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.started_at > now() - transport_location_retention() THEN
    RAISE EXCEPTION 'A trip and its positions are kept for %', transport_location_retention()
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER transport_trip_retention
  BEFORE DELETE ON transport_trip
  FOR EACH ROW EXECUTE FUNCTION transport_trip_past_retention();

CREATE FUNCTION transport_position_past_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.recorded_at > now() - transport_location_retention() THEN
    RAISE EXCEPTION 'A position is kept for % and this one is younger', transport_location_retention()
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER transport_position_retention
  BEFORE DELETE ON transport_position
  FOR EACH ROW EXECUTE FUNCTION transport_position_past_retention();

-- The purge now takes positions and trips as well. Its result gains two
-- columns, so it is dropped and made again rather than replaced. Positions go
-- before the trips they belong to.
DROP FUNCTION transport_purge_expired();

CREATE FUNCTION transport_purge_expired(
  OUT boardings bigint, OUT assignments bigint, OUT positions bigint, OUT trips bigint
)
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM transport_boarding WHERE occurred_at <= now() - transport_location_retention();
  GET DIAGNOSTICS boardings = ROW_COUNT;
  DELETE FROM transport_assignment
   WHERE ends_on IS NOT NULL AND ends_on <= current_date - transport_location_retention();
  GET DIAGNOSTICS assignments = ROW_COUNT;
  DELETE FROM transport_position WHERE recorded_at <= now() - transport_location_retention();
  GET DIAGNOSTICS positions = ROW_COUNT;
  DELETE FROM transport_trip t
   WHERE t.started_at <= now() - transport_location_retention()
     AND NOT EXISTS (SELECT 1 FROM transport_position p WHERE p.tenant_id = t.tenant_id AND p.trip_id = t.id);
  GET DIAGNOSTICS trips = ROW_COUNT;
END;
$$;

GRANT EXECUTE ON FUNCTION transport_purge_expired() TO ai_school_app;

-- -------------------------------------------------------------------- RLS

ALTER TABLE transport_trip     ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_trip     FORCE  ROW LEVEL SECURITY;
ALTER TABLE transport_position ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_position FORCE  ROW LEVEL SECURITY;

CREATE POLICY transport_trip_isolation ON transport_trip
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY transport_position_isolation ON transport_position
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- A position is never edited; a trip only ends. Both leave only past the horizon.
GRANT SELECT, INSERT, UPDATE, DELETE ON transport_trip     TO ai_school_app;
GRANT SELECT, INSERT, DELETE         ON transport_position TO ai_school_app;

COMMENT ON TABLE transport_trip IS
  'One run of a route, started and ended by its crew. Kept 90 days (transport_location_retention).';
COMMENT ON TABLE transport_position IS
  'Where the crew''s phone said the bus was during a trip. Child-safety data: read only through the transport permission, within reach. Telemetry: no audit_event per row (ADR-0028). Kept 90 days.';
