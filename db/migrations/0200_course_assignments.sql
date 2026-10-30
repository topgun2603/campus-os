-- Course assignments (S4-API-33, META-76).
--
-- Owner decision 2026-10-29: a course holds assignments as well as films,
-- files, written lessons and quizzes. An assignment is a library item of a
-- new kind, assignment, with a brief in the author's tenant. A learner hands
-- in words and files; the course's teacher reviews it - passed, or needs
-- work - with feedback and an optional score.
--
-- A submission is kept where the learner's progress is: the school's own
-- tenant, or the open tenant for a network buyer, whom the seller sees only
-- by the buyer reference on their order (C6) - never a name, phone or email.
-- The seller reviews a network submission through the API, which checks the
-- assignment is theirs before it writes in the open tenant.

ALTER TABLE content_item DROP CONSTRAINT content_item_kind_known;
ALTER TABLE content_item
  ADD CONSTRAINT content_item_kind_known
  CHECK (kind IN ('video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text', 'quiz', 'assignment'));

-- ------------------------------------------------------------------ brief

CREATE TABLE assignment_definition (
  tenant_id        uuid NOT NULL,
  content_item_id  uuid NOT NULL,

  -- Sanitised Markdown, as a text lesson's body (S4-API-31).
  brief            text NOT NULL,
  -- What a learner may hand in: words, files, or both.
  accepts_text     boolean NOT NULL DEFAULT true,
  accepts_files    boolean NOT NULL DEFAULT true,
  -- A suggestion shown to the learner, in days from when they start; never enforced.
  suggested_days   int,
  version          int NOT NULL DEFAULT 1,

  updated_by_user_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, content_item_id),
  CONSTRAINT assignment_definition_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT assignment_definition_editor_fk
    FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (updated_by_user_id),
  CONSTRAINT assignment_definition_brief_size CHECK (char_length(brief) BETWEEN 1 AND 20000),
  CONSTRAINT assignment_definition_accepts_something CHECK (accepts_text OR accepts_files),
  CONSTRAINT assignment_definition_days_sane CHECK (suggested_days IS NULL OR suggested_days BETWEEN 1 AND 365),
  CONSTRAINT assignment_definition_version_positive CHECK (version >= 1)
);

CREATE TRIGGER assignment_definition_touch BEFORE UPDATE ON assignment_definition
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------ submissions

CREATE TABLE assignment_submission (
  id                     uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id              uuid NOT NULL,

  learner_user_id        uuid NOT NULL,
  assignment_content_id  uuid NOT NULL,
  -- A network buyer's purchase, the seller, and the reference the seller knows them by.
  purchase_id            uuid,
  seller_tenant_id       uuid,
  buyer_ref              text,

  -- One more for each time this learner hands this assignment in.
  round                  int NOT NULL DEFAULT 1,
  body                   text,
  /*
   * submitted   waiting for the teacher; the learner may still change it
   * needs_work  reviewed: hand in again
   * passed      reviewed: done, and the lesson with it
   */
  state                  text NOT NULL DEFAULT 'submitted',
  feedback               text,
  score_pct              int,
  reviewed_by_label      text,
  reviewed_at            timestamptz,

  idempotency_key        text NOT NULL,
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT assignment_submission_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT assignment_submission_learner_fk
    FOREIGN KEY (tenant_id, learner_user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT assignment_submission_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT assignment_submission_once UNIQUE (tenant_id, learner_user_id, idempotency_key),
  CONSTRAINT assignment_submission_round_once
    UNIQUE NULLS NOT DISTINCT (tenant_id, learner_user_id, assignment_content_id, purchase_id, round),
  CONSTRAINT assignment_submission_state_known CHECK (state IN ('submitted', 'needs_work', 'passed')),
  CONSTRAINT assignment_submission_network_together
    CHECK ((purchase_id IS NULL) = (seller_tenant_id IS NULL) AND (purchase_id IS NULL) = (buyer_ref IS NULL)),
  CONSTRAINT assignment_submission_body_size CHECK (body IS NULL OR char_length(body) <= 20000),
  CONSTRAINT assignment_submission_reviewed_together
    CHECK ((state = 'submitted') = (reviewed_at IS NULL) AND (reviewed_at IS NULL) = (reviewed_by_label IS NULL)),
  CONSTRAINT assignment_submission_score_sane CHECK (score_pct IS NULL OR score_pct BETWEEN 0 AND 100),
  CONSTRAINT assignment_submission_feedback_size CHECK (feedback IS NULL OR char_length(feedback) <= 5000),
  CONSTRAINT assignment_submission_key_present CHECK (btrim(idempotency_key) <> '')
);

CREATE TRIGGER assignment_submission_touch BEFORE UPDATE ON assignment_submission
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX assignment_submission_by_learner
  ON assignment_submission (tenant_id, learner_user_id, assignment_content_id, round);
CREATE INDEX assignment_submission_by_assignment ON assignment_submission (tenant_id, assignment_content_id, state);
CREATE INDEX assignment_submission_by_seller ON assignment_submission (tenant_id, seller_tenant_id, state)
  WHERE seller_tenant_id IS NOT NULL;

/*
 * Reviewed once. A review is a decision; changing one's mind about a
 * learner's work is the learner's next round, not a rewrite of this one.
 */
CREATE FUNCTION assignment_submission_reviewed_once() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.state <> 'submitted' THEN
    RAISE EXCEPTION 'This submission is already % and cannot change', OLD.state USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.learner_user_id IS DISTINCT FROM OLD.learner_user_id
     OR NEW.assignment_content_id IS DISTINCT FROM OLD.assignment_content_id
     OR NEW.purchase_id IS DISTINCT FROM OLD.purchase_id
     OR NEW.buyer_ref IS DISTINCT FROM OLD.buyer_ref
     OR NEW.round IS DISTINCT FROM OLD.round THEN
    RAISE EXCEPTION 'Whose submission this is cannot be rewritten' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assignment_submission_reviewed_once
  BEFORE UPDATE ON assignment_submission
  FOR EACH ROW EXECUTE FUNCTION assignment_submission_reviewed_once();

CREATE TABLE assignment_file (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  submission_id    uuid NOT NULL,

  media_key        text NOT NULL,
  content_type     text NOT NULL,
  file_name        text NOT NULL,
  byte_size        int NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT assignment_file_submission_fk
    FOREIGN KEY (tenant_id, submission_id) REFERENCES assignment_submission (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT assignment_file_key_unique UNIQUE (media_key),
  CONSTRAINT assignment_file_type_known CHECK (content_type IN (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png', 'image/jpeg', 'image/webp')),
  CONSTRAINT assignment_file_size_sane CHECK (byte_size BETWEEN 1 AND 20971520),
  CONSTRAINT assignment_file_name_present CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 200)
);

CREATE INDEX assignment_file_by_submission ON assignment_file (tenant_id, submission_id);

-- -------------------------------------------------------------------- RLS

ALTER TABLE assignment_definition ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_definition FORCE  ROW LEVEL SECURITY;
ALTER TABLE assignment_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_submission FORCE  ROW LEVEL SECURITY;
ALTER TABLE assignment_file       ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_file       FORCE  ROW LEVEL SECURITY;

CREATE POLICY assignment_definition_isolation ON assignment_definition
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY assignment_submission_isolation ON assignment_submission
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY assignment_file_isolation ON assignment_file
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON assignment_definition TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON assignment_submission TO ai_school_app;
GRANT SELECT, INSERT, DELETE ON assignment_file TO ai_school_app;

COMMENT ON TABLE assignment_submission IS
  'A learner''s handed-in work for a course assignment, kept where their progress is; a network buyer appears by buyer_ref only (C6). S4-API-33.';
