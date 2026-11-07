-- Students, the classes they sit in, and the adults responsible for them.
--
-- Two deliberate departures from the handoff's entity sketch, which says of
-- itself that it is "indicative, not final DDL".
--
-- It gives student `class_id uuid` and `section text`. Here a section is a row,
-- and a student points at it: a section has a class teacher, a room and a
-- capacity, and "8 A" written as text on nine hundred student rows has nowhere
-- to put any of that. class_id is still answerable - it is one join away.
--
-- It gives student `guardians[] jsonb`. Guardians sign in: a parent's phone
-- number is an app_user row, and S1-API-06 has to answer "is this parent a
-- guardian of this child" as a query. A jsonb array of names cannot be joined
-- to a login, so guardianship is a table. jsonb is the shape the API returns,
-- not the shape it stores.

-- ------------------------------------------------------------------- classes

CREATE TABLE class (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- "2026-27". A class is a class *in a year*: the same grade next July is a
  -- different set of children, and reusing the row would rewrite history.
  academic_year text NOT NULL,
  -- What the school calls it: "Grade 8", "VIII", "Std 8".
  name          text NOT NULL,
  -- Sort order, because "Grade 10" sorts before "Grade 2" and no school lists
  -- them that way.
  ordinal       int NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT class_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT class_unique_per_year UNIQUE (branch_id, academic_year, name),
  CONSTRAINT class_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX class_tenant_idx ON class (tenant_id, branch_id, academic_year);

CREATE TRIGGER class_set_updated_at BEFORE UPDATE ON class
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------ sections

CREATE TABLE section (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id    uuid NOT NULL,
  class_id     uuid NOT NULL,

  -- "A", "B", "Rose".
  name         text NOT NULL,

  -- The person who owns this section, which is what a class teacher's grant is
  -- scoped to. Nullable: a section can exist before anyone is assigned to it,
  -- and a teacher leaving must not delete the section.
  class_teacher_id uuid,

  room         text,
  capacity     int,

  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT section_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT section_teacher_same_tenant
    FOREIGN KEY (tenant_id, class_teacher_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (class_teacher_id),
  CONSTRAINT section_unique_per_class UNIQUE (class_id, name),
  CONSTRAINT section_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT section_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX section_class_idx ON section (tenant_id, class_id);
CREATE INDEX section_teacher_idx ON section (tenant_id, class_teacher_id)
  WHERE class_teacher_id IS NOT NULL;

CREATE TRIGGER section_set_updated_at BEFORE UPDATE ON section
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------ students

CREATE TABLE student (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- The number the school writes on everything. Theirs to format, ours to keep
  -- unique.
  admission_no  text NOT NULL,

  full_name     text NOT NULL,
  date_of_birth date,
  -- Free text on purpose. A fixed list is a way to tell a child their identity
  -- is not on the list.
  gender        text,

  -- Where they sit now. Nullable because an admitted student may not be placed
  -- yet, and because a leaver keeps their record without keeping a desk.
  section_id    uuid,

  -- No foreign key yet: the routes table arrives with the transport schema.
  -- Recorded here because the handoff puts it on the student and adding it
  -- later means a migration plus a backfill of every row.
  transport_route_id uuid,

  status        text NOT NULL DEFAULT 'enrolled',

  /*
   * The two fields the handoff singles out:
   *
   *   "Field-level ACL: medical and counsellor notes are separately gated."
   *
   * They live on the student rather than in a side table because the gate is
   * per field, not per record - a class teacher opens the student and gets the
   * student, with these removed. role_permission.field_mask names them, and
   * PermissionService.redact takes them out on the way past.
   *
   * Anything added here that is similarly sensitive must also be named in the
   * masks in authz/default-matrix.json. A new column is visible by default,
   * which is right for a new address field and wrong for a new diagnosis.
   */
  medical_notes     text,
  counsellor_notes  text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT student_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT student_section_same_tenant
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id)
    ON DELETE SET NULL (section_id),
  CONSTRAINT student_admission_no_unique UNIQUE (tenant_id, admission_no),
  CONSTRAINT student_status_known
    CHECK (status IN ('enrolled', 'suspended', 'withdrawn', 'alumni')),
  CONSTRAINT student_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX student_section_idx ON student (tenant_id, section_id) WHERE section_id IS NOT NULL;
CREATE INDEX student_branch_idx ON student (tenant_id, branch_id, status);
-- Finding a child by the number a parent quotes on the phone.
CREATE INDEX student_admission_no_idx ON student (tenant_id, admission_no);

CREATE TRIGGER student_set_updated_at BEFORE UPDATE ON student
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------- guardians

-- A guardian is a user, because a guardian signs in. This table is what makes
-- "a parent's own children" a query rather than a guess, which is what
-- S1-API-06 needs.
CREATE TABLE student_guardian (
  tenant_id    uuid NOT NULL,
  student_id   uuid NOT NULL,
  user_id      uuid NOT NULL,

  -- "Mother", "Father", "Grandmother", "Guardian". Free text, because family
  -- shapes are not an enum.
  relationship text NOT NULL,

  -- Who the school calls first, and who receives the invoice. At most one per
  -- student, enforced below.
  is_primary   boolean NOT NULL DEFAULT false,
  -- Separate from being a guardian at all: a parent may be entitled to see
  -- results and not entitled to collect the child.
  can_pick_up  boolean NOT NULL DEFAULT true,

  created_at   timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (student_id, user_id),
  CONSTRAINT student_guardian_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT student_guardian_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT student_guardian_relationship_present CHECK (btrim(relationship) <> '')
);

-- "Which children does this person have" - the query behind every parent
-- screen in the mobile app.
CREATE INDEX student_guardian_user_idx ON student_guardian (tenant_id, user_id);
-- One primary per student. A partial unique index rather than a check, because
-- the constraint is across rows.
CREATE UNIQUE INDEX student_guardian_one_primary
  ON student_guardian (student_id) WHERE is_primary;

-- ---------------------------------------------------- isolation and grants

ALTER TABLE class            ENABLE ROW LEVEL SECURITY;
ALTER TABLE class            FORCE  ROW LEVEL SECURITY;
ALTER TABLE section          ENABLE ROW LEVEL SECURITY;
ALTER TABLE section          FORCE  ROW LEVEL SECURITY;
ALTER TABLE student          ENABLE ROW LEVEL SECURITY;
ALTER TABLE student          FORCE  ROW LEVEL SECURITY;
ALTER TABLE student_guardian ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardian FORCE  ROW LEVEL SECURITY;

CREATE POLICY class_isolation ON class
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY section_isolation ON section
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY student_isolation ON student
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY student_guardian_isolation ON student_guardian
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON class, section, student, student_guardian
  TO campus_os_app;
