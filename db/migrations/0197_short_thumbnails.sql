-- A short's thumbnail: a frame of the clip, or a cover the creator uploads.
-- S4-API-29, ADR-0024.
--
-- The feed shows the thumbnail before a short plays, so it is part of what is
-- reviewed. Like the caption, it can change only while the short is a draft,
-- rejected or withdrawn, and it travels into the public copy on submit.
--
-- **A frame.** thumbnail_seconds is the point in the clip to take it from,
-- 1 second unless chosen. The provider renders it on request from a signed
-- token, as it plays the video; nothing is stored.
--
-- **A cover.** An uploaded image takes precedence over the frame. It is
-- stored as a profile photograph is (0192): bytes in the file store under the
-- creator's tenant prefix, the row holding the key. The public copy names the
-- same object, and the check below keeps it the seller's own.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds the thumbnail time (default 1) and three nullable cover columns to
--     creator_short and market_short. Existing shorts take a frame at 1 s.

ALTER TABLE creator_short
  ADD COLUMN thumbnail_seconds  numeric(6, 2) NOT NULL DEFAULT 1,
  ADD COLUMN cover_key          text,
  ADD COLUMN cover_content_type text,
  ADD COLUMN cover_updated_at   timestamptz,
  ADD CONSTRAINT creator_short_thumbnail_in_clip CHECK (thumbnail_seconds >= 0 AND thumbnail_seconds <= 120),
  ADD CONSTRAINT creator_short_cover_pair CHECK ((cover_key IS NULL) = (cover_content_type IS NULL)),
  ADD CONSTRAINT creator_short_cover_type
    CHECK (cover_content_type IS NULL OR cover_content_type IN ('image/jpeg', 'image/png', 'image/webp'));

ALTER TABLE market_short
  ADD COLUMN thumbnail_seconds  numeric(6, 2) NOT NULL DEFAULT 1,
  ADD COLUMN cover_key          text,
  ADD COLUMN cover_content_type text,
  ADD COLUMN cover_updated_at   timestamptz,
  ADD CONSTRAINT market_short_thumbnail_in_clip CHECK (thumbnail_seconds >= 0 AND thumbnail_seconds <= 120),
  ADD CONSTRAINT market_short_cover_pair CHECK ((cover_key IS NULL) = (cover_content_type IS NULL)),
  ADD CONSTRAINT market_short_cover_owned
    CHECK (cover_key IS NULL OR cover_key LIKE seller_tenant_id::text || '/%');

COMMENT ON COLUMN creator_short.thumbnail_seconds IS
  'Where in the clip the thumbnail frame is taken from, unless a cover is uploaded.';
COMMENT ON COLUMN creator_short.cover_key IS
  'An uploaded cover image in the file store, tenant-prefixed. It takes precedence over the frame.';
