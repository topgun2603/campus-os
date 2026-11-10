-- A creator's whole KYC details, sealed, on their own KYC row. 2026-11-10.
--
--   Owner: "we should keep the details locally in our servers". This amends
--   ADR-0020's "bank details live at Route": the PAN, bank account number,
--   email and address a creator submits are now kept here as well, so that
--   (1) everything before payouts works on a deployment with no Razorpay keys,
--   (2) once keys exist the details reach Route without the creator typing
--   them again, and (3) the platform's KYC reviewers can read them.
--
--   creator_kyc gains details_sealed: AES-256-GCM under KYC_SEAL_KEY, which
--   lives in the secrets manager and never in the database, bound to the
--   creator's tenant so a sealed value copied onto another creator's row does
--   not open. The masked columns stay what every screen shows. The platform's
--   copy (creator_kyc_review) gets nothing: a reviewer opens the details from
--   the creator's own row, and every opening is audited in both trails.
--
--   The guard treats details_sealed as one of the details: it changes only by
--   submitting, never under an active creator by any other path. The function
--   is 0159's, with that one line added.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds one nullable column. Rows submitted before this have none; such a
--     creator submits once more before their details can be sent or read.
--   * Replaces creator_kyc_guard() in place; its trigger is unchanged.

ALTER TABLE creator_kyc ADD COLUMN details_sealed text;

ALTER TABLE creator_kyc ADD CONSTRAINT creator_kyc_details_sealed_shape CHECK (
  details_sealed IS NULL
  OR (details_sealed ~ '^v[0-9]+\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/]+=*$'
      AND length(details_sealed) <= 4000)
);

COMMENT ON COLUMN creator_kyc.details_sealed IS
  'PAN, bank account number, email and address as submitted, sealed with KYC_SEAL_KEY (AES-256-GCM, bound to the tenant). Never plain. 0275.';

CREATE OR REPLACE FUNCTION creator_kyc_guard() RETURNS trigger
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
    OR NEW.bank_account_last4 IS DISTINCT FROM OLD.bank_account_last4
    OR NEW.details_sealed     IS DISTINCT FROM OLD.details_sealed;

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

COMMENT ON TABLE creator_kyc IS
  'A creator''s KYC and Route linked account (ADR-0020). Screens show the masked PAN and last four; the whole details are kept sealed in details_sealed (0275). S4-PAY-01.';
