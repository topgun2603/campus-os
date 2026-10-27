-- A school changes its own payout account, and two people agree to it. S2-PAY-13.
--
-- Until now the linked account a school's fees settle to was one PUT by one
-- person holding A on invoicing_payments. That is the single most valuable
-- write in the system - whoever sets it decides where the next parent's money
-- goes - and the owner's answer (2026-10-27, B2) is that a school may set it
-- itself only with a second pair of eyes:
--
--   * one member of staff with A on invoicing_payments proposes an id;
--   * a different one, with the same permission, approves it;
--   * only then does `payout_account` change. Until then the old account
--     stays in force and every order keeps naming it;
--   * a proposal can be withdrawn, and lapses after seven days;
--   * proposing again replaces the pending one;
--   * platform operators keep their onboarding path (a support session),
--     which writes `payout_account` directly as before.
--
-- This file is the database's half: the proposal as a row, one pending per
-- school, decided once, and never approved by the person who proposed it or
-- after it lapsed. The service checks all of that first and says so in
-- words; these constraints are the floor under it, so a future caller that
-- forgets cannot write a self-approved change of bank account.

CREATE TABLE payout_account_proposal (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  provider      text NOT NULL,
  -- The linked account it would become. Opaque, like every provider reference.
  provider_account_ref text NOT NULL,
  account_label text,
  -- What `payout_account.status` becomes on approval.
  account_status text NOT NULL DEFAULT 'pending',

  /*
   * Who proposed it, as an id to compare against and a label to read.
   *
   * The id is what self-approval is refused against. A label is not an
   * identity: two bursars can share a name.
   */
  proposed_by       uuid NOT NULL,
  proposed_by_label text,
  proposed_at       timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL DEFAULT now() + interval '7 days',

  /*
   * pending   waiting on a second person
   * approved  applied to payout_account
   * withdrawn taken back, by the proposer or another approver
   * replaced  a newer proposal took its place
   * expired   nobody approved it within seven days
   */
  state         text NOT NULL DEFAULT 'pending',
  decided_by       uuid,
  decided_by_label text,
  decided_at       timestamptz,

  -- The entry in the school's approvals queue that tells the other approvers.
  approval_request_id uuid,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payout_account_proposal_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payout_account_proposal_approval_fk
    FOREIGN KEY (tenant_id, approval_request_id)
    REFERENCES approval_request (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payout_account_proposal_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT payout_account_proposal_ref_present
    CHECK (btrim(provider_account_ref) <> ''),
  CONSTRAINT payout_account_proposal_account_status_known
    CHECK (account_status IN ('pending', 'active', 'suspended')),
  CONSTRAINT payout_account_proposal_state_known
    CHECK (state IN ('pending', 'approved', 'withdrawn', 'replaced', 'expired')),
  CONSTRAINT payout_account_proposal_expiry_after_proposal
    CHECK (expires_at > proposed_at),

  -- Anything no longer pending was ended by somebody (or by the clock) at a time.
  CONSTRAINT payout_account_proposal_decided_together
    CHECK ((state = 'pending') = (decided_at IS NULL)),

  /*
   * The two rules that matter, as constraints.
   *
   * An approval names its approver, the approver is not the proposer, and
   * it happened before the proposal lapsed.
   */
  CONSTRAINT payout_account_proposal_approved_by_someone
    CHECK (state <> 'approved' OR decided_by IS NOT NULL),
  CONSTRAINT payout_account_proposal_not_self_approved
    CHECK (state <> 'approved' OR decided_by <> proposed_by),
  CONSTRAINT payout_account_proposal_approved_in_time
    CHECK (state <> 'approved' OR decided_at <= expires_at)
);

CREATE TRIGGER payout_account_proposal_touch BEFORE UPDATE ON payout_account_proposal
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One pending proposal per school. Proposing again replaces it, in the service.
CREATE UNIQUE INDEX payout_account_proposal_one_pending
  ON payout_account_proposal (tenant_id) WHERE state = 'pending';

CREATE INDEX payout_account_proposal_history
  ON payout_account_proposal (tenant_id, proposed_at DESC);

/*
 * Decided once.
 *
 * A proposal that was approved, withdrawn, replaced or lapsed stays that
 * way, and who ended it and when cannot be rewritten afterwards. Changing
 * one's mind is a new proposal.
 */
CREATE OR REPLACE FUNCTION payout_account_proposal_decided_once() RETURNS trigger AS $$
BEGIN
  IF OLD.state <> 'pending' AND (
       NEW.state            IS DISTINCT FROM OLD.state OR
       NEW.decided_by       IS DISTINCT FROM OLD.decided_by OR
       NEW.decided_at       IS DISTINCT FROM OLD.decided_at OR
       NEW.provider_account_ref IS DISTINCT FROM OLD.provider_account_ref
     ) THEN
    RAISE EXCEPTION 'This proposal is already % and cannot change', OLD.state
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.proposed_by IS DISTINCT FROM OLD.proposed_by
     OR NEW.provider_account_ref IS DISTINCT FROM OLD.provider_account_ref
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'What was proposed, and by whom, cannot be rewritten'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payout_account_proposal_decided_once
  BEFORE UPDATE ON payout_account_proposal
  FOR EACH ROW EXECUTE FUNCTION payout_account_proposal_decided_once();

-- -------------------------------------------------------------------- RLS

ALTER TABLE payout_account_proposal ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_account_proposal FORCE  ROW LEVEL SECURITY;

CREATE POLICY payout_account_proposal_isolation ON payout_account_proposal
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a proposal that was made was made, and ending it is a state.
GRANT SELECT, INSERT, UPDATE ON payout_account_proposal TO ai_school_app;
