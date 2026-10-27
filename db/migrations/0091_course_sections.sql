/*
 * 0091: a course's playlist can be cut into named sections (S3-WEB-06).
 *
 * The playlist (0034) is one flat, ordered list, and the order is the only
 * structure it has. A creator building a course for a school library thinks in
 * sections - "1. Foundations", "2. Worked problems" - so the section is a
 * label on the lesson, not a table of its own.
 *
 * A label rather than a table, deliberately. A section table would need its own
 * positions, its own deferred ordering constraint, and a rule for what happens to
 * its lessons when it is emptied or removed - and the playlist replace
 * (PUT /v1/learning/courses/{id}/playlist) would stop being "the list is the
 * order". With a label, the order of the lessons is still the whole truth: a
 * section is a run of consecutive lessons that carry the same title, and
 * reordering sections is reordering those runs. The API refuses a title that
 * appears in two separate runs, so one section cannot be split in two by
 * accident.
 *
 * Nullable: every existing playlist stays as it is, unsectioned. No backfill.
 * course_item already carries tenant_id and its RLS policy, so this column
 * inherits both and nothing about isolation changes.
 */
ALTER TABLE course_item
  ADD COLUMN section_title text;

ALTER TABLE course_item
  ADD CONSTRAINT course_item_section_title_sane
  CHECK (
    section_title IS NULL
    OR (btrim(section_title) <> '' AND char_length(section_title) <= 120)
  );

COMMENT ON COLUMN course_item.section_title IS
  'The section this lesson sits in, or null when the course is not sectioned. A section is a run of consecutive lessons with the same title; the API refuses a title that appears in two runs.';
