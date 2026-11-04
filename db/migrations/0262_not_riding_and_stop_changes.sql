-- Not riding today, and stop changes. S4-TRA-07 (META-83).
--
-- A parent tells the bus. Not riding takes effect at once, because nobody needs to
-- approve a child staying home. A stop change needs the desk, because it may take a
-- seat on another bus.
--
--   transport_not_riding   one child, a date range, morning, evening or both. Called
--                          off rather than deleted: a child left at a stop is a
--                          question somebody will ask.
--   transport_stop_change  a request and what became of it. `from_date` moves the
--                          assignment when approved. `recurring` leaves the assignment
--                          alone and rides another stop on the named weekdays.
--
-- `transport_rides_on(date)` is the one answer to who rides what on a date. The
-- manifest, the boarding check and a parent's live view all ask it, so a Fridays-only
-- stop cannot be true on one of them and not another.
--
-- The cell is transport_requests: W lets a guardian ask for their own child, and
-- nothing else. The parent preset holds transport R, and transport W is the desk's:
-- it builds routes and assigns any pupil. See the matrix's $transport_requests_note.
-- As with fee_payments (0064), a role a school authored itself holds no such cell
-- until the school grants it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables and one function,
-- and appends the cell to the two product lists and to a modules_enabled that lists
-- transport.

CREATE TABLE transport_not_riding (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  student_id        uuid NOT NULL,
  from_date         date NOT NULL,
  to_date           date NOT NULL,
  session           text NOT NULL,
  reason            text,
  request_key       text NOT NULL,
  requested_by      uuid NOT NULL,
  requested_by_label text NOT NULL,
  cancelled_at      timestamptz,
  cancelled_by_label text,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_not_riding_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_not_riding_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_not_riding_by_fk
    FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_not_riding_key_once UNIQUE (tenant_id, request_key),
  CONSTRAINT transport_not_riding_key_present CHECK (btrim(request_key) <> ''),
  CONSTRAINT transport_not_riding_session CHECK (session IN ('morning', 'evening', 'both')),
  CONSTRAINT transport_not_riding_dates CHECK (to_date >= from_date),
  CONSTRAINT transport_not_riding_reason_length CHECK (reason IS NULL OR char_length(reason) <= 300),
  CONSTRAINT transport_not_riding_cancelled_together CHECK ((cancelled_at IS NULL) = (cancelled_by_label IS NULL))
);

CREATE INDEX transport_not_riding_student_idx
  ON transport_not_riding (tenant_id, student_id, to_date) WHERE cancelled_at IS NULL;
CREATE INDEX transport_not_riding_dates_idx
  ON transport_not_riding (tenant_id, from_date DESC, id DESC);

CREATE TABLE transport_stop_change (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  student_id        uuid NOT NULL,
  -- Where the child was when this was asked, as the desk saw it.
  from_route_id     uuid NOT NULL,
  from_stop_id      uuid NOT NULL,
  to_route_id       uuid NOT NULL,
  to_stop_id        uuid NOT NULL,
  kind              text NOT NULL,
  effective_from    date NOT NULL,
  -- ISO weekdays, Monday 1. Only for `recurring`.
  weekdays          smallint[],
  reason            text,
  status            text NOT NULL DEFAULT 'pending',
  decision_reason   text,
  decided_at        timestamptz,
  decided_by_label  text,
  request_key       text NOT NULL,
  requested_by      uuid NOT NULL,
  requested_by_label text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_stop_change_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_change_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_change_from_stop_fk
    FOREIGN KEY (tenant_id, from_stop_id, from_route_id) REFERENCES transport_stop (tenant_id, id, route_id) ON DELETE RESTRICT,
  -- The stop is on the route, and the route is at the child's campus.
  CONSTRAINT transport_stop_change_to_stop_fk
    FOREIGN KEY (tenant_id, to_stop_id, to_route_id) REFERENCES transport_stop (tenant_id, id, route_id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_change_to_route_fk
    FOREIGN KEY (tenant_id, to_route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_change_by_fk
    FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_stop_change_key_once UNIQUE (tenant_id, request_key),
  CONSTRAINT transport_stop_change_key_present CHECK (btrim(request_key) <> ''),
  CONSTRAINT transport_stop_change_kind CHECK (kind IN ('from_date', 'recurring')),
  CONSTRAINT transport_stop_change_status CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn', 'ended')),
  CONSTRAINT transport_stop_change_weekdays CHECK (
    (kind = 'recurring') = (weekdays IS NOT NULL)
    AND (weekdays IS NULL OR (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]))
  ),
  CONSTRAINT transport_stop_change_reason_length CHECK (reason IS NULL OR char_length(reason) <= 300),
  CONSTRAINT transport_stop_change_rejected_says_why CHECK (status <> 'rejected' OR btrim(coalesce(decision_reason, '')) <> '')
);

-- One question at a time for a child, and one standing weekly stop.
CREATE UNIQUE INDEX transport_stop_change_one_pending
  ON transport_stop_change (tenant_id, student_id) WHERE status = 'pending';
CREATE UNIQUE INDEX transport_stop_change_one_recurring
  ON transport_stop_change (tenant_id, student_id) WHERE status = 'approved' AND kind = 'recurring';
CREATE INDEX transport_stop_change_desk_idx
  ON transport_stop_change (tenant_id, status, created_at DESC, id DESC);
CREATE INDEX transport_stop_change_target_idx
  ON transport_stop_change (tenant_id, to_route_id) WHERE status = 'approved' AND kind = 'recurring';

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['transport_not_riding', 'transport_stop_change'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO ai_school_app
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      relation || '_isolation', relation);
  END LOOP;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON transport_not_riding TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON transport_stop_change TO ai_school_app;

-- Who rides what on a date: the child's assignment that day, unless a standing weekly
-- stop applies. It needs a live assignment: a child off the bus has no Fridays either.
-- Runs as the caller, under row level security.
CREATE FUNCTION transport_rides_on(p_date date)
  RETURNS TABLE (student_id uuid, branch_id uuid, route_id uuid, stop_id uuid)
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT a.student_id, a.branch_id,
         coalesce(c.to_route_id, a.route_id),
         coalesce(c.to_stop_id, a.stop_id)
    FROM transport_assignment a
    LEFT JOIN transport_stop_change c
           ON c.tenant_id = a.tenant_id AND c.student_id = a.student_id
          AND c.status = 'approved' AND c.kind = 'recurring'
          AND c.effective_from <= p_date
          AND extract(isodow FROM p_date)::smallint = ANY (c.weekdays)
   WHERE a.starts_on <= p_date AND (a.ends_on IS NULL OR a.ends_on >= p_date)
$$;

GRANT EXECUTE ON FUNCTION transport_rides_on(date) TO ai_school_app;

-- Whether a child is off the bus on a date: none, morning, evening or both.
CREATE FUNCTION transport_not_riding_on(p_student uuid, p_date date)
  RETURNS text
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE
           WHEN coalesce(bool_or(session = 'both'), false)
                OR (coalesce(bool_or(session = 'morning'), false) AND coalesce(bool_or(session = 'evening'), false)) THEN 'both'
           WHEN coalesce(bool_or(session = 'morning'), false) THEN 'morning'
           WHEN coalesce(bool_or(session = 'evening'), false) THEN 'evening'
           ELSE 'none'
         END
    FROM transport_not_riding
   WHERE student_id = p_student AND cancelled_at IS NULL AND from_date <= p_date AND to_date >= p_date
$$;

GRANT EXECUTE ON FUNCTION transport_not_riding_on(uuid, date) TO ai_school_app;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["transport_requests"]'::jsonb
 WHERE modules_enabled ? 'transport'
   AND NOT modules_enabled ? 'transport_requests';

-- src/platform/products.ts and plug-in-modules.ts hold the same lists, and
-- platform-products-api.test.mjs keeps the copies equal.
CREATE OR REPLACE FUNCTION app_product_modules(p_product text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_product
    WHEN 'school_erp' THEN '["student_records", "attendance", "exams_grading", "fee_structure",
                             "invoicing_payments", "staff_hr_payroll", "ai_student_insights",
                             "fee_payments", "homework_submissions", "library", "hostel",
                             "facilities", "appraisal", "events", "consent", "alumni", "donations",
                             "group_benchmarking", "support", "group_finance", "roles_audit"]'::jsonb
    WHEN 'lms'         THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'   THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'marketplace' THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'     THEN '[]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

CREATE OR REPLACE FUNCTION app_plug_in_module_keys(p_module text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_module
    WHEN 'administrative' THEN '["student_records", "staff_hr_payroll", "roles_audit", "consent", "support",
                                 "alumni", "donations", "group_benchmarking"]'::jsonb
    WHEN 'academics'      THEN '["attendance", "homework_submissions", "ai_student_insights", "appraisal"]'::jsonb
    WHEN 'examinations'   THEN '["exams_grading"]'::jsonb
    WHEN 'accounts'       THEN '["fee_structure", "invoicing_payments", "fee_payments", "group_finance"]'::jsonb
    WHEN 'library'        THEN '["library"]'::jsonb
    WHEN 'hostel'         THEN '["hostel", "facilities"]'::jsonb
    WHEN 'events'         THEN '["events"]'::jsonb
    WHEN 'learning'       THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'      THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'store'          THEN '["school_store", "marketplace_purchase"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

-- The new event: a guardian hears what the desk decided.
ALTER TABLE notification_preference
  DROP CONSTRAINT notification_preference_kind_known,
  ADD CONSTRAINT notification_preference_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided'));

ALTER TABLE notification
  DROP CONSTRAINT notification_kind_known,
  ADD CONSTRAINT notification_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided'));

COMMENT ON TABLE transport_not_riding IS
  'A guardian saying a child will not ride, for a date range. Takes effect at once. S4-TRA-07.';
COMMENT ON TABLE transport_stop_change IS
  'A guardian asking for another stop, and what the transport desk decided. S4-TRA-07.';
