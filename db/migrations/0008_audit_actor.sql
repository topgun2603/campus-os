-- What the audit trail was missing: who they were acting as, why, from where,
-- and whether it was really them.
--
-- The handoff lists actor_role, reason and ip on audit_event and says it is
-- "written on every mutation, including impersonation start/stop". 0003 had
-- none of the four.

-- The role someone held at the moment they acted.
--
-- This is the one that cannot be reconstructed later. Roles are revoked, grants
-- expire, people change jobs - and an audit trail that answers "what does this
-- person hold" instead of "what were they acting as" is answering a different
-- question from the one an investigation asks. Recording it at write time is
-- the only time it is knowable.
--
-- Text, and comma-separated when someone holds several, because that is what
-- was true. Not a foreign key: role rows are deletable and the record is not.
ALTER TABLE audit_event ADD COLUMN actor_role text;

-- Why, in the actor's own words.
--
-- Deliberately not constrained to a list. The actions that must carry one -
-- an approval, a decline, a voided invoice - are endpoints that will supply it,
-- and a CHECK naming action strings would be guessing at names this schema does
-- not own yet.
ALTER TABLE audit_event ADD COLUMN reason text;

-- Where from. inet rather than text so that a range query is possible and a
-- malformed address is refused rather than stored.
ALTER TABLE audit_event ADD COLUMN ip inet;

-- Impersonation.
--
-- The handoff asks for start and stop events. Those alone answer "when did
-- support look at this school" and not "who actually made this change" - the
-- question a school asks when they find something they did not do. So every
-- event carries the real person behind it when there is one, and the start and
-- stop markers become ordinary actions rather than the only trace.
--
-- actor_user_id stays the impersonated user throughout, because that is whose
-- authority the action was taken under. impersonated_by is the human at the
-- keyboard.
ALTER TABLE audit_event ADD COLUMN impersonated_by uuid;
ALTER TABLE audit_event ADD COLUMN impersonated_by_label text;

-- No foreign key on impersonated_by: a platform operator is not a user of the
-- school whose trail this is, and may not exist in this database at all. The
-- label is what keeps the row readable.
ALTER TABLE audit_event ADD CONSTRAINT audit_event_impersonation_named
  CHECK (impersonated_by IS NULL OR impersonated_by_label IS NOT NULL);

-- "Show me everything support did here", which is the first query a school runs
-- when it asks the question at all. Partial, because almost every row is NULL.
CREATE INDEX audit_event_impersonated_idx
  ON audit_event (tenant_id, occurred_at DESC)
  WHERE impersonated_by IS NOT NULL;

COMMENT ON COLUMN audit_event.actor_role IS
  'Roles held at the moment of the action. Not derivable later - grants change.';
COMMENT ON COLUMN audit_event.impersonated_by IS
  'The real person, when a platform operator was acting as this user.';
