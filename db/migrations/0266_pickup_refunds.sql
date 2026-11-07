-- A pick-up paid online that nobody collects goes to a person to refund. S4-MKT-22, ADR-0031.
--
-- Nothing is written when the days run out: the queue is a read of what is overdue, so a buyer
-- who turns up late can still collect until a person decides. A row appears when that person
-- does, and from then on the shop cannot hand the order over.
--
-- A refund takes several calls at the aggregator, and any of them can fail or go unanswered, so
-- the row keeps what each is meant to reach. Asking again reads where the aggregator stands and
-- does only what is left, which is what makes a retry safe with money.

CREATE TABLE store_order_refund (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id         uuid NOT NULL,
  order_id          uuid NOT NULL REFERENCES store_order (id) ON DELETE RESTRICT,
  checkout_id       uuid NOT NULL,
  -- The goods, their GST and this part's share of the buyer's fee.
  amount_paise      bigint NOT NULL,
  note              text NOT NULL,
  -- A platform operator, who has no row in the buyer's tenant.
  decided_by        uuid NOT NULL,
  decided_by_label  text NOT NULL,
  state             text NOT NULL DEFAULT 'processing',
  -- Null until first read from the aggregator: each reversal's and the refund's total to reach.
  targets           jsonb,
  provider_refund_ref text,
  last_error        text,
  finished_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT store_order_refund_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_order_refund_once UNIQUE (tenant_id, order_id),
  CONSTRAINT store_order_refund_state_known CHECK (state IN ('processing', 'failed', 'done')),
  CONSTRAINT store_order_refund_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT store_order_refund_note_present CHECK (btrim(note) <> ''),
  CONSTRAINT store_order_refund_done_is_finished CHECK ((state = 'done') = (finished_at IS NOT NULL))
);

CREATE INDEX store_order_refund_open_idx ON store_order_refund (tenant_id, checkout_id) WHERE state <> 'done';

CREATE TRIGGER store_order_refund_touch BEFORE UPDATE ON store_order_refund
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER store_order_refund_in_buyer_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON store_order_refund
  FOR EACH ROW EXECUTE FUNCTION store_row_in_buyer_tenant();

ALTER TABLE store_order_refund ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_order_refund FORCE ROW LEVEL SECURITY;
CREATE POLICY store_order_refund_isolation ON store_order_refund FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON store_order_refund TO campus_os_app;

-- What the queue reads.
CREATE INDEX store_order_paid_waiting_idx
  ON store_order (tenant_id, ready_at)
  WHERE status = 'ready_for_pickup' AND NOT cash;
