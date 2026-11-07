-- The platform's commission on network course sales: the terms, as rows
-- (S2-PAY-14, ADR-0015, owner decision C3).
--
-- The owner chose a percentage, to be set later, and configurable. So the rate
-- is a row and never a constant: one row per set of terms, from a moment on,
-- inserted and never changed, so "which rate applied to this sale" has one
-- answer forever. The order snapshots the terms it was opened under (0101), so
-- a new row never alters an order already opened.
--
-- In the open tenant, beside the rest of the network (0094). The checkout
-- reads it there, in the open tenant's own transaction, and hands the terms to
-- the seller's - the same way it hands over the seller's tenant id from a
-- catalogue entry we wrote. No policy here matches another tenant's row, and
-- no seller can read it.
--
-- Seeded at 0% with no account: until the owner sets a rate, a network sale is
-- exactly ADR-0014's single leg to the seller.

CREATE TABLE network_commission (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,

  -- Of the course's taxable value, never of the GST the learner paid.
  rate_bp               int NOT NULL,
  -- GST on the commission: the platform's own supply to the seller.
  gst_rate_bp           int NOT NULL DEFAULT 1800,
  -- The platform's Route linked account the commission leg is sent to.
  platform_account_ref  text,
  effective_from        timestamptz NOT NULL DEFAULT now(),
  -- Who decided, in words, and why. A person of the platform tenant is not a
  -- user here, as for network_review.
  decided_by_label      text NOT NULL,
  note                  text,

  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_commission_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- Half the price is past anything a marketplace takes; a typo of an extra
  -- zero is refused rather than applied to every sale.
  CONSTRAINT network_commission_rate_sane CHECK (rate_bp BETWEEN 0 AND 5000),
  CONSTRAINT network_commission_gst_rate_sane CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  -- A commission with nowhere to go would be left in the platform's parent
  -- balance with nothing saying whose it is.
  CONSTRAINT network_commission_rate_has_an_account
    CHECK (rate_bp = 0 OR platform_account_ref IS NOT NULL),
  CONSTRAINT network_commission_account_shape
    CHECK (platform_account_ref IS NULL OR platform_account_ref ~ '^acc_[A-Za-z0-9_]+$'),
  CONSTRAINT network_commission_decided_by_present CHECK (btrim(decided_by_label) <> ''),
  CONSTRAINT network_commission_one_per_moment UNIQUE (tenant_id, effective_from),
  CONSTRAINT network_commission_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER network_commission_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_commission
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

/*
 * Terms are history. A new rate is a new row from a new moment; the row an
 * order was opened under stays as it was, whoever holds the owner's keys.
 */
CREATE FUNCTION network_commission_is_history() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'commission terms are not changed or removed; add a row from a new moment'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER network_commission_is_history
  BEFORE UPDATE OR DELETE ON network_commission
  FOR EACH ROW EXECUTE FUNCTION network_commission_is_history();

ALTER TABLE network_commission ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_commission FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_commission_isolation ON network_commission
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Read and added to. Never changed, never deleted.
GRANT SELECT, INSERT ON network_commission TO campus_os_app;

COMMENT ON TABLE network_commission IS
  'The platform''s commission on network course sales, as terms from a moment on. In the open tenant; insert-only. ADR-0015.';

-- 0%, no account: one leg to the seller until the owner sets a rate.
INSERT INTO network_commission
  (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from,
   decided_by_label, note)
SELECT t.id, b.id, 0, 1800, NULL, '2026-10-27T00:00:00+05:30',
       'Migration 0100',
       'Owner decision C3: a percentage, the rate set later. None is taken until it is.'
  FROM tenant t
  JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
 WHERE t.kind = 'open'
ON CONFLICT (tenant_id, effective_from) DO NOTHING;
