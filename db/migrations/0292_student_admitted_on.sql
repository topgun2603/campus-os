-- The day a student was admitted. S4-API-101, building on 0006 (student) and
-- 0290 (the student details S4-API-97 added).
--
-- Owner, 2026-11-14: an admission fee is charged to new admissions only
-- (META-120), and nothing on a student said when they joined. created_at is
-- not that: a school that imports its roster of 2,140 children on the day it
-- signs up would otherwise have 2,140 new admissions, every one of them billed
-- an admission fee for a school they have attended for years.
--
-- Nullable, and null is never "new": a fee that charges a child because a date
-- is missing is the wrong way round. Set by the school (the form, the import),
-- and by converting an accepted application, which is the day the child is
-- admitted.
--
-- A pupil is a new admission for academic year Y when admitted_on falls in Y,
-- 1 April to 31 March, as academicYearNow reads the year everywhere else.

ALTER TABLE student ADD COLUMN admitted_on date;

COMMENT ON COLUMN student.admitted_on IS
  'The day the student was admitted. Null when the school has not said; never inferred from created_at.';
