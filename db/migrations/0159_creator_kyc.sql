-- A creator's KYC: PAN, bank, and a Route linked account of their own. S4-PAY-01.
--
-- ADR-0020 section 3. Money through escrow: a creator is paid only through
-- their own Razorpay Route linked account, so nothing of theirs goes on sale
-- until that account is active. Two tables, in two tenants.
--
-- 1. creator_kyc, in the CREATOR's tenant. One row per creator: the state
--    machine and the few facts we keep. The source of truth.
--
--      draft -> submitted -> active
--                   |  ^        |
--                   v  |        v
--               needs_info   suspended          rejected (terminal)
--
--      draft      -> submitted    the creator submits PAN, legal name, bank
--      needs_info -> submitted    the creator answers what was asked
--      active     -> submitted    the creator changes the bank account:
--                                 re-verification, off sale until active again
--      submitted  -> submitted    (not a move) a resubmission or a retry after
--                                 Route failed; the details may change
--      submitted  -> active       the platform approves, and only once Route
--                                 has activated the account
--      suspended  -> active       the platform reinstates, likewise
--      submitted | active -> needs_info          platform or Route; reason
--      submitted | needs_info -> rejected        platform or Route; reason
--      submitted | active | needs_info -> suspended   platform or Route; reason
--
--    Every other move is refused here. The details - legal name, masked PAN,
--    IFSC, last four - change only into `submitted`, so a bank account that
--    was verified cannot be swapped under an active creator: changing it is a
--    submission, which takes the creator off sale until it is verified again.
--
--    **What we keep, and what we do not.** Bank details live at Route
--    (ADR-0020). We keep the PAN masked to its last four - and the shape
--    check below means this table *cannot* hold a whole PAN, whatever a
--    future caller passes - the account's last four digits, the IFSC, the
--    linked account id and Route's word for its state. The full account
--    number and PAN pass through the API to Route and are written nowhere:
--    not here, not in audit_event, not in a log.
--
--    The Route steps (account, stakeholder, product, settlement account) are
--    four calls, any of which can fail. Each id is recorded as soon as Route
--    returns it, so a retry resumes where the last attempt stopped rather
--    than opening a second account. A linked account id, once recorded, never
--    changes, and is one creator's across the whole database.
--
-- 2. creator_kyc_review, in the PLATFORM tenant. The queue the platform's
--    operators work, as network_review is for courses (ADR-0014): a copy the
--    API writes from the creator's row after every change, with the creator
--    tenant's id. It is also how a Route webhook, which arrives with no
--    tenant, finds the creator a linked account belongs to - one platform-
--    tenant read, then everything happens in the creator's own tenant. No
--    SECURITY DEFINER function, and no policy that reads another tenant.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds two empty tables. No existing row changes.

-- --------------------------------------------------------------- creator_kyc

CREATE TABLE creator_kyc (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,

  state                text NOT NULL DEFAULT 'draft',
  -- Bumped by every submission, so a platform decision is about one version.
  revision             int  NOT NULL DEFAULT 0,

  -- The name on the PAN and the bank account.
  legal_name           text,
  -- XXXXXX234F: the last four characters only.
  pan_masked           text,
  bank_ifsc            text,
  bank_account_last4   text,

  -- Route's ids, each recorded the moment Route returns it.
  route_account_id     text,
  route_stakeholder_id text,
  route_product_id     text,
  -- Route's own word for the account's activation (created, under_review,
  -- needs_clarification, activated, suspended, rejected, ...). Theirs to
  -- change, so not constrained beyond being a word; `activated` is the one
  -- this schema relies on.
  route_status         text,
  -- What Route last said when it refused a call, its description only.
  route_error          text,
  -- The newest Route event applied, so a late or replayed one is ignored.
  route_event_at       timestamptz,

  -- The last move: why, by whom, when. A platform operator is not a user of
  -- this tenant, so the id carries no foreign key, as on other platform acts.
  reason               text,
  state_changed_by     uuid,
  state_changed_by_label text,
  state_changed_at     timestamptz,
  submitted_at         timestamptz,
  activated_at         timestamptz,

  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT creator_kyc_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT creator_kyc_one_per_tenant UNIQUE (tenant_id),
  CONSTRAINT creator_kyc_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT creator_kyc_state_known
    CHECK (state IN ('draft', 'submitted', 'active', 'needs_info', 'rejected', 'suspended')),
  CONSTRAINT creator_kyc_revision_sane CHECK (revision >= 0),
  -- Never a whole PAN: six Xs and the last four of a PAN's shape.
  CONSTRAINT creator_kyc_pan_masked_shape
    CHECK (pan_masked IS NULL OR pan_masked ~ '^XXXXXX[0-9]{3}[A-Z]$'),
  CONSTRAINT creator_kyc_ifsc_shape
    CHECK (bank_ifsc IS NULL OR bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  CONSTRAINT creator_kyc_last4_shape
    CHECK (bank_account_last4 IS NULL OR bank_account_last4 ~ '^[0-9]{4}$'),
  CONSTRAINT creator_kyc_legal_name_present
    CHECK (legal_name IS NULL OR (btrim(legal_name) <> '' AND length(legal_name) <= 160)),
  CONSTRAINT creator_kyc_route_account_shape
    CHECK (route_account_id IS NULL OR route_account_id ~ '^acc_[A-Za-z0-9]{6,32}$'),
  CONSTRAINT creator_kyc_route_ids_present CHECK (
    (route_stakeholder_id IS NULL OR btrim(route_stakeholder_id) <> '')
    AND (route_product_id IS NULL OR btrim(route_product_id) <> '')
    AND (route_status IS NULL OR route_status ~ '^[a-z_]{1,40}$')
  ),
  CONSTRAINT creator_kyc_route_error_short
    CHECK (route_error IS NULL OR length(route_error) <= 500),

  -- Past draft, every detail is on file.
  CONSTRAINT creator_kyc_details_when_submitted CHECK (
    state = 'draft'
    OR (legal_name IS NOT NULL AND pan_masked IS NOT NULL
        AND bank_ifsc IS NOT NULL AND bank_account_last4 IS NOT NULL
        AND submitted_at IS NOT NULL)
  ),
  -- Active means Route has activated a linked account that is on file.
  CONSTRAINT creator_kyc_active_is_activated CHECK (
    state <> 'active'
    OR (route_account_id IS NOT NULL AND route_status = 'activated' AND activated_at IS NOT NULL)
  ),
  -- A judgement says why.
  CONSTRAINT creator_kyc_reason_when_refused CHECK (
    state NOT IN ('needs_info', 'rejected', 'suspended')
    OR (reason IS NOT NULL AND btrim(reason) <> '')
  ),
  CONSTRAINT creator_kyc_reason_short CHECK (reason IS NULL OR length(reason) <= 1000)
);

-- One linked account is one creator's: a pasted id cannot pay a stranger.
CREATE UNIQUE INDEX creator_kyc_route_account_unique ON creator_kyc (route_account_id)
  WHERE route_account_id IS NOT NULL;

CREATE TRIGGER creator_kyc_in_creator_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON creator_kyc
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('creator');

CREATE TRIGGER creator_kyc_touch BEFORE UPDATE ON creator_kyc
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * The state machine. Invoker's rights: it reads nothing but the row.
 */
CREATE FUNCTION creator_kyc_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  moved boolean;
  details_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state NOT IN ('draft', 'submitted') THEN
      RAISE EXCEPTION 'A creator''s KYC starts in draft or submitted, not %', NEW.state
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.route_account_id IS NOT NULL OR NEW.route_status IS NOT NULL THEN
      RAISE EXCEPTION 'A creator''s KYC has no linked account before it is submitted'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.state = 'submitted' THEN
      NEW.revision := 1;
      NEW.submitted_at := now();
      NEW.state_changed_at := now();
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'A creator''s KYC stays with its creator' USING ERRCODE = 'check_violation';
  END IF;

  -- A linked account, once Route made it, is this creator's for good.
  IF OLD.route_account_id IS NOT NULL AND NEW.route_account_id IS DISTINCT FROM OLD.route_account_id THEN
    RAISE EXCEPTION 'A creator''s linked account does not change once made' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.route_stakeholder_id IS NOT NULL AND NEW.route_stakeholder_id IS DISTINCT FROM OLD.route_stakeholder_id
     OR OLD.route_product_id IS NOT NULL AND NEW.route_product_id IS DISTINCT FROM OLD.route_product_id THEN
    RAISE EXCEPTION 'Route''s ids for a creator do not change once recorded' USING ERRCODE = 'check_violation';
  END IF;

  moved := NEW.state IS DISTINCT FROM OLD.state;
  details_changed :=
       NEW.legal_name         IS DISTINCT FROM OLD.legal_name
    OR NEW.pan_masked         IS DISTINCT FROM OLD.pan_masked
    OR NEW.bank_ifsc          IS DISTINCT FROM OLD.bank_ifsc
    OR NEW.bank_account_last4 IS DISTINCT FROM OLD.bank_account_last4;

  -- The details change only into a submission: never under an active creator.
  IF details_changed AND NEW.state <> 'submitted' THEN
    RAISE EXCEPTION 'A creator''s KYC details change only by submitting them; this one is %', NEW.state
      USING ERRCODE = 'check_violation';
  END IF;
  -- The PAN is the person. A different one is a different creator.
  IF OLD.pan_masked IS NOT NULL AND NEW.pan_masked IS DISTINCT FROM OLD.pan_masked
     AND OLD.route_account_id IS NOT NULL THEN
    RAISE EXCEPTION 'A creator''s PAN does not change once their linked account exists'
      USING ERRCODE = 'check_violation';
  END IF;

  IF moved AND (OLD.state, NEW.state) NOT IN (
       ('draft', 'submitted'),
       ('needs_info', 'submitted'),
       ('active', 'submitted'),
       ('submitted', 'active'),
       ('suspended', 'active'),
       ('submitted', 'needs_info'),
       ('active', 'needs_info'),
       ('submitted', 'rejected'),
       ('needs_info', 'rejected'),
       ('submitted', 'suspended'),
       ('active', 'suspended'),
       ('needs_info', 'suspended')) THEN
    RAISE EXCEPTION 'A creator''s KYC cannot go from % to %', OLD.state, NEW.state
      USING ERRCODE = 'check_violation';
  END IF;

  IF moved OR (NEW.state = 'submitted' AND details_changed) THEN
    IF NEW.state_changed_by_label IS NULL OR btrim(NEW.state_changed_by_label) = '' THEN
      RAISE EXCEPTION 'A creator''s KYC move names who made it' USING ERRCODE = 'check_violation';
    END IF;
    NEW.state_changed_at := now();
  END IF;

  IF NEW.state = 'submitted' AND (moved OR details_changed) THEN
    NEW.revision := OLD.revision + 1;
    NEW.submitted_at := now();
    NEW.activated_at := NULL;
  ELSIF NEW.revision IS DISTINCT FROM OLD.revision THEN
    RAISE EXCEPTION 'A creator''s KYC revision moves only with a submission' USING ERRCODE = 'check_violation';
  END IF;

  IF moved AND NEW.state = 'active' THEN
    NEW.activated_at := now();
  END IF;
  -- Leaving a judgement clears the reason it carried; entering one sets it.
  IF moved AND NEW.state IN ('submitted', 'active') THEN
    NEW.reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER creator_kyc_guard
  BEFORE INSERT OR UPDATE ON creator_kyc
  FOR EACH ROW EXECUTE FUNCTION creator_kyc_guard();

ALTER TABLE creator_kyc ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_kyc FORCE  ROW LEVEL SECURITY;

CREATE POLICY creator_kyc_isolation ON creator_kyc
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a KYC that was submitted was submitted. Leaving is a state.
GRANT SELECT, INSERT, UPDATE ON creator_kyc TO ai_school_app;

COMMENT ON TABLE creator_kyc IS
  'A creator''s KYC and Route linked account (ADR-0020). Masked PAN and last four only; bank details live at Route. S4-PAY-01.';
COMMENT ON COLUMN creator_kyc.pan_masked IS
  'XXXXXX plus the PAN''s last four. The shape check means a whole PAN cannot be stored here.';

-- --------------------------------------------------------- creator_kyc_review

CREATE TABLE creator_kyc_review (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  -- The creator's tenant, written by the API from the creator's own row.
  creator_tenant_id    uuid NOT NULL,
  display_name         text NOT NULL,
  legal_name           text,
  state_code           text,
  state                text NOT NULL,
  revision             int  NOT NULL,
  pan_masked           text,
  bank_ifsc            text,
  bank_account_last4   text,
  route_account_id     text,
  route_status         text,
  route_error          text,
  reason               text,
  submitted_at         timestamptz,
  state_changed_at     timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT creator_kyc_review_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT creator_kyc_review_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT creator_kyc_review_one_per_creator UNIQUE (tenant_id, creator_tenant_id),
  CONSTRAINT creator_kyc_review_to_another_tenant CHECK (creator_tenant_id <> tenant_id),
  CONSTRAINT creator_kyc_review_state_known
    CHECK (state IN ('draft', 'submitted', 'active', 'needs_info', 'rejected', 'suspended')),
  CONSTRAINT creator_kyc_review_pan_masked_shape
    CHECK (pan_masked IS NULL OR pan_masked ~ '^XXXXXX[0-9]{3}[A-Z]$'),
  CONSTRAINT creator_kyc_review_last4_shape
    CHECK (bank_account_last4 IS NULL OR bank_account_last4 ~ '^[0-9]{4}$'),
  CONSTRAINT creator_kyc_review_route_account_shape
    CHECK (route_account_id IS NULL OR route_account_id ~ '^acc_[A-Za-z0-9]{6,32}$')
);

-- How a webhook finds the creator: one account, one creator.
CREATE UNIQUE INDEX creator_kyc_review_route_account_unique
  ON creator_kyc_review (tenant_id, route_account_id) WHERE route_account_id IS NOT NULL;
CREATE INDEX creator_kyc_review_queue ON creator_kyc_review (tenant_id, state, submitted_at);

CREATE TRIGGER creator_kyc_review_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON creator_kyc_review
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER creator_kyc_review_touch BEFORE UPDATE ON creator_kyc_review
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE creator_kyc_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_kyc_review FORCE  ROW LEVEL SECURITY;

CREATE POLICY creator_kyc_review_isolation ON creator_kyc_review
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON creator_kyc_review TO ai_school_app;

COMMENT ON TABLE creator_kyc_review IS
  'The platform''s creator KYC queue: a copy of each creator''s creator_kyc, written by the API. S4-PAY-01.';
