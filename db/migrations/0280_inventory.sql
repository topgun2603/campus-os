-- Inventory: stock items, suppliers, a ledger of every movement, and issue to a
-- pupil, a member of staff or a room. S4-API-46, ADR-0029.
--
-- Owner, 2026-11-01: the thirteen modules plug and play, and Inventory is one
-- of them. Owner, 2026-11-13: the school keeps the books, notes and accessories
-- it gives its pupils, hands some of them over for good and lends others that
-- must come back, and a lost or damaged one is recorded and written off - never
-- charged. 0106 held non-book stock as one line with a total and a working
-- count; that cannot say what came in, who holds what, or what went missing.
--
-- Four tables:
--
--   inventory_supplier   who the school buys from. Optional on a receipt.
--   inventory_item       a thing the school stocks, per campus, with the count
--                        it holds now, how many returnables are out, and the
--                        level at which it wants to be reordered.
--   inventory_movement   the ledger: stock received, issued, returned, lost,
--                        damaged, written off or corrected. Append-only.
--   inventory_issue      one hand-over: so many of an item to one holder, and
--                        what has come back of it so far.
--
-- Five decisions this file makes.
--
-- **A consumable is handed over for good; a returnable comes back.** The item
-- says which. A consumable issue is closed the moment it is made. A returnable
-- carries a due day and stays 'held' until what was issued has been returned,
-- lost or damaged - together, to the last unit.
--
-- **The count can never go below zero, whatever the service does.**
-- inventory_item.on_hand is kept by the service in the transaction of each
-- movement, taking stock with UPDATE ... SET on_hand = on_hand - n WHERE
-- on_hand >= n, so two counters issuing the last unit cannot both succeed; the
-- CHECK is the floor behind it. issued_out is the same for returnables out now.
--
-- **The ledger only grows.** A trigger refuses UPDATE and DELETE on
-- inventory_movement. A mistake is a later 'corrected' or 'written_off'
-- movement, and the audit trail (0003) says who made it and why.
--
-- **qty has one meaning per kind.** It is the number of units moved and is
-- positive for received, issued, returned, lost, damaged and written_off. For
-- 'corrected' it is the SIGNED difference a stock-take found: +4 when the shelf
-- held four more than the books said, -2 when it held two fewer, never 0.
-- Lost and damaged units left on_hand when they were issued, so those two
-- movements change issued_out and nothing else.
--
-- **Nothing here is money owed.** Lost or damaged is recorded and written off
-- from stock, never charged (owner, 2026-11-13). The only money column is the
-- optional unit cost on a receipt, whole paise, which is what the school paid
-- its supplier; no fee, invoice or payment row is created.
--
-- NOT TOUCHED: inventory_asset (0106) and the /v1/library/assets endpoints stay
-- as they are. The console's library screen still reads them; S4-WEB-36 moves
-- those rows into inventory_item with an opening receipt and drops the routes.
--
-- Existing schools: 'inventory' is added to tenant.modules_enabled where the
-- school has 'library'; the product's module list (app_product_modules) and the
-- plug-in module's keys (app_plug_in_module_keys) gain it, because the gate
-- reads those; and the cells are written for roles carrying the preset keys,
-- ON CONFLICT leaving what a school chose alone.

-- ------------------------------------------------------------- suppliers

CREATE TABLE inventory_supplier (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  name          text NOT NULL,
  phone         text,
  email         text,
  -- 15 characters: two digits of state, ten of PAN, then entity, Z and a check.
  -- Checked for shape only; whether it is registered is not ours to say.
  gstin         text,
  address       text,
  notes         text,
  active        boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_supplier_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_supplier_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_supplier_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_supplier_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT inventory_supplier_phone_length CHECK (phone IS NULL OR char_length(phone) <= 30),
  CONSTRAINT inventory_supplier_email_length CHECK (email IS NULL OR char_length(email) <= 200),
  CONSTRAINT inventory_supplier_gstin_shape CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$'),
  CONSTRAINT inventory_supplier_text_length CHECK (
    (address IS NULL OR char_length(address) <= 400) AND (notes IS NULL OR char_length(notes) <= 1000)
  )
);

CREATE UNIQUE INDEX inventory_supplier_name_unique
  ON inventory_supplier (tenant_id, branch_id, lower(btrim(name)));

CREATE TRIGGER inventory_supplier_touch BEFORE UPDATE ON inventory_supplier
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------- items

CREATE TABLE inventory_item (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  name          text NOT NULL,
  category      text,
  -- What one is counted in: piece, set, pack, ream.
  unit          text NOT NULL DEFAULT 'piece',
  -- consumable: handed over for good. returnable: lent, and comes back.
  kind          text NOT NULL DEFAULT 'consumable',

  -- The level at which the item is asked to be reordered. 0 means no alert.
  reorder_level int  NOT NULL DEFAULT 0,

  -- Units on the shelf now. Kept in step with the ledger by the service, in the
  -- movement's own transaction; never below zero.
  on_hand       int  NOT NULL DEFAULT 0,
  -- Returnable units out now with a holder. Always 0 for a consumable.
  issued_out    int  NOT NULL DEFAULT 0,

  active        boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_item_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_item_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_item_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_item_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT inventory_item_category_length CHECK (category IS NULL OR char_length(category) <= 60),
  CONSTRAINT inventory_item_unit_present CHECK (btrim(unit) <> '' AND char_length(unit) <= 30),
  CONSTRAINT inventory_item_kind_known CHECK (kind IN ('consumable', 'returnable')),
  CONSTRAINT inventory_item_reorder_sane CHECK (reorder_level BETWEEN 0 AND 1000000),
  CONSTRAINT inventory_item_on_hand_floor CHECK (on_hand >= 0),
  CONSTRAINT inventory_item_issued_out_floor CHECK (issued_out >= 0),
  CONSTRAINT inventory_item_only_returnables_out CHECK (kind = 'returnable' OR issued_out = 0)
);

CREATE UNIQUE INDEX inventory_item_name_unique
  ON inventory_item (tenant_id, branch_id, lower(btrim(name)));
CREATE INDEX inventory_item_campus ON inventory_item (tenant_id, branch_id, category);

CREATE TRIGGER inventory_item_touch BEFORE UPDATE ON inventory_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- issues

CREATE TABLE inventory_issue (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  item_id       uuid NOT NULL,
  qty           int  NOT NULL,

  -- Exactly one holder: a pupil, a member of staff, or a room (free text, the
  -- school's own name for it: "Physics lab").
  student_id    uuid,
  staff_id      uuid,
  room          text,

  issued_on     date NOT NULL,
  -- Required for a returnable, NULL for a consumable.
  due_on        date,

  returned_qty  int  NOT NULL DEFAULT 0,
  lost_qty      int  NOT NULL DEFAULT 0,
  damaged_qty   int  NOT NULL DEFAULT 0,

  -- held: some of it is still with the holder. closed: all accounted for. A
  -- consumable is closed the moment it is issued.
  state         text NOT NULL DEFAULT 'held',
  closed_on     date,

  note          text,
  -- A retry of the same hand-over carries the same key and gets the same issue.
  idempotency_key text,

  issued_by       uuid,
  issued_by_label text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_issue_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_issue_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_issue_item_fk
    FOREIGN KEY (tenant_id, item_id) REFERENCES inventory_item (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_issue_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_issue_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_issue_issuer_fk
    FOREIGN KEY (tenant_id, issued_by) REFERENCES app_user (tenant_id, id) ON DELETE SET NULL (issued_by),
  CONSTRAINT inventory_issue_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT inventory_issue_one_holder CHECK (num_nonnulls(student_id, staff_id, room) = 1),
  CONSTRAINT inventory_issue_room_present CHECK (room IS NULL OR (btrim(room) <> '' AND char_length(room) <= 80)),
  CONSTRAINT inventory_issue_qty_sane CHECK (qty BETWEEN 1 AND 1000000),
  CONSTRAINT inventory_issue_counts_within_qty CHECK (
    returned_qty >= 0 AND lost_qty >= 0 AND damaged_qty >= 0
    AND returned_qty + lost_qty + damaged_qty <= qty
  ),
  CONSTRAINT inventory_issue_state_known CHECK (state IN ('held', 'closed')),
  -- Closed exactly when every unit is accounted for, or the issue was for good.
  CONSTRAINT inventory_issue_closed_when_accounted CHECK (
    (state = 'closed') = (due_on IS NULL OR returned_qty + lost_qty + damaged_qty = qty)
  ),
  CONSTRAINT inventory_issue_closed_has_day CHECK ((state = 'closed') = (closed_on IS NOT NULL)),
  CONSTRAINT inventory_issue_due_after_issue CHECK (due_on IS NULL OR due_on >= issued_on),
  CONSTRAINT inventory_issue_note_length CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT inventory_issue_key_present CHECK (idempotency_key IS NULL OR btrim(idempotency_key) <> '')
);

CREATE UNIQUE INDEX inventory_issue_idempotency
  ON inventory_issue (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- "What does this child hold?" and "what is overdue?"
CREATE INDEX inventory_issue_by_student ON inventory_issue (tenant_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX inventory_issue_by_staff ON inventory_issue (tenant_id, staff_id) WHERE staff_id IS NOT NULL;
CREATE INDEX inventory_issue_by_room ON inventory_issue (tenant_id, branch_id, lower(room)) WHERE room IS NOT NULL;
CREATE INDEX inventory_issue_held_due
  ON inventory_issue (tenant_id, branch_id, due_on) WHERE state = 'held';
CREATE INDEX inventory_issue_by_item ON inventory_issue (tenant_id, item_id);

CREATE TRIGGER inventory_issue_touch BEFORE UPDATE ON inventory_issue
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * Who, what, how many and when are fixed; only what came back may move, and
 * only upward. A closed issue is not reopened.
 */
CREATE OR REPLACE FUNCTION inventory_issue_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.qty IS DISTINCT FROM OLD.qty
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.room IS DISTINCT FROM OLD.room
     OR NEW.issued_on IS DISTINCT FROM OLD.issued_on
     OR NEW.due_on IS DISTINCT FROM OLD.due_on THEN
    RAISE EXCEPTION 'An issue cannot change its item, quantity, holder or days'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.returned_qty < OLD.returned_qty OR NEW.lost_qty < OLD.lost_qty OR NEW.damaged_qty < OLD.damaged_qty THEN
    RAISE EXCEPTION 'A return cannot be undone'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state = 'closed' AND (NEW.state IS DISTINCT FROM OLD.state
     OR NEW.returned_qty IS DISTINCT FROM OLD.returned_qty
     OR NEW.lost_qty IS DISTINCT FROM OLD.lost_qty
     OR NEW.damaged_qty IS DISTINCT FROM OLD.damaged_qty) THEN
    RAISE EXCEPTION 'A closed issue cannot be reopened'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER inventory_issue_fixed
  BEFORE UPDATE ON inventory_issue
  FOR EACH ROW EXECUTE FUNCTION inventory_issue_is_fixed();

-- -------------------------------------------------------------- movements

CREATE TABLE inventory_movement (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  item_id       uuid NOT NULL,

  kind          text NOT NULL,
  -- Units moved; signed only for 'corrected'. See the header.
  qty           int  NOT NULL,

  -- Received only.
  supplier_id   uuid,
  bill_ref      text,
  -- Received only: what one unit cost, whole paise. Optional.
  unit_cost_paise int,

  -- issued, returned, lost and damaged: the hand-over they belong to.
  issue_id      uuid,
  -- Required for lost, damaged, written_off and corrected.
  reason        text,

  occurred_on   date NOT NULL,
  actor_user_id uuid,
  actor_label   text NOT NULL,
  idempotency_key text,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_movement_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movement_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movement_item_fk
    FOREIGN KEY (tenant_id, item_id) REFERENCES inventory_item (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movement_supplier_fk
    FOREIGN KEY (tenant_id, supplier_id) REFERENCES inventory_supplier (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movement_issue_fk
    FOREIGN KEY (tenant_id, issue_id) REFERENCES inventory_issue (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movement_actor_fk
    FOREIGN KEY (tenant_id, actor_user_id) REFERENCES app_user (tenant_id, id) ON DELETE SET NULL (actor_user_id),
  CONSTRAINT inventory_movement_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT inventory_movement_kind_known CHECK (
    kind IN ('received', 'issued', 'returned', 'lost', 'damaged', 'written_off', 'corrected')
  ),
  CONSTRAINT inventory_movement_qty_shape CHECK (
    (kind = 'corrected' AND qty <> 0) OR (kind <> 'corrected' AND qty > 0)
  ),
  CONSTRAINT inventory_movement_receipt_only_fields CHECK (
    kind = 'received' OR (supplier_id IS NULL AND bill_ref IS NULL AND unit_cost_paise IS NULL)
  ),
  CONSTRAINT inventory_movement_cost_sane CHECK (unit_cost_paise IS NULL OR unit_cost_paise BETWEEN 0 AND 1000000000),
  CONSTRAINT inventory_movement_bill_length CHECK (bill_ref IS NULL OR char_length(bill_ref) <= 60),
  CONSTRAINT inventory_movement_issue_kinds CHECK (
    (kind IN ('issued', 'returned', 'lost', 'damaged')) = (issue_id IS NOT NULL)
  ),
  CONSTRAINT inventory_movement_reason_required CHECK (
    kind NOT IN ('lost', 'damaged', 'written_off', 'corrected')
    OR (reason IS NOT NULL AND btrim(reason) <> '')
  ),
  CONSTRAINT inventory_movement_reason_length CHECK (reason IS NULL OR char_length(reason) <= 500),
  CONSTRAINT inventory_movement_key_present CHECK (idempotency_key IS NULL OR btrim(idempotency_key) <> '')
);

CREATE UNIQUE INDEX inventory_movement_idempotency
  ON inventory_movement (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX inventory_movement_by_item ON inventory_movement (tenant_id, item_id, id DESC);
CREATE INDEX inventory_movement_by_campus ON inventory_movement (tenant_id, branch_id, id DESC);
CREATE INDEX inventory_movement_by_issue ON inventory_movement (tenant_id, issue_id) WHERE issue_id IS NOT NULL;

CREATE OR REPLACE FUNCTION inventory_movement_is_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'The stock ledger only grows: a mistake is a later correction, not an edit'
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER inventory_movement_append_only
  BEFORE UPDATE OR DELETE ON inventory_movement
  FOR EACH ROW EXECUTE FUNCTION inventory_movement_is_append_only();

-- -------------------------------------------------------------------- RLS

ALTER TABLE inventory_supplier ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_supplier FORCE  ROW LEVEL SECURITY;
ALTER TABLE inventory_item     ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_item     FORCE  ROW LEVEL SECURITY;
ALTER TABLE inventory_issue    ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_issue    FORCE  ROW LEVEL SECURITY;
ALTER TABLE inventory_movement ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movement FORCE  ROW LEVEL SECURITY;

CREATE POLICY inventory_supplier_isolation ON inventory_supplier
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY inventory_item_isolation ON inventory_item
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY inventory_issue_isolation ON inventory_issue
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY inventory_movement_isolation ON inventory_movement
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE anywhere: a supplier or an item is deactivated, an issue is
-- history, and the ledger refuses both UPDATE and DELETE by trigger.
GRANT SELECT, INSERT, UPDATE ON inventory_supplier TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON inventory_item     TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON inventory_issue    TO campus_os_app;
GRANT SELECT, INSERT         ON inventory_movement TO campus_os_app;

COMMENT ON TABLE inventory_movement IS
  'The stock ledger. Append-only. Lost and damaged are written off from stock and never charged to anyone.';
COMMENT ON TABLE inventory_issue IS
  'One hand-over of an item to a pupil, a member of staff or a room. A returnable stays held until every unit is returned, lost or damaged.';

-- ------------------------------------------------- the module, for the gate

-- 0267's bodies with 'inventory' added. A test holds both to the code's lists.
CREATE OR REPLACE FUNCTION app_product_modules(p_product text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_product
    WHEN 'school_erp' THEN '["student_records", "attendance", "exams_grading", "fee_structure",
                             "invoicing_payments", "staff_hr_payroll", "ai_student_insights",
                             "fee_payments", "homework_submissions", "library", "inventory", "hostel",
                             "facilities", "appraisal", "events", "consent", "alumni", "donations",
                             "group_benchmarking", "support", "group_finance", "roles_audit"]'::jsonb
    WHEN 'lms'         THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'   THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'marketplace' THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'     THEN '["careers"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

CREATE OR REPLACE FUNCTION app_plug_in_module_keys(p_module text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_module
    WHEN 'administrative' THEN '["student_records", "staff_hr_payroll", "roles_audit", "consent", "support",
                                 "alumni", "donations", "group_benchmarking"]'::jsonb
    WHEN 'academics'      THEN '["attendance", "homework_submissions", "ai_student_insights", "appraisal"]'::jsonb
    WHEN 'examinations'   THEN '["exams_grading"]'::jsonb
    WHEN 'accounts'       THEN '["fee_structure", "invoicing_payments", "fee_payments", "group_finance"]'::jsonb
    WHEN 'library'        THEN '["library"]'::jsonb
    WHEN 'inventory'      THEN '["inventory"]'::jsonb
    WHEN 'hostel'         THEN '["hostel", "facilities"]'::jsonb
    WHEN 'events'         THEN '["events"]'::jsonb
    WHEN 'learning'       THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'      THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'store'          THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'        THEN '["careers"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

-- --------------------------------------------------------- existing schools

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["inventory"]'::jsonb
 WHERE modules_enabled ? 'library'
   AND NOT modules_enabled ? 'inventory';

-- plan.modules is derived and read by nothing that gates (0276); it is kept
-- true to the package all the same: a plan that includes the Inventory module
-- (plan.optional_modules) lists its key, and one that left it out does not.
UPDATE plan
   SET modules = modules || '["inventory"]'::jsonb
 WHERE optional_modules ? 'inventory'
   AND NOT modules ? 'inventory';

-- Presets: principal A, accounts W, head of department and class teacher R.
INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'inventory',
       CASE r.key WHEN 'principal' THEN 'A' WHEN 'accounts' THEN 'W' ELSE 'R' END
  FROM role r
 WHERE r.key IN ('principal', 'accounts', 'hod', 'class_teacher')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
