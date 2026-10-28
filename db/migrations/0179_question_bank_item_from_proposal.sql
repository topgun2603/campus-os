-- A question a model wrote enters the bank as a draft that names the accepted
-- quiz it came from. S4-AI-07.
--
-- 0033 gave question_bank_item an ai_proposal_id with no foreign key, and a
-- CHECK that an 'ai_drafted' item names one; 0120 left it bare because
-- "nothing commits a model's question into the bank yet, and the key belongs
-- to whatever does". Confirming a 'quiz' proposal (0178) is that: its
-- questions go into the bank through ExamsService as drafts, in the
-- transaction that accepts the proposal. This file is the database's half:
--
--   * a composite foreign key to this school's proposals;
--   * a trigger refusing an ai_proposal_id that is not an accepted 'quiz'
--     proposal for this subject, and - when the row is first written - one
--     that is not a draft. Even from the owner. A model's question is in the
--     bank only after a person confirmed the quiz, and in circulation only
--     after a person approved the question itself (0033's
--     question_bank_item_approval_names_a_person), which is also when it is
--     embedded for retrieval (S4-AI-09).
--
-- Plain, not SECURITY DEFINER, as 0120's is.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds the foreign key, validated. No code path before this file wrote
--     question_bank_item.ai_proposal_id (CreateBankItem cannot say
--     'ai_drafted'), so a row naming a proposal that does not exist could
--     only have been written by hand; the key refuses to be added over one,
--     and that is the right outcome - such a row claims a provenance it does
--     not have.
--   * Adds the trigger. Rows already there are not touched.

ALTER TABLE question_bank_item ADD CONSTRAINT question_bank_item_proposal_same_tenant
  FOREIGN KEY (tenant_id, ai_proposal_id) REFERENCES ai_proposal (tenant_id, id) ON DELETE RESTRICT;

COMMENT ON COLUMN question_bank_item.ai_proposal_id IS
  'The accepted quiz proposal that filed this question as a draft. NULL for a question a person wrote.';

CREATE FUNCTION question_bank_item_proposal_was_accepted() RETURNS trigger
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

  IF TG_OP = 'INSERT' AND NEW.review_state <> 'draft' THEN
    RAISE EXCEPTION 'A model''s question enters the bank as a draft'
      USING ERRCODE = 'check_violation',
            HINT = 'Confirming the quiz files its questions; approving each one is a second act.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = NEW.tenant_id
       AND p.id = NEW.ai_proposal_id
       AND p.kind = 'quiz'
       AND p.status = 'accepted'
       AND p.confirmed_by IS NOT NULL
       AND p.payload ->> 'subjectId' = NEW.subject_id::text
  ) THEN
    RAISE EXCEPTION 'Proposal % is not an accepted quiz for this subject', NEW.ai_proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s question reaches the bank only after a person confirms the quiz.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER question_bank_item_proposal_was_accepted
  BEFORE INSERT OR UPDATE OF ai_proposal_id ON question_bank_item
  FOR EACH ROW EXECUTE FUNCTION question_bank_item_proposal_was_accepted();
