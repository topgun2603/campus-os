-- A dynamic commission (S4-PAY-02, ADR-0020).
--
-- Owner decision 2026-10-28: the commission is not one number. A default per
-- kind of seller, overridden for a category, a creator or a single course, and
-- a promotion is any of those with an end. All of it on the terms table that
-- already exists (0100) and its two-operator proposals (0113) - not a second
-- terms table - so every rule is still insert-only history, still proposed by
-- one operator and approved by another, still audited.
--
-- Which rule a sale took is the API's (commission-rule.ts): course, then
-- creator, then category, then default; within the most specific scope that
-- has one in force, the latest to start. The order snapshots the rule and its
-- scope beside the rate it already snapshots (0101), so a rule changed after a
-- sale never reaches that sale, its refund or its invoice.

-- ------------------------------------------------------------------- rules

ALTER TABLE network_commission
  -- Whose sales the rule prices. A school's terms and a creator's differ.
  ADD COLUMN seller_kind   text NOT NULL DEFAULT 'school',
  ADD COLUMN scope         text NOT NULL DEFAULT 'default',
  -- default: none; category: its slug; creator: the seller tenant's id;
  -- course: the catalogue entry's id.
  ADD COLUMN scope_ref     text,
  -- Open-ended unless set. From inclusive, to exclusive.
  ADD COLUMN effective_to  timestamptz,
  -- A promotion's name, shown to operators and on the creator's rate.
  ADD COLUMN promo_label   text;

ALTER TABLE network_commission
  ADD CONSTRAINT network_commission_seller_kind_known CHECK (seller_kind IN ('school', 'creator')),
  ADD CONSTRAINT network_commission_scope_known
    CHECK (scope IN ('default', 'category', 'creator', 'course')),
  ADD CONSTRAINT network_commission_scope_has_a_ref
    CHECK ((scope = 'default') = (scope_ref IS NULL)),
  ADD CONSTRAINT network_commission_scope_ref_present
    CHECK (scope_ref IS NULL OR btrim(scope_ref) <> ''),
  -- A creator rule names a creator, and a school's terms have no creator scope.
  ADD CONSTRAINT network_commission_creator_scope_is_a_creator
    CHECK (scope <> 'creator' OR seller_kind = 'creator'),
  ADD CONSTRAINT network_commission_ends_after_it_starts
    CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT network_commission_promo_label_present
    CHECK (promo_label IS NULL OR btrim(promo_label) <> ''),
  -- The default is the floor every sale falls through to: it never ends.
  ADD CONSTRAINT network_commission_default_open_ended
    CHECK (scope <> 'default' OR effective_to IS NULL);

-- One rule per scope per moment, not one per moment.
ALTER TABLE network_commission DROP CONSTRAINT network_commission_one_per_moment;
ALTER TABLE network_commission
  ADD CONSTRAINT network_commission_one_per_moment
  UNIQUE NULLS NOT DISTINCT (tenant_id, seller_kind, scope, scope_ref, effective_from);

CREATE INDEX network_commission_lookup
  ON network_commission (tenant_id, seller_kind, scope, scope_ref, effective_from DESC);

-- The creators' default, beside the schools' (0100): nothing is taken until
-- operators propose and approve a rate, with the platform's account. The
-- owner's 30% is that first proposal, not a guess written here.
INSERT INTO network_commission
  (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from,
   decided_by_label, note, seller_kind)
SELECT t.id, b.id, 0, 1800, NULL, '2026-10-27T00:00:00+05:30',
       'Migration 0162',
       'The creators'' default, from nothing. Owner decision 2026-10-28: 30%, proposed and approved by two operators.',
       'creator'
  FROM tenant t
  JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
 WHERE t.kind = 'open'
ON CONFLICT ON CONSTRAINT network_commission_one_per_moment DO NOTHING;

-- --------------------------------------------------------------- proposals

ALTER TABLE network_commission_proposal
  ADD COLUMN seller_kind   text NOT NULL DEFAULT 'school',
  ADD COLUMN scope         text NOT NULL DEFAULT 'default',
  ADD COLUMN scope_ref     text,
  ADD COLUMN effective_to  timestamptz,
  ADD COLUMN promo_label   text;

ALTER TABLE network_commission_proposal
  ADD CONSTRAINT network_commission_proposal_seller_kind_known
    CHECK (seller_kind IN ('school', 'creator')),
  ADD CONSTRAINT network_commission_proposal_scope_known
    CHECK (scope IN ('default', 'category', 'creator', 'course')),
  ADD CONSTRAINT network_commission_proposal_scope_has_a_ref
    CHECK ((scope = 'default') = (scope_ref IS NULL)),
  ADD CONSTRAINT network_commission_proposal_creator_scope_is_a_creator
    CHECK (scope <> 'creator' OR seller_kind = 'creator'),
  ADD CONSTRAINT network_commission_proposal_ends_after_it_starts
    CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT network_commission_proposal_promo_label_present
    CHECK (promo_label IS NULL OR btrim(promo_label) <> ''),
  ADD CONSTRAINT network_commission_proposal_default_open_ended
    CHECK (scope <> 'default' OR effective_to IS NULL);

-- One pending proposal per rule, not one for the whole platform: a promotion
-- on one category does not wait on the creators' default.
DROP INDEX network_commission_proposal_one_pending;
CREATE UNIQUE INDEX network_commission_proposal_one_pending
  ON network_commission_proposal (tenant_id, seller_kind, scope, scope_ref)
  NULLS NOT DISTINCT
  WHERE state = 'pending';

CREATE OR REPLACE FUNCTION network_commission_proposal_decided_once() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.state <> 'pending' AND (
       NEW.state            IS DISTINCT FROM OLD.state OR
       NEW.decided_by       IS DISTINCT FROM OLD.decided_by OR
       NEW.decided_at       IS DISTINCT FROM OLD.decided_at OR
       NEW.commission_id    IS DISTINCT FROM OLD.commission_id
     ) THEN
    RAISE EXCEPTION 'This proposal is already % and cannot change', OLD.state
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.proposed_by          IS DISTINCT FROM OLD.proposed_by
     OR NEW.rate_bp           IS DISTINCT FROM OLD.rate_bp
     OR NEW.gst_rate_bp       IS DISTINCT FROM OLD.gst_rate_bp
     OR NEW.platform_account_ref IS DISTINCT FROM OLD.platform_account_ref
     OR NEW.effective_from    IS DISTINCT FROM OLD.effective_from
     OR NEW.expires_at        IS DISTINCT FROM OLD.expires_at
     OR NEW.seller_kind       IS DISTINCT FROM OLD.seller_kind
     OR NEW.scope             IS DISTINCT FROM OLD.scope
     OR NEW.scope_ref         IS DISTINCT FROM OLD.scope_ref
     OR NEW.effective_to      IS DISTINCT FROM OLD.effective_to
     OR NEW.promo_label       IS DISTINCT FROM OLD.promo_label THEN
    RAISE EXCEPTION 'What was proposed, and by whom, cannot be rewritten'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------ orders

ALTER TABLE course_order
  -- The network_commission row the sale took, in the open tenant. No foreign
  -- key: the order is in the seller's tenant and the rule in the open one.
  ADD COLUMN commission_rule_id  uuid,
  ADD COLUMN commission_scope    text;

ALTER TABLE course_order
  ADD CONSTRAINT course_order_commission_scope_known
    CHECK (commission_scope IS NULL OR commission_scope IN ('default', 'category', 'creator', 'course')),
  ADD CONSTRAINT course_order_commission_rule_only_network
    CHECK (kind = 'network' OR (commission_rule_id IS NULL AND commission_scope IS NULL)),
  ADD CONSTRAINT course_order_commission_rule_with_scope
    CHECK ((commission_rule_id IS NULL) = (commission_scope IS NULL));

COMMENT ON COLUMN course_order.commission_rule_id IS
  'The open tenant''s network_commission row this sale was priced by, snapshotted at checkout with commission_scope. S4-PAY-02.';
