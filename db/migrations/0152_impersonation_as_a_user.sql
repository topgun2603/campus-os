-- Acting as one person of a school, on the support session's own row
-- (S4-PLT-03, ADR-0021).
--
-- 0025's impersonation_grant opens a whole school to an operator, who acts
-- as themselves with every module (the support session). This adds the
-- second kind the handoff asks for - "impersonate", acting as a named user
-- of the school with that user's own grants - on the same row, so there is
-- still one table a school reads to answer "who from the platform has been
-- in our data", one per-request liveness check, and one place it ends.
--
--   target_user_id   NULL is the whole-school support session, as before.
--                    Set, the operator acts as this user and nobody else.
--   target_label     the user's name as it was, for the school's list.
--   read_only        a parent's or a pupil's account: looked at, never
--                    written as. Decided by the API from the user's live
--                    grants (own_children / own_record scope), recorded
--                    here so the row says what the session could do.
--
-- An acting-as session is hard time-boxed at sixty minutes by CHECK, not
-- only by the API: a row the database refuses is a session that cannot
-- exist however the code changes.

ALTER TABLE impersonation_grant ADD COLUMN target_user_id uuid;
ALTER TABLE impersonation_grant ADD COLUMN target_label text;
ALTER TABLE impersonation_grant ADD COLUMN read_only boolean NOT NULL DEFAULT false;

/*
 * The person being acted as is a user of this school. The tenant is in the
 * key, so a grant cannot name somebody of another school - or of the
 * platform, whose users live in the platform tenant.
 */
ALTER TABLE impersonation_grant ADD CONSTRAINT impersonation_grant_target_same_tenant
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE impersonation_grant ADD CONSTRAINT impersonation_grant_target_named
  CHECK ((target_user_id IS NULL) = (target_label IS NULL)
         AND (target_label IS NULL OR btrim(target_label) <> ''));

-- Read-only is a property of acting as somebody; a whole-school session is
-- what it always was.
ALTER TABLE impersonation_grant ADD CONSTRAINT impersonation_grant_read_only_is_acting_as
  CHECK (NOT read_only OR target_user_id IS NOT NULL);

-- The hard box: an hour at most for acting as a person.
ALTER TABLE impersonation_grant ADD CONSTRAINT impersonation_grant_acting_as_at_most_an_hour
  CHECK (target_user_id IS NULL OR expires_at <= started_at + interval '60 minutes');

CREATE INDEX impersonation_grant_target_idx
  ON impersonation_grant (tenant_id, target_user_id, started_at DESC)
  WHERE target_user_id IS NOT NULL;

COMMENT ON COLUMN impersonation_grant.target_user_id IS
  'Set when the operator acts as this one user of the school, with that user''s own grants; NULL for a whole-school support session.';
COMMENT ON COLUMN impersonation_grant.read_only IS
  'A parent''s or a pupil''s account: the session may read as them and never write.';

-- ------------------------------------------------ the school's say in it

/*
 * Whether the platform may act as this school's people at all.
 *
 * Defaulted to allowed, and every session is logged in the school's own
 * trail either way - the owner question (S4-PLT-03) records that default
 * and that a school may switch it off. It is a column of the school's own
 * row, under the school's own row level security; a school with it off
 * refuses a new acting-as session. It does not touch the whole-school
 * support session, which is how the platform onboards a school.
 */
ALTER TABLE tenant ADD COLUMN impersonation_allowed boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN tenant.impersonation_allowed IS
  'Whether a platform operator may act as one of this school''s users (S4-PLT-03). Default allowed, always logged.';
