-- What the platform sets about each integration in the console, and what its
-- last connection test said (owner, 2026-11-02: "the integration keys - should
-- they be in the server, or configured in the UI?", S4-PLT-23).
--
-- Never a secret. Keys stay in the server's environment (Secrets Manager in
-- production) so that one stolen operator login cannot point the fee money at
-- somebody else's Razorpay account. What lives here is what is safe to edit
-- from a browser: whether sending is paused, a note for the next operator, and
-- the outcome of the last "Test connection".
--
-- One row per integration key, created on first change. No row means not
-- paused, no note, never tested.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table. No row changes.

CREATE TABLE platform_integration (
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  key         text NOT NULL,
  paused      boolean NOT NULL DEFAULT false,
  note        text NOT NULL DEFAULT '',
  last_test_at     timestamptz,
  last_test_ok     boolean,
  last_test_detail text,
  last_test_by_label text,
  updated_by_label text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, key),
  CONSTRAINT platform_integration_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_integration_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT platform_integration_note_length CHECK (length(note) <= 500),
  CONSTRAINT platform_integration_test_whole
    CHECK ((last_test_at IS NULL) = (last_test_ok IS NULL))
);

CREATE TRIGGER platform_integration_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_integration
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_integration ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_integration FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_integration_isolation ON platform_integration
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_integration TO campus_os_app;
CREATE POLICY platform_integration_owner_reads ON platform_integration
  FOR SELECT TO CURRENT_USER
  USING (true);
