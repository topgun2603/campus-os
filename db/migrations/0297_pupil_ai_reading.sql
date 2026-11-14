-- An AI reading of each pupil (S4-AI-11).
--
-- Owner, 2026-11-14 (META-117, META-118): "we should utilise AI to analyse the
-- students efficiency and performance"; refreshed "every day at night", but
-- only for a pupil with something new; a teacher approves a reading before a
-- parent sees it (S4-WEB-96, S4-MOB-30).
--
-- Claude reads one pupil's figures - attendance beside the class, published
-- results beside the class, homework, practice, learning days and awards - and
-- writes strengths, concerns (each citing the figures it rests on) and next
-- steps. That reading is a model's output, so it is an ai_proposal and
-- nothing else (non-negotiable 2): it never becomes a mark or a record.
--
-- Five decisions this file makes.
--
-- **A ninth kind of proposal, 'reading', about the student.** entity_type
-- 'student', entity_id the pupil; payload: studentId, asOf, mode
-- ('nightly' | 'on_demand'), summary, strengths[], concerns[] and nextSteps[]
-- (each strength and concern with the figures it cites, resolved to their
-- label and value), and facts - the figures the model was given. Its status
-- is the human decision, read by the API as the item's words:
--
--     proposed    draft        what the AI wrote; staff only
--     accepted    approved     a teacher approved it (S4-WEB-96)
--     rejected    dropped      a teacher dropped it, saying why
--     superseded  (hidden)     a newer reading replaced it before anybody decided
--
-- "Edited then approved" is S4-WEB-96's: the proposal is immutable (0055), so
-- the teacher's own words will be a row of theirs beside it, and the AI draft
-- stays as it was, on the trail. Nothing here applies a reading to anything,
-- and no applier is registered for the kind until S4-WEB-96.
--
-- **A new consent purpose, ai_performance_analysis (ADR-0018).** A pupil's
-- marks, attendance and homework go to an outside model, a sub-processor, for
-- a purpose beyond the school's administration. The trigger 0133 put on
-- ai_proposal now asks the same question of a 'reading' as of an 'ocr' read:
-- the latest ai_performance_analysis record for that pupil must be a grant,
-- or the AI service cannot file it. A reading must also name the pupil it is
-- about in its payload, the same pupil as its entity - so the consent asked
-- about is the consent of the child the reading describes.
--
-- **A per-school nightly cap.** ai_addon_setting.reading_nightly_cap: at most
-- this many pupils go to the model in one night. NULL is the platform default
-- (200, in the API). The month's US-dollar cap (0135) still applies on top.
--
-- **The night's batch is the API's row, not the AI service's.** The Message
-- Batches API answers within a day, so between sending the night's pupils and
-- filing their readings something must remember the batch. The AI service
-- writes ai_proposal and nothing else, so pupil_reading_batch belongs to the
-- API (S4-AI-10's note said the same). It holds, per pupil sent, the figures
-- sent - children's data, under the same tenant policy - until the readings
-- are filed, and then only who was sent and what became of it.
--
-- **School-wide, like the add-on.** pupil_reading_batch has no branch_id: one
-- school's night is one batch whatever its campuses, and each pupil's campus
-- is on their item and on the proposal filed for them.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Widens ai_proposal_kind_known with 'reading' and
--     pupil_consent_purpose_known with 'ai_performance_analysis'. Existing
--     rows all satisfy the wider checks.
--   * Replaces ai_proposal_needs_consent() with one that also guards
--     'reading'. 'ocr' is guarded exactly as before.
--   * Adds a nullable column to ai_addon_setting. No row changes.
--   * Creates pupil_reading_batch. No existing row moves.

-- ------------------------------------------------------- a ninth kind

ALTER TABLE ai_proposal DROP CONSTRAINT ai_proposal_kind_known;
ALTER TABLE ai_proposal ADD CONSTRAINT ai_proposal_kind_known
  CHECK (kind IN ('risk', 'paper', 'ocr', 'route', 'nudge', 'practice', 'notes', 'quiz', 'reading'));

-- A reading is about one student, named twice: as the entity and in the payload.
ALTER TABLE ai_proposal ADD CONSTRAINT ai_proposal_reading_names_its_pupil
  CHECK (kind <> 'reading'
         OR (entity_type = 'student' AND payload ->> 'studentId' = entity_id::text));

-- "The latest reading of this pupil", for the profile and the nightly choice.
CREATE INDEX ai_proposal_reading_latest
  ON ai_proposal (tenant_id, entity_id, created_at DESC)
  WHERE kind = 'reading';

-- ---------------------------------------------------- a new purpose

ALTER TABLE pupil_consent DROP CONSTRAINT pupil_consent_purpose_known;
ALTER TABLE pupil_consent ADD CONSTRAINT pupil_consent_purpose_known CHECK (purpose IN (
  'school_administration', 'ai_answer_sheet_reading', 'classroom_recording', 'photo_publication',
  'ai_performance_analysis'
));

/*
 * 0133's guard, for two kinds now. Each kind needs its own purpose:
 *
 *   ocr      ai_answer_sheet_reading    a scanned sheet read by a model
 *   reading  ai_performance_analysis    a pupil's record read by a model
 *
 * SECURITY DEFINER for 0133's reason: the AI role reads no pupil_consent row
 * of its own, and the owner's policy keeps the read inside the proposal's
 * school. An 'ocr' read naming no child is left to the rules that already
 * refuse it, exactly as before; a 'reading' always names its child (the CHECK
 * above), so it is always asked.
 */
CREATE OR REPLACE FUNCTION ai_proposal_needs_consent() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  pupil text;
  latest text;
  wanted text;
  words text;
BEGIN
  IF NEW.kind = 'ocr' THEN
    wanted := 'ai_answer_sheet_reading';
    words := 'AI reading of answer sheets';
  ELSIF NEW.kind = 'reading' THEN
    wanted := 'ai_performance_analysis';
    words := 'an AI reading of their progress';
  ELSE
    RETURN NEW;
  END IF;

  pupil := NEW.payload ->> 'studentId';
  IF pupil IS NULL OR pupil !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    IF NEW.kind = 'reading' THEN
      RAISE EXCEPTION 'A reading must name the pupil it is about'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT c.decision INTO latest
    FROM pupil_consent c
   WHERE c.tenant_id = NEW.tenant_id
     AND c.student_id = pupil::uuid
     AND c.purpose = wanted
   ORDER BY c.decided_at DESC, c.recorded_at DESC, c.id DESC
   LIMIT 1;

  IF latest IS NULL THEN
    RAISE EXCEPTION 'No parental consent to % is on record for this pupil', words
      USING ERRCODE = 'check_violation',
            HINT = 'The school records the consent it collected (POST /v1/consent/pupils/{studentId}/grants).';
  ELSIF latest <> 'granted' THEN
    RAISE EXCEPTION 'Parental consent to % has been withdrawn for this pupil', words
      USING ERRCODE = 'check_violation',
            HINT = 'Nothing about this pupil is sent to a model.';
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------- the nightly cap

ALTER TABLE ai_addon_setting ADD COLUMN reading_nightly_cap integer;
ALTER TABLE ai_addon_setting ADD CONSTRAINT ai_addon_setting_reading_cap_range
  CHECK (reading_nightly_cap IS NULL OR reading_nightly_cap BETWEEN 0 AND 10000);
COMMENT ON COLUMN ai_addon_setting.reading_nightly_cap IS
  'At most this many pupils read overnight (S4-AI-11). NULL is the platform default; 0 is none.';

-- ------------------------------------------------- the night's batch

CREATE TABLE pupil_reading_batch (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,

  -- The Message Batches API's id for it ('msgbatch_...'); 'fake_...' from the
  -- fake model. Opaque: only the AI service asks about it.
  provider_batch_id  text NOT NULL,
  -- The model the night's pupils were sent to, as the AI service named it.
  model              text NOT NULL,

  state              text NOT NULL DEFAULT 'submitted',

  /*
   * One entry per pupil sent: studentId, branchId, asOf, idempotencyKey, and
   * facts - the figures sent - until the batch ends, when facts is dropped
   * and outcome ('filed' | 'failed') and proposalId or error are written.
   */
  items              jsonb NOT NULL,
  pupils             integer NOT NULL,
  filed              integer NOT NULL DEFAULT 0,
  failed             integer NOT NULL DEFAULT 0,

  submitted_at       timestamptz NOT NULL DEFAULT now(),
  ended_at           timestamptz,
  -- Why a batch failed outright (expired, cancelled, the gateway refused it).
  note               text,

  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pupil_reading_batch_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT pupil_reading_batch_provider_unique UNIQUE (tenant_id, provider_batch_id),
  CONSTRAINT pupil_reading_batch_state_known CHECK (state IN ('submitted', 'ended', 'failed')),
  CONSTRAINT pupil_reading_batch_items_array CHECK (jsonb_typeof(items) = 'array'),
  CONSTRAINT pupil_reading_batch_counts CHECK (
    pupils >= 0 AND filed >= 0 AND failed >= 0 AND filed + failed <= pupils
  ),
  CONSTRAINT pupil_reading_batch_ended_when CHECK ((state = 'submitted') = (ended_at IS NULL)),
  CONSTRAINT pupil_reading_batch_id_shape
    CHECK (provider_batch_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  CONSTRAINT pupil_reading_batch_note_shape CHECK (note IS NULL OR char_length(note) <= 500)
);

-- "Which pupils are already on their way to the model tonight."
CREATE INDEX pupil_reading_batch_open
  ON pupil_reading_batch (tenant_id, submitted_at)
  WHERE state = 'submitted';

CREATE TRIGGER pupil_reading_batch_touch BEFORE UPDATE ON pupil_reading_batch
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE pupil_reading_batch IS
  'One school''s night of pupils sent to the model in one Message Batches request (S4-AI-11). The API''s, not the AI service''s.';

ALTER TABLE pupil_reading_batch ENABLE ROW LEVEL SECURITY;
ALTER TABLE pupil_reading_batch FORCE  ROW LEVEL SECURITY;

CREATE POLICY pupil_reading_batch_isolation ON pupil_reading_batch
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON pupil_reading_batch TO campus_os_app;
