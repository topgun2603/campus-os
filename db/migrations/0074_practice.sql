-- Practice: sets a pupil may take, and the attempts they make. S3-API-36.
--
-- The student app's Practice tab (S3-MOB-17) shows a streak, the week, the
-- teachers' sets and some suggested ones, and until now every one of those
-- lived on the phone: no endpoint served a question a pupil may read - the
-- bank (0033) holds answer keys and is staff-only - and an attempt was a line
-- in a file on one device, so a streak did not follow a child to another
-- phone. This file is where practice stops being a phone's opinion.
--
-- Four decisions.
--
-- **A set is drawn from the bank, and only from what a person approved.** A
-- practice question is a row of question_bank_item, never a copy of one and
-- never typed into this file's tables. An item enters a set only while it is
-- approved and multiple choice (a trigger, below - the only kind a phone can
-- mark the moment it is answered), for the set's subject, from a bank the
-- set's campus may use. A set's items cannot change after it is written:
-- there is no UPDATE or DELETE grant on practice_set_item, so a child's
-- attempt always refers to the questions they were actually given. Changing
-- one's mind is withdrawing the set and writing another. An item retired
-- later is simply not served any more; the API asks the bank every time.
--
-- **A suggested set is a proposal a teacher accepted.** "AI proposes, a human
-- commits." A model suggesting practice for one child files an ai_proposal of
-- the new kind 'practice' about that student - the AI service's only write
-- surface, as 0055 made it - and nothing a pupil can read comes of it until a
-- teacher accepts it through the API. Accepting writes this file's
-- practice_set with ai_proposal_id pointing back, in the same transaction as
-- the decision and its audit row. A trigger refuses a suggested set whose
-- proposal is anything but an accepted practice proposal about the same
-- child, so the rule holds for every role, the owner included, and not only
-- for the code path that happens to be careful today.
--
-- **An attempt is stored once, whatever the phone sends.** Practice is done
-- offline and synced through the outbox, which retries until it hears back.
-- (student_id, idempotency_key) is unique, so a replay finds the attempt it
-- already made and nothing is counted twice. The score is the server's: the
-- phone sends which option the child chose for each question, and the API
-- marks it against the bank. A phone's own tally is not a number a teacher or
-- a parent should be shown as the child's.
--
-- **The day an attempt was made is the server's.** recorded_at is when we
-- heard it, and client_ts is what the phone claimed. S3-API-32's learning days
-- count attempts by recorded_at, in the school's time zone, for the reason
-- chat orders by received_at: a phone with a wrong clock should not be able to
-- invent a streak. The index below is for that question.
--
-- Who may do what is not in this file. Reading the sets offered to a learner
-- and recording their attempts is learning_progress (R and W), reached by the
-- grant's row scope - own_record for a pupil, own_children for a guardian,
-- own_sections for a class teacher. Writing a set and deciding a suggestion
-- is smart_lms W plus exams_grading R, because it is authoring content out of
-- the bank. See services/api/src/learning/practice.service.ts.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces ai_proposal_kind_known with one that also accepts 'practice'.
--     Every existing proposal is still valid; nothing is rewritten. The
--     Python contract (services/ai/ai_gateway/contract.py) gains the same
--     value, because ADR 0001's two definitions of this table must agree.
--   * Creates practice_set, practice_set_item and practice_attempt, with
--     their triggers, RLS and grants. No existing table changes otherwise.

-- ------------------------------------------------- a sixth kind of proposal

ALTER TABLE ai_proposal DROP CONSTRAINT ai_proposal_kind_known;

/*
 * 'practice': a model suggesting a practice set for one pupil. entity_type is
 * 'student', entity_id the child, and the payload is
 *
 *   { "title": text, "subjectId": uuid, "topic": text?, "reason": text,
 *     "itemIds": [uuid, ...] }
 *
 * - bank items, never questions. The model chooses from what the school
 * approved; it does not write questions here. A model that drafts new
 * questions is S4-AI-07, and those land in the bank as drafts for a person
 * to approve, which is 0033's rule.
 */
ALTER TABLE ai_proposal ADD CONSTRAINT ai_proposal_kind_known
  CHECK (kind IN ('risk', 'paper', 'ocr', 'route', 'nudge', 'practice'));

-- --------------------------------------------------------------- the sets

CREATE TABLE practice_set (
  id            uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- The campus of the section or the child the set is for.
  branch_id     uuid NOT NULL,

  /*
   * Who it is for: a section (a teacher's set, for the room) or one child (a
   * suggestion, which the handoff draws as "practice set per student").
   * Exactly one of the two.
   */
  section_id    uuid,
  student_id    uuid,

  subject_id    uuid NOT NULL,
  title         text NOT NULL,
  topic         text,

  -- 'teacher': a person chose the questions. 'suggested': a model did, and a
  -- person accepted the choice (ai_proposal_id).
  source        text NOT NULL,

  -- Why the child is offered it, in words the child reads - the suggestion's
  -- reason, or the teacher's note.
  reason        text,

  ai_proposal_id uuid,

  status        text NOT NULL DEFAULT 'live',
  withdrawn_at  timestamptz,
  withdrawn_by  uuid,
  withdrawn_by_label text,
  withdrawn_reason text,

  -- The person who wrote it, or who accepted the suggestion it came from.
  created_by    uuid NOT NULL,
  created_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT practice_set_pkey PRIMARY KEY (id),
  CONSTRAINT practice_set_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT practice_set_branch_scoped_key UNIQUE (tenant_id, branch_id, id),

  CONSTRAINT practice_set_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- A section set is on the section's own campus (0036's key).
  CONSTRAINT practice_set_section_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, section_id) REFERENCES section (tenant_id, branch_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT practice_set_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT practice_set_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT practice_set_proposal_same_tenant
    FOREIGN KEY (tenant_id, ai_proposal_id) REFERENCES ai_proposal (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT practice_set_created_by_same_tenant
    FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT practice_set_withdrawn_by_same_tenant
    FOREIGN KEY (tenant_id, withdrawn_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  -- One accepted proposal is one set: accepting twice is not two sets.
  CONSTRAINT practice_set_one_per_proposal UNIQUE (tenant_id, ai_proposal_id),

  CONSTRAINT practice_set_for_one_audience
    CHECK (num_nonnulls(section_id, student_id) = 1),
  CONSTRAINT practice_set_source_known
    CHECK (source IN ('teacher', 'suggested')),
  -- A suggestion names the proposal it came out of, and only a suggestion does.
  CONSTRAINT practice_set_suggestion_names_its_proposal
    CHECK ((source = 'suggested') = (ai_proposal_id IS NOT NULL)),
  -- A model suggests for a child, not for a room.
  CONSTRAINT practice_set_suggestion_is_for_a_child
    CHECK (source <> 'suggested' OR student_id IS NOT NULL),
  CONSTRAINT practice_set_title_present
    CHECK (btrim(title) <> '' AND length(title) <= 200),
  CONSTRAINT practice_set_topic_length CHECK (topic IS NULL OR length(topic) <= 200),
  CONSTRAINT practice_set_reason_length CHECK (reason IS NULL OR length(reason) <= 500),
  CONSTRAINT practice_set_creator_named CHECK (btrim(created_by_label) <> ''),
  CONSTRAINT practice_set_status_known CHECK (status IN ('live', 'withdrawn')),
  CONSTRAINT practice_set_withdrawal_complete
    CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)
       AND (withdrawn_at IS NULL) = (withdrawn_by IS NULL)
       AND (withdrawn_at IS NULL) = (btrim(coalesce(withdrawn_by_label, '')) = '')
       AND (withdrawn_at IS NULL) = (btrim(coalesce(withdrawn_reason, '')) = ''))
);

COMMENT ON TABLE practice_set IS
  'Questions from the bank offered to a section or one pupil to practise. A suggested set is an ai_proposal a teacher accepted.';

-- "What is offered to this section", "to this child": the pupil's tab.
CREATE INDEX practice_set_by_section
  ON practice_set (tenant_id, section_id, created_at DESC) WHERE section_id IS NOT NULL;
CREATE INDEX practice_set_by_student
  ON practice_set (tenant_id, student_id, created_at DESC) WHERE student_id IS NOT NULL;

CREATE TRIGGER practice_set_touch BEFORE UPDATE ON practice_set
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * A set is written once and withdrawn at most once.
 *
 * The grants already keep the API off every column but the withdrawal ones;
 * this keeps everybody else off them too, and refuses bringing a withdrawn
 * set back - a new set is a new row, with its own author and its own date.
 */
CREATE FUNCTION practice_set_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status = 'withdrawn' THEN
    RAISE EXCEPTION 'This practice set is withdrawn and cannot change'
      USING ERRCODE = 'check_violation',
            HINT = 'Write a new set instead.';
  END IF;

  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.section_id, NEW.student_id, NEW.subject_id,
      NEW.title, NEW.topic, NEW.source, NEW.reason, NEW.ai_proposal_id, NEW.created_by,
      NEW.created_by_label, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.section_id, OLD.student_id, OLD.subject_id,
      OLD.title, OLD.topic, OLD.source, OLD.reason, OLD.ai_proposal_id, OLD.created_by,
      OLD.created_by_label, OLD.created_at)
  THEN
    RAISE EXCEPTION 'A practice set cannot be edited, only withdrawn'
      USING ERRCODE = 'check_violation',
            HINT = 'Attempts refer to the set as it was; withdraw it and write another.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER practice_set_guard
  BEFORE UPDATE ON practice_set
  FOR EACH ROW EXECUTE FUNCTION practice_set_guard();

/*
 * A suggested set exists only because a person accepted a proposal.
 *
 * The non-negotiable, where it has teeth. The API accepts the proposal and
 * writes the set in one transaction; this refuses a set pointing at a
 * proposal that is undecided, rejected, superseded, of another kind or about
 * another child. Plain (not SECURITY DEFINER): whoever writes a set can read
 * the proposals of their own school, and one they cannot read is refused.
 */
CREATE FUNCTION practice_set_suggestion_was_accepted() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.ai_proposal_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = NEW.tenant_id
       AND p.id = NEW.ai_proposal_id
       AND p.kind = 'practice'
       AND p.status = 'accepted'
       AND p.confirmed_by IS NOT NULL
       AND p.entity_type = 'student'
       AND p.entity_id = NEW.student_id
  ) THEN
    RAISE EXCEPTION 'Proposal % is not an accepted practice suggestion for this pupil',
                    NEW.ai_proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s suggestion reaches a pupil only after a teacher accepts it.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER practice_set_suggestion_was_accepted
  BEFORE INSERT ON practice_set
  FOR EACH ROW EXECUTE FUNCTION practice_set_suggestion_was_accepted();

-- ---------------------------------------------------------- the questions

CREATE TABLE practice_set_item (
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  set_id        uuid NOT NULL,
  position      int  NOT NULL,
  bank_item_id  uuid NOT NULL,

  CONSTRAINT practice_set_item_pkey PRIMARY KEY (tenant_id, set_id, position),
  CONSTRAINT practice_set_item_once UNIQUE (tenant_id, set_id, bank_item_id),

  CONSTRAINT practice_set_item_set_same_campus
    FOREIGN KEY (tenant_id, branch_id, set_id) REFERENCES practice_set (tenant_id, branch_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT practice_set_item_bank_same_tenant
    FOREIGN KEY (tenant_id, bank_item_id) REFERENCES question_bank_item (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT practice_set_item_position_positive CHECK (position BETWEEN 1 AND 50)
);

CREATE INDEX practice_set_item_by_bank_item ON practice_set_item (tenant_id, bank_item_id);

/*
 * Only approved, multiple-choice questions of the set's subject, from a bank
 * the set's campus may use (the school's, or its own campus's).
 *
 * Checked as the item goes in. After that the bank may retire it, and the API
 * stops serving it; nothing here un-writes the item, because an attempt
 * already made on it still refers to it.
 */
CREATE FUNCTION practice_set_item_from_the_bank() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  item question_bank_item%ROWTYPE;
  owning practice_set%ROWTYPE;
BEGIN
  SELECT * INTO owning FROM practice_set WHERE tenant_id = NEW.tenant_id AND id = NEW.set_id;
  SELECT * INTO item FROM question_bank_item WHERE tenant_id = NEW.tenant_id AND id = NEW.bank_item_id;

  IF item.id IS NULL OR owning.id IS NULL THEN
    -- The foreign keys say so in their own words.
    RETURN NEW;
  END IF;

  IF item.review_state <> 'approved' THEN
    RAISE EXCEPTION 'Bank question % is %, not approved, and cannot be practised', item.id, item.review_state
      USING ERRCODE = 'check_violation',
            HINT = 'Only a question a person approved reaches a pupil.';
  END IF;
  IF item.question_type <> 'mcq' THEN
    RAISE EXCEPTION 'Bank question % is %, not multiple choice, and cannot be practised', item.id, item.question_type
      USING ERRCODE = 'check_violation',
            HINT = 'Practice is marked the moment it is answered, which only a multiple choice question can be.';
  END IF;
  IF item.subject_id <> owning.subject_id THEN
    RAISE EXCEPTION 'Bank question % is for another subject than its practice set', item.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF item.branch_id IS NOT NULL AND item.branch_id <> owning.branch_id THEN
    RAISE EXCEPTION 'Bank question % belongs to another campus''s bank', item.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER practice_set_item_from_the_bank
  BEFORE INSERT ON practice_set_item
  FOR EACH ROW EXECUTE FUNCTION practice_set_item_from_the_bank();

-- ----------------------------------------------------------- the attempts

CREATE TABLE practice_attempt (
  id            uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  -- The set's campus.
  branch_id     uuid NOT NULL,
  student_id    uuid NOT NULL,
  set_id        uuid NOT NULL,

  /*
   * One entry per question marked:
   *   { "itemId": uuid, "choice": int | null, "answer": int, "correct": bool }
   * choice and answer are option indexes, 0-based; a null choice was skipped.
   * The answer is kept as it was when the attempt was marked, so the review a
   * child reads later is the one they were marked against.
   */
  responses     jsonb NOT NULL,
  correct       int NOT NULL,
  answered      int NOT NULL,
  total         int NOT NULL,

  -- What the phone said the time was when the child finished.
  client_ts     timestamptz NOT NULL,
  -- When we heard it. Learning days (S3-API-32) count this, not client_ts.
  recorded_at   timestamptz NOT NULL DEFAULT now(),

  -- Who sent it: the pupil, or the guardian whose phone the child used.
  recorded_by   uuid NOT NULL,
  idempotency_key text NOT NULL,

  CONSTRAINT practice_attempt_pkey PRIMARY KEY (id),
  CONSTRAINT practice_attempt_tenant_scoped_key UNIQUE (tenant_id, id),

  -- A replay finds the attempt it already made.
  CONSTRAINT practice_attempt_once UNIQUE (tenant_id, student_id, idempotency_key),

  CONSTRAINT practice_attempt_set_same_campus
    FOREIGN KEY (tenant_id, branch_id, set_id) REFERENCES practice_set (tenant_id, branch_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT practice_attempt_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT practice_attempt_recorded_by_same_tenant
    FOREIGN KEY (tenant_id, recorded_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT practice_attempt_counts_add_up
    CHECK (total > 0 AND answered BETWEEN 0 AND total AND correct BETWEEN 0 AND answered),
  CONSTRAINT practice_attempt_responses_listed
    CHECK (CASE WHEN jsonb_typeof(responses) = 'array'
                THEN jsonb_array_length(responses) = total
                ELSE false END),
  CONSTRAINT practice_attempt_idempotency_key_shape
    CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{1,200}$')
);

COMMENT ON TABLE practice_attempt IS
  'One go at a practice set, marked by the server, stored once per idempotency key.';
COMMENT ON COLUMN practice_attempt.recorded_at IS
  'Server time. The day a pupil practised is this, in the school''s time zone - never client_ts.';

-- A pupil's attempts, newest first: the summary, the best per set, and the
-- days they practised (S3-API-32).
CREATE INDEX practice_attempt_by_student
  ON practice_attempt (tenant_id, student_id, recorded_at DESC);
CREATE INDEX practice_attempt_by_set
  ON practice_attempt (tenant_id, set_id, student_id);

-- -------------------------------------------------------------------- RLS

ALTER TABLE practice_set      ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_set      FORCE  ROW LEVEL SECURITY;
ALTER TABLE practice_set_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_set_item FORCE  ROW LEVEL SECURITY;
ALTER TABLE practice_attempt  ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_attempt  FORCE  ROW LEVEL SECURITY;

CREATE POLICY practice_set_isolation ON practice_set
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY practice_set_item_isolation ON practice_set_item
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY practice_attempt_isolation ON practice_attempt
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- ------------------------------------------------------------------ grants

/*
 * REVOKE first, for 0055's reason: where bootstrap has run, default
 * privileges have already handed the API everything on these tables.
 *
 * A set: written, and later withdrawn - only the withdrawal columns move.
 * Its questions: written once. An attempt: written once. No DELETE anywhere:
 * a child's practice record is not something the API takes back.
 *
 * Nothing for ai_school_ai. A model suggests by filing a proposal; it never
 * writes a set.
 */
REVOKE ALL ON practice_set, practice_set_item, practice_attempt FROM ai_school_app;
GRANT SELECT, INSERT ON practice_set TO ai_school_app;
GRANT UPDATE (status, withdrawn_at, withdrawn_by, withdrawn_by_label, withdrawn_reason)
  ON practice_set TO ai_school_app;
GRANT SELECT, INSERT ON practice_set_item TO ai_school_app;
GRANT SELECT, INSERT ON practice_attempt TO ai_school_app;
