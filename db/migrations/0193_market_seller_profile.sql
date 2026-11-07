-- What a signed-out visitor sees of a creator: the public copy of their
-- profile, in the open learning tenant. S4-API-25.
--
-- 0192 let a creator write a bio, subjects and a photograph, but those live in
-- the creator's own tenant, which row level security keeps from everybody
-- else - the marketplace included. The catalogue already works this way: a
-- course's public facts are copied into network_catalogue_entry here, from the
-- seller's own request, and the shelf reads only the copy.
--
-- This is the same for the person: one row per seller, written by the API in
-- the open tenant each time the creator saves their profile or photograph. It
-- holds only what the creator chose to show learners. The legal name, state,
-- phone and KYC never come here.
--
-- The photograph's key still names the creator's tenant (it is their object).
-- The public read checks that prefix against seller_tenant_id before it opens
-- anything, so a row can only ever serve its own seller's face.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds market_seller_profile, empty. A creator who saved before this
--     migration is copied the next time they save; until then their teacher
--     page shows their name and courses, as it did.

CREATE TABLE market_seller_profile (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  display_name        text NOT NULL,
  bio                 text,
  subjects            text[] NOT NULL DEFAULT '{}',
  photo_key           text,
  photo_content_type  text,
  photo_updated_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_seller_profile_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_seller_profile_display_name_present
    CHECK (btrim(display_name) <> '' AND length(display_name) <= 120),
  CONSTRAINT market_seller_profile_bio_length CHECK (bio IS NULL OR length(bio) <= 600),
  CONSTRAINT market_seller_profile_subjects_bounded CHECK (cardinality(subjects) <= 8),
  CONSTRAINT market_seller_profile_photo_pair CHECK ((photo_key IS NULL) = (photo_content_type IS NULL)),
  -- The seller's own object, never another tenant's.
  CONSTRAINT market_seller_profile_photo_owned
    CHECK (photo_key IS NULL OR photo_key LIKE seller_tenant_id::text || '/%'),
  CONSTRAINT market_seller_profile_one_per_seller UNIQUE (tenant_id, seller_tenant_id)
);

CREATE TRIGGER market_seller_profile_set_updated_at BEFORE UPDATE ON market_seller_profile
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER market_seller_profile_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_seller_profile
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_seller_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_seller_profile FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_seller_profile_isolation ON market_seller_profile
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a seller who leaves is delisted, and their page goes with their courses.
GRANT SELECT, INSERT, UPDATE ON market_seller_profile TO campus_os_app;

COMMENT ON TABLE market_seller_profile IS
  'The public copy of a creator''s profile, in the open tenant (S4-API-25): what the teacher page shows.';
