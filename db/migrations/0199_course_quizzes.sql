-- Course quizzes (S4-API-32, META-76).
--
-- Owner decision 2026-10-29: a course holds quizzes as well as films, files
-- and written lessons. A quiz is a library item of a new kind, quiz; its
-- questions and their answer key are kept here, in the author's tenant, and
-- never leave the server before an attempt is submitted.
--
-- An attempt is recorded where the learner's progress is: the school's own
-- tenant for a school's learner, the open tenant for a network buyer - in
-- the same table, under each tenant's own rows. For a network attempt the
-- quiz is the seller's, named by id with no foreign key across tenants, as
-- network_lesson_progress names the seller's lesson (0102).

ALTER TABLE content_item DROP CONSTRAINT content_item_kind_known;
ALTER TABLE content_item
  ADD CONSTRAINT content_item_kind_known
  CHECK (kind IN ('video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text', 'quiz'));

-- ------------------------------------------------------------------- quiz

CREATE TABLE quiz_definition (
  tenant_id        uuid NOT NULL,
  content_item_id  uuid NOT NULL,

  /*
   * The questions, their options and the key, as the API validated them:
   * [{ id, kind: single | multiple | true_false | short, prompt, explanation,
   *    options: [{ id, text }], correct: [option ids] | true | false | [answers],
   *    points }]. Replaced whole on every edit; the version says which.
   */
  questions        jsonb NOT NULL,
  pass_mark_bp     int NOT NULL DEFAULT 6000,
  -- Null: as many attempts as the learner likes.
  max_attempts     int,
  shuffle          boolean NOT NULL DEFAULT false,
  version          int NOT NULL DEFAULT 1,

  updated_by_user_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, content_item_id),
  CONSTRAINT quiz_definition_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT quiz_definition_editor_fk
    FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (updated_by_user_id),
  CONSTRAINT quiz_definition_questions_shape
    CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) BETWEEN 1 AND 100),
  CONSTRAINT quiz_definition_pass_mark_sane CHECK (pass_mark_bp BETWEEN 0 AND 10000),
  CONSTRAINT quiz_definition_attempts_sane CHECK (max_attempts IS NULL OR max_attempts BETWEEN 1 AND 50),
  CONSTRAINT quiz_definition_version_positive CHECK (version >= 1)
);

CREATE TRIGGER quiz_definition_touch BEFORE UPDATE ON quiz_definition
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- attempts

CREATE TABLE quiz_attempt (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,

  learner_user_id  uuid NOT NULL,
  -- The quiz: this tenant's own item, or a seller's for a network buyer.
  quiz_content_id  uuid NOT NULL,
  -- A network buyer's purchase and the seller, or null for a school's own learner.
  purchase_id      uuid,
  seller_tenant_id uuid,

  quiz_version     int NOT NULL,
  answers          jsonb NOT NULL,
  -- { question id: right or not }, for the result and the author's per-question rate.
  marks            jsonb NOT NULL,
  score_bp         int NOT NULL,
  passed           boolean NOT NULL,

  idempotency_key  text NOT NULL,
  submitted_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT quiz_attempt_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT quiz_attempt_learner_fk
    FOREIGN KEY (tenant_id, learner_user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT quiz_attempt_once UNIQUE (tenant_id, learner_user_id, idempotency_key),
  CONSTRAINT quiz_attempt_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT quiz_attempt_score_sane CHECK (score_bp BETWEEN 0 AND 10000),
  CONSTRAINT quiz_attempt_network_together CHECK ((purchase_id IS NULL) = (seller_tenant_id IS NULL)),
  CONSTRAINT quiz_attempt_shapes
    CHECK (jsonb_typeof(answers) = 'object' AND jsonb_typeof(marks) = 'object')
);

CREATE INDEX quiz_attempt_by_learner ON quiz_attempt (tenant_id, learner_user_id, quiz_content_id, submitted_at);
CREATE INDEX quiz_attempt_by_quiz ON quiz_attempt (tenant_id, quiz_content_id);
CREATE INDEX quiz_attempt_by_seller ON quiz_attempt (tenant_id, seller_tenant_id, quiz_content_id)
  WHERE seller_tenant_id IS NOT NULL;

-- An attempt is what was handed in, and is never rewritten.
CREATE FUNCTION quiz_attempt_is_history() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'a quiz attempt is not changed or removed' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER quiz_attempt_is_history
  BEFORE UPDATE OR DELETE ON quiz_attempt
  FOR EACH ROW EXECUTE FUNCTION quiz_attempt_is_history();

-- -------------------------------------------------------------------- RLS

ALTER TABLE quiz_definition ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz_definition FORCE  ROW LEVEL SECURITY;
ALTER TABLE quiz_attempt    ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz_attempt    FORCE  ROW LEVEL SECURITY;

CREATE POLICY quiz_definition_isolation ON quiz_definition
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY quiz_attempt_isolation ON quiz_attempt
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON quiz_definition TO ai_school_app;
GRANT SELECT, INSERT ON quiz_attempt TO ai_school_app;

COMMENT ON TABLE quiz_definition IS
  'A course quiz: its questions and answer key, which never leave the server before an attempt. S4-API-32.';
COMMENT ON TABLE quiz_attempt IS
  'A handed-in quiz attempt, kept where the learner''s progress is; marked on the server. S4-API-32.';
