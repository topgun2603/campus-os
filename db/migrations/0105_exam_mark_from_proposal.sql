-- A mark that came from a model's reading of an answer sheet says so, and
-- exists only because a person confirmed it. S4-AI-02.
--
-- 0038 ended: "anything a model wrote ... proposes into ai_proposal. Every
-- mark row names the person who entered it, and nothing writes one without a
-- person." S4-AI-02 is the first route that turns a proposal - an 'ocr'
-- proposal, a read of one child's answer sheet for one paper - into a mark.
-- It does so through MarksService, the same validation and audit a teacher's
-- typed mark goes through, with the confirming teacher's name as
-- entered_by_label. This file is the database's half, the shape 0074 gave a
-- practice set:
--
--   * exam_mark.ai_proposal_id names the proposal a mark was committed from,
--     by composite foreign key to this school's proposals;
--   * a trigger refuses one that points at a proposal that is not an
--     accepted 'ocr' proposal about this paper and this child - undecided,
--     rejected, superseded, of another kind, about another sheet. Even from
--     the owner: there is no way to write a model's mark without the
--     decision row being there first, in the same transaction or before it.
--
-- A teacher who later corrects that mark by hand clears the column
-- (MarksService writes NULL on every manual entry): the number is theirs
-- now, not the model's, and the audit trail keeps both.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds exam_mark.ai_proposal_id, NULL on every existing row - no mark has
--     come from a model before this file - with its foreign key and trigger.
--     exam_mark's lock trigger (0038) is untouched: a signed-off sheet's
--     marks are locked whatever wrote them.

ALTER TABLE exam_mark ADD COLUMN ai_proposal_id uuid;

ALTER TABLE exam_mark ADD CONSTRAINT exam_mark_proposal_same_tenant
  FOREIGN KEY (tenant_id, ai_proposal_id) REFERENCES ai_proposal (tenant_id, id) ON DELETE RESTRICT;

COMMENT ON COLUMN exam_mark.ai_proposal_id IS
  'The accepted ocr proposal this mark was confirmed from. NULL for a mark a person typed.';

/*
 * Plain (not SECURITY DEFINER), as 0074's is: whoever writes a mark can read
 * their own school's proposals, and one they cannot read is refused.
 */
CREATE FUNCTION exam_mark_proposal_was_accepted() RETURNS trigger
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

  IF NOT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = NEW.tenant_id
       AND p.id = NEW.ai_proposal_id
       AND p.kind = 'ocr'
       AND p.status = 'accepted'
       AND p.confirmed_by IS NOT NULL
       AND p.entity_type = 'exam_paper'
       AND p.entity_id = NEW.paper_id
       AND p.payload ->> 'studentId' = NEW.student_id::text
  ) THEN
    RAISE EXCEPTION 'Proposal % is not an accepted answer-sheet read for this child on this paper',
                    NEW.ai_proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s mark reaches the sheet only after a teacher confirms it.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER exam_mark_proposal_was_accepted
  BEFORE INSERT OR UPDATE OF ai_proposal_id ON exam_mark
  FOR EACH ROW EXECUTE FUNCTION exam_mark_proposal_was_accepted();
