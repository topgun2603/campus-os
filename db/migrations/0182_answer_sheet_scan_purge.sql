-- Scanned answer sheets are purged when their retention ends. S4-API-20.
--
-- 0150 recorded the rule and left the deleting to this item: a scan is kept
-- while the mark read from it can be questioned, and no longer. ADR-0018 makes
-- the platform the school's processor, and DPDP data minimisation is a
-- processor's duty too: a child's handwriting kept "in case" is a gap, not a
-- rule. So the API's sweep (services/api/src/exams/answer-sheet-retention.ts)
-- deletes the bytes and the row, and this file is what lets it - and what
-- stops it deleting the wrong thing.
--
-- **When.** Two reasons, and only two:
--
--   retention          180 days after the scan's reads were settled - the
--                      latest decision on any read of it (confirmed, rejected
--                      or superseded); for a scan never read, its upload. 0150
--                      names the rule (the exam's academic year and the appeal
--                      window after results) but no number, so 180 days is
--                      the platform's default and its maximum: an Indian
--                      academic year's term exams are all inside it, and a
--                      board's revaluation window is weeks, not months. A
--                      school choosing a shorter period is an owner question
--                      (owner-questions.md), not built here.
--   consent_withdrawn  at once, whatever the clock says, when the pupil's
--                      latest ai_answer_sheet_reading record is a withdrawal
--                      (0133, S4-API-06). Pending or not: a withdrawn pupil's
--                      read can never become a mark (0133's trigger, the
--                      confirm route), so nothing is waiting on it.
--
-- A scan with an undecided read is never purged for retention - not by the
-- sweep's query, and not by this database, whose DELETE trigger checks again.
--
-- **What survives.** The confirmed mark (exam_mark, with its ai_proposal_id)
-- and the audit trail are not touched; nor is the decision on the read -
-- who confirmed it, when, and what it applied (0104's `applied`, which holds
-- the teacher's confirmed per-question marks). What goes is the image and the
-- model's raw read of it (0183 redacts the proposal's payload and evidence).
--
-- **The tombstone.** answer_sheet_scan_purge keeps one row per purged scan:
-- its id, the pupil and paper it was of, why and when it went. Ids and times,
-- no content. It is the record that a scan existed and was removed on
-- purpose, which is what a regulator, an appeal or a parent asks; the audit
-- trail carries one summary event per sweep per school beside it. It is
-- written in the same transaction as the DELETE, and the DELETE is refused
-- without it - so a scan can disappear only with its reason on file.
--
-- **Crash-safe.** The sweep deletes the row before the bytes, inside one
-- transaction, and removes the bytes last: a failed removal rolls that scan
-- back (a savepoint) and the next sweep tries again; a crash after the bytes
-- went but before COMMIT leaves a row whose file is already gone, which the
-- next sweep purges as if nothing happened, because removing a missing file
-- is not an error.
--
-- No SECURITY DEFINER: the sweep runs as campus_os_app, one school at a time
-- under the tenant policy, from the list app_list_schools() already gives it.
-- Both triggers here are plain and read under the caller's row level security.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates answer_sheet_scan_purge, empty, under the tenant policy.
--   * Grants campus_os_app DELETE on answer_sheet_scan, held by the trigger
--     below. Nothing is deleted by this file.

CREATE TABLE answer_sheet_scan_purge (
  tenant_id    uuid NOT NULL,
  scan_id      uuid NOT NULL,
  branch_id    uuid NOT NULL,
  paper_id     uuid NOT NULL,
  student_id   uuid NOT NULL,
  reason       text NOT NULL,
  -- When the scan was uploaded, and when its reads were settled (NULL: never read).
  scanned_at   timestamptz NOT NULL,
  settled_at   timestamptz,
  purged_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT answer_sheet_scan_purge_pkey PRIMARY KEY (tenant_id, scan_id),
  CONSTRAINT answer_sheet_scan_purge_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_purge_paper_same_tenant
    FOREIGN KEY (tenant_id, paper_id) REFERENCES exam_paper (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_purge_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_purge_reason_known
    CHECK (reason IN ('retention', 'consent_withdrawn'))
);

COMMENT ON TABLE answer_sheet_scan_purge IS
  'One row per scanned answer sheet that was purged: which, of whom, why and when. No content (S4-API-20).';

ALTER TABLE answer_sheet_scan_purge ENABLE ROW LEVEL SECURITY;
ALTER TABLE answer_sheet_scan_purge FORCE  ROW LEVEL SECURITY;

CREATE POLICY answer_sheet_scan_purge_isolation ON answer_sheet_scan_purge
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- A tombstone is written once and kept.
REVOKE ALL ON answer_sheet_scan_purge FROM campus_os_app;
GRANT SELECT, INSERT ON answer_sheet_scan_purge TO campus_os_app;

-- ------------------------------------------------------------ the rules

/* An undecided, unredacted read of this scan: what retention may never purge. */
CREATE FUNCTION answer_sheet_scan_read_pending(p_tenant uuid, p_paper uuid, p_scan uuid) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = p_tenant
       AND p.kind = 'ocr'
       AND p.entity_type = 'exam_paper'
       AND p.entity_id = p_paper
       AND p.status = 'proposed'
       AND p.payload ->> 'scanId' = p_scan::text
       AND NOT (p.payload ? 'purged'))
$$;

/* The pupil's latest ai_answer_sheet_reading record is a withdrawal. */
CREATE FUNCTION answer_sheet_consent_withdrawn(p_tenant uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT c.decision = 'withdrawn' FROM pupil_consent c
     WHERE c.tenant_id = p_tenant
       AND c.student_id = p_student
       AND c.purpose = 'ai_answer_sheet_reading'
     ORDER BY c.decided_at DESC, c.recorded_at DESC, c.id DESC
     LIMIT 1), false)
$$;

GRANT EXECUTE ON FUNCTION answer_sheet_scan_read_pending(uuid, uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION answer_sheet_consent_withdrawn(uuid, uuid) TO campus_os_app;

/*
 * A tombstone names a scan that exists, as it is, for a reason that holds now.
 * Plain: everything it reads, the caller reads under its own policy.
 */
CREATE FUNCTION answer_sheet_scan_purge_allowed() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  scan answer_sheet_scan%ROWTYPE;
BEGIN
  NEW.purged_at := now();

  SELECT * INTO scan FROM answer_sheet_scan s
   WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.scan_id;
  IF NOT FOUND
     OR (scan.branch_id, scan.paper_id, scan.student_id)
        IS DISTINCT FROM (NEW.branch_id, NEW.paper_id, NEW.student_id)
  THEN
    RAISE EXCEPTION 'A purge record names a scan that is on file, as it is'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The upload time is the scan's own, to the microsecond a client may have rounded.
  NEW.scanned_at := scan.created_at;

  IF NEW.reason = 'consent_withdrawn'
     AND NOT answer_sheet_consent_withdrawn(NEW.tenant_id, NEW.student_id) THEN
    RAISE EXCEPTION 'This pupil''s consent to AI reading of answer sheets has not been withdrawn'
      USING ERRCODE = 'check_violation',
            HINT = 'Purge it for retention once its period has run.';
  END IF;

  IF NEW.reason = 'retention'
     AND answer_sheet_scan_read_pending(NEW.tenant_id, NEW.paper_id, NEW.scan_id) THEN
    RAISE EXCEPTION 'A scan whose read is still waiting for a teacher is not purged'
      USING ERRCODE = 'check_violation',
            HINT = 'Confirm or reject the read first.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER answer_sheet_scan_purge_allowed
  BEFORE INSERT ON answer_sheet_scan_purge
  FOR EACH ROW EXECUTE FUNCTION answer_sheet_scan_purge_allowed();

/*
 * A scan is deleted only with its tombstone already written, and - for
 * retention - never while a read of it waits. Binds every role, the owner
 * included: there is no other way for a scan to go.
 */
CREATE FUNCTION answer_sheet_scan_delete_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  why text;
BEGIN
  SELECT t.reason INTO why FROM answer_sheet_scan_purge t
   WHERE t.tenant_id = OLD.tenant_id AND t.scan_id = OLD.id;
  IF why IS NULL THEN
    RAISE EXCEPTION 'A scanned answer sheet is deleted only by the purge, with its reason on file'
      USING ERRCODE = 'check_violation',
            HINT = 'Write answer_sheet_scan_purge for it in the same transaction.';
  END IF;
  IF why = 'retention' AND answer_sheet_scan_read_pending(OLD.tenant_id, OLD.paper_id, OLD.id) THEN
    RAISE EXCEPTION 'A scan whose read is still waiting for a teacher is not purged'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER answer_sheet_scan_delete_guard
  BEFORE DELETE ON answer_sheet_scan
  FOR EACH ROW EXECUTE FUNCTION answer_sheet_scan_delete_guard();

GRANT DELETE ON answer_sheet_scan TO campus_os_app;

-- The sweep's question, per school: scans by pupil, for the withdrawal check.
CREATE INDEX answer_sheet_scan_by_student
  ON answer_sheet_scan (tenant_id, student_id);
