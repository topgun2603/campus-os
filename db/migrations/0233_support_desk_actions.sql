-- More for the support desk (owner, 2026-11-02, S4-PLT-35).
--
-- 1. Internal notes: a support_message may be marked internal. Only the
--    operator side writes one, and the school's read of its ticket never
--    returns it - the API filters, and the check below keeps a school-side
--    message from ever being internal.
-- 2. platform_support_reply: saved replies the operators reuse - a title and
--    the words - in the platform tenant. One click puts the words in the reply
--    box; a person still sends them.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one column (every existing
-- message is not internal) and one empty table.

ALTER TABLE support_message
  ADD COLUMN internal boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT support_message_internal_is_operator CHECK (NOT internal OR side = 'operator');

CREATE TABLE platform_support_reply (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  updated_by_label text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_support_reply_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_support_reply_title_present CHECK (btrim(title) <> '' AND length(title) <= 80),
  CONSTRAINT platform_support_reply_body_present CHECK (btrim(body) <> '' AND length(body) <= 5000)
);

CREATE TRIGGER platform_support_reply_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_support_reply
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER platform_support_reply_touch BEFORE UPDATE ON platform_support_reply
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE platform_support_reply ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_support_reply FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_support_reply_isolation ON platform_support_reply
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- A saved reply that is no longer wanted is deleted: it is a template, not a record.
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_support_reply TO ai_school_app;
