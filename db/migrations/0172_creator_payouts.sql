-- Creator payouts (S4-PAY-03, ADR-0020).
--
-- Route settles each creator's leg to their bank on its own cycle; the
-- creator's tenant records those settlements exactly as a school's does
-- (0023, S2-PAY reconciliation). What is new is the platform's view of them:
-- the platform reads no other tenant, so each creator's payout lines are
-- copied, as totals, into the open tenant - one row per settlement, plus one
-- for what is still on its way and one for transfers that failed.
--
-- A copy, not the record. The creator's own settlement and payment rows are
-- the truth; this table is rewritten from them on every pass, except for the
-- platform's flag, which is the platform's own and survives a pass.
--
--   creator_payouts   (platform tenant)  R reads the payout view; A flags a
--                                        failed or disputed line. Preset: the
--                                        operator holds A.

CREATE TABLE market_creator_payout (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,

  seller_tenant_id     uuid NOT NULL,
  seller_name          text NOT NULL,

  /*
   * Which line: a settlement's provider reference, or 'pending' (paid, not
   * yet settled) or 'failed' (the transfer to the creator failed).
   */
  line_key             text NOT NULL,
  state                text NOT NULL,
  settlement_ref       text,
  settled_on           date,

  order_count          int NOT NULL DEFAULT 0,
  sales_paise          bigint NOT NULL DEFAULT 0,
  commission_paise     bigint NOT NULL DEFAULT 0,
  commission_tax_paise bigint NOT NULL DEFAULT 0,
  refunds_paise        bigint NOT NULL DEFAULT 0,
  net_paise            bigint NOT NULL DEFAULT 0,
  -- What the aggregator says reached the bank, when it has said.
  settled_paise        bigint,

  flagged_at           timestamptz,
  flagged_by_label     text,
  flag_note            text,

  synced_at            timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_creator_payout_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_creator_payout_one_line UNIQUE (tenant_id, seller_tenant_id, line_key),
  CONSTRAINT market_creator_payout_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT market_creator_payout_state_known
    CHECK (state IN ('pending', 'settled', 'failed', 'reversed')),
  CONSTRAINT market_creator_payout_line_key_present CHECK (btrim(line_key) <> ''),
  CONSTRAINT market_creator_payout_settlement_named
    CHECK ((settlement_ref IS NULL) = (line_key IN ('pending', 'failed'))),
  CONSTRAINT market_creator_payout_amounts_sane
    CHECK (order_count >= 0 AND sales_paise >= 0 AND commission_paise >= 0
           AND commission_tax_paise >= 0 AND refunds_paise >= 0
           AND (settled_paise IS NULL OR settled_paise >= 0)),
  CONSTRAINT market_creator_payout_net_is_the_sum
    CHECK (net_paise = sales_paise - commission_paise - commission_tax_paise - refunds_paise),
  CONSTRAINT market_creator_payout_flag_together
    CHECK ((flagged_at IS NULL) = (flag_note IS NULL) AND (flagged_at IS NULL) = (flagged_by_label IS NULL)),
  CONSTRAINT market_creator_payout_flag_note_present
    CHECK (flag_note IS NULL OR btrim(flag_note) <> '')
);

CREATE TRIGGER market_creator_payout_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_creator_payout
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

CREATE TRIGGER market_creator_payout_touch BEFORE UPDATE ON market_creator_payout
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX market_creator_payout_by_state
  ON market_creator_payout (tenant_id, state, settled_on DESC NULLS FIRST);

ALTER TABLE market_creator_payout ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_creator_payout FORCE  ROW LEVEL SECURITY;

CREATE POLICY market_creator_payout_isolation ON market_creator_payout
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- A line that no longer exists (a pending line once everything settled) is
-- removed by the pass that rewrites the creator's lines.
GRANT SELECT, INSERT, UPDATE, DELETE ON market_creator_payout TO campus_os_app;

COMMENT ON TABLE market_creator_payout IS
  'Each creator''s payout lines, copied as totals from their own tenant so the platform''s view reads no other tenant. S4-PAY-03.';

-- ------------------------------------------------------------ the cell

UPDATE tenant
   SET modules_enabled = modules_enabled || '["creator_payouts"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'creator_payouts';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'creator_payouts', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
