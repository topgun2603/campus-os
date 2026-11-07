-- Certificates, and numbers that do not skip.
--
-- The handoff's sketch:
--
--   certificate  [RECORDS]
--     type, student, issued_on, serial
--   "Per-branch numbering series."
--
-- The whole of this migration is that last line, and it is the reason a
-- Postgres sequence is not used anywhere in it.
--
-- **A sequence is fast and leaves gaps.** nextval() is deliberately outside
-- transaction control: it does not roll back, because that is what lets a
-- hundred sessions allocate ids without waiting for each other. For a
-- surrogate key that is exactly right and nobody ever looks. For a transfer
-- certificate it is wrong in a way a school finds out about in front of a
-- board or an inspector: TC/2026-27/0041 and TC/2026-27/0043 exist, 0042
-- does not, and the school has no answer for where it went. "The database
-- allocated it and the transaction failed" is a true answer and not an
-- acceptable one.
--
-- So the counter is a row, taken with SELECT ... FOR UPDATE inside the same
-- transaction that writes the certificate. A failed issue rolls the counter
-- back with it, and the next certificate takes the number the failed one
-- would have had. The cost is that issuing serialises per series, which for
-- a school issuing a handful a day is not a cost at all.
--
-- **A cancelled certificate keeps its number.** That is the other half: the
-- series is gapless because numbers are never skipped AND never reused. A
-- cancelled TC is a row that says cancelled, and the paper it replaces can
-- still be matched to it.
--
-- **The printed number and the counter are different things.** `serial` is
-- the integer the series counts; `number` is what is on the paper -
-- "GPS/TC/2026-27/0042" - assembled once at issue and then immutable,
-- because a school that changes its prefix must not retrospectively change
-- documents people are holding.

-- ---------------------------------------------------------------- types

CREATE TABLE certificate_type (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- 'transfer', 'bonafide', 'character', 'study', 'migration'.
  key           text NOT NULL,
  name          text NOT NULL,

  /*
   * The letters in the printed number, per type.
   *
   * "TC" rather than "transfer", because that is what a school writes and
   * what a receiving school reads.
   */
  code          text NOT NULL,

  /*
   * Whether issuing one means the student is leaving.
   *
   * A transfer certificate does; a bonafide certificate, which a parent
   * needs for a passport application, does not. Flagged rather than keyed
   * off 'transfer', because a school may call it a school leaving
   * certificate and this must keep working.
   */
  on_leaving    boolean NOT NULL DEFAULT false,

  ordinal       int NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT certificate_type_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT certificate_type_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT certificate_type_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT certificate_type_code_shape CHECK (code ~ '^[A-Z][A-Z0-9]{0,7}$')
);

CREATE TRIGGER certificate_type_touch BEFORE UPDATE ON certificate_type
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- series

/*
 * One counter per branch, per type, per academic year.
 *
 * Per branch because two campuses of one school each keep their own register
 * and their numbers collide otherwise. Per year because that is how a school
 * files them, and a series that ran continuously since 2019 tells a reader
 * nothing about when a document was issued.
 */
CREATE TABLE certificate_series (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  type_id       uuid NOT NULL,

  -- '2026-27'. The school's own academic year, as it writes it.
  period        text NOT NULL,

  /*
   * What goes in front. Usually the branch code.
   *
   * Stored on the series rather than read from the branch at issue time,
   * so renaming a campus does not change the shape of numbers already in
   * circulation - and does change the shape of the next one, which is what
   * a school actually wants.
   */
  prefix        text NOT NULL,

  -- How many digits the number is padded to. 4 gives TC/2026-27/0042.
  width         int NOT NULL DEFAULT 4,

  /*
   * The next number this series will hand out.
   *
   * A column and not a sequence. See the note at the top: nextval() does not
   * roll back, and a certificate register with a hole in it is a question
   * the school cannot answer.
   */
  next_number   int NOT NULL DEFAULT 1,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT certificate_series_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT certificate_series_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificate_series_type_fk
    FOREIGN KEY (tenant_id, type_id) REFERENCES certificate_type (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT certificate_series_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT certificate_series_unique UNIQUE (tenant_id, branch_id, type_id, period),
  CONSTRAINT certificate_series_width_sane CHECK (width BETWEEN 1 AND 9),
  CONSTRAINT certificate_series_next_sane CHECK (next_number >= 1),
  CONSTRAINT certificate_series_prefix_shape CHECK (prefix ~ '^[A-Z0-9][A-Z0-9/-]{0,23}$')
);

CREATE TRIGGER certificate_series_touch BEFORE UPDATE ON certificate_series
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------- certificates

CREATE TABLE certificate (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  type_id       uuid NOT NULL,
  series_id     uuid NOT NULL,
  student_id    uuid NOT NULL,

  -- The integer the series counted, and the string on the paper.
  serial        int NOT NULL,
  number        text NOT NULL,

  issued_on     date NOT NULL DEFAULT current_date,
  issued_by_label text,

  /*
   * A snapshot of what the certificate said.
   *
   * A bonafide certificate states the class the child was in on the day it
   * was issued. Reading that from the student row later would reprint a
   * different document, because the child has since been promoted. jsonb
   * because the fields differ by type and this is a record of words on
   * paper rather than something to query.
   */
  particulars   jsonb NOT NULL DEFAULT '{}'::jsonb,

  /*
   * Cancelled, never deleted, and the number is never reused.
   *
   * That is the other half of gapless: numbers are not skipped and not
   * recycled. A cancelled certificate is a row saying so, which is how the
   * paper somebody is holding can still be matched to a record.
   */
  cancelled_at  timestamptz,
  cancelled_reason text,

  -- Points at the certificate this one replaces, when a school reissues.
  supersedes_id uuid,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT certificate_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT certificate_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificate_type_fk
    FOREIGN KEY (tenant_id, type_id) REFERENCES certificate_type (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificate_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES certificate_series (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificate_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT certificate_supersedes_fk
    FOREIGN KEY (tenant_id, supersedes_id) REFERENCES certificate (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT certificate_tenant_scoped_key UNIQUE (tenant_id, id),

  -- The register. Two certificates in one series cannot share a number, and
  -- this is the constraint that would catch a hand-written INSERT that went
  -- around the allocator.
  CONSTRAINT certificate_serial_unique UNIQUE (tenant_id, series_id, serial),
  CONSTRAINT certificate_number_unique UNIQUE (tenant_id, number),

  CONSTRAINT certificate_serial_sane CHECK (serial >= 1),
  -- A cancellation has a reason, and a reason means it was cancelled.
  CONSTRAINT certificate_cancelled_together
    CHECK ((cancelled_at IS NOT NULL) = (cancelled_reason IS NOT NULL)),
  CONSTRAINT certificate_not_its_own_predecessor CHECK (supersedes_id <> id)
);

CREATE TRIGGER certificate_touch BEFORE UPDATE ON certificate
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The register, read in the order it was written.
CREATE INDEX certificate_register
  ON certificate (tenant_id, series_id, serial);

-- "What have we issued this child?", asked at the counter.
CREATE INDEX certificate_by_student
  ON certificate (tenant_id, student_id, issued_on DESC);

-- ------------------------------------------------------ the number itself

/*
 * Hands out the next number in a series, gaplessly.
 *
 * FOR UPDATE is the whole mechanism. It locks the counter row for the rest
 * of the transaction, so a second issue in the same series waits rather than
 * reading the same value; and because the increment is an ordinary UPDATE,
 * a transaction that fails afterwards rolls it back and the number is handed
 * to the next certificate instead of being lost.
 *
 * That is precisely what a sequence will not do, and it is why this is worth
 * the serialisation: a school issuing forty certificates a day never notices
 * the lock, and would very much notice a missing number in a register an
 * inspector is reading.
 */
CREATE OR REPLACE FUNCTION certificate_next_number(series uuid)
RETURNS TABLE (serial int, number text) AS $$
DECLARE
  row_series certificate_series%ROWTYPE;
  type_code  text;
BEGIN
  SELECT * INTO row_series FROM certificate_series WHERE id = series FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No certificate series %', series
      USING ERRCODE = 'foreign_key_violation',
            HINT = 'A series is created per branch, per type, per academic year.';
  END IF;

  SELECT code INTO type_code FROM certificate_type WHERE id = row_series.type_id;

  serial := row_series.next_number;
  number := format(
    '%s/%s/%s/%s',
    row_series.prefix,
    type_code,
    row_series.period,
    lpad(serial::text, row_series.width, '0')
  );

  UPDATE certificate_series
     SET next_number = next_number + 1
   WHERE id = series;

  RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

/*
 * A number, once printed, is not editable.
 *
 * Everything else about a certificate can be corrected - the particulars, a
 * cancellation, who issued it. The serial and the number cannot, because
 * somebody is holding the paper. Reissuing is a new row pointing at this one
 * through supersedes_id.
 */
CREATE OR REPLACE FUNCTION certificate_number_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.serial IS DISTINCT FROM OLD.serial OR NEW.number IS DISTINCT FROM OLD.number THEN
    RAISE EXCEPTION 'A certificate number cannot be changed once issued'
      USING ERRCODE = 'check_violation',
            HINT = 'Cancel this one and issue a replacement with supersedes_id set.';
  END IF;

  IF NEW.series_id IS DISTINCT FROM OLD.series_id THEN
    RAISE EXCEPTION 'A certificate cannot move to another series'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER certificate_number_fixed
  BEFORE UPDATE ON certificate
  FOR EACH ROW EXECUTE FUNCTION certificate_number_is_fixed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE certificate_type   ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificate_type   FORCE  ROW LEVEL SECURITY;
ALTER TABLE certificate_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificate_series FORCE  ROW LEVEL SECURITY;
ALTER TABLE certificate        ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificate        FORCE  ROW LEVEL SECURITY;

CREATE POLICY certificate_type_isolation ON certificate_type
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY certificate_series_isolation ON certificate_series
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY certificate_isolation ON certificate
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON certificate_type TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON certificate_series TO campus_os_app;

/*
 * No DELETE on a certificate, ever.
 *
 * It is the register. A document that was issued was issued, and the way to
 * undo it is to cancel it - which keeps the number, keeps the reason, and
 * leaves the paper somebody is holding matchable to a row. Deleting it is
 * how a series develops the hole this whole migration exists to prevent.
 */
GRANT SELECT, INSERT, UPDATE ON certificate TO campus_os_app;
GRANT EXECUTE ON FUNCTION certificate_next_number(uuid) TO campus_os_app;
