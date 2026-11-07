-- Learners report a short. S4-API-27, ADR-0024.
--
-- The course reports of S4-API-19 name a catalogue entry; a short is not one,
-- so its reports have their own table beside market_short, in the open
-- tenant, with the same reasons and the same rule: one open report per person
-- per short. The platform's shorts queue shows how many are open, and
-- delisting a short closes them.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds market_short_report, empty.

CREATE TABLE market_short_report (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  short_id         uuid NOT NULL,
  reporter_user_id uuid NOT NULL,
  reason           text NOT NULL,
  details          text,
  status           text NOT NULL DEFAULT 'open',
  decided_at       timestamptz,
  decided_by_label text,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_short_report_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_short_report_short_fk
    FOREIGN KEY (short_id) REFERENCES market_short (id) ON DELETE RESTRICT,
  CONSTRAINT market_short_report_reporter_same_tenant
    FOREIGN KEY (tenant_id, reporter_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_short_report_reason_known
    CHECK (reason IN ('misleading', 'inappropriate', 'copyright', 'unsafe_for_children', 'spam', 'other')),
  CONSTRAINT market_short_report_details_length CHECK (details IS NULL OR length(details) <= 1000),
  CONSTRAINT market_short_report_status_known CHECK (status IN ('open', 'dismissed', 'actioned'))
);

CREATE UNIQUE INDEX market_short_report_one_open
  ON market_short_report (tenant_id, short_id, reporter_user_id) WHERE status = 'open';

CREATE TRIGGER market_short_report_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_short_report
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_short_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_short_report FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_short_report_isolation ON market_short_report
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON market_short_report TO campus_os_app;

COMMENT ON TABLE market_short_report IS
  'A learner''s report of a short (ADR-0024): one open report per person per short.';
