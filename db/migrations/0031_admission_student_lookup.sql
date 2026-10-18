-- The index for reading the enrolment join backwards.
--
-- 0013 gave `admission_application` a `student_id` and a CHECK that keeps it
-- honest in both directions, then indexed the pipeline (branch, stage, date)
-- and the guardian's phone. Both are the admissions screen's own questions.
-- Nobody indexed the other direction, because until now nothing asked it.
--
-- S2-API-11 asks it on every student detail: "which application did this
-- child come from?" That is one row out of a table that grows by an intake a
-- year forever, found by a column with no index on it - a sequential scan on
-- a page a school opens all day. The index is partial because the question is
-- only ever asked with a student id in hand, and rows at every stage before
-- `enrolled` have none: in a school mid-intake that is most of the table, and
-- excluding them keeps the index the size of the roll rather than the size of
-- the pipeline.
--
-- Unique, which is a constraint and not only a speed-up. One application
-- produces one child, and two applications pointing at the same student would
-- mean a child admitted twice - two fee structures, two parent logins, two
-- rows in every report that counts heads. The CHECK in 0013 could not say
-- this: it constrains each row on its own and cannot see the other one.
CREATE UNIQUE INDEX admission_application_student_idx
  ON admission_application (tenant_id, student_id)
  WHERE student_id IS NOT NULL;
