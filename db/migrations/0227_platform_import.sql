-- The platform's import log (owner, 2026-11-02, S4-PLT-29).
--
-- When the platform imports a school's students or staff from a spreadsheet,
-- or gives its parents app access, the work itself is done inside the school
-- as a recorded support visit (impersonation_grant, which the school sees) and
-- audited there. This is the platform's own list of what it imported where:
-- one row per committed run, in the platform tenant, never edited.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table.

CREATE TABLE platform_import (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  school_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  kind        text NOT NULL,
  file_name   text NOT NULL DEFAULT '',
  rows_in     integer NOT NULL,
  created     integer NOT NULL,
  reason      text NOT NULL,
  visit_id    uuid,
  by_label    text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_import_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_import_kind_known CHECK (kind IN ('students', 'staff', 'parents')),
  CONSTRAINT platform_import_counts_sane CHECK (rows_in >= 0 AND created >= 0),
  CONSTRAINT platform_import_reason_present CHECK (length(btrim(reason)) >= 8)
);

CREATE INDEX platform_import_recent ON platform_import (tenant_id, at DESC);

CREATE TRIGGER platform_import_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_import
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_import ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_import FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_import_isolation ON platform_import
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON platform_import TO ai_school_app;
CREATE POLICY platform_import_owner_reads ON platform_import
  FOR SELECT TO CURRENT_USER
  USING (true);
