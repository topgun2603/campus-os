-- The pre-trip check. S4-TRA-06 (META-83).
--
-- Before Start trip the crew ticks the bus's safety list. A failed item does not
-- stop the trip, because a bus held at the gate at 6:40 leaves children waiting on
-- a road, and that call is the school's. It reaches the transport desk at once.
--
--   transport_check_item     the school's own list. With no row yet the API offers
--                            the preset, so a school edits it by saving its own.
--                            Dropped items are retired, never deleted, so a check
--                            made against them still reads.
--   transport_pre_trip_check one check of one route, for one direction, on a date.
--                            What was asked is kept on the row: labels and answers
--                            as the crew saw them, whatever the list says later.
--                            Added and never changed: it is evidence.
--
-- Offline-safe: `check_key` is the phone's, and sending it twice is one check. A
-- phone that was offline when the list changed still sends what it asked, so the
-- server keeps the snapshot rather than refusing it.

CREATE TABLE transport_check_item (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  -- The school's list, filed under its first campus as a school-wide record is.
  branch_id   uuid NOT NULL,
  item_key    text NOT NULL,
  label       text NOT NULL,
  position    int NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_check_item_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_check_item_key_once UNIQUE (tenant_id, item_key),
  CONSTRAINT transport_check_item_key_shape CHECK (item_key ~ '^[a-z0-9_]{1,40}$'),
  CONSTRAINT transport_check_item_label_present CHECK (btrim(label) <> '' AND char_length(label) <= 120)
);

CREATE TRIGGER transport_check_item_touch BEFORE UPDATE ON transport_check_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE transport_pre_trip_check (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  route_id         uuid NOT NULL,
  -- The bus on the route when the check was made, as a name: a vehicle can move on.
  vehicle_id       uuid,
  vehicle_label    text,
  direction        text NOT NULL,
  service_date     date NOT NULL,
  checked_at       timestamptz NOT NULL,
  check_key        text NOT NULL,
  results          jsonb NOT NULL,
  failed_count     int NOT NULL,
  checked_by       uuid NOT NULL,
  checked_by_label text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_pre_trip_check_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_pre_trip_check_route_fk
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_pre_trip_check_by_fk
    FOREIGN KEY (tenant_id, checked_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_pre_trip_check_key_once UNIQUE (tenant_id, check_key),
  CONSTRAINT transport_pre_trip_check_key_present CHECK (btrim(check_key) <> ''),
  CONSTRAINT transport_pre_trip_check_direction CHECK (direction IN ('to_school', 'from_school')),
  CONSTRAINT transport_pre_trip_check_results_shape CHECK (jsonb_typeof(results) = 'array' AND jsonb_array_length(results) > 0),
  CONSTRAINT transport_pre_trip_check_failed_range CHECK (failed_count >= 0)
);

CREATE INDEX transport_pre_trip_check_desk_idx
  ON transport_pre_trip_check (tenant_id, service_date DESC, id DESC);
CREATE INDEX transport_pre_trip_check_failed_idx
  ON transport_pre_trip_check (tenant_id, service_date DESC) WHERE failed_count > 0;

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['transport_check_item', 'transport_pre_trip_check'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO ai_school_app
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      relation || '_isolation', relation);
  END LOOP;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON transport_check_item TO ai_school_app;
GRANT SELECT, INSERT ON transport_pre_trip_check TO ai_school_app;

COMMENT ON TABLE transport_check_item IS
  'A school''s own pre-trip safety list. S4-TRA-06.';
COMMENT ON TABLE transport_pre_trip_check IS
  'One pre-trip check as the crew made it. Added and never changed. S4-TRA-06.';
