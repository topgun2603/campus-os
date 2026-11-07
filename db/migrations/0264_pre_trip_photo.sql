-- A photo of the empty bus on the pre-trip check. S4-TRA-10.
--
-- Its own table, because a check is added and never changed (0260), and a phone with no
-- signal sends the photo after the check, so the two arrive apart. One photo per check:
-- the first to land stands, and the same photo sent twice is one photo.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table.

CREATE TABLE transport_pre_trip_photo (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  check_id      uuid NOT NULL,
  photo_key     text NOT NULL,
  content_type  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_pre_trip_photo_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_pre_trip_photo_check_fk
    FOREIGN KEY (check_id) REFERENCES transport_pre_trip_check (id) ON DELETE RESTRICT,
  CONSTRAINT transport_pre_trip_photo_once UNIQUE (tenant_id, check_id)
);

ALTER TABLE transport_pre_trip_photo ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_pre_trip_photo FORCE ROW LEVEL SECURITY;
CREATE POLICY transport_pre_trip_photo_isolation ON transport_pre_trip_photo
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON transport_pre_trip_photo TO campus_os_app;

COMMENT ON TABLE transport_pre_trip_photo IS
  'The optional photo of the empty bus on one pre-trip check. S4-TRA-10.';
