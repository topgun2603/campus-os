-- The AI layer's one table, and the database role that can write nothing else.
-- S4-AI-01.
--
-- CLAUDE.md: "AI proposes, a human commits. The AI service writes ai_proposal
-- and nothing else. There is no code path from a model to marks, money, or a
-- student record." The blueprint says the same thing as a diagram - the AI
-- gateway's entire write surface is one dashed edge to one table - and ADR
-- 0001 accepted a schema defined twice (TypeScript and Python) only because
-- that surface is a single table.
--
-- This file is where that stops being a convention. Code can be wrong; a
-- grant that does not exist cannot be used. So the AI service connects as its
-- own role, campus_os_ai, which owns nothing, bypasses nothing, and holds
-- exactly two privileges: SELECT and INSERT on ai_proposal. Every other table
-- refuses it with "permission denied", and db/test/ai-proposal.test.mjs walks
-- the whole catalogue to prove it - including the tables nobody has written
-- yet, which inherit nothing because the role has no default privileges.
--
-- Five decisions.
--
-- **The shape is the handoff's.** Its entity card is
--   ai_proposal: kind enum(risk|paper|ocr|route|nudge), payload, evidence[]
--   jsonb, confidence numeric, confirmed_by, confirmed_at uuid?, ts?
--   "Nothing downstream reads a proposal until confirmed_by is set."
-- The five kinds are the five model-backed features the blueprint names, and
-- the list is a named constraint so the item that adds a sixth (S4-AI-07's
-- notes and quizzes) drops and re-adds it with a reason. What the proposal is
-- ABOUT is entity_type + entity_id, named the way audit_event and
-- approval_request name things, with no foreign key - a paper, a student, an
-- answer sheet and a bus route are all things a model proposes about, and
-- none of them should need a schema change here.
--
-- **Evidence is not optional.** A proposal with an empty evidence array is
-- refused by a CHECK. "AI flags carry evidence" is the slice's definition of
-- done, and the place to make it true is the one table every flag lands in.
--
-- **The AI service inserts; it never updates.** A proposal's content is
-- immutable from the moment it is written, for every role (a trigger, not a
-- grant, so even the owner at 2am is held to it). Regenerating is a new row
-- with supersedes_id pointing back; a trigger, not the AI service, marks the
-- old one superseded, and only if nobody has decided it yet. The AI role
-- therefore needs no UPDATE at all, and has none.
--
-- **A human decides, through the API, and only the decision columns move.**
-- campus_os_app may read proposals and UPDATE status and the confirmed_*,
-- rejected_* and decision_reason columns - nothing else, by column grant. It
-- may not INSERT: a proposal the API wrote would be a model's output nobody
-- can trace to a model. A decision is final (a trigger), names a person of
-- this school (a composite foreign key to app_user), and a rejection says why
-- (a CHECK). The route that makes the decision - PATCH
-- /ai/proposals/:id/confirm, under the caller's permissions and with an
-- audit_event in the same transaction, applying the payload to the domain
-- table in that same transaction - is S4-AI-02. Nothing in this file applies a
-- proposal to anything.
--
-- **Proposing is audited without trusting the proposer to audit.** Every
-- mutation writes audit_event in the same transaction; the AI role cannot
-- write audit_event and should not be able to. So an AFTER INSERT trigger,
-- SECURITY DEFINER the way 0013's stage guard is, writes
-- 'ai_proposal.proposed' (actor_kind 'ai', which 0003 reserved for exactly
-- this) and, when one is replaced, 'ai_proposal.superseded'. If the audit
-- write fails, the insert fails with it. The payload and evidence are not
-- copied into the audit row: the proposal itself is immutable and sits under
-- the same RLS, and copying a risk score's reasons into a second table is a
-- second copy of a child's data to account for under the DPDP Act.
--
-- What this does NOT decide. DEC-05 (OCR vendor) and DEC-06 (consent for
-- children's data) are open and neither is assumed here: `model` is free
-- text, nothing reads a student, and which roles may see a risk proposal is a
-- permission question for S4-AI-02/03 once DEC-06 is answered. Which module's
-- permission governs confirming each kind is S4-AI-02's to settle as well.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates the cluster-wide role campus_os_ai if it does not exist, as
--     NOLOGIN with no password. Roles are cluster-wide and migrations are
--     per-database, so on a laptop whose data directory predates this file the
--     role is created here rather than by docker/postgres/init, and logging in
--     as it needs `campus-os-migrate bootstrap` with AI_DATABASE_PASSWORD set
--     (README, "The AI service"). On RDS, bootstrap runs first and the role
--     already exists. A migration never sets a password.
--   * Grants that role CONNECT on this database and USAGE on public - and
--     nothing on any existing table, sequence or SECURITY DEFINER function.
--   * Creates ai_proposal and its triggers. No existing table changes.
--     question_bank_item.ai_proposal_id and exam_paper_item.ai_proposal_id
--     (0033) stay bare uuids: rows written before this table existed point at
--     proposals that never existed, and the foreign key that closes that is
--     owed by the item that first commits a proposal into them (S4-AI-04).

-- ---------------------------------------------------------------- the role

/*
 * Created NOLOGIN if absent; bootstrap or docker/postgres/init gives it a
 * password and LOGIN.
 *
 * The exception handler is for `pnpm test`, which migrates a dozen scratch
 * databases at once: on a cluster that has never seen the role, two of them
 * can both find it missing and both try to create it, and the loser should
 * shrug rather than fail.
 *
 * NOBYPASSRLS is written out although it is the default, because it is the
 * attribute this whole file depends on.
 */
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campus_os_ai') THEN
    BEGIN
      CREATE ROLE campus_os_ai NOLOGIN NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END;
  END IF;

  EXECUTE format('GRANT CONNECT ON DATABASE %I TO campus_os_ai', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO campus_os_ai;

-- Executable by PUBLIC already. Granted by name so that revoking PUBLIC's
-- default one day does not silently blind every policy below.
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO campus_os_ai;

-- ---------------------------------------------------------------- the table

CREATE TABLE ai_proposal (
  id            uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  /*
   * The campus the proposal concerns, when it concerns one.
   *
   * Nullable because some proposals are school-wide (a fee-default model run
   * over every family), and the composite foreign key below means a proposal
   * cannot be filed against another school's campus.
   */
  branch_id     uuid,

  -- What sort of thing a model is proposing. See the header for the list.
  kind          text NOT NULL,

  /*
   * What it is about. 'exam_paper', 'student', 'answer_sheet',
   * 'transport_route' - the same vocabulary audit_event.entity_type uses.
   * No foreign key, for approval_request's reason: the set grows with the
   * product and a new subject should not be a migration here.
   */
  entity_type   text NOT NULL,
  entity_id     uuid NOT NULL,

  /*
   * What the model proposes, in the shape its kind defines: the draft items
   * of a paper, a risk band, a read score, a re-route. Opaque to the
   * database; the kind's own contract (services/ai) validates it, and the
   * confirm route that applies it validates it again against the domain.
   */
  payload       jsonb NOT NULL,

  /*
   * Why. An array of signals, each naming what it read and, where it has
   * one, how much it weighed - a SHAP contribution, an OCR region's
   * confidence, the bank items a draft was retrieved from. Never empty.
   */
  evidence      jsonb NOT NULL,

  -- 0 to 1, where the model has a meaningful number. A drafted paper does
  -- not, and a made-up 1.0 would be worse than NULL.
  confidence    numeric(5, 4),

  /*
   * Which model produced it, with its version: 'fake/deterministic-1',
   * 'xgboost/risk-2026-11'. Free text - DEC-05 is open and the vendor list
   * is not this table's to fix. It is what lets "how often do teachers
   * reject this model's proposals" be a GROUP BY.
   */
  model         text NOT NULL,

  -- The person whose action asked for this, when one did. A nightly risk run
  -- has nobody, and NULL says so.
  requested_by  uuid,

  -- The x-request-id of the call that produced it; also on the audit row.
  request_id    text,

  /*
   * Supplied by the caller so a retried request does not file the same
   * proposal twice. The API calls the AI service over a network; a timeout
   * after the INSERT committed is ordinary, and a reviewer facing two
   * identical proposals is a reviewer who learns to click through them.
   */
  idempotency_key text,

  -- The earlier proposal this one replaces - a regenerate, a re-read.
  supersedes_id uuid,

  status        text NOT NULL DEFAULT 'proposed',

  -- Set by the supersede trigger, never by a caller (no role is granted it).
  superseded_by_id uuid,

  /*
   * The handoff's confirmed_by and confirmed_at: the named human. The label
   * is what they were called at the time, for 0003's reason - a trail that
   * shows a uuid shows nothing to the person reading it.
   */
  confirmed_by       uuid,
  confirmed_by_label text,
  confirmed_at       timestamptz,

  rejected_by        uuid,
  rejected_by_label  text,
  rejected_at        timestamptz,

  -- In the decider's words. Required to reject (it is the training signal
  -- and the answer to "why did the school ignore this flag"), optional to
  -- confirm.
  decision_reason    text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ai_proposal_pkey PRIMARY KEY (id),
  CONSTRAINT ai_proposal_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT ai_proposal_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT ai_proposal_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ai_proposal_supersedes_same_tenant
    FOREIGN KEY (tenant_id, supersedes_id) REFERENCES ai_proposal (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ai_proposal_superseded_by_same_tenant
    FOREIGN KEY (tenant_id, superseded_by_id) REFERENCES ai_proposal (tenant_id, id)
    ON DELETE RESTRICT,

  /*
   * People of this school, by composite key.
   *
   * A confirmation is the record of decision - the handoff's own answer to
   * "who owns a wrong OCR score" is the confirming teacher - so it must name
   * somebody who exists, at this school. RESTRICT rather than a dangling id:
   * a staff account is deactivated, not deleted, and a decision whose author
   * could vanish is not a record of anything.
   */
  CONSTRAINT ai_proposal_requested_by_same_tenant
    FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ai_proposal_confirmed_by_same_tenant
    FOREIGN KEY (tenant_id, confirmed_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ai_proposal_rejected_by_same_tenant
    FOREIGN KEY (tenant_id, rejected_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT ai_proposal_kind_known
    CHECK (kind IN ('risk', 'paper', 'ocr', 'route', 'nudge')),
  CONSTRAINT ai_proposal_status_known
    CHECK (status IN ('proposed', 'accepted', 'rejected', 'superseded')),
  CONSTRAINT ai_proposal_entity_type_shape
    CHECK (entity_type ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT ai_proposal_payload_is_object
    CHECK (jsonb_typeof(payload) = 'object'),

  /*
   * CASE rather than AND: SQL does not promise to evaluate the left side of
   * an AND first, and jsonb_array_length on an object raises rather than
   * returning false.
   */
  CONSTRAINT ai_proposal_has_evidence
    CHECK (CASE WHEN jsonb_typeof(evidence) = 'array'
                THEN jsonb_array_length(evidence) > 0
                ELSE false END),
  CONSTRAINT ai_proposal_confidence_is_a_probability
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  CONSTRAINT ai_proposal_model_named
    CHECK (btrim(model) <> '' AND length(model) <= 200),
  -- The API's own rule for a request id (request-id.middleware.ts): the value
  -- is caller-influenced and ends up in logs and the audit trail.
  CONSTRAINT ai_proposal_request_id_shape
    CHECK (request_id IS NULL OR request_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT ai_proposal_idempotency_key_shape
    CHECK (idempotency_key IS NULL OR idempotency_key ~ '^[A-Za-z0-9._:-]{1,200}$'),
  CONSTRAINT ai_proposal_not_its_own_predecessor
    CHECK (supersedes_id <> id),

  -- A status and the columns that evidence it move together.
  CONSTRAINT ai_proposal_accepted_names_the_confirmer
    CHECK ((status = 'accepted') = (confirmed_at IS NOT NULL)
       AND (confirmed_at IS NULL) = (confirmed_by IS NULL)
       AND (confirmed_at IS NULL) = (btrim(coalesce(confirmed_by_label, '')) = '')),
  CONSTRAINT ai_proposal_rejected_names_the_rejecter
    CHECK ((status = 'rejected') = (rejected_at IS NOT NULL)
       AND (rejected_at IS NULL) = (rejected_by IS NULL)
       AND (rejected_at IS NULL) = (btrim(coalesce(rejected_by_label, '')) = '')),
  CONSTRAINT ai_proposal_rejection_says_why
    CHECK (status <> 'rejected' OR btrim(coalesce(decision_reason, '')) <> ''),
  CONSTRAINT ai_proposal_undecided_has_no_reason
    CHECK (status IN ('accepted', 'rejected') OR decision_reason IS NULL),
  CONSTRAINT ai_proposal_superseded_names_its_successor
    CHECK ((status = 'superseded') = (superseded_by_id IS NOT NULL))
);

COMMENT ON TABLE ai_proposal IS
  'Everything a model produces, with its evidence, waiting for a named person. The AI service''s only write surface.';
COMMENT ON COLUMN ai_proposal.confirmed_by IS
  'The handoff''s confirmed_by. Nothing downstream may act on a proposal until this is set.';

/*
 * The idempotency key is unique per school. NULLs are distinct, so callers
 * that send none (a scheduled run) are not constrained by it.
 */
CREATE UNIQUE INDEX ai_proposal_idempotency
  ON ai_proposal (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

/*
 * The review queue: "what is waiting for somebody", per kind, oldest first,
 * which is what the S4-AI-02 inbox and the dashboard's AI alerts ask.
 */
CREATE INDEX ai_proposal_waiting
  ON ai_proposal (tenant_id, kind, created_at)
  WHERE status = 'proposed';

-- "What has a model said about this student / this paper", the Student 360
-- and Exam Studio question.
CREATE INDEX ai_proposal_by_entity
  ON ai_proposal (tenant_id, entity_type, entity_id, created_at DESC);

CREATE TRIGGER ai_proposal_touch BEFORE UPDATE ON ai_proposal
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------- what may change

/*
 * Born proposed; content immutable; decided once.
 *
 * Plain (not SECURITY DEFINER): it reads nothing but OLD and NEW. It binds
 * every role, the owner included, which is the point - the grants already
 * keep the API and the AI service off these columns, and this keeps
 * everybody else off them.
 */
CREATE FUNCTION ai_proposal_guard() RETURNS trigger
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
    RETURN NEW;
  END IF;

  IF OLD.status <> 'proposed' THEN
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

CREATE TRIGGER ai_proposal_guard
  BEFORE INSERT OR UPDATE ON ai_proposal
  FOR EACH ROW EXECUTE FUNCTION ai_proposal_guard();

/*
 * Supersede, then audit - after the row and its constraints have passed.
 *
 * SECURITY DEFINER because it writes what its caller cannot: the AI role has
 * no UPDATE on ai_proposal and no privilege at all on audit_event. That is
 * the design, not a workaround - the AI service can cause exactly these two
 * writes, in exactly this shape, and nothing else. search_path is pinned for
 * 0013's reason. Trigger functions cannot be called directly, so PUBLIC's
 * default EXECUTE on it hands nobody anything.
 */
CREATE FUNCTION ai_proposal_proposed() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  replaced ai_proposal%ROWTYPE;
BEGIN
  IF NEW.supersedes_id IS NOT NULL THEN
    UPDATE ai_proposal
       SET status = 'superseded', superseded_by_id = NEW.id
     WHERE tenant_id = NEW.tenant_id
       AND id = NEW.supersedes_id
       AND status = 'proposed'
       AND kind = NEW.kind
       AND entity_type = NEW.entity_type
       AND entity_id = NEW.entity_id
    RETURNING * INTO replaced;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Proposal % cannot be superseded by this one', NEW.supersedes_id
        USING ERRCODE = 'check_violation',
              HINT = 'Only an undecided proposal of the same kind about the same thing can be replaced.';
    END IF;

    INSERT INTO audit_event (tenant_id, branch_id, actor_kind, actor_label, action,
                             entity_type, entity_id, summary, before, after, request_id)
    VALUES (NEW.tenant_id, replaced.branch_id, 'ai', 'AI service (' || NEW.model || ')',
            'ai_proposal.superseded', 'ai_proposal', replaced.id,
            format('%s proposal replaced by %s', replaced.kind, NEW.id),
            jsonb_build_object('status', 'proposed'),
            jsonb_build_object('status', 'superseded', 'superseded_by_id', NEW.id),
            NEW.request_id);
  END IF;

  INSERT INTO audit_event (tenant_id, branch_id, actor_kind, actor_label, action,
                           entity_type, entity_id, summary, after, request_id)
  VALUES (NEW.tenant_id, NEW.branch_id, 'ai', 'AI service (' || NEW.model || ')',
          'ai_proposal.proposed', 'ai_proposal', NEW.id,
          format('%s proposal about %s %s', NEW.kind, NEW.entity_type, NEW.entity_id),
          jsonb_build_object(
            'kind', NEW.kind,
            'entity_type', NEW.entity_type,
            'entity_id', NEW.entity_id,
            'model', NEW.model,
            'confidence', NEW.confidence,
            'status', NEW.status,
            'supersedes_id', NEW.supersedes_id,
            'requested_by', NEW.requested_by),
          NEW.request_id);

  RETURN NULL;
END;
$$;

CREATE TRIGGER ai_proposal_proposed
  AFTER INSERT ON ai_proposal
  FOR EACH ROW EXECUTE FUNCTION ai_proposal_proposed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE ai_proposal ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_proposal FORCE  ROW LEVEL SECURITY;

-- The API: its own school's proposals, to show and to decide.
CREATE POLICY ai_proposal_isolation ON ai_proposal
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * The AI service: read its school's proposals (to find the one a regenerate
 * replaces, and to answer an idempotent retry), and insert new ones.
 *
 * Two policies rather than FOR ALL so that, should a future grant ever hand
 * this role UPDATE or DELETE by mistake, there is still no policy that lets a
 * single row through.
 */
CREATE POLICY ai_proposal_ai_reads ON ai_proposal
  FOR SELECT TO campus_os_ai
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY ai_proposal_ai_proposes ON ai_proposal
  FOR INSERT TO campus_os_ai
  WITH CHECK (tenant_id = app_current_tenant_id() AND status = 'proposed');

-- ------------------------------------------------------------------ grants

/*
 * REVOKE first. Where bootstrap or docker/postgres/init has run in this
 * database, ALTER DEFAULT PRIVILEGES has already handed campus_os_app
 * SELECT, INSERT, UPDATE and DELETE on this table as it was created - and the
 * API inserting or deleting a proposal is exactly what must not happen.
 */
REVOKE ALL ON ai_proposal FROM campus_os_app;
GRANT SELECT ON ai_proposal TO campus_os_app;
GRANT UPDATE (status,
              confirmed_by, confirmed_by_label, confirmed_at,
              rejected_by, rejected_by_label, rejected_at,
              decision_reason)
  ON ai_proposal TO campus_os_app;

-- The AI service's entire write surface.
GRANT SELECT, INSERT ON ai_proposal TO campus_os_ai;
