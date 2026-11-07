-- A purged scan takes the model's raw read of it along. S4-API-20.
--
-- 0055 made a proposal's content immutable for every role: "the proposal stays
-- as the model wrote it". For an answer-sheet read that content is the child's
-- data twice over - per-question marks, the region of the page each was read
-- from, the model's confidence in each, every attempt - and it is evidence
-- about a scan that 0182 deletes. Keeping the read after the image would keep
-- most of what minimisation says to let go.
--
-- So this file adds exactly one more permitted move to ai_proposal_guard: an
-- 'ocr' proposal's payload and evidence may be replaced, once, by a fixed
-- redaction - and only when the scan it read has its tombstone on file in
-- answer_sheet_scan_purge (0182). The redacted payload keeps what other rules
-- read: studentId (0105's trigger, the review queue's join) and scanId (the
-- tombstone it points at), plus `purged: true`. The evidence becomes one
-- fixed line saying what happened, because 0055's CHECK wants evidence and
-- an empty array would read as a model that gave none.
--
-- Everything else about the proposal is untouched and still immutable: its
-- status and decision (who confirmed it, when, why), `applied` - the
-- teacher's confirmed per-question marks, which are the school's record, not
-- the model's - the model's name, confidence and cost. The mark it became is
-- in exam_mark. The audit trail never held the payload (0055).
--
-- campus_os_app gains UPDATE on payload and evidence, which the guard holds to
-- that one shape. The AI role's write surface does not change.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces ai_proposal_guard. Every rule it enforced, it still enforces in
--     the same words; the redaction is checked first and allows nothing else.
--   * Grants campus_os_app UPDATE (payload, evidence) on ai_proposal.

/* What a purged read's payload becomes. */
CREATE FUNCTION ai_proposal_read_redacted(payload jsonb) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
AS $$
  SELECT jsonb_build_object('studentId', payload -> 'studentId', 'scanId', payload -> 'scanId', 'purged', true)
$$;

/* What a purged read's evidence becomes. */
CREATE FUNCTION ai_proposal_purged_evidence() RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
AS $$
  SELECT jsonb_build_array(jsonb_build_object(
    'signal', 'ocr_purged',
    'detail', 'The scanned sheet and the model''s read of it were deleted when the scan''s '
              || 'retention ended or consent was withdrawn. The decision and any confirmed mark remain.'))
$$;

GRANT EXECUTE ON FUNCTION ai_proposal_read_redacted(jsonb) TO campus_os_app;
GRANT EXECUTE ON FUNCTION ai_proposal_purged_evidence() TO campus_os_app;

/*
 * 0104's guard, with the redaction checked first.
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

  -- The one edit of content there is: an answer-sheet read whose scan was
  -- purged (0182) loses its raw read, once, to the fixed redaction, and
  -- nothing else on the row moves.
  IF OLD.kind = 'ocr'
     AND NOT (OLD.payload ? 'purged')
     AND NEW.payload = ai_proposal_read_redacted(OLD.payload)
     AND NEW.evidence = ai_proposal_purged_evidence()
     AND (to_jsonb(NEW) - 'payload' - 'evidence' - 'updated_at')
       = (to_jsonb(OLD) - 'payload' - 'evidence' - 'updated_at')
     AND EXISTS (SELECT 1 FROM answer_sheet_scan_purge t
                  WHERE t.tenant_id = OLD.tenant_id
                    AND t.scan_id::text = OLD.payload ->> 'scanId')
  THEN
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

GRANT UPDATE (payload, evidence) ON ai_proposal TO campus_os_app;
