-- Kit hand-outs: who has received which line of a kit, and who collected it.
-- S4-API-86, building on 0286 (inventory_kit, inventory_kit_line) and 0280
-- (inventory_issue, inventory_movement).
--
-- Owner, 2026-11-13 (META-114): "we issue them to the students of the particular
-- class. we should keep track of them, usually books issue to parents or the
-- students.. and middle of the year also we might issue the books and notebooks
-- for term2 or other terms."
--
-- One table:
--
--   kit_handout   one row per pupil (or staff member) per kit line handed over,
--                 with how many, who collected it, and the S4-API-46 issue that
--                 moved the stock.
--
-- Six decisions this file makes.
--
-- **A hand-out is a ledger row, and stock moves through the existing issue.**
-- Every row points at the inventory_issue it made, in the same transaction, so
-- the stock count, the movement ledger and a pupil's holdings (0280) already say
-- the right thing and there is no second count to drift. A returnable line's
-- return still goes through S4-API-46's return; this table does not duplicate it.
--
-- **What is pending is derived.** The kit line says how many each person is
-- entitled to; pending is that, less the 'handed' rows for the same person and
-- line. Nothing stores "pending", so editing a kit's quantities needs no
-- backfill, and a term 2 kit is simply more lines still owed.
--
-- **Append-only, except an undo.** A hand-out recorded by mistake is undone,
-- never edited or deleted: the row stays with state 'undone', who undid it, when
-- and why, and the units go back to stock (through the movement ledger, which is
-- append-only too). An undone row no longer counts, so the line is pending again.
-- Only handed -> undone is allowed, once.
--
-- **Who collected is recorded, not assumed.** Books usually go home with a parent,
-- sometimes with the pupil, sometimes with a neighbour. collected_by is 'self',
-- 'guardian' or 'other'. A guardian is a student_guardian row, whose key is
-- (student_id, user_id) - so guardian_user_id is that user - and the name and
-- relationship are copied here, so the record still reads right if the guardian
-- is later removed. 'other' must say who, in words.
--
-- **One idempotency key covers one request, and a request may hand over several
-- lines**, so the key is unique per line, not per row of the request: (tenant,
-- key, kit line). A double tap or a replay finds the rows and answers with them.
--
-- **Room for S4-API-87 without money here.** Charging a charged line will hang a
-- fee due off a hand-out. That item adds its own table keyed by kit_handout.id
-- (the price is read from the line at the time, and snapshotted there), so this
-- table never needs a money column and a free line never has an empty one.

CREATE TABLE kit_handout (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  kit_id              uuid NOT NULL,
  kit_line_id         uuid NOT NULL,

  -- Exactly one of the two: a class kit is handed to pupils, a staff kit to staff.
  student_id          uuid,
  staff_id            uuid,

  qty                 int  NOT NULL,
  -- The S4-API-46 issue this hand-out made. One issue belongs to one hand-out.
  inventory_issue_id  uuid NOT NULL,

  collected_by        text NOT NULL,
  guardian_user_id    uuid,
  collected_by_name   text,
  collected_relationship text,

  handed_on           date NOT NULL,
  handed_by           uuid NOT NULL,
  handed_by_label     text NOT NULL,
  note                text,
  idempotency_key     text NOT NULL,

  state               text NOT NULL DEFAULT 'handed',
  undone_at           timestamptz,
  undone_by           uuid,
  undone_by_label     text,
  undo_reason         text,

  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT kit_handout_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_kit_fk
    FOREIGN KEY (tenant_id, kit_id) REFERENCES inventory_kit (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_line_fk
    FOREIGN KEY (tenant_id, kit_line_id) REFERENCES inventory_kit_line (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_issue_fk
    FOREIGN KEY (tenant_id, inventory_issue_id) REFERENCES inventory_issue (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_handed_by_fk
    FOREIGN KEY (tenant_id, handed_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT kit_handout_one_issue UNIQUE (inventory_issue_id),
  CONSTRAINT kit_handout_one_holder CHECK (num_nonnulls(student_id, staff_id) = 1),
  CONSTRAINT kit_handout_qty_sane CHECK (qty BETWEEN 1 AND 10000),
  CONSTRAINT kit_handout_collector_known CHECK (collected_by IN ('self', 'guardian', 'other')),
  -- A guardian is named; 'other' says who; 'self' says neither.
  CONSTRAINT kit_handout_collector_shape CHECK (
    (collected_by = 'self' AND guardian_user_id IS NULL AND collected_by_name IS NULL)
    OR (collected_by = 'guardian' AND guardian_user_id IS NOT NULL AND student_id IS NOT NULL
        AND collected_by_name IS NOT NULL)
    OR (collected_by = 'other' AND guardian_user_id IS NULL AND collected_by_name IS NOT NULL)
  ),
  CONSTRAINT kit_handout_name_length CHECK (
    (collected_by_name IS NULL OR (btrim(collected_by_name) <> '' AND char_length(collected_by_name) <= 120))
    AND (collected_relationship IS NULL OR char_length(collected_relationship) <= 60)
  ),
  CONSTRAINT kit_handout_note_length CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT kit_handout_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT kit_handout_state_known CHECK (state IN ('handed', 'undone')),
  CONSTRAINT kit_handout_undone_shape CHECK (
    (state = 'handed' AND undone_at IS NULL AND undone_by IS NULL AND undone_by_label IS NULL AND undo_reason IS NULL)
    OR (state = 'undone' AND undone_at IS NOT NULL AND undone_by IS NOT NULL AND undone_by_label IS NOT NULL
        AND undo_reason IS NOT NULL AND btrim(undo_reason) <> '' AND char_length(undo_reason) <= 500)
  )
);

-- A retried request: the same key finds its rows, one per line.
CREATE UNIQUE INDEX kit_handout_idempotency ON kit_handout (tenant_id, idempotency_key, kit_line_id);
-- Pending is a sum over these, per person and line.
CREATE INDEX kit_handout_by_student ON kit_handout (tenant_id, student_id, kit_line_id) WHERE student_id IS NOT NULL;
CREATE INDEX kit_handout_by_staff   ON kit_handout (tenant_id, staff_id, kit_line_id)   WHERE staff_id IS NOT NULL;
CREATE INDEX kit_handout_by_kit     ON kit_handout (tenant_id, kit_id, handed_on DESC);

/*
 * Append-only, except one step: handed -> undone, with who, when and why. Nothing
 * else about a row changes, and an undone row is not brought back (hand the item
 * over again instead, which is a new row).
 */
CREATE OR REPLACE FUNCTION kit_handout_is_fixed() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A hand-out is history: undo it, do not delete it'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state = 'undone' THEN
    RAISE EXCEPTION 'An undone hand-out cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state <> 'undone'
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.kit_id IS DISTINCT FROM OLD.kit_id
     OR NEW.kit_line_id IS DISTINCT FROM OLD.kit_line_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.qty IS DISTINCT FROM OLD.qty
     OR NEW.inventory_issue_id IS DISTINCT FROM OLD.inventory_issue_id
     OR NEW.collected_by IS DISTINCT FROM OLD.collected_by
     OR NEW.guardian_user_id IS DISTINCT FROM OLD.guardian_user_id
     OR NEW.collected_by_name IS DISTINCT FROM OLD.collected_by_name
     OR NEW.collected_relationship IS DISTINCT FROM OLD.collected_relationship
     OR NEW.handed_on IS DISTINCT FROM OLD.handed_on
     OR NEW.handed_by IS DISTINCT FROM OLD.handed_by
     OR NEW.handed_by_label IS DISTINCT FROM OLD.handed_by_label
     OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key THEN
    RAISE EXCEPTION 'A hand-out can only be undone, not edited'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER kit_handout_fixed
  BEFORE UPDATE OR DELETE ON kit_handout
  FOR EACH ROW EXECUTE FUNCTION kit_handout_is_fixed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE kit_handout ENABLE ROW LEVEL SECURITY;
ALTER TABLE kit_handout FORCE  ROW LEVEL SECURITY;

CREATE POLICY kit_handout_isolation ON kit_handout
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: the trigger would refuse it, and the grant does not offer it.
GRANT SELECT, INSERT, UPDATE ON kit_handout TO campus_os_app;

COMMENT ON TABLE kit_handout IS
  'One kit line handed to one pupil or member of staff, who collected it, and the inventory issue that moved the stock. Append-only; a mistake is undone, not edited.';
