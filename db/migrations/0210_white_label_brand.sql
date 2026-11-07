-- White-label LMS: a customer's brand on the LMS site, from configuration.
-- S4-PUB-24, ADR-0026.
--
-- A white-label customer is a seller on the marketplace - a coaching centre, a
-- school selling its own courses - whose courses the LMS site shows under the
-- customer's own name, logo, colours and domain. The brand is configuration
-- the platform keeps about that seller, so it lives in the platform tenant,
-- like plans (0128): a seller's own login reads none of it, and the LMS
-- operator writes it under the white_label cell.
--
--   seller_tenant_id   the customer: whose courses the branded site lists
--   colours            four hex colours, {primary, deep, cta, ink}; the site
--                      mixes the rest from them, as it does from brand.learn
--   domain             the host the site answers for it, lowercase, unique
--                      across every brand. Changing it clears the proof.
--   verify_token       the value of the TXT record _campus-os.<domain> that
--                      proves the customer controls the domain
--   domain_verified_at the TXT record was seen. Until then nothing is served
--                      for the domain: an unproven name cannot borrow a brand.
--   show_marketplace   false (the default) lists only the customer's own
--                      courses; true lists the whole marketplace under it
--   state              active, or paused: a paused brand serves nothing
--
-- The public site reads a verified, active brand by host through the
-- platform tenant's id (app_platform_tenant, 0116) and that tenant's own row
-- level security - no new definer.

CREATE TABLE white_label_brand (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  seller_tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  name               text NOT NULL,
  logo_url           text,
  colours            jsonb NOT NULL,
  domain             text,
  verify_token       text NOT NULL,
  domain_verified_at timestamptz,
  show_marketplace   boolean NOT NULL DEFAULT false,
  state              text NOT NULL DEFAULT 'active',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT white_label_brand_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT white_label_brand_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- One brand per customer.
  CONSTRAINT white_label_brand_seller_unique UNIQUE (tenant_id, seller_tenant_id),
  -- One brand per host, ever: two brands cannot both claim learn.example.
  CONSTRAINT white_label_brand_domain_unique UNIQUE (domain),
  CONSTRAINT white_label_brand_name_present CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT white_label_brand_state CHECK (state IN ('active', 'paused')),
  -- A host name: lowercase labels of letters, digits and hyphens, at least two
  -- of them. No scheme, port, path or trailing dot.
  CONSTRAINT white_label_brand_domain_shape CHECK (
    domain IS NULL OR (
      length(domain) <= 253
      AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    )
  ),
  CONSTRAINT white_label_brand_logo_https CHECK (logo_url IS NULL OR logo_url ~ '^https://[^\s]{1,500}$'),
  CONSTRAINT white_label_brand_colours_shape CHECK (
    jsonb_typeof(colours) = 'object'
    AND colours ->> 'primary' ~ '^#[0-9A-F]{6}$'
    AND colours ->> 'deep' ~ '^#[0-9A-F]{6}$'
    AND colours ->> 'cta' ~ '^#[0-9A-F]{6}$'
    AND colours ->> 'ink' ~ '^#[0-9A-F]{6}$'
  ),
  -- A proof belongs to a domain: none without one.
  CONSTRAINT white_label_brand_verified_has_domain CHECK (domain_verified_at IS NULL OR domain IS NOT NULL)
);

CREATE TRIGGER white_label_brand_in_platform_tenant
  BEFORE INSERT ON white_label_brand
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE white_label_brand ENABLE ROW LEVEL SECURITY;
ALTER TABLE white_label_brand FORCE  ROW LEVEL SECURITY;
CREATE POLICY white_label_brand_isolation ON white_label_brand
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a brand that served pages is paused, not erased.
GRANT SELECT, INSERT, UPDATE ON white_label_brand TO campus_os_app;

-- ------------------------------------------------------------- the cell

-- white_label: R reads the brands, A creates and changes one and checks its
-- domain. The LMS operator's (S4-PLT-06); school support never holds it.
UPDATE tenant
   SET modules_enabled = modules_enabled || '["white_label"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'white_label';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'white_label', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'lms_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
