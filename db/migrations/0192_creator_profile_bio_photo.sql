-- A creator edits their own profile: a bio, the subjects they teach and a
-- photograph. S4-PUB-09.
--
-- 0156 gave creator_profile the display name, legal name and GST state, all
-- set at sign-up and read-only since. The studio's Profile page now edits the
-- display name and adds the three things a learner chooses a teacher by.
--
-- The photograph is stored as a student's is (0019): the bytes in the file
-- store under a tenant-prefixed key, the row holding the key and its type.
-- Replacing it writes a new object and removes the old one after the row has
-- moved, so a failed UPDATE never leaves the profile naming a missing file.
--
-- These stay in the creator tenant. Showing them on the public teacher page
-- means copying them into the open learning tenant's catalogue, which is a
-- follow-up item; nothing here is readable by a signed-out visitor.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds four nullable columns and an empty-array default to creator_profile.
--     Existing rows read as "no bio, no subjects, no photo".
--   * No policy or grant changes: 0156's isolation policy and UPDATE grant
--     already cover the new columns.

ALTER TABLE creator_profile
  ADD COLUMN bio                text,
  ADD COLUMN subjects           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN photo_key          text,
  ADD COLUMN photo_content_type text,
  ADD COLUMN photo_updated_at   timestamptz;

ALTER TABLE creator_profile
  ADD CONSTRAINT creator_profile_bio_length
    CHECK (bio IS NULL OR (btrim(bio) <> '' AND length(bio) <= 600)),
  ADD CONSTRAINT creator_profile_subjects_bounded
    CHECK (cardinality(subjects) <= 8),
  -- A key and its type arrive together and leave together.
  ADD CONSTRAINT creator_profile_photo_pair
    CHECK ((photo_key IS NULL) = (photo_content_type IS NULL)),
  ADD CONSTRAINT creator_profile_photo_type
    CHECK (photo_content_type IS NULL OR photo_content_type IN ('image/jpeg', 'image/png', 'image/webp'));

COMMENT ON COLUMN creator_profile.bio IS
  'A short introduction for learners, at most 600 characters. Null: none yet.';
COMMENT ON COLUMN creator_profile.subjects IS
  'What the creator teaches, at most eight labels of up to 40 characters (the API trims and checks each).';
COMMENT ON COLUMN creator_profile.photo_key IS
  'The file store key of the creator''s photograph, tenant-prefixed. Null: no photograph.';
