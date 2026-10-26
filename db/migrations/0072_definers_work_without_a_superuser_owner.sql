-- The database's own code works where the owner is not a superuser. S1-DAT-12.
--
-- Eight functions are SECURITY DEFINER, so they run as their owner - the role
-- that ran the migrations. Locally that is `postgres`, a superuser, and a
-- superuser bypasses row level security whatever a table says. On RDS it is
-- the master user, which is not one, and every table here FORCEs row level
-- security with policies written for ai_school_app alone. For a role no
-- policy names, FORCE does not mean "filtered by tenant", it means no rows:
--
--   app_resolve_tenant (0004)      found no school; nobody could sign in
--   app_list_schools (0025)        listed no school
--   app_resolve_payment (0018)     found no payment; every webhook was lost
--   admission_stage_guard (0013)   found no allowed move, so refused every
--                                  move; and could not write the history
--   exam_paper_seal_guard (0033)   counted no questions: refused every
--                                  sign-off (0 marks is not the total) - and
--                                  would have passed one with unconfirmed
--                                  model-written questions if it had not
--   exam_paper_item_seal_guard     found no paper, so a signed-off paper's
--                                  questions could be rewritten
--   exam_mark_lock_guard (0038)    found no paper, so refused every mark
--   ai_proposal_proposed (0055)    could not write audit_event: every
--                                  proposal the AI service filed was refused
--
-- None of it showed in a test, because every test migrates as `postgres`.
-- db/test/owner-not-superuser.test.mjs migrates as an owner that is neither
-- superuser nor BYPASSRLS, and calls each of them.
--
-- THE FIX, and why this one.
--
-- Policies for the owner, one per table and command these functions use, and
-- no wider. `TO CURRENT_USER` is the role running this migration, which is
-- the role that owns the tables and the functions - `postgres` here,
-- the master user on RDS - so the name is never written down.
--
--   * Where a function works inside the caller's school (the two admissions
--     and three exam guards, the AI service's audit), the owner's policy is
--     the same tenant predicate ai_school_app has. The owner acting through a
--     trigger reaches the school the request is for and nothing else - which
--     is what FORCE was for in the first place. The guards' own WHERE
--     tenant_id = NEW.tenant_id stays as a second wall.
--   * The three lookups exist to cross schools - a subdomain before sign-in,
--     a webhook with no session, an operator choosing a school - so the
--     owner may SELECT every row of `tenant` and `payment`, and nothing else.
--     It owns both tables and could switch their policies off; this says, in
--     the narrowest form, that it may read them.
--   * admission_transition is the product's stage graph, not a school's, so
--     the owner reads it as ai_school_app does.
--
-- Rejected:
--
--   * BYPASSRLS on the owner. Every function it owns would see every school,
--     and FORCE would mean nothing anywhere. Whether RDS's master can even be
--     given it is not something this repository has verified.
--   * NO FORCE on these tables. The same, table-wide, for every command.
--   * One owner policy on every table. Ninety policies for eight functions,
--     and every owner session - migrations, the seed - reading any school in
--     hand. A new definer adds its own policy; the test above fails until it
--     does.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds the policies below. Locally and in every test the owner is a
--     superuser and they change nothing; on RDS they are what makes the
--     functions work. No row and no grant changes.

-- ------------------------------------------- lookups that cross schools

CREATE POLICY tenant_owner_lookup ON tenant
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE POLICY payment_owner_lookup ON payment
  FOR SELECT TO CURRENT_USER
  USING (true);

-- ------------------------------------------------------------ admissions

CREATE POLICY admission_transition_owner_reads ON admission_transition
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE POLICY admission_stage_event_owner_appends ON admission_stage_event
  FOR INSERT TO CURRENT_USER
  WITH CHECK (tenant_id = app_current_tenant_id());

-- ------------------------------------------------------------------ exams

CREATE POLICY exam_paper_owner_reads ON exam_paper
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY exam_paper_item_owner_reads ON exam_paper_item
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY question_bank_item_owner_reads ON question_bank_item
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY exam_mark_sheet_owner_reads ON exam_mark_sheet
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

-- ----------------------------------------------------------------- the AI

-- The supersede is an UPDATE ... RETURNING, which needs the row visible too.
CREATE POLICY ai_proposal_owner_reads ON ai_proposal
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY ai_proposal_owner_supersedes ON ai_proposal
  FOR UPDATE TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY audit_event_owner_appends ON audit_event
  FOR INSERT TO CURRENT_USER
  WITH CHECK (tenant_id = app_current_tenant_id());
