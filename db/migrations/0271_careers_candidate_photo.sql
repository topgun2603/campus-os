-- A candidate's photograph, 2026-11-08. S4-API-56.
--
--   Owner: "in career section, we need to give upload option to upload the
--   photo of the applicant". Optional. The candidate uploads it on the
--   profile; the API stores only a re-encoded copy (no EXIF, no GPS), so
--   what the object store holds is the picture and nothing a phone wrote
--   into it.
--
--   Applying copies the key onto the application, beside the resume's: the
--   school sees the face that was sent, and a later change or removal reaches
--   only later applications. The guard (0270) already holds every column it
--   does not name as what an applicant sent, so the copy cannot be edited.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds three nullable columns to careers_candidate and two to
--     careers_application. No row changes; nobody has a photograph yet.

ALTER TABLE careers_candidate
  ADD COLUMN photo_key        text,
  ADD COLUMN photo_type       text,
  ADD COLUMN photo_updated_at timestamptz,
  ADD CONSTRAINT careers_candidate_photo_type
    CHECK (photo_type IS NULL OR photo_type IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT careers_candidate_photo_whole
    CHECK ((photo_key IS NULL) = (photo_type IS NULL) AND (photo_key IS NULL) = (photo_updated_at IS NULL));

ALTER TABLE careers_application
  ADD COLUMN photo_key  text,
  ADD COLUMN photo_type text,
  ADD CONSTRAINT careers_application_photo_type
    CHECK (photo_type IS NULL OR photo_type IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT careers_application_photo_whole
    CHECK ((photo_key IS NULL) = (photo_type IS NULL));

COMMENT ON COLUMN careers_candidate.photo_key IS
  'The candidate''s photograph, re-encoded with no metadata, in the open tenant''s prefix. Optional. S4-API-56.';
COMMENT ON COLUMN careers_application.photo_key IS
  'The photograph as it was when the candidate applied. Read by the school through the application. S4-API-56.';
