/*
 * 0097: in-app notices addressed to one person (S3-API-48).
 *
 * The product had no place to put "the school did something that concerns
 * you". Chat is for conversation, and an announcement channel is read by a
 * room, not addressed to a person. A notice is the smallest thing that fits:
 * a row for one user, written in the same transaction as the act it reports,
 * read by that user alone.
 *
 * The first writer is a pupil being given an app login: every guardian
 * linked to the pupil gets one. `kind` names the reason so a later writer
 * does not need DDL, and `about_type` / `about_id` point at what it is about
 * without a foreign key, because the thing may be of any table.
 *
 * Rows are never deleted. read_at is the only column that changes.
 */
CREATE TABLE user_notice (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  kind        text NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  about_type  text,
  about_id    uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz,

  CONSTRAINT user_notice_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT user_notice_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT user_notice_text_present
    CHECK (btrim(kind) <> '' AND btrim(title) <> '' AND btrim(body) <> ''),
  CONSTRAINT user_notice_about_together
    CHECK ((about_type IS NULL) = (about_id IS NULL))
);

-- "My notices, newest first" is the only read.
CREATE INDEX user_notice_inbox_idx ON user_notice (tenant_id, user_id, created_at DESC);

ALTER TABLE user_notice ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_notice FORCE  ROW LEVEL SECURITY;

CREATE POLICY user_notice_isolation ON user_notice
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON user_notice TO ai_school_app;

COMMENT ON TABLE user_notice IS
  'An in-app notice for one user, written in the transaction of the act it reports. Never deleted.';
