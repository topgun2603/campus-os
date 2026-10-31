-- Marketplace analytics for the platform (S4-API-18, ADR-0020).
--
-- The platform reads its marketplace numbers from copies in the open tenant
-- only: no cross-tenant policy, no SECURITY DEFINER. The learner's record of a
-- purchase already carries the price, tax, total, when it was paid and when it
-- was refunded. What it lacked was the platform's own take, which until now
-- lived only on the seller's course_order. The checkout now copies it here at
-- the moment it is fixed, and this migration copies it for every purchase
-- already made.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * network_purchase gains commission_paise and commission_tax_paise
--     (default 0), filled from each purchase's course_order.
--   * A platform cell, marketplace_analytics: R reads the numbers. The
--     platform_operator preset holds it. Additive: a cell someone set or
--     tightened is left alone.

ALTER TABLE network_purchase
  ADD COLUMN commission_paise     bigint NOT NULL DEFAULT 0,
  ADD COLUMN commission_tax_paise bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT network_purchase_commission_sane
    CHECK (commission_paise >= 0 AND commission_tax_paise >= 0 AND commission_paise <= price_paise);

COMMENT ON COLUMN network_purchase.commission_paise IS
  'The platform''s commission on this sale, as the seller''s course_order fixed it at checkout (S4-API-18).';

-- The copy for purchases made before this: the owner reads across tenants
-- here, once; the API never does.
ALTER TABLE network_purchase NO FORCE ROW LEVEL SECURITY;
ALTER TABLE course_order     NO FORCE ROW LEVEL SECURITY;

UPDATE network_purchase p
   SET commission_paise = o.commission_paise,
       commission_tax_paise = o.commission_tax_paise
  FROM course_order o
 WHERE o.tenant_id = p.seller_tenant_id
   AND o.id = p.seller_order_id
   AND (p.commission_paise, p.commission_tax_paise) IS DISTINCT FROM (o.commission_paise, o.commission_tax_paise);

ALTER TABLE network_purchase FORCE ROW LEVEL SECURITY;
ALTER TABLE course_order     FORCE ROW LEVEL SECURITY;

-- Read by period over paid and refunded purchases.
CREATE INDEX network_purchase_paid_at ON network_purchase (tenant_id, paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX network_purchase_refunded_at ON network_purchase (tenant_id, refunded_at) WHERE refunded_at IS NOT NULL;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["marketplace_analytics"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'marketplace_analytics';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'marketplace_analytics', 'R'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
