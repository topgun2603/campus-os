-- Quarterly is an exam kind. S4-API-126.
--
-- The owner, 2026-12-22: "we need Quarterly Exams as well". Tamil Nadu schools
-- close their three terms with the Quarterly, the Half-yearly and the Annual
-- exam. The kinds (0302, 0303) stopped at unit test, periodic test,
-- half-yearly, annual, pre-board and other, so a school's first-term exam had
-- to be filed as half-yearly or as other - and an assessment scheme could not
-- say "the Quarterly counts for Term 1".
--
-- The same list is checked in three places; each check is widened, nothing
-- else. No row changes kind.

ALTER TABLE exam_plan DROP CONSTRAINT exam_plan_kind_known;
ALTER TABLE exam_plan ADD CONSTRAINT exam_plan_kind_known
  CHECK (kind IN ('unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other'));

ALTER TABLE exam DROP CONSTRAINT exam_kind_known;
ALTER TABLE exam ADD CONSTRAINT exam_kind_known
  CHECK (kind IS NULL
         OR kind IN ('unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other'));

ALTER TABLE assessment_component DROP CONSTRAINT assessment_component_exam_kind_known;
ALTER TABLE assessment_component ADD CONSTRAINT assessment_component_exam_kind_known CHECK (
  exam_kind IS NULL
  OR exam_kind IN ('unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other')
);
