-- A parent's DPDP requests about their child's data (owner, 2026-11-01:
-- "data requests queue: parents' download and erase requests, with due
-- dates", S4-PLT-20).
--
-- The Digital Personal Data Protection Act 2023 gives a parent, for a child,
-- the right to a summary of the data held, to correct it, and to have it
-- erased when it is no longer needed. A request is the parent's; answering it
-- is the school's, as the data fiduciary; the platform watches that none is
-- left past its due date. Thirty days, the clock the school is held to here.
--
-- In the school's tenant, under its own policy, filed against the child's
-- campus. Insert-only for the parent (a request once made stays on record);
-- the school updates status and its answer. No DELETE.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table. No row changes.

CREATE TABLE data_request (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  student_id         uuid NOT NULL,
  kind               text NOT NULL,
  details            text NOT NULL DEFAULT '',
  requested_by       uuid NOT NULL,
  requested_by_label text NOT NULL,
  status             text NOT NULL DEFAULT 'open',
  due_at             timestamptz NOT NULL DEFAULT now() + interval '30 days',
  resolved_at        timestamptz,
  resolved_by_label  text,
  answer             text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT data_request_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT data_request_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT data_request_kind_known CHECK (kind IN ('access', 'correct', 'erase')),
  CONSTRAINT data_request_status_known CHECK (status IN ('open', 'in_progress', 'done', 'refused')),
  CONSTRAINT data_request_details_length CHECK (length(details) <= 1000),
  CONSTRAINT data_request_closed_says_how
    CHECK ((status IN ('done', 'refused')) = (resolved_at IS NOT NULL)
       AND (status NOT IN ('done', 'refused') OR btrim(coalesce(answer, '')) <> ''))
);

CREATE INDEX data_request_open ON data_request (tenant_id, due_at) WHERE status IN ('open', 'in_progress');

CREATE TRIGGER data_request_touch BEFORE UPDATE ON data_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE data_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_request FORCE  ROW LEVEL SECURITY;
CREATE POLICY data_request_isolation ON data_request
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON data_request TO ai_school_app;
