-- What the AI service may read to draft an exam paper, whether the school has
-- bought the model that drafts it, and what each draft cost. S4-AI-04.
--
-- The wizard's second step: "Pulls from the bank first, generates new items
-- only for gaps." The AI gateway reads the school's own question bank, ranks
-- it against the blueprint by pgvector similarity, fills what it can from
-- approved items, and asks Claude for questions only where the bank has
-- nothing. The result is one ai_proposal of kind 'paper' - written by the AI
-- service, decided by a person through PATCH /ai/proposals/:id/confirm.
-- ADR 0016 records the model, the embedding and the add-on.
--
-- Three things the database needs from this file.
--
-- **The AI role reads the bank, one school at a time.** 0055 left campus_os_ai
-- holding SELECT and INSERT on ai_proposal and nothing else, and said the
-- item that gives it something to read adds a line to AI_MAY in
-- db/test/ai-proposal.test.mjs in the same pull request. This is that item:
-- SELECT on question_bank_item, table-level (that test refuses column-level
-- grants it cannot see), under a policy for this role alone keyed on the
-- tenant the service sets per transaction. With no tenant set it reads
-- nothing; with one set it reads that school's bank and no other. The bank is
-- the school's teaching content - prompts, answer keys, chapters - and holds
-- nothing about a child, which is why DEC-06's consent question is not
-- engaged by this read (ADR 0016).
--
-- **Claude is a paid add-on, and the school chooses the model** (owner
-- decision, ADR 0016). ai_addon_setting is one row per school: whether the
-- add-on is on, and which tier - haiku, sonnet, opus, or auto - with NULL
-- meaning the default, Sonnet. No row is the add-on not bought, and the
-- gateway refuses to draft. The AI role reads it so the refusal is made where
-- the money would be spent rather than trusted to the caller. Nobody writes it
-- through the API yet: switching it on is a billing act, and the route and
-- screen that do it are their own item (S4-API-03).
--
-- **What a proposal cost.** input_tokens, output_tokens and cost_usd, written
-- by the AI service on insert and never changed. NULL for a proposal no paid
-- model produced (the fake, a draft filled wholly from the bank). A trigger
-- of its own rather than another edit of ai_proposal_guard, which belongs to
-- S4-AI-02.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates ai_addon_setting, empty: every school's add-on is off until a
--     row says otherwise.
--   * Adds three nullable columns to ai_proposal; existing rows keep NULL.
--   * Grants campus_os_ai SELECT on question_bank_item and ai_addon_setting,
--     each under a SELECT-only policy for that role. It still writes
--     ai_proposal and nothing else.
--   * pgvector is already installed by 0033; nothing here creates it.

-- ------------------------------------------------------------- the add-on

CREATE TABLE ai_addon_setting (
  /*
   * One row per school. No branch_id: the add-on is bought by the school,
   * and a campus does not have a different contract - the same reasoning as
   * the school's grading scale.
   */
  tenant_id      uuid PRIMARY KEY,

  claude_enabled boolean NOT NULL DEFAULT false,

  /*
   * The school's choice of model. NULL is the default tier, Sonnet. 'auto'
   * lets the gateway choose per kind of work (ADR 0016: Sonnet for papers).
   */
  claude_tier    text,

  -- Who last changed it, for 0003's reason.
  updated_by_label text,

  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ai_addon_setting_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT ai_addon_setting_tier_known
    CHECK (claude_tier IS NULL OR claude_tier IN ('haiku', 'sonnet', 'opus', 'auto'))
);

CREATE TRIGGER ai_addon_setting_touch BEFORE UPDATE ON ai_addon_setting
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE ai_addon_setting IS
  'The paid Claude add-on: on or off per school, and the tier it chose. No row means not bought.';

ALTER TABLE ai_addon_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_addon_setting FORCE  ROW LEVEL SECURITY;

CREATE POLICY ai_addon_setting_isolation ON ai_addon_setting
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY ai_addon_setting_ai_read ON ai_addon_setting
  FOR SELECT TO campus_os_ai
  USING (tenant_id = app_current_tenant_id());

-- Read only, for now. The route that switches it is S4-API-03's, and it adds
-- its own write grant with its own audit.
GRANT SELECT ON ai_addon_setting TO campus_os_app;
GRANT SELECT ON ai_addon_setting TO campus_os_ai;

-- ------------------------------------------------------- what it cost

ALTER TABLE ai_proposal
  ADD COLUMN input_tokens  integer,
  ADD COLUMN output_tokens integer,
  ADD COLUMN cost_usd      numeric(12, 6);

ALTER TABLE ai_proposal
  ADD CONSTRAINT ai_proposal_usage_whole
    CHECK ((input_tokens IS NULL) = (output_tokens IS NULL)
           AND (cost_usd IS NULL OR input_tokens IS NOT NULL)),
  ADD CONSTRAINT ai_proposal_usage_not_negative
    CHECK ((input_tokens IS NULL OR input_tokens >= 0)
           AND (output_tokens IS NULL OR output_tokens >= 0)
           AND (cost_usd IS NULL OR cost_usd >= 0));

COMMENT ON COLUMN ai_proposal.cost_usd IS
  'What the model call that produced this proposal cost, at list price. NULL when no paid model ran.';

/*
 * Written once, by the AI service, on insert. Plain (not SECURITY DEFINER):
 * it reads only OLD and NEW, and binds the owner too.
 */
CREATE FUNCTION ai_proposal_usage_fixed() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.input_tokens, NEW.output_tokens, NEW.cost_usd)
     IS DISTINCT FROM (OLD.input_tokens, OLD.output_tokens, OLD.cost_usd) THEN
    RAISE EXCEPTION 'What a proposal cost is recorded when it is written and never changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_proposal_usage_fixed
  BEFORE UPDATE ON ai_proposal
  FOR EACH ROW EXECUTE FUNCTION ai_proposal_usage_fixed();

-- ------------------------------------------------------- the bank, read

/*
 * The AI role reads one school's bank: whichever school the service named
 * with set_config('app.tenant_id', ..., true) for this transaction. The
 * gateway also filters on tenant_id in its own WHERE, which is belt to this
 * policy's braces; the policy is what makes a mistake there return nothing
 * rather than another school's questions.
 */
CREATE POLICY question_bank_item_ai_read ON question_bank_item
  FOR SELECT TO campus_os_ai
  USING (tenant_id = app_current_tenant_id());

GRANT SELECT ON question_bank_item TO campus_os_ai;
