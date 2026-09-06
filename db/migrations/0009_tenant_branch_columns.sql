-- The columns the handoff puts on tenant and branch, and 0001 did not have.
--
--   tenant: plan, mrr_paise, student_cap, modules_enabled, health_score
--   branch: address, board, grading_scale, policy_overrides
--
-- One of them is not bookkeeping. "modules_enabled gates nav" makes it an
-- authorization input: a school on a plan without Transport should not be
-- offered Transport, and a permission check that says yes to a module the
-- school does not have is a check answering the wrong question.

-- ------------------------------------------------------------------- tenant

-- What the school is paying for. text with a CHECK rather than an enum: adding
-- a plan to a Postgres enum is a migration and a lock, and commercial plans
-- change more often than schemas should.
ALTER TABLE tenant ADD COLUMN plan text NOT NULL DEFAULT 'trial';
ALTER TABLE tenant ADD CONSTRAINT tenant_plan_known
  CHECK (plan IN ('trial', 'standard', 'premium', 'group'));

-- Money in paise, as an integer.
--
-- Never a float. A rupee is 100 paise and 0.1 + 0.2 is not 0.3 in binary
-- floating point, so every currency column in this schema is the smallest unit
-- as a bigint - and bigint rather than int because a group of forty schools
-- billing annually passes two billion paise without trying.
ALTER TABLE tenant ADD COLUMN mrr_paise bigint NOT NULL DEFAULT 0;
ALTER TABLE tenant ADD CONSTRAINT tenant_mrr_not_negative CHECK (mrr_paise >= 0);

-- What the plan allows, not what the school has. NULL is uncapped.
ALTER TABLE tenant ADD COLUMN student_cap int;
ALTER TABLE tenant ADD CONSTRAINT tenant_student_cap_positive
  CHECK (student_cap IS NULL OR student_cap > 0);

/*
 * Which modules this school has at all.
 *
 * A list of module keys from authz/default-matrix.json. NULL means every
 * module - the ordinary case, and the one a new school starts in, because a
 * default of "nothing enabled" would make every fresh school look broken.
 *
 * This is upstream of permissions, not a second copy of them. role_permission
 * says which roles reach a module; this says whether the school bought it. A
 * principal with A on transport at a school without Transport should be
 * refused, and the nav rail should not offer it in the first place.
 */
ALTER TABLE tenant ADD COLUMN modules_enabled jsonb;
ALTER TABLE tenant ADD CONSTRAINT tenant_modules_enabled_shape
  CHECK (modules_enabled IS NULL OR jsonb_typeof(modules_enabled) = 'array');

-- A number the platform console shows, computed elsewhere. Nothing in the
-- product reads it to make a decision, which is why it has no constraint
-- beyond its range.
ALTER TABLE tenant ADD COLUMN health_score int;
ALTER TABLE tenant ADD CONSTRAINT tenant_health_score_range
  CHECK (health_score IS NULL OR health_score BETWEEN 0 AND 100);

COMMENT ON COLUMN tenant.modules_enabled IS
  'Module keys this school has. NULL means all of them. Gates the nav rail and every permission check.';

-- ------------------------------------------------------------------- branch

ALTER TABLE branch ADD COLUMN address text;

-- CBSE, ICSE, a state board. Free text with a light shape check rather than an
-- enum: India has more than thirty boards and a school that picks one we have
-- not heard of should be able to say so.
ALTER TABLE branch ADD COLUMN board text;

/*
 * How this campus turns marks into grades.
 *
 * jsonb because it genuinely varies: one campus grades A1..E, another 10-point
 * CGPA, a third percentages with a pass mark. Per branch rather than per
 * school because a group can run a CBSE campus and an IB campus, and reporting
 * that assumes one scale across both is reporting that is wrong.
 */
ALTER TABLE branch ADD COLUMN grading_scale jsonb;
ALTER TABLE branch ADD CONSTRAINT branch_grading_scale_shape
  CHECK (grading_scale IS NULL OR jsonb_typeof(grading_scale) = 'object');

/*
 * Where this campus differs from what the group pushed down.
 *
 * The handoff: "policy_overrides records deviation from a group push." The
 * recording is the point. A group console that pushes a fee policy to forty
 * branches needs to know which three refused it and why, and without a record
 * the next push silently overwrites a deliberate local decision.
 */
ALTER TABLE branch ADD COLUMN policy_overrides jsonb;
ALTER TABLE branch ADD CONSTRAINT branch_policy_overrides_shape
  CHECK (policy_overrides IS NULL OR jsonb_typeof(policy_overrides) = 'object');

COMMENT ON COLUMN branch.policy_overrides IS
  'Deviations from a group push, so the next push knows what it must not silently undo.';

-- ------------------------------------------------------- module gating helper

/*
 * Whether a school has a module at all.
 *
 * Kept beside the column so that every caller asks the same question the same
 * way, rather than each one remembering that NULL means all. STABLE so it can
 * be used in a query without being re-evaluated per row.
 */
-- Parameters are suffixed because `tenant` would shadow the table and
-- `module` reads ambiguously beside a column of a similar name. A function
-- whose WHERE clause compares a column to itself is a function that returns
-- every row, which is exactly the wrong answer for a gate.
CREATE FUNCTION app_tenant_has_module(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(
    (SELECT t.modules_enabled IS NULL OR t.modules_enabled ? p_module
       FROM tenant t WHERE t.id = p_tenant_id),
    false
  )
$$;

GRANT EXECUTE ON FUNCTION app_tenant_has_module(uuid, text) TO ai_school_app;
