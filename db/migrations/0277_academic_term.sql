-- The terms of an academic year. S4-API-69.
--
-- A board template carries its report-card terms ("Term 1", "Term 2";
-- "Quarterly", "Half-yearly", "Annual") but a school had no table to hold them,
-- so opening a school from a template dropped them. An exam names its term as
-- free text (exam.term_label, 0033) and still may: a surprise unit test
-- belongs to no term. This is the school's own list of the terms it runs, so
-- the exam form can offer them and a report card can order them.
--
-- Scoped like a subject: a term is a term of one campus in one year, because a
-- term sheet printed last March must still say what was true then.

CREATE TABLE academic_term (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  academic_year text NOT NULL,
  name          text NOT NULL,
  -- Position in the year, from 1.
  ordinal       int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT academic_term_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT academic_term_unique_per_year UNIQUE (branch_id, academic_year, name),
  CONSTRAINT academic_term_name_present CHECK (btrim(name) <> '')
);

CREATE INDEX academic_term_tenant_idx ON academic_term (tenant_id, branch_id, academic_year);

CREATE TRIGGER academic_term_set_updated_at BEFORE UPDATE ON academic_term
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE academic_term ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_term FORCE  ROW LEVEL SECURITY;

CREATE POLICY academic_term_isolation ON academic_term
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON academic_term TO campus_os_app;
