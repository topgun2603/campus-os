-- Orders do not hold stock for ever (S4-MKT-17, ADR-0031).
--
-- An unpaid checkout, a cash order no shop took on, and a cash pick-up nobody came for
-- all go back on sale. The clock on an unpaid checkout restarts when the buyer opens the
-- payment, so nobody loses their order while the payment page is in front of them.

ALTER TABLE store_checkout
  ADD COLUMN payment_opened_at timestamptz;

CREATE INDEX store_checkout_unpaid_idx
  ON store_checkout (tenant_id, created_at)
  WHERE status = 'pending_payment';

CREATE INDEX store_order_cash_waiting_idx
  ON store_order (tenant_id, status)
  WHERE cash AND status IN ('placed', 'ready_for_pickup');
