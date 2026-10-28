-- Creators author and submit courses outside a school (S4-API-14, ADR-0020).
--
-- The authoring, video and network-submission code already works from any
-- tenant (ADR-0020 section 2). What a creator adds is a category the course
-- belongs to, and a platform reviewer needs to see who is selling.
--
--   course.category_slug               chosen during authoring; the seller's own
--                                      tenant cannot hold a foreign key to the
--                                      open tenant's market_category, so the API
--                                      checks it there, and the catalogue copy
--                                      (0167) carries the real foreign key.
--   network_review.seller_kind         school | creator, so the queue can filter
--   network_catalogue_entry.seller_kind  the same, on the shelf

ALTER TABLE course
  ADD COLUMN category_slug text,
  ADD CONSTRAINT course_category_slug_shape
    CHECK (category_slug IS NULL OR category_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

COMMENT ON COLUMN course.category_slug IS
  'The marketplace category (market_category.slug in the open tenant). Optional for a school; a creator names one before submitting.';

ALTER TABLE network_review
  ADD COLUMN seller_kind text NOT NULL DEFAULT 'school',
  ADD CONSTRAINT network_review_seller_kind_known CHECK (seller_kind IN ('school', 'creator'));

ALTER TABLE network_catalogue_entry
  ADD COLUMN seller_kind text NOT NULL DEFAULT 'school',
  ADD CONSTRAINT network_catalogue_entry_seller_kind_known CHECK (seller_kind IN ('school', 'creator'));

CREATE INDEX network_review_seller_kind_idx
  ON network_review (tenant_id, seller_kind, decision, submitted_at);
