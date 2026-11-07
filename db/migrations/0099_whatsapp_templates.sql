/*
 * 0099: the WhatsApp Business template registry (S3-MOB-10).
 *
 * WhatsApp only lets a business start a conversation with a template its
 * provider has approved, and in India the same wording is usually also on the
 * DLT register as an SMS template. So a template here is a name, a language,
 * the wording with numbered variables, and the ids the approvals produced:
 *
 *   bsp_template_name   what the provider (Meta, directly or through a BSP)
 *                       calls it. Null until approved: nothing is sent.
 *   dlt_template_id     the DLT-style id recorded against it, when the
 *                       wording is also registered as an SMS template.
 *
 * The provider is deliberately not named anywhere in the schema: switching BSP
 * changes `bsp_template_name` values and one adapter, not this table.
 *
 * A row is a school's. The code carries the wording a school is offered
 * (notifications/templates.ts) and puts it here the first time it is needed,
 * with no provider name - listed as not yet usable, which is what is true.
 */
CREATE TABLE whatsapp_template (
  id                 uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  key                text NOT NULL,
  language           text NOT NULL,
  name               text NOT NULL,
  -- Meta's own placeholders, {{1}}, {{2}}, numbered from 1.
  body               text NOT NULL,
  -- Names for the numbered variables, in order.
  variables          text[] NOT NULL,
  category           text NOT NULL DEFAULT 'utility',
  bsp_template_name  text,
  dlt_template_id    text,
  status             text NOT NULL DEFAULT 'draft',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT whatsapp_template_pkey PRIMARY KEY (id),
  CONSTRAINT whatsapp_template_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT whatsapp_template_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT whatsapp_template_one_per_language UNIQUE (tenant_id, key, language),
  CONSTRAINT whatsapp_template_language_known CHECK (language IN ('en', 'hi')),
  CONSTRAINT whatsapp_template_category_known
    CHECK (category IN ('utility', 'authentication', 'marketing')),
  CONSTRAINT whatsapp_template_status_known
    CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
  CONSTRAINT whatsapp_template_text_present
    CHECK (btrim(key) <> '' AND btrim(name) <> '' AND btrim(body) <> ''),
  -- An approved template names itself to the provider.
  CONSTRAINT whatsapp_template_approved_is_named
    CHECK (status <> 'approved' OR btrim(coalesce(bsp_template_name, '')) <> ''),
  -- One name per numbered placeholder in the wording.
  CONSTRAINT whatsapp_template_variables_match
    CHECK (cardinality(variables)
           = cardinality(regexp_split_to_array(body, '\{\{[0-9]+\}\}')) - 1)
);

COMMENT ON TABLE whatsapp_template IS
  'The wording a school sends over WhatsApp Business, per language, with the provider''s approved name and the DLT-style id recorded against it. Nothing is sent from a template with no provider name.';

CREATE TRIGGER whatsapp_template_touch BEFORE UPDATE ON whatsapp_template
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE whatsapp_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_template FORCE  ROW LEVEL SECURITY;

CREATE POLICY whatsapp_template_isolation ON whatsapp_template
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

REVOKE ALL ON whatsapp_template FROM campus_os_app;
GRANT SELECT, INSERT ON whatsapp_template TO campus_os_app;
GRANT UPDATE (name, body, variables, category, bsp_template_name, dlt_template_id, status)
  ON whatsapp_template TO campus_os_app;
