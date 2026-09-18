-- A remark beside a mark.
--
-- Every paper register has a margin, and what goes in it is the half of the
-- record that explains the other half: "sick", "bus late", "left at 11 for a
-- dental appointment". Without somewhere to put that, a teacher marks a child
-- absent and the reason lives in their memory until the parent telephones.
--
-- On `attendance_mark` rather than in a table of its own. A remark has exactly
-- the lifetime of the mark it annotates - it is meaningless without one, it is
-- corrected when the mark is corrected, and it goes if the mark ever does. A
-- side table would be a join on every register read to fetch one short string,
-- plus a second row to keep in step with the first.
--
-- The table is partitioned by month, so this ALTER applies to the parent and
-- every partition under it; Postgres propagates a column addition and a check
-- constraint down without rewriting the rows.

ALTER TABLE attendance_mark
  ADD COLUMN note text,
  -- Long enough for a sentence, short enough that nobody keeps a case file in
  -- it. A remark that grows into a counsellor's notes is a remark that has
  -- escaped the field mask protecting counsellor_notes on the student.
  ADD CONSTRAINT attendance_mark_note_length
    CHECK (note IS NULL OR length(note) <= 280);

COMMENT ON COLUMN attendance_mark.note IS
  'Why the mark is what it is, in the teacher''s words. Not a counsellor note: those are field-masked on student.';
