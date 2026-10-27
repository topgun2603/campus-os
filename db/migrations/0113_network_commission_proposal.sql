-- A platform operator proposes the network commission rate, and a second one
-- approves it. S2-PAY-16, ADR-0015.
--
-- Until now a new rate was a migration in a reviewed PR (0100). The rate is
-- a decision about every seller's money, so it gets the same two-person rule
-- a school's payout account has (S2-PAY-13, 0096):
--
--   * one platform operator holding A on network_commission proposes a rate,
--     a GST rate, the platform's linked account and a moment it starts;
--   * a different one, with the same permission, approves it;
--   * only then is a network_commission row written, from that moment on.
--     Rows there stay insert-only, so an order already opened keeps the
--     terms it snapshotted (0101) and only later orders see the new rate;
--   * a proposal can be withdrawn, lapses after seven days, and lapses too
--     once the moment it was to start has passed unapproved - a rate that
--     applied before anybody agreed to it is the thing this prevents;
--   * proposing again replaces the pending one.
--
-- In the open tenant, beside network_commission itself, so approving and
-- writing the rate are one transaction. The operators are users of the
-- platform tenant, so they are named here by id and label without a foreign
-- key, as network_review names its reviewers. No school reads or writes it:
-- the policy matches the open tenant's own rows only.

CREATE TABLE network_commission_proposal (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,

  -- The terms it would become, with network_commission's own bounds.
  rate_bp               int NOT NULL,
  gst_rate_bp           int NOT NULL DEFAULT 1800,
  platform_account_ref  text,
  effective_from        timestamptz NOT NULL,
  -- Why. Required: it is what the second operator is agreeing to.
  note                  text NOT NULL,

  -- A user of the platform tenant: the id is what self-approval is refused
  -- against, the label is what a person reads.
  proposed_by           uuid NOT NULL,
  proposed_by_label     text NOT NULL,
  proposed_at           timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL DEFAULT now() + interval '7 days',

  /*
   * pending   waiting on a second operator
   * approved  written to network_commission (commission_id)
   * withdrawn taken back, by the proposer or another operator
   * replaced  a newer proposal took its place
   * expired   nobody approved it within seven days, or before it was to start
   */
  state                 text NOT NULL DEFAULT 'pending',
  decided_by            uuid,
  decided_by_label      text,
  decided_at            timestamptz,

  -- The terms row an approval wrote.
  commission_id         uuid,

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_commission_proposal_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_commission_proposal_commission_fk
    FOREIGN KEY (tenant_id, commission_id)
    REFERENCES network_commission (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_commission_proposal_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT network_commission_proposal_rate_sane CHECK (rate_bp BETWEEN 0 AND 5000),
  CONSTRAINT network_commission_proposal_gst_rate_sane CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  CONSTRAINT network_commission_proposal_rate_has_an_account
    CHECK (rate_bp = 0 OR platform_account_ref IS NOT NULL),
  CONSTRAINT network_commission_proposal_account_shape
    CHECK (platform_account_ref IS NULL OR platform_account_ref ~ '^acc_[A-Za-z0-9_]+$'),
  CONSTRAINT network_commission_proposal_note_present CHECK (btrim(note) <> ''),
  CONSTRAINT network_commission_proposal_label_present CHECK (btrim(proposed_by_label) <> ''),
  CONSTRAINT network_commission_proposal_state_known
    CHECK (state IN ('pending', 'approved', 'withdrawn', 'replaced', 'expired')),
  CONSTRAINT network_commission_proposal_expiry_after_proposal
    CHECK (expires_at > proposed_at),
  -- Only a rate for later: the orders already opened keep theirs anyway, and
  -- a rate "from an hour ago" would be a rate nobody was told about.
  CONSTRAINT network_commission_proposal_starts_later
    CHECK (effective_from > proposed_at),

  CONSTRAINT network_commission_proposal_decided_together
    CHECK ((state = 'pending') = (decided_at IS NULL)),

  -- The rules that matter, as constraints under the service's own checks.
  CONSTRAINT network_commission_proposal_approved_by_someone
    CHECK (state <> 'approved' OR decided_by IS NOT NULL),
  CONSTRAINT network_commission_proposal_not_self_approved
    CHECK (state <> 'approved' OR decided_by <> proposed_by),
  CONSTRAINT network_commission_proposal_approved_in_time
    CHECK (state <> 'approved' OR decided_at <= expires_at),
  CONSTRAINT network_commission_proposal_approved_before_it_starts
    CHECK (state <> 'approved' OR decided_at < effective_from),
  CONSTRAINT network_commission_proposal_approved_wrote_terms
    CHECK ((state = 'approved') = (commission_id IS NOT NULL))
);

CREATE TRIGGER network_commission_proposal_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_commission_proposal
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

CREATE TRIGGER network_commission_proposal_touch BEFORE UPDATE ON network_commission_proposal
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One pending proposal at a time. Proposing again replaces it, in the service.
CREATE UNIQUE INDEX network_commission_proposal_one_pending
  ON network_commission_proposal (tenant_id) WHERE state = 'pending';

CREATE INDEX network_commission_proposal_history
  ON network_commission_proposal (tenant_id, proposed_at DESC);

/*
 * Decided once, and what was proposed cannot be rewritten.
 *
 * Changing one's mind is a new proposal.
 */
CREATE FUNCTION network_commission_proposal_decided_once() RETURNS trigger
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
     OR NEW.expires_at        IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'What was proposed, and by whom, cannot be rewritten'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER network_commission_proposal_decided_once
  BEFORE UPDATE ON network_commission_proposal
  FOR EACH ROW EXECUTE FUNCTION network_commission_proposal_decided_once();

-- -------------------------------------------------------------------- RLS

ALTER TABLE network_commission_proposal ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_commission_proposal FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_commission_proposal_isolation ON network_commission_proposal
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a proposal that was made was made, and ending it is a state.
GRANT SELECT, INSERT, UPDATE ON network_commission_proposal TO ai_school_app;

COMMENT ON TABLE network_commission_proposal IS
  'A proposed network commission rate, waiting on a second platform operator. In the open tenant. S2-PAY-16, ADR-0015.';
