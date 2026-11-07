-- Scanned answer sheets, for Claude to read and a teacher to check. S4-AI-05.
--
-- ADR-0017: Claude reads a marked answer sheet into a proposal of kind 'ocr'
-- (one per sheet), and the teacher confirms it through the confirm route. The
-- handoff's open question - who owns a wrong score a teacher confirmed - was
-- answered there: the confirming teacher is the record of decision, and "we
-- store the model's confidence and the image". This is the image.
--
-- One row per uploaded scan: one pupil's sheet for one paper. The bytes are in
-- the file store (storage.service.ts), never in Postgres - 0026's reason - under
-- a key that begins with the school, which the read path checks before it
-- opens anything. A teacher may scan a sheet again; the newest scan is the one
-- read, and the earlier ones stay, because a read that was confirmed points at
-- the scan it was read from (the proposal's payload.scanId).
--
-- **Sensitive.** A scan is a child's handwriting and their marks: the school's
-- data, processed by the platform on its instruction (ADR-0018). Row level
-- security keeps it inside the school; the API serves it only to whoever
-- reaches the pupil on that paper; the AI service's role has no privilege on
-- this table at all - the API sends it the bytes of one scan per request, after
-- checking the pupil's guardian consented to AI reading (S4-API-06).
--
-- **Retention.** A scan is kept while the mark read from it can be questioned:
-- through the academic year whose exam it belongs to and the school's appeal
-- window after results are published, and no longer than it is needed for
-- that. It goes with the school's data when the school leaves (ADR-0018's
-- processor duties). Nothing deletes scans yet: the purge, and the period a
-- school chooses within it, is S4-API-20. Until it is built a scan outlives
-- its need, which is a gap on the record rather than a rule.
--
-- No SECURITY DEFINER here: every read and write is the API's own, under the
-- tenant policy.

CREATE TABLE answer_sheet_scan (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  -- The campus of the paper's class, for the audit trail and a campus filter.
  branch_id            uuid NOT NULL,
  paper_id             uuid NOT NULL,
  student_id           uuid NOT NULL,
  uploaded_by_user_id  uuid NOT NULL,

  kind                 text NOT NULL,
  content_type         text NOT NULL,
  byte_size            bigint NOT NULL,
  object_key           text NOT NULL,
  width                int,
  height               int,

  created_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT answer_sheet_scan_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT answer_sheet_scan_object_key_unique UNIQUE (object_key),
  CONSTRAINT answer_sheet_scan_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_paper_same_tenant
    FOREIGN KEY (tenant_id, paper_id) REFERENCES exam_paper (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT answer_sheet_scan_uploader_same_tenant
    FOREIGN KEY (tenant_id, uploaded_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT answer_sheet_scan_kind_known CHECK (kind IN ('photo', 'pdf')),
  CONSTRAINT answer_sheet_scan_type_matches_kind CHECK (
    (kind = 'photo' AND content_type IN ('image/jpeg', 'image/png', 'image/webp'))
    OR (kind = 'pdf' AND content_type = 'application/pdf')
  ),
  -- The limits the API applies (clean-upload.ts), so a second writer cannot store more.
  CONSTRAINT answer_sheet_scan_size_allowed CHECK (
    byte_size > 0
    AND byte_size <= CASE kind WHEN 'photo' THEN 10485760 ELSE 20971520 END
  ),
  -- The key names the school, so a key that leaked cannot be edited into another's.
  CONSTRAINT answer_sheet_scan_key_is_the_schools CHECK (
    object_key LIKE tenant_id::text || '/answer_sheet/%'
  ),
  CONSTRAINT answer_sheet_scan_dimensions CHECK (
    (kind = 'photo' AND width > 0 AND height > 0)
    OR (kind = 'pdf' AND width IS NULL AND height IS NULL)
  )
);

COMMENT ON TABLE answer_sheet_scan IS
  'A scanned, hand-marked answer sheet: one pupil, one paper (S4-AI-05). Children''s data. '
  'Kept while its mark can be questioned - the exam''s academic year and the appeal window '
  'after results - then purged (S4-API-20); removed with the school''s data when it leaves.';

-- The review queue and the newest scan per pupil.
CREATE INDEX answer_sheet_scan_by_paper
  ON answer_sheet_scan (tenant_id, paper_id, student_id, created_at DESC);

ALTER TABLE answer_sheet_scan ENABLE ROW LEVEL SECURITY;
ALTER TABLE answer_sheet_scan FORCE  ROW LEVEL SECURITY;

CREATE POLICY answer_sheet_scan_isolation ON answer_sheet_scan
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Uploaded and read. Never edited: a better scan is a new row. No DELETE
-- until the purge item decides who deletes and when.
GRANT SELECT, INSERT ON answer_sheet_scan TO campus_os_app;

-- The review queue reads the open reads of one paper; the payload names the pupil.
CREATE INDEX ai_proposal_open_ocr_by_paper
  ON ai_proposal (tenant_id, entity_id, created_at)
  WHERE kind = 'ocr' AND status = 'proposed';
