-- Inventory kits: what each standard, section and kind of staff member is given
-- in a year. S4-API-85, building on 0280 (inventory) and 0277 (academic_term).
--
-- Owner, 2026-11-13: "they can set what should they give to the students as per
-- the standard and sections they are, and maintain inventory on staffs as well".
-- META-114, the same day: "for 3rd standard student, we get all the books of 3rd
-- standard, note books, stationeries we make them as a package and have a
-- checklist and we issue them to the students of the particular class ... and
-- middle of the year also we might issue the books and notebooks for term2 or
-- other terms." So a class has SEVERAL kits in a year, not one.
--
-- Two tables:
--
--   inventory_kit        a named package for one year: for a standard (every
--                        section, or one section only) or for a staff
--                        designation, optionally tied to a term.
--   inventory_kit_line   one stock item in the kit: how many, and whether the
--                        school gives it free or charges for it.
--
-- Five decisions this file makes.
--
-- **A kit is a definition, not a hand-out.** Nothing here moves stock, records
-- who has received what, or raises a fee. S4-API-86 hands kits out (it points at
-- inventory_kit_line and inventory_issue); S4-API-87 turns a charged line into a
-- fee due. Lines keep their id when a kit is edited, so those items can point at
-- a line without the line being deleted and remade under them.
--
-- **Who is entitled to what is derived, never stored per person.** A pupil is
-- entitled to every active kit of their class that year, plus any kit set for
-- their section alone; a member of staff to the kits for their designation. Move
-- a pupil to another section and their entitlement moves with them.
--
-- **A kit belongs to a class of a year, as a class does.** class is per campus
-- and per academic_year (0006), so a kit names the class row, and a new year's
-- kit is a copy onto the new year's class. academic_year is repeated on the kit
-- because a staff kit has no class to read it from.
--
-- **A staff kit is for a designation, the school's own word.** staff.designation
-- is free text taken from the school's staff_designation list (0014, 0278);
-- there is no role key on a staff row (a user's roles are grants, and a teacher
-- may hold several), so the designation is the one stable key. Matched without
-- regard to case.
--
-- **The price is the school's, typed by them, never computed.** A line is free
-- (price NULL) or charged (price in whole paise, at least one), never both and
-- never neither. No fee, invoice or payment row is made here. A lost or damaged
-- returnable is written off, not charged (0280), whatever the line says.
--
-- The term is referenced by academic_term.id, which is how 0277 identifies a
-- term. A term in use by a kit cannot be deleted.

CREATE TABLE inventory_kit (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- "Term 1 - books and notebooks".
  name          text NOT NULL,
  -- '2026-27'. The year of the class for a class kit; stated for a staff kit.
  academic_year text NOT NULL,

  -- class: for pupils of class_id (every section, or just section_id).
  -- staff: for members of staff whose designation is `designation`.
  for_kind      text NOT NULL,
  class_id      uuid,
  section_id    uuid,
  designation   text,

  -- Optional: the kit is the one for this term. A kit for the whole year has none.
  term_id       uuid,

  active        boolean NOT NULL DEFAULT true,
  note          text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_kit_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_class_fk
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_section_fk
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_term_fk
    FOREIGN KEY (term_id) REFERENCES academic_term (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_kit_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT inventory_kit_year_shape CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT inventory_kit_kind_known CHECK (for_kind IN ('class', 'staff')),
  -- A class kit names its class (and may narrow to a section of it); a staff kit
  -- names a designation and no class.
  CONSTRAINT inventory_kit_target_consistent CHECK (
    (for_kind = 'class' AND class_id IS NOT NULL AND designation IS NULL)
    OR (for_kind = 'staff' AND designation IS NOT NULL AND class_id IS NULL AND section_id IS NULL)
  ),
  CONSTRAINT inventory_kit_designation_present CHECK (
    designation IS NULL OR (btrim(designation) <> '' AND char_length(designation) <= 80)
  ),
  CONSTRAINT inventory_kit_note_length CHECK (note IS NULL OR char_length(note) <= 500)
);

-- A name is one kit's, case aside, for one target in one year at one campus: two
-- classes may each have a "Term 1 - books", but one class may not have two.
CREATE UNIQUE INDEX inventory_kit_name_unique
  ON inventory_kit (
    tenant_id, branch_id, academic_year,
    coalesce(class_id::text, 'staff:' || lower(btrim(designation))),
    coalesce(section_id::text, ''),
    lower(btrim(name))
  );
CREATE INDEX inventory_kit_by_class ON inventory_kit (tenant_id, class_id) WHERE class_id IS NOT NULL;
CREATE INDEX inventory_kit_by_designation
  ON inventory_kit (tenant_id, branch_id, academic_year, lower(btrim(designation))) WHERE designation IS NOT NULL;

CREATE TRIGGER inventory_kit_touch BEFORE UPDATE ON inventory_kit
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE inventory_kit_line (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  kit_id        uuid NOT NULL,
  item_id       uuid NOT NULL,

  -- How many of the item each pupil or member of staff is given.
  qty           int  NOT NULL DEFAULT 1,
  -- Free to the pupil, or charged at the school's price.
  charged       boolean NOT NULL DEFAULT false,
  -- Whole paise for ONE unit: 100 is one rupee. NULL for a free line.
  price_paise   int,
  -- Position on the checklist, from 1.
  ordinal       int  NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_kit_line_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_line_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_line_kit_fk
    FOREIGN KEY (tenant_id, kit_id) REFERENCES inventory_kit (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_line_item_fk
    FOREIGN KEY (tenant_id, item_id) REFERENCES inventory_item (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_kit_line_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_kit_line_item_once UNIQUE (kit_id, item_id),
  CONSTRAINT inventory_kit_line_qty_sane CHECK (qty BETWEEN 1 AND 10000),
  -- Charged has a price of at least a paisa; free has none. Ten lakh rupees is
  -- the ceiling for one unit, a typing slip rather than a real price.
  CONSTRAINT inventory_kit_line_price_matches CHECK (
    (charged AND price_paise IS NOT NULL AND price_paise BETWEEN 1 AND 100000000)
    OR (NOT charged AND price_paise IS NULL)
  ),
  CONSTRAINT inventory_kit_line_ordinal_sane CHECK (ordinal >= 0)
);

CREATE INDEX inventory_kit_line_by_kit ON inventory_kit_line (tenant_id, kit_id, ordinal);
CREATE INDEX inventory_kit_line_by_item ON inventory_kit_line (tenant_id, item_id);

CREATE TRIGGER inventory_kit_line_touch BEFORE UPDATE ON inventory_kit_line
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------------------- RLS

ALTER TABLE inventory_kit      ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_kit      FORCE  ROW LEVEL SECURITY;
ALTER TABLE inventory_kit_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_kit_line FORCE  ROW LEVEL SECURITY;

CREATE POLICY inventory_kit_isolation ON inventory_kit
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY inventory_kit_line_isolation ON inventory_kit_line
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- A kit is switched off, never deleted. Its lines are the one thing that may be
-- deleted: replacing a kit's list removes the lines that are no longer on it.
GRANT SELECT, INSERT, UPDATE ON inventory_kit TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON inventory_kit_line TO campus_os_app;
