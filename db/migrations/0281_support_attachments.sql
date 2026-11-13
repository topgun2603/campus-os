/*
 * 0281: images on a support message (S4-API-84).
 *
 * Owner, 2026-11-13: "in the support ticket, there should be option to upload
 * the image".
 *
 * support_attachment holds one row per image on a message; the bytes are in
 * the file store, never in Postgres. It lives in the school's own tenant with
 * the ticket and the message, under the same policy, so a school reads its
 * own and zero rows of any other's; the platform reads a school's through a
 * transaction in that school's tenant, as it reads the ticket.
 *
 * Insert-only, as support_message is: a thread is a record, and an image
 * somebody was shown is part of it. (Unlike staff_document there is no
 * DELETE grant.)
 *
 * The message gains a (tenant_id, id) key so the attachment's foreign key can
 * name the tenant too: an attachment cannot point at another school's message.
 */

ALTER TABLE support_message
  ADD CONSTRAINT support_message_tenant_scoped_key UNIQUE (tenant_id, id);

CREATE TABLE support_attachment (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  ticket_id     uuid NOT NULL,
  message_id    uuid NOT NULL,

  content_type  text NOT NULL,
  byte_size     bigint NOT NULL,
  width         integer,
  height        integer,
  -- What it is shown and downloaded as, cleaned; never part of the key.
  file_name     text NOT NULL,
  object_key    text NOT NULL,

  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT support_attachment_ticket_same_tenant
    FOREIGN KEY (tenant_id, ticket_id) REFERENCES support_ticket (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT support_attachment_message_same_tenant
    FOREIGN KEY (tenant_id, message_id) REFERENCES support_message (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT support_attachment_type_allowed CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT support_attachment_size_allowed CHECK (byte_size > 0 AND byte_size <= 10485760),
  CONSTRAINT support_attachment_dimensions_sane CHECK (
    (width IS NULL OR width > 0) AND (height IS NULL OR height > 0)
  ),
  CONSTRAINT support_attachment_name_present CHECK (btrim(file_name) <> '' AND length(file_name) <= 130),
  CONSTRAINT support_attachment_key_unique UNIQUE (object_key)
);

CREATE INDEX support_attachment_thread_idx ON support_attachment (tenant_id, ticket_id, message_id, created_at, id);

ALTER TABLE support_attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_attachment FORCE  ROW LEVEL SECURITY;

CREATE POLICY support_attachment_isolation ON support_attachment
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON support_attachment TO campus_os_app;

COMMENT ON TABLE support_attachment IS
  'An image on a support message; the bytes are in the file store. Insert-only. S4-API-84.';
