-- Text lessons (S4-API-31, META-76).
--
-- Owner decision 2026-10-29: a course holds written lessons as well as films
-- and files. A text lesson is a library item of a new kind, text, whose body
-- is sanitised Markdown kept here rather than in the file store - it is read
-- whole, searched, and versioned on every edit. Its pictures are the lesson's
-- own uploads, each an object in the file store under the lesson's key; the
-- body names them as image:<id>, never by an address anybody else controls.

ALTER TABLE content_item DROP CONSTRAINT content_item_kind_known;
ALTER TABLE content_item
  ADD CONSTRAINT content_item_kind_known
  CHECK (kind IN ('video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text'));

-- ------------------------------------------------------------------ body

CREATE TABLE content_text (
  tenant_id        uuid NOT NULL,
  content_item_id  uuid NOT NULL,

  body             text NOT NULL,
  -- One more on every edit: a reviewed lesson that changes is a new version.
  version          int NOT NULL DEFAULT 1,
  -- Words, for the course page's reading time.
  word_count       int NOT NULL DEFAULT 0,

  updated_by_user_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, content_item_id),
  CONSTRAINT content_text_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT content_text_editor_fk
    FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (updated_by_user_id),
  -- 100,000 characters is a long chapter; past it is a book, or a paste gone wrong.
  CONSTRAINT content_text_body_size CHECK (char_length(body) BETWEEN 1 AND 100000),
  CONSTRAINT content_text_version_positive CHECK (version >= 1),
  CONSTRAINT content_text_word_count_sane CHECK (word_count >= 0)
);

CREATE TRIGGER content_text_touch BEFORE UPDATE ON content_text
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- images

CREATE TABLE content_text_image (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  content_item_id  uuid NOT NULL,

  media_key        text NOT NULL,
  content_type     text NOT NULL,
  byte_size        int NOT NULL,

  created_by_user_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT content_text_image_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT content_text_image_creator_fk
    FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (created_by_user_id),
  CONSTRAINT content_text_image_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT content_text_image_key_unique UNIQUE (media_key),
  CONSTRAINT content_text_image_type_known
    CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  CONSTRAINT content_text_image_size_sane CHECK (byte_size BETWEEN 1 AND 5242880)
);

CREATE INDEX content_text_image_by_item ON content_text_image (tenant_id, content_item_id);

-- -------------------------------------------------------------------- RLS

ALTER TABLE content_text       ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_text       FORCE  ROW LEVEL SECURITY;
ALTER TABLE content_text_image ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_text_image FORCE  ROW LEVEL SECURITY;

CREATE POLICY content_text_isolation ON content_text
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY content_text_image_isolation ON content_text_image
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON content_text TO campus_os_app;
GRANT SELECT, INSERT, DELETE ON content_text_image TO campus_os_app;

COMMENT ON TABLE content_text IS
  'A text lesson''s body: sanitised Markdown, versioned on edit. S4-API-31.';
COMMENT ON TABLE content_text_image IS
  'A picture a text lesson shows, uploaded with it; the body names it as image:<id>. S4-API-31.';
