-- A lesson's content becomes notes and a quiz: two more kinds of proposal,
-- and the notes' place in the library. S4-AI-07.
--
-- A teacher hands the gateway a lesson's content - text they typed, the text
-- of a document they hold, or the lesson's own transcript (0034's cues, or
-- the text Mux generated, 0045; nothing here transcribes audio). Claude
-- writes structured notes and a quiz from it. Each is one ai_proposal:
--
--   'notes'  entity_type 'content_item', entity_id the lesson. Payload:
--            { lessonId, source, documentName?, language, title, summary,
--              sections: [{ chapter, heading, points[] }], keyTerms[] }.
--            Confirmed into the library as a new content_item of kind
--            'notes', origin 'ai', through LibraryService - pending the
--            school's own review like any upload (0034's first gate).
--   'quiz'   entity_type 'content_item', entity_id the lesson. Payload:
--            { lessonId, subjectId, language, questions: [{ chapter,
--              questionType, difficulty, marks, prompt, options[], answer,
--              explanation }] }. Confirmed into the question bank as draft
--            items (0179), never approved ones.
--
-- This file is the notes' half. A page of notes the app writes has no PDF,
-- so it needs a body; it was made from a lesson, so it names that lesson; and
-- a model wrote it, so it names the accepted proposal it came from - with a
-- trigger, in the shape 0105 gave a mark and 0120 a paper's question:
--
--   * content_item.body: the text of notes written in the app. Nullable; no
--     existing row has one.
--   * content_item.derived_from_id: the lesson these notes were made from,
--     a composite key to this school's content. SET NULL when the lesson is
--     deleted: the notes stay in the library, as notes do when a teacher
--     leaves.
--   * content_item.ai_proposal_id: the accepted 'notes' proposal, a composite
--     key to this school's proposals.
--   * a trigger refusing an ai_proposal_id that is not an accepted 'notes'
--     proposal about the lesson the row names, on a row that is not origin
--     'ai', or - when the row is first written - one that is not pending the
--     school's review. Even from the owner: a model's notes reach the library
--     only after a person confirmed them, and reach a child only after a
--     person approved them.
--
-- Plain, not SECURITY DEFINER, as 0105's and 0120's are: whoever writes the
-- library can read their own school's proposals, and one they cannot read is
-- refused. Nothing here needs owner-not-superuser's list.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Widens ai_proposal_kind_known with 'notes' and 'quiz'. Every existing
--     proposal is still valid; nothing is rewritten. contract.py gains the
--     same two values (ADR 0001's two definitions must agree).
--   * Adds three nullable columns to content_item, two foreign keys
--     (validated; every existing row is NULL in both) and a trigger. Rows
--     already there are not touched.

-- ------------------------------------------------------ two more kinds

ALTER TABLE ai_proposal DROP CONSTRAINT ai_proposal_kind_known;
ALTER TABLE ai_proposal ADD CONSTRAINT ai_proposal_kind_known
  CHECK (kind IN ('risk', 'paper', 'ocr', 'route', 'nudge', 'practice', 'notes', 'quiz'));

-- --------------------------------------------------- notes in the library

ALTER TABLE content_item
  ADD COLUMN body text,
  ADD COLUMN derived_from_id uuid,
  ADD COLUMN ai_proposal_id uuid;

ALTER TABLE content_item
  ADD CONSTRAINT content_item_body_is_for_notes
    CHECK (body IS NULL OR (kind = 'notes' AND btrim(body) <> '' AND length(body) <= 200000)),
  ADD CONSTRAINT content_item_not_derived_from_itself
    CHECK (derived_from_id IS DISTINCT FROM id),
  ADD CONSTRAINT content_item_derived_from_same_tenant
    FOREIGN KEY (tenant_id, derived_from_id) REFERENCES content_item (tenant_id, id)
    ON DELETE SET NULL (derived_from_id),
  ADD CONSTRAINT content_item_proposal_same_tenant
    FOREIGN KEY (tenant_id, ai_proposal_id) REFERENCES ai_proposal (tenant_id, id)
    ON DELETE RESTRICT;

COMMENT ON COLUMN content_item.body IS
  'The text of notes written in the app (S4-AI-07), rather than uploaded as a PDF.';
COMMENT ON COLUMN content_item.derived_from_id IS
  'The lesson these notes were made from. NULL for anything a person uploaded on its own.';
COMMENT ON COLUMN content_item.ai_proposal_id IS
  'The accepted notes proposal that filed this item. NULL for anything a person wrote.';

-- "The notes made from this lesson", which the lesson's page asks.
CREATE INDEX content_item_derived_idx
  ON content_item (tenant_id, derived_from_id)
  WHERE derived_from_id IS NOT NULL;

CREATE FUNCTION content_item_notes_proposal_was_accepted() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.ai_proposal_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.ai_proposal_id IS NOT DISTINCT FROM OLD.ai_proposal_id THEN
    RETURN NEW;
  END IF;

  IF NEW.origin <> 'ai' OR NEW.kind <> 'notes' THEN
    RAISE EXCEPTION 'Only notes a model wrote name a notes proposal'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.school_review_state <> 'pending' THEN
    RAISE EXCEPTION 'A model''s notes enter the library pending the school''s review'
      USING ERRCODE = 'check_violation',
            HINT = 'Confirming the proposal files the notes; approving them is a second act.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = NEW.tenant_id
       AND p.id = NEW.ai_proposal_id
       AND p.kind = 'notes'
       AND p.status = 'accepted'
       AND p.confirmed_by IS NOT NULL
       AND p.entity_type = 'content_item'
       AND p.entity_id = NEW.derived_from_id
  ) THEN
    RAISE EXCEPTION 'Proposal % is not accepted notes for this lesson', NEW.ai_proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s notes reach the library only after a person confirms them.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER content_item_notes_proposal_was_accepted
  BEFORE INSERT OR UPDATE OF ai_proposal_id ON content_item
  FOR EACH ROW EXECUTE FUNCTION content_item_notes_proposal_was_accepted();
