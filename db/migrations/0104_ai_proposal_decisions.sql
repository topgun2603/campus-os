-- What a confirmed proposal became, and how long a proposal may wait. S4-AI-02.
--
-- 0055 built ai_proposal and left the decision to "PATCH
-- /ai/proposals/:id/confirm ... S4-AI-02". That route is in
-- services/api/src/ai: a named person, holding write on the module the
-- proposal's kind commits into, confirms it, and the payload is applied
-- through that module's own service in the same transaction as the decision
-- and its audit_event. The database needs two things from this file to make
-- that route honest.
--
-- **What it became: `applied`.** A confirm that is retried - a double tap, an
-- offline outbox replaying - must answer with what the first one committed
-- and must not write it twice. The proposal row is locked FOR UPDATE, so the
-- second request sees status 'accepted'; `applied` is what it then hands
-- back: {entityType, entityId, summary, detail}. The marks row, the practice
-- set. It is written once, in the transaction that accepted the proposal,
-- and never again:
--
--   * a CHECK says only an accepted proposal carries it;
--   * the guard below lets it be set on an accepted row only while that row's
--     confirmed_at is now() - the start of the current transaction, so "the
--     transaction that confirmed it" - and only from NULL, and only with
--     nothing else changing.
--
-- It is written after the target rather than with the decision because the
-- order is forced: 0074 refuses a practice set whose proposal is not already
-- accepted, and 0105 does the same for a mark. Decide, apply, then record what
-- was applied.
--
-- **How long it may wait: ai_proposal_ttl(kind).** A model's reading of an
-- answer sheet from a month ago, or a bus re-route for yesterday's traffic,
-- is not something to commit today because nobody got round to it. Expiry is
-- per kind and a function rather than a column, because it is a rule about
-- kinds, not a fact about a row - and because a column would need a backfill
-- this migration cannot do: since 0072 the owner is subject to row level
-- security, and a migration has no tenant. The confirm route refuses a
-- proposal older than its kind allows (410); rejecting one is still allowed,
-- so a queue can be cleared.
--
--   route     1 day     a re-route is about today's roads
--   nudge     7 days    a fee reminder about this week's dues
--   ocr      14 days    an answer-sheet read, before the mark sheet moves on
--   practice 14 days    a practice set for what a pupil is learning now
--   paper, risk  30 days
--
-- Neither the AI service's write surface nor its role changes: ai_school_ai
-- still holds SELECT and INSERT on ai_proposal and nothing else, and
-- db/test/ai-proposal.test.mjs still walks the catalogue to prove it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds ai_proposal.applied, NULL on every existing row. Practice sets
--     accepted before this file have no `applied`; their set still points at
--     the proposal (practice_set.ai_proposal_id), which is where the API
--     looks for them.
--   * Replaces ai_proposal_guard with one that also allows the single
--     `applied` write described above. Every rule it enforced before, it
--     still enforces, in the same words.
--   * Grants ai_school_app UPDATE on that one column.

ALTER TABLE ai_proposal ADD COLUMN applied jsonb;

ALTER TABLE ai_proposal ADD CONSTRAINT ai_proposal_applied_only_when_accepted
  CHECK (applied IS NULL OR (status = 'accepted' AND jsonb_typeof(applied) = 'object'));

COMMENT ON COLUMN ai_proposal.applied IS
  'What confirming this proposal wrote: {entityType, entityId, summary, detail}. Set once, in the confirming transaction.';

-- ------------------------------------------------------------------ expiry

CREATE FUNCTION ai_proposal_ttl(kind text) RETURNS interval
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
AS $$
  SELECT CASE kind
           WHEN 'route'    THEN interval '1 day'
           WHEN 'nudge'    THEN interval '7 days'
           WHEN 'ocr'      THEN interval '14 days'
           WHEN 'practice' THEN interval '14 days'
           ELSE interval '30 days'
         END
$$;

COMMENT ON FUNCTION ai_proposal_ttl(text) IS
  'How long a proposal of this kind may wait for a decision. Confirming an older one is refused.';

GRANT EXECUTE ON FUNCTION ai_proposal_ttl(text) TO ai_school_app, ai_school_ai;

-- ------------------------------------------------------------------- guard

/*
 * 0055's guard, with one more permitted move: recording what an acceptance
 * applied, once, inside the accepting transaction.
 */
CREATE OR REPLACE FUNCTION ai_proposal_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Not even the AI service may file a proposal that arrives decided.
    IF NEW.status <> 'proposed' THEN
      RAISE EXCEPTION 'A proposal is written as proposed, not %', NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'A person decides it afterwards, through the API.';
    END IF;
    IF NEW.applied IS NOT NULL THEN
      RAISE EXCEPTION 'A proposal is written with nothing applied'
        USING ERRCODE = 'check_violation',
              HINT = 'What a proposal became is recorded when a person confirms it.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'proposed' THEN
    -- The one write a decided row takes: what its acceptance applied, in the
    -- transaction that accepted it (confirmed_at is that transaction's now()).
    IF OLD.status = 'accepted'
       AND OLD.applied IS NULL
       AND NEW.applied IS NOT NULL
       AND OLD.confirmed_at = now()
       AND (to_jsonb(NEW) - 'applied' - 'updated_at') = (to_jsonb(OLD) - 'applied' - 'updated_at')
    THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'This proposal is already % and cannot change', OLD.status
      USING ERRCODE = 'check_violation',
            HINT = 'Ask the model again; the new proposal supersedes nothing that was decided.';
  END IF;

  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.kind, NEW.entity_type, NEW.entity_id,
      NEW.payload, NEW.evidence, NEW.confidence, NEW.model, NEW.requested_by,
      NEW.request_id, NEW.idempotency_key, NEW.supersedes_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.kind, OLD.entity_type, OLD.entity_id,
      OLD.payload, OLD.evidence, OLD.confidence, OLD.model, OLD.requested_by,
      OLD.request_id, OLD.idempotency_key, OLD.supersedes_id, OLD.created_at)
  THEN
    RAISE EXCEPTION 'What a model proposed cannot be edited, only confirmed or rejected'
      USING ERRCODE = 'check_violation',
            HINT = 'A person who wants something different writes it themselves; the proposal stays as the model wrote it.';
  END IF;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------ grants

GRANT UPDATE (applied) ON ai_proposal TO ai_school_app;
