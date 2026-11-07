-- Learners like a short. S4-API-36.
--
-- One like per account per short, in the open tenant beside the short's
-- reports: setting it twice is one like, clearing it twice is none. The feed
-- carries the count; who liked is never shown to anyone, the creator
-- included. A new cell, open_likes (W), held by the open_adult preset - a
-- child has no account, and learns under a parent's.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds market_short_like, empty.
--   * Adds open_likes to the open tenant's modules and W on it to the
--     open_adult preset. Additive: a cell someone set or tightened is left
--     alone.

CREATE TABLE market_short_like (
  tenant_id  uuid NOT NULL,
  branch_id  uuid NOT NULL,
  short_id   uuid NOT NULL,
  user_id    uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, short_id, user_id),
  CONSTRAINT market_short_like_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_short_like_short_fk
    FOREIGN KEY (short_id) REFERENCES market_short (id) ON DELETE RESTRICT,
  CONSTRAINT market_short_like_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT
);

-- The feed counts per short; a person's own likes are found by user.
CREATE INDEX market_short_like_by_short ON market_short_like (short_id);
CREATE INDEX market_short_like_by_user ON market_short_like (tenant_id, user_id);

CREATE TRIGGER market_short_like_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_short_like
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_short_like ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_short_like FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_short_like_isolation ON market_short_like
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, DELETE ON market_short_like TO campus_os_app;

COMMENT ON TABLE market_short_like IS
  'A learner''s like of a short (S4-API-36): one per account per short; counted on the feed, never listed.';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["open_likes"]'::jsonb
 WHERE kind = 'open'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'open_likes';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'open_likes', 'W'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'open'
 WHERE r.key = 'open_adult' AND r.is_system
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
