-- The lists a school picks from.
--
-- Every dropdown in this product is one of two things, and they must not be
-- confused. A STATE is the application's own vocabulary: a payroll run is
-- draft, approved or paid, an invoice is issued or void, and code branches on
-- those words - they live in CHECK constraints and they are not a school's to
-- edit, because renaming 'paid' would not rename the code that reads it.
--
-- Everything else is REFERENCE DATA: gender, category, religion, blood group,
-- staff designation, document type, leaving reason. Nothing branches on those.
-- They differ between schools, between boards and between states, and a
-- product that ships them as literals in a React component is a product that
-- needs a deploy to add "Diploma" to a qualification list.
--
-- This is where the second kind lives. `role` and `role_permission` already
-- made permissions data rather than `if (role === 'teacher')`; this is the same
-- move for the lists, and it is what makes the settings screen possible.

CREATE TABLE lookup_list (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,

  /*
   * What the application asks for it by: 'gender', 'student_category'.
   *
   * Stable and not the label. The console asks for `gender` and a school that
   * renames the list to "Sex" on screen does not break the student form.
   */
  key         text NOT NULL,

  /* What the school calls it in Settings. Theirs to change. */
  name        text NOT NULL,

  /* One line under the heading, saying where the list is used. */
  description text,

  /*
   * Shipped by us, or made by the school.
   *
   * A system list may be reordered, relabelled, and its options disabled - but
   * not deleted, because a screen asks for it by key and a missing list is a
   * dropdown with nothing in it. A school's own list has no such protection
   * and no such obligation.
   */
  system      boolean NOT NULL DEFAULT false,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT lookup_list_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,48}$'),
  CONSTRAINT lookup_list_tenant_key UNIQUE (tenant_id, key),
  CONSTRAINT lookup_list_tenant_scoped_key UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT
);

CREATE TABLE lookup_option (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id  uuid NOT NULL,
  list_id    uuid NOT NULL,

  /*
   * What is stored on the record that uses it.
   *
   * `student.gender` holds this, not the label. The two are separate so that a
   * school correcting "Femail" to "Female" on screen does not have to rewrite
   * every student row that pointed at it - and so that the same value reads
   * differently in Hindi without becoming a different value.
   */
  value      text NOT NULL,

  label      text NOT NULL,

  /*
   * Where it sits in the dropdown.
   *
   * Explicit, because alphabetical is wrong for almost every list a school
   * keeps: blood groups go O+ A+ B+ AB+, not AB+ A+ B+ O+, and a category list
   * has a conventional order that is nobody's idea of alphabetical.
   */
  ordinal    int NOT NULL DEFAULT 0,

  /*
   * Retired rather than deleted.
   *
   * An option in use cannot be removed - there are students whose gender is
   * this row - so retiring it takes it out of the dropdown while leaving every
   * existing record readable. The same reason a student becomes 'withdrawn'
   * instead of being deleted.
   */
  active     boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT lookup_option_value_shape CHECK (value ~ '^[a-z0-9][a-z0-9_-]{0,48}$'),
  CONSTRAINT lookup_option_label_present CHECK (length(btrim(label)) > 0),
  -- One value per list. Two options that store the same thing are two ways to
  -- say the same fact, and reports would count them separately.
  CONSTRAINT lookup_option_unique_value UNIQUE (tenant_id, list_id, value),
  CONSTRAINT lookup_option_tenant_scoped_key UNIQUE (tenant_id, id),
  -- Composite, as everywhere: a list belonging to another tenant cannot be
  -- referenced even if its id is known.
  FOREIGN KEY (tenant_id, list_id) REFERENCES lookup_list (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX lookup_option_list_idx ON lookup_option (tenant_id, list_id, ordinal);

-- ------------------------------------------------------------ row level security

ALTER TABLE lookup_list   ENABLE ROW LEVEL SECURITY;
ALTER TABLE lookup_list   FORCE  ROW LEVEL SECURITY;
ALTER TABLE lookup_option ENABLE ROW LEVEL SECURITY;
ALTER TABLE lookup_option FORCE  ROW LEVEL SECURITY;

CREATE POLICY lookup_list_isolation ON lookup_list
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY lookup_option_isolation ON lookup_option
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON lookup_list   TO ai_school_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON lookup_option TO ai_school_app;

CREATE TRIGGER lookup_list_set_updated_at
  BEFORE UPDATE ON lookup_list
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER lookup_option_set_updated_at
  BEFORE UPDATE ON lookup_option
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE lookup_list IS
  'Reference data a school edits in Settings. Never application states, which live in CHECK constraints.';
