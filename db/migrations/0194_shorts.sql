-- Shorts: a creator's free vertical clips, and the shape of every video.
-- S4-API-26, ADR-0024.
--
-- **The shape of a video.** The provider's ready event now reports the
-- video's width and height, and content_video keeps them. A short must be
-- taller than it is wide; a course lesson may be either, and the player frames
-- a vertical one (S4-PUB-12). NULL until the asset is ready, and for any video
-- that was ready before this migration.
--
-- **A short** is a library video of the creator's (content_item, kind video),
-- so the bytes travel the lesson pipeline unchanged - Mux direct upload, the
-- signed webhook, the processing states - with creator_short beside it
-- holding what makes it a short: the caption, the course of the creator's own
-- it points to, and where it stands in review. Creators only: the row is
-- kind-checked to a creator tenant.
--
-- Whether the clip qualifies (vertical, at most 60 seconds) is decided when
-- it is submitted, from what the provider measured, not from what the browser
-- claimed. A clip that does not qualify is never submitted.
--
-- **The public copy.** Submitting writes market_short in the open learning
-- tenant, as a course is copied into network_catalogue_entry: what the feed
-- may show and nothing else, pending until a platform operator decides
-- (S4-API-27). The playback id is copied so the public route can sign a
-- token for a listed short without reading the creator's tenant; it plays
-- nothing without that token.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds two nullable columns to content_video.
--   * Adds creator_short and market_short, empty.

ALTER TABLE content_video
  ADD COLUMN width  int,
  ADD COLUMN height int,
  ADD CONSTRAINT content_video_dimensions_positive
    CHECK ((width IS NULL AND height IS NULL) OR (width > 0 AND height > 0));

COMMENT ON COLUMN content_video.width IS
  'The video''s width in pixels, from the provider''s ready event. NULL until ready.';

-- ------------------------------------------------------------ creator_short

CREATE TABLE creator_short (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  content_item_id    uuid NOT NULL,
  caption            text NOT NULL,
  course_id          uuid,
  status             text NOT NULL DEFAULT 'draft',
  review_note        text,
  submitted_at       timestamptz,
  decided_at         timestamptz,
  created_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT creator_short_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT creator_short_item_same_tenant
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id) ON DELETE RESTRICT,
  -- Only a course of the creator's own: the key carries the tenant.
  CONSTRAINT creator_short_course_same_tenant
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE SET NULL (course_id),
  CONSTRAINT creator_short_caption_present CHECK (btrim(caption) <> '' AND length(caption) <= 300),
  CONSTRAINT creator_short_status_known
    CHECK (status IN ('draft', 'in_review', 'listed', 'rejected', 'withdrawn', 'delisted')),
  CONSTRAINT creator_short_one_per_item UNIQUE (tenant_id, content_item_id),
  CONSTRAINT creator_short_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX creator_short_tenant_created_idx ON creator_short (tenant_id, created_at DESC);

CREATE TRIGGER creator_short_set_updated_at BEFORE UPDATE ON creator_short
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER creator_short_in_creator_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON creator_short
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('creator');

ALTER TABLE creator_short ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_short FORCE  ROW LEVEL SECURITY;
CREATE POLICY creator_short_isolation ON creator_short
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON creator_short TO campus_os_app;

COMMENT ON TABLE creator_short IS
  'A creator''s short (ADR-0024): a library video, its caption, an optional course of theirs, and its review state.';

-- ------------------------------------------------------------- market_short

CREATE TABLE market_short (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  seller_short_id     uuid NOT NULL,
  seller_name         text NOT NULL,
  seller_course_id    uuid,
  caption             text NOT NULL,
  playback_id         text NOT NULL,
  duration_seconds    int NOT NULL,
  width               int NOT NULL,
  height              int NOT NULL,
  status              text NOT NULL DEFAULT 'pending',
  review_note         text,
  submitted_at        timestamptz NOT NULL DEFAULT now(),
  submitted_by_label  text NOT NULL,
  decided_at          timestamptz,
  decided_by_label    text,
  listed_at           timestamptz,
  view_count          bigint NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_short_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_short_caption_present CHECK (btrim(caption) <> '' AND length(caption) <= 300),
  -- What ADR-0024 says a short is, held here as well as checked on submit.
  CONSTRAINT market_short_vertical CHECK (height > width),
  CONSTRAINT market_short_short CHECK (duration_seconds BETWEEN 1 AND 60),
  CONSTRAINT market_short_status_known
    CHECK (status IN ('pending', 'listed', 'rejected', 'withdrawn', 'delisted')),
  CONSTRAINT market_short_one_per_seller_short UNIQUE (tenant_id, seller_tenant_id, seller_short_id)
);

CREATE INDEX market_short_feed_idx ON market_short (tenant_id, status, listed_at DESC, id);

CREATE TRIGGER market_short_set_updated_at BEFORE UPDATE ON market_short
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER market_short_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_short
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_short ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_short FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_short_isolation ON market_short
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a withdrawn or delisted short stays, with the decision that ended it.
GRANT SELECT, INSERT, UPDATE ON market_short TO campus_os_app;

COMMENT ON TABLE market_short IS
  'The public copy of a submitted short, in the open tenant (ADR-0024). The feed reads only listed rows.';
