-- Xerox jobs reach the shop. S4-MKT-08, ADR-0031 rule 6, ADR-0032 rules 5 and 6.
--
-- A shop's rate card is on the seller, its own to set. Null: it does not print.
--
-- A buyer's document is theirs. print_file is in the buyer's tenant, so row level security
-- keeps it from every other school, and the bytes are read only through one API route: the
-- shop's, on an order of its own that has been paid. Nothing is presigned, because a link is a
-- credential that outlives the check (storage/s3-file-store.ts). audit_event holds its name
-- and page count, never its contents.
--
-- Files do not stay. A file never ordered goes after a day. One ordered goes seven days after
-- it is handed over, at once if the order is called off, and after thirty days at the outside,
-- so a job nobody collected does not sit for ever. delete_after is what the sweep reads.

ALTER TABLE vendor ADD COLUMN print_rates jsonb;

CREATE TABLE print_file (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id     uuid NOT NULL,
  uploaded_by   uuid NOT NULL,
  object_key    text NOT NULL,
  file_name     text NOT NULL,
  content_type  text NOT NULL,
  byte_size     bigint NOT NULL,
  -- Read here from the PDF itself. Null for a picture.
  page_count    int,
  scanner       text NOT NULL,
  -- staged: uploaded, on no order. attached: on an order.
  state         text NOT NULL DEFAULT 'staged',
  order_id      uuid,
  delete_after  timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT print_file_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT print_file_uploader_fk
    FOREIGN KEY (tenant_id, uploaded_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT print_file_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT print_file_type_known CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT print_file_pages_for_pdf CHECK ((content_type = 'application/pdf') = (page_count IS NOT NULL)),
  CONSTRAINT print_file_pages_positive CHECK (page_count IS NULL OR page_count > 0),
  CONSTRAINT print_file_state_known CHECK (state IN ('staged', 'attached')),
  CONSTRAINT print_file_attached_has_order CHECK ((state = 'attached') = (order_id IS NOT NULL)),
  CONSTRAINT print_file_size_sane CHECK (byte_size BETWEEN 1 AND 52428800),
  CONSTRAINT print_file_name_present CHECK (btrim(file_name) <> '')
);

CREATE INDEX print_file_due_idx ON print_file (tenant_id, delete_after);
CREATE INDEX print_file_order_idx ON print_file (tenant_id, order_id) WHERE order_id IS NOT NULL;

CREATE TRIGGER print_file_touch BEFORE UPDATE ON print_file
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER print_file_in_buyer_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON print_file
  FOR EACH ROW EXECUTE FUNCTION store_row_in_buyer_tenant();

ALTER TABLE print_file ENABLE ROW LEVEL SECURITY;
ALTER TABLE print_file FORCE ROW LEVEL SECURITY;
CREATE POLICY print_file_isolation ON print_file FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON print_file TO campus_os_app;

-- ------------------------------------------------------------ store_order_line

-- A print job is a line with no SKU: a service, priced from the shop's rate card.
ALTER TABLE store_order_line
  ALTER COLUMN sku_id DROP NOT NULL,
  ADD COLUMN print_file_id uuid,
  ADD COLUMN print_job jsonb,
  DROP CONSTRAINT store_order_line_sku_once,
  ADD CONSTRAINT store_order_line_sku_or_print CHECK (
    (sku_id IS NULL) = (print_job IS NOT NULL) AND (print_file_id IS NULL OR print_job IS NOT NULL));

-- The file may go while the line stays: the line is the record of what was sold.
ALTER TABLE store_order_line
  ADD CONSTRAINT store_order_line_sac_for_print CHECK (print_job IS NULL OR hsn = '998912');

CREATE UNIQUE INDEX store_order_line_sku_once
  ON store_order_line (order_id, sku_id, variant_id) NULLS NOT DISTINCT
  WHERE sku_id IS NOT NULL;

COMMENT ON TABLE print_file IS
  'A file a buyer sent to be printed. Buyer''s tenant. The shop reads it only through its own route, once the order is paid. Deleted by delete_after. S4-MKT-08.';
