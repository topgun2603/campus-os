-- Homework: set it, hand it in, mark it. S3-API-35.
--
-- The handoff's Smart LMS row is "Content, assignments and progress", and its
-- screen map gives the student app "today / practice: strengths, homework, AI
-- practice set". Nothing until now could hold a piece of homework: the
-- library holds what a school teaches, a course holds a playlist, and neither
-- has a due time, a pupil's answer or a teacher's mark. The apps' Homework
-- tabs (S3-MOB-17) were built against sample data for that reason.
--
-- Six tables:
--
--   homework             one piece of work, set for one section
--   homework_file        a photo or PDF uploaded through the API, stored
--                        without its metadata, attached exactly once
--   homework_attachment  a teacher's file on a piece of homework
--   homework_submission  one pupil's standing on one piece: handed in,
--                        sent back, or marked - and the mark
--   homework_hand_in     every hand-in, in order: the text, the time the
--                        phone says, the time we heard, late or not
--   homework_marking     every mark and every send-back, in order
--
-- Four decisions this file makes.
--
-- **One row per section, not one row with a list of sections.** A teacher
-- sets the same worksheet for 8-A and 8-B in one tap, and the request carries
-- both. But the unit a pupil sees, a roster is counted against and a marking
-- stack is built from is one section's, and a list column would put every
-- count behind an unnest. The rows a request made share its idempotency key,
-- which is how a replay finds all of them. A teacher's PDF is shared between
-- them through homework_attachment, so it is stored once.
--
-- **Late is the database's word, not the phone's.** The outbox (S3-MOB-04)
-- sends a hand-in when the phone has a signal, which is not when the pupil
-- pressed the button: a child who handed in at 19:55 on a bus with no signal
-- is not late for an 20:00 deadline because the bus reached a tower at 20:40.
-- So the phone's clock is believed, within two bounds that it cannot lie past:
-- not before the homework existed, and not after we heard it. The trigger
-- below clamps the claim into that window and decides `late` from the result,
-- and both times are kept so a teacher can see a phone whose clock said 19:55
-- and whose packet came at nine the next morning. Missing is not stored at
-- all: it is "due has passed and nothing was handed in", which is true or
-- false at the moment it is asked, and a stored flag would need a job to
-- flip it.
--
-- **History is rows, not overwrites.** A pupil whose work was sent back hands
-- in again; a teacher corrects a mark. homework_submission holds where things
-- stand now; homework_hand_in and homework_marking keep every step, are
-- insert-only, and carry the idempotency key of the request that made them -
-- so a replay of an old hand-in after a newer one is recognised for what it
-- is, rather than undoing the newer one.
--
-- **The file's branch arrives with its purpose.** Every table here carries
-- tenant_id and branch_id, as every table must. homework_file's branch_id is
-- NULL between the upload and the hand-in or homework it is attached to,
-- because an upload is a photo a phone sent before saying what it was for -
-- and guessing a campus for it would be inventing one. The CHECK ties the two
-- together: unattached has no branch and is the uploader's alone; attached
-- has its homework's campus. content_item.branch_id (0034) is the precedent
-- for a nullable branch.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates the six tables, their triggers and policies. Nothing existing is
--     rewritten.
--   * Adds subject_branch_scoped_key, UNIQUE (tenant_id, branch_id, id) on
--     subject, so homework's subject is held to its campus by a foreign key.
--     Implied by the primary key; no existing row can violate it.
--   * Appends "homework_submissions" to modules_enabled where it lists
--     smart_lms, as 0051 did for learning_progress and 0057 for
--     course_purchases. No such school exists in a seeded database, where
--     modules_enabled is NULL.

-- ------------------------------------------------------------------ homework

ALTER TABLE subject ADD CONSTRAINT subject_branch_scoped_key UNIQUE (tenant_id, branch_id, id);

CREATE TABLE homework (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  -- The section's campus, held to it by the foreign key below.
  branch_id       uuid NOT NULL,
  section_id      uuid NOT NULL,
  -- Optional: a class teacher's "reading log" belongs to no one subject.
  subject_id      uuid,

  -- The two words the apps use. An assignment is longer and usually carries
  -- marks; nothing here treats them differently.
  kind            text NOT NULL DEFAULT 'homework',
  title           text NOT NULL,
  instructions    text NOT NULL DEFAULT '',

  -- Marks out of. NULL is work that is checked and not scored.
  max_marks       int,

  -- How a pupil may hand it in: typed, a photo of the notebook, a PDF.
  accepts         text[] NOT NULL,

  due_at          timestamptz NOT NULL,

  set_by_user_id  uuid NOT NULL,
  -- When the teacher pressed "Set", by their phone; created_at is when we
  -- heard it.
  client_ts       timestamptz NOT NULL,
  idempotency_key text NOT NULL,

  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT homework_section_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, section_id)
    REFERENCES section (tenant_id, branch_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_subject_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, subject_id)
    REFERENCES subject (tenant_id, branch_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_setter_same_tenant
    FOREIGN KEY (tenant_id, set_by_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT homework_kind_known CHECK (kind IN ('homework', 'assignment')),
  CONSTRAINT homework_title_present CHECK (btrim(title) <> '' AND length(title) <= 200),
  CONSTRAINT homework_instructions_length CHECK (length(instructions) <= 4000),
  CONSTRAINT homework_max_marks_range CHECK (max_marks IS NULL OR max_marks BETWEEN 1 AND 1000),
  CONSTRAINT homework_accepts_known
    CHECK (cardinality(accepts) > 0 AND accepts <@ ARRAY['text', 'photo', 'file']::text[]),
  CONSTRAINT homework_due_after_set CHECK (due_at > client_ts),
  CONSTRAINT homework_idempotency_key_present CHECK (btrim(idempotency_key) <> ''),

  -- One request is one row per section, and a replay of it finds them all.
  CONSTRAINT homework_once_per_request
    UNIQUE (tenant_id, set_by_user_id, idempotency_key, section_id),
  CONSTRAINT homework_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT homework_branch_scoped_key UNIQUE (tenant_id, branch_id, id)
);

-- A pupil's list: their section's work, soonest due first.
CREATE INDEX homework_section_due_idx ON homework (tenant_id, section_id, due_at);
-- A teacher's list: what they set.
CREATE INDEX homework_setter_idx ON homework (tenant_id, set_by_user_id, due_at);

COMMENT ON TABLE homework IS
  'A piece of homework or an assignment, set for one section. S3-API-35.';

-- ---------------------------------------------------------------- the files

/*
 * A photo or a PDF, uploaded through the API before it is attached.
 *
 * Photos are re-encoded by the API before they are stored, so EXIF - and the
 * GPS position of the child's home a phone writes into every picture - never
 * reaches the store; see services/api/src/storage/clean-upload.ts. A PDF is
 * stored as sent, and only a PDF: no Office files, which carry macros.
 *
 * Never served by URL. The object key is opaque, tenant-prefixed, and read
 * back only through GET /v1/homework/files/{id}, which asks on every request
 * whether the caller may see it.
 */
CREATE TABLE homework_file (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  -- NULL until attached; then the campus of what it is attached to.
  branch_id        uuid,
  uploader_user_id uuid NOT NULL,

  kind             text NOT NULL,
  content_type     text NOT NULL,
  byte_size        bigint NOT NULL,
  -- What it is shown and downloaded as: cleaned of paths and control
  -- characters, with the extension its real type has. Never part of the key.
  file_name        text NOT NULL,
  object_key       text NOT NULL,
  width            int,
  height           int,

  -- What it became: a teacher's attachment, or part of a pupil's hand-in.
  purpose          text,
  hand_in_id       uuid,
  attached_at      timestamptz,

  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT homework_file_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_file_uploader_same_tenant
    FOREIGN KEY (tenant_id, uploader_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT homework_file_kind_known CHECK (kind IN ('photo', 'pdf')),
  CONSTRAINT homework_file_type_matches_kind CHECK (
    (kind = 'photo' AND content_type IN ('image/jpeg', 'image/png', 'image/webp'))
    OR (kind = 'pdf' AND content_type = 'application/pdf')
  ),
  -- The same limits the API applies, so a second writer cannot store more.
  CONSTRAINT homework_file_size_allowed CHECK (
    byte_size > 0
    AND byte_size <= CASE kind WHEN 'photo' THEN 10485760 ELSE 20971520 END
  ),
  CONSTRAINT homework_file_name_present CHECK (btrim(file_name) <> '' AND length(file_name) <= 130),
  CONSTRAINT homework_file_dimensions CHECK (
    (kind = 'photo') = (width IS NOT NULL AND height IS NOT NULL)
  ),
  CONSTRAINT homework_file_purpose_known
    CHECK (purpose IS NULL OR purpose IN ('attachment', 'hand_in')),
  -- Attached is all of these at once or none of them.
  CONSTRAINT homework_file_attached_whole CHECK (
    (purpose IS NULL AND branch_id IS NULL AND attached_at IS NULL AND hand_in_id IS NULL)
    OR (purpose = 'attachment' AND branch_id IS NOT NULL AND attached_at IS NOT NULL
        AND hand_in_id IS NULL)
    OR (purpose = 'hand_in' AND branch_id IS NOT NULL AND attached_at IS NOT NULL
        AND hand_in_id IS NOT NULL)
  ),
  CONSTRAINT homework_file_key_unique UNIQUE (object_key),
  CONSTRAINT homework_file_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX homework_file_hand_in_idx ON homework_file (tenant_id, hand_in_id)
  WHERE hand_in_id IS NOT NULL;

COMMENT ON TABLE homework_file IS
  'A photo (re-encoded, metadata removed) or PDF uploaded for homework; attached once. S3-API-35.';

CREATE TABLE homework_attachment (
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  homework_id uuid NOT NULL,
  file_id     uuid NOT NULL,
  position    int NOT NULL,

  PRIMARY KEY (homework_id, file_id),
  CONSTRAINT homework_attachment_homework_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, homework_id)
    REFERENCES homework (tenant_id, branch_id, id) ON DELETE CASCADE,
  CONSTRAINT homework_attachment_file_same_tenant
    FOREIGN KEY (tenant_id, file_id) REFERENCES homework_file (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_attachment_position CHECK (position >= 0)
);

CREATE INDEX homework_attachment_file_idx ON homework_attachment (tenant_id, file_id);

-- -------------------------------------------------------------- submissions

/*
 * One pupil and one piece of homework: where it stands now.
 *
 *   submitted   handed in, waiting for the teacher
 *   returned    sent back with a note, waiting for the pupil
 *   marked      marked, with a score (when the homework is scored) and feedback
 *
 * "Not started" and "missing" are the absence of this row, before and after
 * the due time.
 */
CREATE TABLE homework_submission (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  -- The homework's campus.
  branch_id         uuid NOT NULL,
  homework_id       uuid NOT NULL,
  student_id        uuid NOT NULL,

  state             text NOT NULL DEFAULT 'submitted',
  -- How many hand-ins; the current one is homework_hand_in.attempt = this.
  attempts          int NOT NULL DEFAULT 1,

  marks             numeric(6, 2),
  -- The teacher's feedback when marked, their note when sent back.
  feedback          text,
  marked_by_user_id uuid,
  marked_at         timestamptz,

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT homework_submission_homework_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, homework_id)
    REFERENCES homework (tenant_id, branch_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_submission_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_submission_marker_same_tenant
    FOREIGN KEY (tenant_id, marked_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT homework_submission_state_known
    CHECK (state IN ('submitted', 'returned', 'marked')),
  CONSTRAINT homework_submission_attempts_positive CHECK (attempts >= 1),
  CONSTRAINT homework_submission_marks_not_negative CHECK (marks IS NULL OR marks >= 0),
  CONSTRAINT homework_submission_feedback_length
    CHECK (feedback IS NULL OR length(feedback) <= 2000),
  -- Each state carries exactly what it means.
  CONSTRAINT homework_submission_state_shape CHECK (
    (state = 'submitted' AND marks IS NULL AND feedback IS NULL
       AND marked_by_user_id IS NULL AND marked_at IS NULL)
    OR (state = 'returned' AND marks IS NULL AND btrim(coalesce(feedback, '')) <> ''
       AND marked_by_user_id IS NOT NULL AND marked_at IS NOT NULL)
    OR (state = 'marked' AND marked_by_user_id IS NOT NULL AND marked_at IS NOT NULL)
  ),

  CONSTRAINT homework_submission_once_per_pupil UNIQUE (homework_id, student_id),
  CONSTRAINT homework_submission_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT homework_submission_branch_scoped_key UNIQUE (tenant_id, branch_id, id)
);

CREATE INDEX homework_submission_student_idx ON homework_submission (tenant_id, student_id);

CREATE TRIGGER homework_submission_set_updated_at BEFORE UPDATE ON homework_submission
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * Every hand-in. Insert-only.
 *
 * submitted_at and late are the trigger's, not the writer's: see the header.
 */
CREATE TABLE homework_hand_in (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  submission_id        uuid NOT NULL,
  attempt              int NOT NULL,

  text                 text NOT NULL DEFAULT '',

  -- The pupil, or a guardian handing in for them.
  submitted_by_user_id uuid NOT NULL,
  client_ts            timestamptz NOT NULL,
  submitted_at         timestamptz NOT NULL,
  received_at          timestamptz NOT NULL DEFAULT now(),
  late                 boolean NOT NULL,
  idempotency_key      text NOT NULL,

  CONSTRAINT homework_hand_in_submission_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, submission_id)
    REFERENCES homework_submission (tenant_id, branch_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_hand_in_by_same_tenant
    FOREIGN KEY (tenant_id, submitted_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT homework_hand_in_text_length CHECK (length(text) <= 10000),
  CONSTRAINT homework_hand_in_attempt_positive CHECK (attempt >= 1),
  CONSTRAINT homework_hand_in_idempotency_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT homework_hand_in_attempt_unique UNIQUE (submission_id, attempt),
  -- A key is one hand-in by one person; a replay finds it here.
  CONSTRAINT homework_hand_in_once_per_key
    UNIQUE (tenant_id, submitted_by_user_id, idempotency_key),
  CONSTRAINT homework_hand_in_tenant_scoped_key UNIQUE (tenant_id, id)
);

ALTER TABLE homework_file
  ADD CONSTRAINT homework_file_hand_in_same_tenant
    FOREIGN KEY (tenant_id, hand_in_id) REFERENCES homework_hand_in (tenant_id, id)
    ON DELETE RESTRICT;

/*
 * Every mark and every send-back. Insert-only. `attempt` is the hand-in it
 * judged, so a corrected mark and a mark on a second attempt read differently.
 */
CREATE TABLE homework_marking (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  submission_id     uuid NOT NULL,
  attempt           int NOT NULL,

  action            text NOT NULL,
  marks             numeric(6, 2),
  feedback          text,

  marked_by_user_id uuid NOT NULL,
  client_ts         timestamptz NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  idempotency_key   text NOT NULL,

  CONSTRAINT homework_marking_submission_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, submission_id)
    REFERENCES homework_submission (tenant_id, branch_id, id) ON DELETE RESTRICT,
  CONSTRAINT homework_marking_by_same_tenant
    FOREIGN KEY (tenant_id, marked_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT homework_marking_action_known CHECK (action IN ('marked', 'returned')),
  CONSTRAINT homework_marking_returned_has_note CHECK (
    action = 'marked' OR (marks IS NULL AND btrim(coalesce(feedback, '')) <> '')
  ),
  CONSTRAINT homework_marking_marks_not_negative CHECK (marks IS NULL OR marks >= 0),
  CONSTRAINT homework_marking_feedback_length CHECK (feedback IS NULL OR length(feedback) <= 2000),
  CONSTRAINT homework_marking_idempotency_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT homework_marking_once_per_key
    UNIQUE (tenant_id, marked_by_user_id, idempotency_key)
);

CREATE INDEX homework_marking_submission_idx ON homework_marking (tenant_id, submission_id);

-- ----------------------------------------------------------------- the rules

/*
 * When a hand-in counts as handed in, and whether it was late.
 *
 * The phone's clock, clamped: not before the homework existed (a clock set
 * back a week does not hand in last week), and not after we heard it (a clock
 * set forward does not make an early hand-in late, or anything at all
 * "handed in" in the future). Then late is that time against the due time.
 * Assigned here whatever the writer sent, so no caller can choose either.
 */
CREATE FUNCTION homework_hand_in_times() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  h_created timestamptz;
  h_due     timestamptz;
BEGIN
  SELECT h.created_at, h.due_at INTO h_created, h_due
    FROM homework_submission s JOIN homework h ON h.id = s.homework_id
   WHERE s.id = NEW.submission_id;

  NEW.received_at := now();
  NEW.submitted_at := least(greatest(NEW.client_ts, h_created), NEW.received_at);
  NEW.late := NEW.submitted_at > h_due;
  RETURN NEW;
END;
$$;

CREATE TRIGGER homework_hand_in_times
  BEFORE INSERT ON homework_hand_in
  FOR EACH ROW EXECUTE FUNCTION homework_hand_in_times();

/*
 * A mark is out of the homework's marks, and only scored work has one.
 *
 * On both the standing row and the history, so neither can hold a 12 out of 10.
 */
CREATE FUNCTION homework_marks_within() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  out_of int;
BEGIN
  IF NEW.marks IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'homework_submission' THEN
    SELECT h.max_marks INTO out_of FROM homework h WHERE h.id = NEW.homework_id;
  ELSE
    SELECT h.max_marks INTO out_of
      FROM homework_submission s JOIN homework h ON h.id = s.homework_id
     WHERE s.id = NEW.submission_id;
  END IF;

  IF out_of IS NULL THEN
    RAISE EXCEPTION 'homework is checked, not scored, so a hand-in has no marks'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_marks_unscored';
  END IF;
  IF NEW.marks > out_of THEN
    RAISE EXCEPTION 'marks % are more than the homework is out of (%)', NEW.marks, out_of
      USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_marks_out_of';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER homework_submission_marks_within
  BEFORE INSERT OR UPDATE ON homework_submission
  FOR EACH ROW EXECUTE FUNCTION homework_marks_within();

CREATE TRIGGER homework_marking_marks_within
  BEFORE INSERT ON homework_marking
  FOR EACH ROW EXECUTE FUNCTION homework_marks_within();

/*
 * A file is attached once, by the person who uploaded it, to something on
 * the campus it then takes.
 *
 * Before it is attached, an upload is the uploader's alone. Attaching it is
 * the only change ever made to the row, and after that nothing changes: a
 * photo handed in as Asha's work cannot be moved into Rohan's, and a
 * teacher's worksheet cannot become somebody's answer.
 */
CREATE FUNCTION homework_file_attached_once() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  by_whom  uuid;
  campus   uuid;
BEGIN
  IF OLD.purpose IS NOT NULL THEN
    RAISE EXCEPTION 'homework file % is already attached', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_file_attached_once';
  END IF;

  IF NEW.uploader_user_id IS DISTINCT FROM OLD.uploader_user_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.content_type IS DISTINCT FROM OLD.content_type
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.file_name IS DISTINCT FROM OLD.file_name
     OR NEW.object_key IS DISTINCT FROM OLD.object_key
     OR NEW.width IS DISTINCT FROM OLD.width
     OR NEW.height IS DISTINCT FROM OLD.height
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a homework file is attached, never edited'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_file_attached_once';
  END IF;

  IF NEW.purpose = 'hand_in' THEN
    SELECT i.submitted_by_user_id, i.branch_id INTO by_whom, campus
      FROM homework_hand_in i WHERE i.id = NEW.hand_in_id;
    IF by_whom IS DISTINCT FROM NEW.uploader_user_id OR campus IS DISTINCT FROM NEW.branch_id THEN
      RAISE EXCEPTION 'a hand-in carries only files its own author uploaded'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_file_uploader_hands_in';
    END IF;
  END IF;

  NEW.attached_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER homework_file_attached_once
  BEFORE UPDATE ON homework_file
  FOR EACH ROW EXECUTE FUNCTION homework_file_attached_once();

/* A teacher attaches their own upload, marked as an attachment, on that campus. */
CREATE FUNCTION homework_attachment_is_setters() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  f homework_file%ROWTYPE;
  setter uuid;
BEGIN
  SELECT * INTO f FROM homework_file WHERE id = NEW.file_id;
  SELECT set_by_user_id INTO setter FROM homework WHERE id = NEW.homework_id;
  IF f.purpose IS DISTINCT FROM 'attachment'
     OR f.uploader_user_id IS DISTINCT FROM setter
     OR f.branch_id IS DISTINCT FROM NEW.branch_id THEN
    RAISE EXCEPTION 'homework carries only files the teacher who set it uploaded for it'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'homework_attachment_is_setters';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER homework_attachment_is_setters
  BEFORE INSERT ON homework_attachment
  FOR EACH ROW EXECUTE FUNCTION homework_attachment_is_setters();

-- -------------------------------------------------------------------- RLS

ALTER TABLE homework            ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework            FORCE  ROW LEVEL SECURITY;
ALTER TABLE homework_file       ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_file       FORCE  ROW LEVEL SECURITY;
ALTER TABLE homework_attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_attachment FORCE  ROW LEVEL SECURITY;
ALTER TABLE homework_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_submission FORCE  ROW LEVEL SECURITY;
ALTER TABLE homework_hand_in    ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_hand_in    FORCE  ROW LEVEL SECURITY;
ALTER TABLE homework_marking    ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_marking    FORCE  ROW LEVEL SECURITY;

CREATE POLICY homework_isolation ON homework
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY homework_file_isolation ON homework_file
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY homework_attachment_isolation ON homework_attachment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY homework_submission_isolation ON homework_submission
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY homework_hand_in_isolation ON homework_hand_in
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY homework_marking_isolation ON homework_marking
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- ----------------------------------------------------------------- grants

/*
 * No DELETE anywhere, and no UPDATE on the history.
 *
 * Homework is not edited or withdrawn by this item - that is its own item,
 * with what it means for work already handed in - so it is SELECT and INSERT.
 * A file is updated exactly once, to attach it. The standing row moves
 * between states; the hand-ins and markings under it never change, because a
 * mark somebody disputes has to be answerable with what it was then.
 */
GRANT SELECT, INSERT ON homework TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON homework_file TO ai_school_app;
GRANT SELECT, INSERT ON homework_attachment TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON homework_submission TO ai_school_app;
GRANT SELECT, INSERT ON homework_hand_in TO ai_school_app;
GRANT SELECT, INSERT ON homework_marking TO ai_school_app;

-- ------------------------------------------------- homework_submissions

/*
 * Handing in is a cell of its own (authz/default-matrix.json,
 * $homework_submissions_note): W on it hands in work for a learner in reach.
 * Like learning_progress and course_purchases, it follows smart_lms wherever a
 * school's plan lists it, so the day this lands a school that bought the LMS
 * can use it. A list without smart_lms has no homework and is left alone.
 */
UPDATE tenant
   SET modules_enabled = modules_enabled || '["homework_submissions"]'::jsonb
 WHERE modules_enabled ? 'smart_lms'
   AND NOT modules_enabled ? 'homework_submissions';
