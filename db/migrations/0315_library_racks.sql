-- Where a book lives in the library (S4-API-135): the racks of a campus, and
-- the rack and shelf each copy is put back on.
--
-- A rack is a row, not a string on the copy, so the library can say what is on
-- rack A3, the desk can say where a returned book goes, and "Rack 3", "R3" and
-- "rack-3" cannot become three places. The location is on the copy, not the
-- title: two copies of one book can stand in different places, one of them in
-- Reference.
--
-- A copy is on a rack of its own campus. That is the foreign key, not a check
-- in the service: library_copy carries (tenant_id, branch_id, rack_id) and the
-- rack is unique on the same three, so a copy cannot be put on another
-- campus's rack, nor another school's.

CREATE TABLE library_rack (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  /* What is painted on the rack: A3, R-12, Ref 1. Unique at the campus, in any case. */
  code        text NOT NULL,
  /* What it holds, for whoever is looking: "Fiction, English". */
  name        text,
  /* How many shelves it has, counted from the top. A copy's shelf is one of them. */
  shelves     int  NOT NULL DEFAULT 5,
  /* No longer in use: kept, because closed loans and checks may name it. */
  retired_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_rack_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_rack_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_rack_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT library_rack_campus_scoped_key UNIQUE (tenant_id, branch_id, id),
  CONSTRAINT library_rack_code_shape CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$'),
  CONSTRAINT library_rack_name_length CHECK (name IS NULL OR (btrim(name) <> '' AND char_length(name) <= 80)),
  CONSTRAINT library_rack_shelves_sane CHECK (shelves BETWEEN 1 AND 30)
);

CREATE UNIQUE INDEX library_rack_code_at_campus ON library_rack (tenant_id, branch_id, lower(code));

CREATE TRIGGER library_rack_touch BEFORE UPDATE ON library_rack
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE library_copy
  ADD COLUMN rack_id uuid,
  ADD COLUMN shelf   int,
  ADD CONSTRAINT library_copy_rack_fk
    FOREIGN KEY (tenant_id, branch_id, rack_id) REFERENCES library_rack (tenant_id, branch_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT library_copy_shelf_on_a_rack CHECK (shelf IS NULL OR rack_id IS NOT NULL),
  ADD CONSTRAINT library_copy_shelf_sane CHECK (shelf IS NULL OR shelf BETWEEN 1 AND 30);

CREATE INDEX library_copy_on_rack ON library_copy (tenant_id, rack_id) WHERE rack_id IS NOT NULL;

/*
 * A shelf the rack does not have is refused, whichever side moves: a copy put
 * on shelf 7 of a five-shelf rack, or a rack cut to four shelves under a copy
 * on its fifth.
 */
CREATE FUNCTION library_copy_shelf_exists() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- No rack is the check constraint's to refuse, in its own words.
  IF NEW.shelf IS NOT NULL AND NEW.rack_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM library_rack r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.rack_id AND NEW.shelf <= r.shelves) THEN
    RAISE EXCEPTION 'That rack has no shelf %', NEW.shelf
      USING ERRCODE = 'check_violation', CONSTRAINT = 'library_copy_shelf_exists';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_copy_shelf_exists
  BEFORE INSERT OR UPDATE OF rack_id, shelf ON library_copy
  FOR EACH ROW EXECUTE FUNCTION library_copy_shelf_exists();

CREATE FUNCTION library_rack_keeps_its_shelves() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.shelves < OLD.shelves AND EXISTS (
       SELECT 1 FROM library_copy c
        WHERE c.tenant_id = NEW.tenant_id AND c.rack_id = NEW.id AND c.shelf > NEW.shelves) THEN
    RAISE EXCEPTION 'Copies stand on a shelf this rack would no longer have'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'library_rack_keeps_its_shelves';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_rack_keeps_its_shelves
  BEFORE UPDATE OF shelves ON library_rack
  FOR EACH ROW EXECUTE FUNCTION library_rack_keeps_its_shelves();

ALTER TABLE library_rack ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_rack FORCE  ROW LEVEL SECURITY;

CREATE POLICY library_rack_isolation ON library_rack
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a rack is retired, never removed.
GRANT SELECT, INSERT, UPDATE ON library_rack TO campus_os_app;
