-- A question whose text changes loses its embedding, and finding the questions
-- that still need one is cheap. S4-AI-09.
--
-- 0033 gave question_bank_item a vector(768) column and 0119 made the AI
-- gateway read it. ADR 0016 chose multilingual-e5-base. Nothing filled the
-- column, so retrieval ranked by chapter and use. S4-AI-09 fills it: the
-- gateway computes vectors (POST /v1/embeddings/passages, pure compute), and
-- the API's QuestionEmbeddingService writes them, as the API's own role, in a
-- transaction that writes audit_event. The AI role gains nothing: it still
-- writes ai_proposal and no other table, which is why the vector is stored by
-- the API rather than by the service that computed it.
--
-- What the database needs from this file:
--
-- **An edit makes the vector stale.** A vector describes the words it was made
-- from. When prompt changes and the same statement does not also replace the
-- vector, the vector, its model and its time are cleared together (0033's
-- CHECK admits only all three or none). "Stale" therefore needs no column of
-- its own: a row with no embedding is exactly a row that needs one, whether it
-- was never embedded, was edited, or was approved after being drafted.
-- Retrieval already ranks a row with no embedding by chapter and use, so a
-- stale vector can never rank an item by the meaning of words it no longer
-- has.
--
-- **Finding the work.** The backfill reads approved, un-embedded rows a batch
-- at a time in id order. A partial index holds exactly those rows and shrinks
-- to nothing as the bank is embedded, so "what is left" costs the same at ten
-- thousand questions as at ten.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds a trigger and an index on question_bank_item. No row is changed;
--     every existing question is un-embedded, as it was.
--   * No grants change. ai_school_ai still holds SELECT on the bank (0119) and
--     nothing that writes it.

CREATE FUNCTION question_bank_item_embedding_stale() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.prompt IS DISTINCT FROM OLD.prompt
     AND OLD.embedding IS NOT NULL
     AND NEW.embedding IS NOT DISTINCT FROM OLD.embedding THEN
    NEW.embedding := NULL;
    NEW.embedding_model := NULL;
    NEW.embedded_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER question_bank_item_embedding_stale
  BEFORE UPDATE OF prompt ON question_bank_item
  FOR EACH ROW EXECUTE FUNCTION question_bank_item_embedding_stale();

CREATE INDEX question_bank_item_unembedded
  ON question_bank_item (tenant_id, id)
  WHERE embedding IS NULL AND review_state = 'approved';

COMMENT ON FUNCTION question_bank_item_embedding_stale() IS
  'Editing a question''s prompt clears its embedding, model and time together: no embedding is the one state that means needs embedding.';
