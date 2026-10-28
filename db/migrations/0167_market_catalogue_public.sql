-- The marketplace catalogue, readable without signing in (S4-API-17, ADR-0020).
--
-- The marketplace site renders home, search and course pages on the server for
-- search engines, so it reads the catalogue signed out. The catalogue is
-- already a projection in the open tenant (0094's network_catalogue_entry), so
-- no policy here reaches another tenant's rows: the API reads the open tenant
-- by its own id, and every table below is `tenant_id = app_current_tenant_id()`.
--
-- This adds what a public page needs and a signed-in shelf did not:
--
--   a slug              a stable, readable address for the course and its seller
--   a category          a small taxonomy, which S4-PAY-02's category scope reads
--   a language          to filter by
--   search              Postgres full text plus trigram similarity

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ------------------------------------------------------------ categories

CREATE TABLE market_category (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  slug        text NOT NULL,
  name        text NOT NULL,
  ordinal     int  NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_category_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_category_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT market_category_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT market_category_slug_unique UNIQUE (tenant_id, slug),
  CONSTRAINT market_category_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER market_category_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_category
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_category ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_category FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_category_isolation ON market_category
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- Categories are curated by us; the app reads them and never deletes.
GRANT SELECT, INSERT, UPDATE ON market_category TO ai_school_app;

COMMENT ON TABLE market_category IS
  'The marketplace''s category taxonomy, in the open tenant. A flat list curated by the platform.';

INSERT INTO market_category (tenant_id, branch_id, slug, name, ordinal)
SELECT t.id, b.id, c.slug, c.name, c.ordinal
  FROM tenant t
  JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
  CROSS JOIN (VALUES
    ('school-subjects',   'School subjects',        10),
    ('exam-preparation',  'Exam preparation',       20),
    ('languages',         'Languages',              30),
    ('coding-technology', 'Coding and technology',  40),
    ('arts-music',        'Arts and music',         50),
    ('skills-careers',    'Skills and careers',     60)
  ) AS c (slug, name, ordinal)
 WHERE t.kind = 'open'
ON CONFLICT DO NOTHING;

-- -------------------------------------------------- the entry, made public

ALTER TABLE network_catalogue_entry
  ADD COLUMN slug          text,
  ADD COLUMN seller_slug   text,
  ADD COLUMN category_slug text,
  ADD COLUMN language      text NOT NULL DEFAULT 'en';

/*
 * A readable, stable address. The course slug is the title's words plus six
 * characters of the entry's id, so two courses of one title never collide and
 * a retitle does not move the address (the slug is set once, on insert). A
 * seller keeps one slug across all their entries.
 */
CREATE FUNCTION market_slugify(p_text text) RETURNS text
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT coalesce(
    nullif(
      btrim(left(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'), 60), '-'),
      ''),
    'item');
$$;

CREATE FUNCTION network_catalogue_entry_slugs() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := market_slugify(NEW.title) || '-' || right(replace(NEW.id::text, '-', ''), 6);
  END IF;
  IF NEW.seller_slug IS NULL THEN
    SELECT e.seller_slug INTO NEW.seller_slug
      FROM network_catalogue_entry e
     WHERE e.tenant_id = NEW.tenant_id AND e.seller_tenant_id = NEW.seller_tenant_id
       AND e.seller_slug IS NOT NULL
     LIMIT 1;
    IF NEW.seller_slug IS NULL THEN
      NEW.seller_slug := market_slugify(NEW.seller_name) || '-'
                         || left(md5(NEW.seller_tenant_id::text), 6);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER network_catalogue_entry_slugs
  BEFORE INSERT ON network_catalogue_entry
  FOR EACH ROW EXECUTE FUNCTION network_catalogue_entry_slugs();

-- Entries listed before this file get theirs now (the trigger is insert-only).
UPDATE network_catalogue_entry
   SET slug = market_slugify(title) || '-' || right(replace(id::text, '-', ''), 6)
 WHERE slug IS NULL;
UPDATE network_catalogue_entry e
   SET seller_slug = market_slugify(e.seller_name) || '-' || left(md5(e.seller_tenant_id::text), 6)
 WHERE e.seller_slug IS NULL;

ALTER TABLE network_catalogue_entry
  ALTER COLUMN slug SET NOT NULL,
  ALTER COLUMN seller_slug SET NOT NULL,
  ADD CONSTRAINT network_catalogue_entry_slug_shape CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT network_catalogue_entry_seller_slug_shape
    CHECK (seller_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT network_catalogue_entry_language_shape CHECK (language ~ '^[a-z]{2,3}$'),
  ADD CONSTRAINT network_catalogue_entry_slug_unique UNIQUE (tenant_id, slug),
  ADD CONSTRAINT network_catalogue_entry_category_same_tenant
    FOREIGN KEY (tenant_id, category_slug) REFERENCES market_category (tenant_id, slug)
    ON DELETE RESTRICT;

CREATE INDEX network_catalogue_entry_category_idx
  ON network_catalogue_entry (tenant_id, category_slug, status);
CREATE INDEX network_catalogue_entry_seller_slug_idx
  ON network_catalogue_entry (tenant_id, seller_slug);

-- ---------------------------------------------------------------- search

ALTER TABLE network_catalogue_entry
  ADD COLUMN search_tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(summary, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(subject_label, '') || ' ' || coalesce(class_label, '')), 'C') ||
    setweight(to_tsvector('simple', coalesce(seller_name, '')), 'D')
  ) STORED;

CREATE INDEX network_catalogue_entry_search_idx
  ON network_catalogue_entry USING gin (search_tsv);
CREATE INDEX network_catalogue_entry_title_trgm_idx
  ON network_catalogue_entry USING gin (title gin_trgm_ops);

COMMENT ON COLUMN network_catalogue_entry.slug IS
  'The public address of the course. Set once on insert, so a retitle does not break a shared link.';
COMMENT ON COLUMN network_catalogue_entry.category_slug IS
  'The marketplace category (market_category). Null until the seller or reviewer picks one.';
