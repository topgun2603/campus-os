-- A school authors its own salary components. S4-API-95, building on 0014
-- (salary_component, payslip_line, payslip_recompute) and 0024 (staff_salary).
--
-- Owner, 2026-11-14: "where to create the salary components" - nowhere. Until
-- now only the sandbox seed wrote salary_component, so a school set up through
-- the product could open a payroll run and never put anybody on it.
--
-- Four decisions this file makes.
--
-- **A component is retired, not deleted, once anything uses it.** payslip_line
-- and staff_salary already refuse to lose their component (ON DELETE
-- RESTRICT). `active` is how a school stops offering "Conveyance allowance"
-- without rewriting the payslips that paid it. A retired component takes no
-- new payslip line and no new standing salary line; the rows it already has
-- keep it.
--
-- **Kind and statutory are fixed once used.** A payslip's gross, deductions
-- and net are stored, summed by payslip_recompute from each line's component
-- kind. Turning a used earning into a deduction would leave every stored total
-- disagreeing with its own lines, and a paid run would then not add up. The
-- same goes for statutory, which a PF or PT return reads. Before first use both
-- are free to correct; after it, a different component is a new component.
--
-- **The key never changes.** It is the stable name code may read ('pf', 'pt'),
-- set once from the name when the component is created.
--
-- **Names are unique per school, case and spacing aside,** because a payslip
-- reading "Basic" twice is two lines nobody can tell apart.

ALTER TABLE salary_component ADD COLUMN active boolean NOT NULL DEFAULT true;

ALTER TABLE salary_component
  ADD CONSTRAINT salary_component_name_sane CHECK (length(btrim(name)) BETWEEN 1 AND 80);

-- Statutory means PF, ESI, professional tax, TDS: things taken out of pay.
ALTER TABLE salary_component
  ADD CONSTRAINT salary_component_statutory_is_deduction CHECK (NOT statutory OR kind = 'deduction');

CREATE UNIQUE INDEX salary_component_name_unique
  ON salary_component (tenant_id, lower(btrim(name)));

CREATE OR REPLACE FUNCTION salary_component_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.key IS DISTINCT FROM OLD.key THEN
    RAISE EXCEPTION 'salary_component_key_fixed: a salary component keeps its key'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.kind IS DISTINCT FROM OLD.kind OR NEW.statutory IS DISTINCT FROM OLD.statutory)
     AND (EXISTS (SELECT 1 FROM payslip_line WHERE component_id = OLD.id)
          OR EXISTS (SELECT 1 FROM staff_salary WHERE component_id = OLD.id)) THEN
    RAISE EXCEPTION 'salary_component_in_use: % is on a payslip or a salary, so its kind and statutory flag are fixed', OLD.name
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER salary_component_guard BEFORE UPDATE ON salary_component
  FOR EACH ROW EXECUTE FUNCTION salary_component_guard();

CREATE OR REPLACE FUNCTION salary_component_must_be_active() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM salary_component WHERE id = NEW.component_id AND active) THEN
    RAISE EXCEPTION 'salary_component_retired: that salary component is retired'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payslip_line_component_active BEFORE INSERT ON payslip_line
  FOR EACH ROW EXECUTE FUNCTION salary_component_must_be_active();

CREATE TRIGGER staff_salary_component_active BEFORE INSERT ON staff_salary
  FOR EACH ROW EXECUTE FUNCTION salary_component_must_be_active();
