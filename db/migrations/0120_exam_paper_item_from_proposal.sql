-- A question a model put on a paper names the accepted proposal it came from.
-- S4-AI-04.
--
-- 0033 gave exam_paper_item an ai_proposal_id with no foreign key - there was
-- no ai_proposal table - and 0055 said the key "is owed by the item that first
-- commits a proposal into them (S4-AI-04)". This is that item. Confirming a
-- 'paper' proposal (PATCH /ai/proposals/:id/confirm) replaces the paper's
-- unlocked questions with the drafted ones through ExamsService, in the
-- transaction that accepts the proposal; every question it places - drawn
-- from the bank or written by the model - carries the proposal's id. This file
-- is the database's half, in the shape 0105 gave a mark:
--
--   * a composite foreign key to this school's proposals;
--   * a trigger refusing an ai_proposal_id that is not an accepted 'paper'
--     proposal about this very paper. Even from the owner: a model's question
--     reaches a paper only after the decision row is there, in the same
--     transaction or before it.
--
-- The sign-off gate (0033's exam_paper_seal_guard) is unchanged: an
-- 'ai_drafted' question with no confirmed_by_label still cannot be sealed.
-- The confirm route writes the confirmer's name on each question it places,
-- because confirming the draft is that person accepting those questions onto
-- the paper; a question somebody later swaps loses both (ExamsService.swapItem).
--
-- question_bank_item.ai_proposal_id keeps its bare uuid: nothing commits a
-- model's question into the bank yet, and the key belongs to whatever does.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds the foreign key, validated. No code path before this file wrote
--     exam_paper_item.ai_proposal_id (ExamsService decides origin and never
--     sends one), so every existing row is NULL and passes.
--   * Adds the trigger. Rows already there are not touched.

ALTER TABLE exam_paper_item ADD CONSTRAINT exam_paper_item_proposal_same_tenant
  FOREIGN KEY (tenant_id, ai_proposal_id) REFERENCES ai_proposal (tenant_id, id) ON DELETE RESTRICT;

COMMENT ON COLUMN exam_paper_item.ai_proposal_id IS
  'The accepted paper proposal that placed this question. NULL for a question a person put here.';

/*
 * Plain (not SECURITY DEFINER), as 0105's is: whoever writes a paper's
 * questions can read their own school's proposals, and one they cannot read
 * is refused.
 */
CREATE FUNCTION exam_paper_item_proposal_was_accepted() RETURNS trigger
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
       AND p.kind = 'paper'
       AND p.status = 'accepted'
       AND p.confirmed_by IS NOT NULL
       AND p.entity_type = 'exam_paper'
       AND p.entity_id = NEW.paper_id
  ) THEN
    RAISE EXCEPTION 'Proposal % is not an accepted paper draft for this paper', NEW.ai_proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s question reaches a paper only after a person confirms the draft.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER exam_paper_item_proposal_was_accepted
  BEFORE INSERT OR UPDATE OF ai_proposal_id ON exam_paper_item
  FOR EACH ROW EXECUTE FUNCTION exam_paper_item_proposal_was_accepted();
