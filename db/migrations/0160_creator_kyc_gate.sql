-- No sale until a creator's KYC is active, and the platform's creator_kyc cell. S4-PAY-01.
--
-- ADR-0020 section 3: "a creator cannot put a course on sale until KYC is
-- complete", and the KYC state "gates the listing and every checkout". The API
-- refuses first, in words (creator-kyc gate, the network submission, the
-- checkout and collectingDestination). This file is the floor under it, so a
-- future path that forgets cannot sell for a creator whose KYC is not active:
--
--   course_order   no order opens in a creator tenant whose KYC is not active
--   payment        no payment either - the order is the checkout, the payment
--                  is what any other collection path would write
--   course_listing a creator's course is not offered to the network, nor
--                  approved for it, while their KYC is not active
--   payout_account a creator's payout account is active only while their KYC
--                  is, and only for the linked account their KYC names - so
--                  collectingDestination cannot find an account to pay into
--
-- One function serves all four. It reads the tenant's kind and its creator_kyc
-- row, both under the caller's own policies (invoker's rights): a school or
-- the open tenant is untouched, and nothing of another tenant is read.
--
-- THE PLATFORM CELL. creator_kyc in the platform tenant: R reads the queue and
-- a creator's masked KYC, A approves, asks for information, rejects and
-- suspends. The same module name a creator holds in their own tenant (0157)
-- for their own KYC - the platform guard refuses every tenant but the
-- platform, and a creator's guard is their own tenant's rows, so neither
-- reaches the other. Mirrors authz/platform-preset.json.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds four triggers. An existing creator tenant has no creator_kyc row,
--     so from here it can open no order and offer nothing to the network
--     until it completes KYC - which is the rule. Creator tenants are a day
--     old (0156) and none has sold.
--   * Gives the platform operator role A on creator_kyc, and adds the module
--     to the platform tenant's list. ON CONFLICT leaves a cell someone set.

CREATE FUNCTION creator_kyc_must_be_active() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  kind_of text;
  kyc_state text;
  kyc_account text;
BEGIN
  SELECT t.kind INTO kind_of FROM tenant t WHERE t.id = NEW.tenant_id;
  IF kind_of IS DISTINCT FROM 'creator' THEN
    RETURN NEW;
  END IF;

  -- Only the moves that put something on sale are gated.
  IF TG_TABLE_NAME = 'course_listing' THEN
    IF NEW.network_review_state NOT IN ('pending', 'approved')
       OR (TG_OP = 'UPDATE' AND NEW.network_review_state IS NOT DISTINCT FROM OLD.network_review_state
           AND NEW.network_revision IS NOT DISTINCT FROM OLD.network_revision) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'payout_account' THEN
    IF NEW.status <> 'active' THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT k.state, k.route_account_id INTO kyc_state, kyc_account
    FROM creator_kyc k WHERE k.tenant_id = NEW.tenant_id;

  IF kyc_state IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'This creator''s KYC is %, so nothing of theirs can be sold until it is active',
      coalesce(kyc_state, 'not started')
      USING ERRCODE = 'check_violation';
  END IF;

  -- Nested, not AND: PL/pgSQL resolves every NEW field in a condition, and
  -- only payout_account has these.
  IF TG_TABLE_NAME = 'payout_account' THEN
    IF NEW.provider <> 'razorpay' OR NEW.provider_account_ref IS DISTINCT FROM kyc_account THEN
      RAISE EXCEPTION 'A creator is paid only into the linked account their KYC names'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION creator_kyc_must_be_active() IS
  'Refuses an order, a payment, a network offer or an active payout account in a creator tenant whose KYC is not active (ADR-0020). S4-PAY-01.';

CREATE TRIGGER course_order_creator_kyc_active
  BEFORE INSERT ON course_order
  FOR EACH ROW EXECUTE FUNCTION creator_kyc_must_be_active();

CREATE TRIGGER payment_creator_kyc_active
  BEFORE INSERT ON payment
  FOR EACH ROW EXECUTE FUNCTION creator_kyc_must_be_active();

CREATE TRIGGER course_listing_creator_kyc_active
  BEFORE INSERT OR UPDATE OF network_review_state, network_revision ON course_listing
  FOR EACH ROW EXECUTE FUNCTION creator_kyc_must_be_active();

CREATE TRIGGER payout_account_creator_kyc_active
  BEFORE INSERT OR UPDATE ON payout_account
  FOR EACH ROW EXECUTE FUNCTION creator_kyc_must_be_active();

-- ------------------------------------------------------- the platform's cell

UPDATE tenant
   SET modules_enabled = modules_enabled || '["creator_kyc"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'creator_kyc';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'creator_kyc', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
