-- Awards and achievements per pupil (S4-API-98).
--
-- Owner, 2026-11-14 (META-117): the student profile should show "all kind of
-- details", including "marks, exams, awards etc." Nothing stored an award.
--
-- One table, student_award: what was won, of which kind, at what level, on
-- which day, a note, and optionally a scan of the certificate.
--
-- Four decisions this file makes.
--
-- **The campus is the pupil's at the time.** branch_id is copied from the
-- student when the award is written, as every other per-pupil row does, so a
-- campus-scoped grant and the audit trail both have it. A later transfer does
-- not move the award: a school prize was won at that school.
--
-- **The certificate is a KEY, not a file** - the pattern 0026 set for the
-- student photograph. The object lives in the file store (S1-INF-03), the key
-- begins with the tenant, and the type is stored beside it rather than sniffed
-- on the way out. All four certificate columns are present or none is.
--
-- **Editable and deletable.** An award entered wrong is corrected, and one
-- entered against the wrong child is removed. Neither is history the school
-- has to keep: the audit trail records who changed what, with the row as it
-- was. A pupil with an award is, however, not deleted as a mistaken entry -
-- the award is a record about the child (students.service STUDENT_HISTORY),
-- hence ON DELETE RESTRICT.
--
-- **Closed lists in the database.** category and level are CHECKed here as
-- the API's enums are, so a second writer cannot store what the API refuses.

CREATE TABLE student_award (
  id                        uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id                 uuid NOT NULL,
  branch_id                 uuid NOT NULL,
  student_id                uuid NOT NULL,

  title                     text NOT NULL,
  category                  text NOT NULL,
  level                     text NOT NULL,
  awarded_on                date NOT NULL,
  note                      text,

  -- The certificate, if there is one: an object key in the file store, never
  -- the file itself.
  certificate_key           text,
  certificate_content_type  text,
  certificate_name          text,
  certificate_bytes         int,

  created_by                uuid,
  created_by_label          text NOT NULL,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT student_award_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT student_award_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT student_award_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT student_award_created_by_fk
    FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT student_award_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT student_award_title_sane
    CHECK (btrim(title) <> '' AND char_length(title) <= 160),
  CONSTRAINT student_award_category_known
    CHECK (category IN ('academic', 'sports', 'arts', 'conduct', 'other')),
  CONSTRAINT student_award_level_known
    CHECK (level IN ('class', 'school', 'district', 'state', 'national', 'international')),
  CONSTRAINT student_award_date_sane
    CHECK (awarded_on >= DATE '1950-01-01'),
  CONSTRAINT student_award_note_length
    CHECK (note IS NULL OR char_length(note) <= 1000),
  CONSTRAINT student_award_label_present
    CHECK (btrim(created_by_label) <> ''),

  -- What a browser shows safely: a PDF or an image. SVG is absent for the
  -- reason 0026 gives - a document that can carry script.
  CONSTRAINT student_award_certificate_type_known
    CHECK (certificate_content_type IS NULL
           OR certificate_content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT student_award_certificate_complete
    CHECK (num_nulls(certificate_key, certificate_content_type, certificate_name, certificate_bytes) IN (0, 4)),
  CONSTRAINT student_award_certificate_size
    CHECK (certificate_bytes IS NULL OR certificate_bytes BETWEEN 1 AND 5242880),
  CONSTRAINT student_award_certificate_name_length
    CHECK (certificate_name IS NULL OR char_length(certificate_name) <= 200)
);

-- The profile lists one pupil's awards, newest first.
CREATE INDEX student_award_by_student ON student_award (tenant_id, student_id, awarded_on DESC);

CREATE TRIGGER student_award_set_updated_at BEFORE UPDATE ON student_award
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------------------- RLS

ALTER TABLE student_award ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_award FORCE  ROW LEVEL SECURITY;

CREATE POLICY student_award_isolation ON student_award
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON student_award TO campus_os_app;

COMMENT ON TABLE student_award IS
  'An award or achievement of one pupil: what, of which kind, at what level, when, and optionally the certificate as a file-store key. S4-API-98.';
COMMENT ON COLUMN student_award.certificate_key IS
  'Object key in the file store, tenant-prefixed. Never the file itself.';
