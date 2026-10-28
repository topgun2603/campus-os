-- The language a course is taught in. S4-PUB-06.
--
-- The marketplace catalogue has had a language since 0167, to show and filter
-- by, but nothing upstream of it carried one: every approved course arrived as
-- 'en', the column's default. A creator teaching spoken Hindi or Kannada
-- grammar now says so while authoring, and approval copies it to the
-- catalogue entry beside the category (network-review.service.ts).
--
-- On the course rather than read off its lessons: a lesson's language is BCP 47
-- and decides captions (0045), and one Hindi course may well hold an English
-- worksheet. The course's is the one a learner chooses by. Same shape as the
-- catalogue's check, so the copy can never be refused there.
--
-- Existing rows take 'en', which is what the catalogue already said of them.

ALTER TABLE course
  ADD COLUMN language text NOT NULL DEFAULT 'en';

ALTER TABLE course
  ADD CONSTRAINT course_language_shape CHECK (language ~ '^[a-z]{2,3}$');

COMMENT ON COLUMN course.language IS
  'ISO 639 code the course is taught in. Copied to network_catalogue_entry.language on approval.';
