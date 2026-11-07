-- Products worth buying: images, a description, specifications, a category
-- from the marketplace's full list, variants with their own stock and price,
-- stock on the SKU, and bulk price tiers. S4-MKT-05 (META-91), ADR-0022.
--
-- Every new table lives where vendor_sku lives - the PLATFORM tenant - and is
-- isolated by the same row level security. A school, and the open storefront,
-- read them through the API in a transaction scoped to the platform tenant,
-- filtered to approved vendors and active SKUs; nothing is copied anywhere.
--
-- Two rules are the database's and not only the API's:
--
--   * Stock never goes below zero, on a SKU or on a variant (CHECK).
--   * A bulk tier never prices a unit above the SKU's base price. A tier is
--     checked against its SKU when it is written, and a SKU's price is checked
--     against its tiers when the price changes (triggers raising
--     check_violation, invoker's rights, the caller's tenant only).

-- ---------------------------------------------------------------- categories

-- The marketplace sells to schools as well as to parents (META-91), so the
-- list grows from what a parent buys to what a school buys. A vendor still
-- lists only in the categories its KYC names.
ALTER TABLE vendor DROP CONSTRAINT vendor_categories_known;
ALTER TABLE vendor ADD CONSTRAINT vendor_categories_known CHECK (
  categories <@ ARRAY['lab_science', 'sports', 'furniture', 'stationery', 'uniforms', 'books', 'tech',
                      'housekeeping']::text[]);

ALTER TABLE vendor_sku DROP CONSTRAINT vendor_sku_category_known;
ALTER TABLE vendor_sku ADD CONSTRAINT vendor_sku_category_known CHECK (
  category IN ('lab_science', 'sports', 'furniture', 'stationery', 'uniforms', 'books', 'tech', 'housekeeping'));

-- ------------------------------------------------------------ vendor_sku detail

/*
 * The description is plain text. Specifications are an ordered list of
 * {"name": ..., "value": ...} pairs - ordered because a seller puts the
 * material before the care instructions, and a jsonb object would not keep
 * that. The stock is the SKU's own, for a SKU sold without variants; a SKU
 * with variants is stocked per variant.
 */
ALTER TABLE vendor_sku
  ADD COLUMN description    text,
  ADD COLUMN specifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN stock          int NOT NULL DEFAULT 0,
  ADD CONSTRAINT vendor_sku_description_length CHECK (description IS NULL OR char_length(description) <= 5000),
  ADD CONSTRAINT vendor_sku_specifications_list CHECK (
    jsonb_typeof(specifications) = 'array' AND jsonb_array_length(specifications) <= 40),
  ADD CONSTRAINT vendor_sku_stock_not_negative CHECK (stock >= 0 AND stock <= 1000000),
  -- So a child row can name its SKU, its vendor and its tenant at once.
  ADD CONSTRAINT vendor_sku_tenant_vendor_key UNIQUE (tenant_id, vendor_id, id);

-- ------------------------------------------------------------ vendor_sku_image

/*
 * A photograph of a SKU. The bytes are in the file store (StorageModule), as a
 * creator's photograph is, under a key that begins with the platform tenant;
 * this row names the key. Re-encoded before it is stored, so no EXIF survives.
 * Ordered by position; one of them is the cover. Alt text is required: the
 * storefront is read by screen readers too.
 */
CREATE TABLE vendor_sku_image (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  vendor_id     uuid NOT NULL,
  sku_id        uuid NOT NULL,
  position      int NOT NULL,
  is_cover      boolean NOT NULL DEFAULT false,
  alt_text      text NOT NULL,
  object_key    text NOT NULL,
  content_type  text NOT NULL,
  bytes         int NOT NULL,
  width         int NOT NULL,
  height        int NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_sku_image_sku_fk
    FOREIGN KEY (tenant_id, vendor_id, sku_id) REFERENCES vendor_sku (tenant_id, vendor_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_image_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- Deferred, so a reorder can pass through a moment where two rows share a place.
  CONSTRAINT vendor_sku_image_position_once UNIQUE (sku_id, position) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT vendor_sku_image_key_once UNIQUE (object_key),
  CONSTRAINT vendor_sku_image_position_range CHECK (position BETWEEN 0 AND 7),
  CONSTRAINT vendor_sku_image_alt_present CHECK (btrim(alt_text) <> '' AND char_length(alt_text) <= 200),
  CONSTRAINT vendor_sku_image_type CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT vendor_sku_image_bytes CHECK (bytes > 0 AND bytes <= 5242880),
  CONSTRAINT vendor_sku_image_size CHECK (width > 0 AND height > 0),
  -- The key begins with the row's own tenant; a key into another tenant's files is no image.
  CONSTRAINT vendor_sku_image_key_in_tenant CHECK (starts_with(object_key, tenant_id::text || '/'))
);

CREATE UNIQUE INDEX vendor_sku_image_one_cover ON vendor_sku_image (sku_id) WHERE is_cover;
CREATE INDEX vendor_sku_image_sku_idx ON vendor_sku_image (sku_id, position);

CREATE TRIGGER vendor_sku_image_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_sku_image
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_sku_image_touch BEFORE UPDATE ON vendor_sku_image
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------- vendor_sku_variant

/*
 * A size, a colour, or both, of one SKU: its own stock, and its own price
 * when it differs from the SKU's (a larger blazer costs more). A variant with
 * no price is sold at the SKU's.
 */
CREATE TABLE vendor_sku_variant (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  vendor_id         uuid NOT NULL,
  sku_id            uuid NOT NULL,
  size              text,
  colour            text,
  stock             int NOT NULL DEFAULT 0,
  unit_price_paise  bigint,
  position          int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_sku_variant_sku_fk
    FOREIGN KEY (tenant_id, vendor_id, sku_id) REFERENCES vendor_sku (tenant_id, vendor_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_variant_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_variant_named CHECK (
    nullif(btrim(size), '') IS NOT NULL OR nullif(btrim(colour), '') IS NOT NULL),
  CONSTRAINT vendor_sku_variant_lengths CHECK (
    coalesce(char_length(size), 0) <= 40 AND coalesce(char_length(colour), 0) <= 40),
  CONSTRAINT vendor_sku_variant_stock_not_negative CHECK (stock >= 0 AND stock <= 1000000),
  CONSTRAINT vendor_sku_variant_price_positive CHECK (
    unit_price_paise IS NULL OR (unit_price_paise > 0 AND unit_price_paise <= 10000000)),
  CONSTRAINT vendor_sku_variant_position_range CHECK (position BETWEEN 0 AND 99)
);

CREATE UNIQUE INDEX vendor_sku_variant_once
  ON vendor_sku_variant (sku_id, lower(coalesce(btrim(size), '')), lower(coalesce(btrim(colour), '')));

CREATE TRIGGER vendor_sku_variant_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_sku_variant
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_sku_variant_touch BEFORE UPDATE ON vendor_sku_variant
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------- vendor_sku_price_tier

/*
 * A bulk price: from this many units on one order, each unit is this taxable
 * price. A school buying forty lab coats pays the forty-unit price.
 */
CREATE TABLE vendor_sku_price_tier (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  vendor_id         uuid NOT NULL,
  sku_id            uuid NOT NULL,
  min_quantity      int NOT NULL,
  unit_price_paise  bigint NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_sku_price_tier_sku_fk
    FOREIGN KEY (tenant_id, vendor_id, sku_id) REFERENCES vendor_sku (tenant_id, vendor_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_price_tier_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_price_tier_once UNIQUE (sku_id, min_quantity),
  CONSTRAINT vendor_sku_price_tier_quantity CHECK (min_quantity BETWEEN 2 AND 100000),
  CONSTRAINT vendor_sku_price_tier_price_positive CHECK (unit_price_paise > 0)
);

CREATE TRIGGER vendor_sku_price_tier_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_sku_price_tier
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

/* A tier never prices a unit above its SKU's base price. */
CREATE FUNCTION vendor_sku_price_tier_below_base() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  base bigint;
BEGIN
  SELECT unit_price_paise INTO base FROM vendor_sku WHERE id = NEW.sku_id;
  IF base IS NOT NULL AND NEW.unit_price_paise > base THEN
    RAISE EXCEPTION 'A bulk tier (% paise from % units) prices above the base price (% paise)',
      NEW.unit_price_paise, NEW.min_quantity, base
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vendor_sku_price_tier_below_base';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_sku_price_tier_below_base
  BEFORE INSERT OR UPDATE ON vendor_sku_price_tier
  FOR EACH ROW EXECUTE FUNCTION vendor_sku_price_tier_below_base();

/* And the base price never drops below a tier the SKU already has. */
CREATE FUNCTION vendor_sku_base_above_tiers() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  highest bigint;
BEGIN
  SELECT max(unit_price_paise) INTO highest FROM vendor_sku_price_tier WHERE sku_id = NEW.id;
  IF highest IS NOT NULL AND highest > NEW.unit_price_paise THEN
    RAISE EXCEPTION 'The base price (% paise) is below a bulk tier (% paise); lower the tiers first',
      NEW.unit_price_paise, highest
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vendor_sku_price_tier_below_base';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER vendor_sku_base_above_tiers
  AFTER UPDATE OF unit_price_paise ON vendor_sku
  FOR EACH ROW EXECUTE FUNCTION vendor_sku_base_above_tiers();

-- ---------------------------------------------------------------------- RLS

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['vendor_sku_image', 'vendor_sku_variant', 'vendor_sku_price_tier'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO campus_os_app
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      relation || '_isolation', relation);
  END LOOP;
END;
$$;

-- An image, a variant and a tier are details of a SKU that the seller may take
-- away; the SKU itself is never deleted. No order names any of them yet - when
-- one does (S4-MKT-06), its foreign key will keep an ordered variant.
GRANT SELECT, INSERT, UPDATE, DELETE ON vendor_sku_image, vendor_sku_variant, vendor_sku_price_tier
  TO campus_os_app;

COMMENT ON TABLE vendor_sku_image IS
  'A photograph of a SKU: ordered, one cover, alt text; the bytes in the file store. Platform tenant. S4-MKT-05.';
COMMENT ON TABLE vendor_sku_variant IS
  'A size and/or colour of a SKU, with its own stock and optional price. Platform tenant. S4-MKT-05.';
COMMENT ON TABLE vendor_sku_price_tier IS
  'A bulk price of a SKU: from a quantity, a unit price never above the base. Platform tenant. S4-MKT-05.';
