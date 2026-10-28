-- Flagged content: learners report a course, the platform decides (S4-API-19, ADR-0020).
--
-- Everything here is in the open tenant, like the catalogue it moderates, so no
-- policy reaches another tenant's rows.
--
--   market_report              a signed-in adult's report of one catalogue entry.
--                              One open report per reporter per entry.
--   market_creator_suspension  a creator who may make no new sales. Insert-only:
--                              the row is the record of the decision.
--   network_catalogue_entry    gains the status 'delisted': off the shelf and
--                              not for sale, but a buyer still reads and plays
--                              what they paid for (unlike 'withdrawn', which
--                              the seller chose).

CREATE TABLE market_report (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  entry_id           uuid NOT NULL,
  reporter_user_id   uuid NOT NULL,
  reason             text NOT NULL,
  details            text,
  status             text NOT NULL DEFAULT 'open',
  decided_by_label   text,
  decided_at         timestamptz,
  decision_note      text,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_report_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_report_entry_same_tenant
    FOREIGN KEY (tenant_id, entry_id) REFERENCES network_catalogue_entry (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_report_reporter_same_tenant
    FOREIGN KEY (tenant_id, reporter_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_report_reason_known
    CHECK (reason IN ('misleading', 'inappropriate', 'copyright', 'unsafe_for_children', 'spam', 'other')),
  CONSTRAINT market_report_details_length CHECK (details IS NULL OR char_length(details) <= 1000),
  CONSTRAINT market_report_status_known CHECK (status IN ('open', 'dismissed', 'actioned')),
  CONSTRAINT market_report_decided_together
    CHECK ((status = 'open') = (decided_at IS NULL)),
  CONSTRAINT market_report_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX market_report_one_open_per_reporter
  ON market_report (tenant_id, entry_id, reporter_user_id) WHERE status = 'open';
CREATE INDEX market_report_queue_idx ON market_report (tenant_id, status, created_at);

CREATE TRIGGER market_report_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_report
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_report FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_report_isolation ON market_report
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON market_report TO ai_school_app;

COMMENT ON TABLE market_report IS
  'A learner''s report of a catalogue entry, in the open tenant. The platform''s market_moderation cell decides it.';

CREATE TABLE market_creator_suspension (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  reason              text NOT NULL,
  suspended_by_label  text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_creator_suspension_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_creator_suspension_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT market_creator_suspension_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT market_creator_suspension_one_per_creator UNIQUE (tenant_id, seller_tenant_id)
);

CREATE TRIGGER market_creator_suspension_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_creator_suspension
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_creator_suspension ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_creator_suspension FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_creator_suspension_isolation ON market_creator_suspension
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON market_creator_suspension TO ai_school_app;

COMMENT ON TABLE market_creator_suspension IS
  'A creator the platform has suspended: no new sales. Settled money stays theirs; held legs follow ADR-0015 refunds.';

-- A delisted entry is off the shelf until a new approval lists it again.
ALTER TABLE network_catalogue_entry
  DROP CONSTRAINT network_catalogue_entry_status_known,
  ADD CONSTRAINT network_catalogue_entry_status_known
    CHECK (status IN ('listed', 'under_review', 'withdrawn', 'delisted'));
