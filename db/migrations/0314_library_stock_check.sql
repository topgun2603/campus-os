-- A stock check of a campus's library. S4-API-130.
--
-- Once a year (or after a flood, or a move) the librarian walks the shelves and
-- scans every copy found. Whatever the records say is on the shelf and nobody
-- scanned is missing. 0106 had no way to say "we looked": a copy was available
-- until somebody happened to notice it was not.
--
-- A check is open until it is closed, one open check per campus at a time (two
-- people walking the same shelves in two checks would each find half the
-- library missing). Scanning records the copy as seen, once; scanning it again
-- is not a second sighting. Closing is final, and can record every missing copy
-- as lost, which the API does copy by copy, each with its own audit event.
--
-- What counts as missing is computed when asked, not stored: a copy returned
-- during the check is back on the shelf by the records, and it is missing until
-- somebody scans it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: two new, empty tables. No row changes.

CREATE TABLE library_stock_check (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,

  state            text NOT NULL DEFAULT 'open',
  started_at       timestamptz NOT NULL DEFAULT now(),
  started_by_label text NOT NULL,
  closed_at        timestamptz,
  closed_by_label  text,

  -- What closing found missing, and how many of those it recorded as lost;
  -- null while open, when missing is counted as asked.
  missing          int,
  marked_lost      int,
  note             text,

  CONSTRAINT library_stock_check_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_stock_check_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_stock_check_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT library_stock_check_state_known CHECK (state IN ('open', 'closed')),
  CONSTRAINT library_stock_check_state_matches CHECK (
    (state = 'open' AND closed_at IS NULL AND closed_by_label IS NULL AND missing IS NULL AND marked_lost IS NULL)
    OR (state = 'closed' AND closed_at IS NOT NULL AND closed_by_label IS NOT NULL
        AND missing >= 0 AND marked_lost BETWEEN 0 AND missing)
  ),
  CONSTRAINT library_stock_check_note_short CHECK (note IS NULL OR char_length(note) <= 300)
);

CREATE UNIQUE INDEX library_stock_check_one_open
  ON library_stock_check (tenant_id, branch_id) WHERE state = 'open';
CREATE INDEX library_stock_check_campus
  ON library_stock_check (tenant_id, branch_id, started_at DESC);

CREATE TABLE library_stock_seen (
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  check_id      uuid NOT NULL,
  copy_id       uuid NOT NULL,
  seen_at       timestamptz NOT NULL DEFAULT now(),
  seen_by_label text NOT NULL,

  PRIMARY KEY (tenant_id, check_id, copy_id),
  CONSTRAINT library_stock_seen_check_fk
    FOREIGN KEY (tenant_id, check_id) REFERENCES library_stock_check (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_stock_seen_copy_fk
    FOREIGN KEY (tenant_id, copy_id) REFERENCES library_copy (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_stock_seen_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT
);

/*
 * A closed check is the record of what was found that day: it is not reopened,
 * and nothing is scanned into it afterwards.
 */
CREATE FUNCTION library_stock_check_is_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state = 'closed' THEN
    RAISE EXCEPTION 'A closed stock check is not changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_stock_check_is_fixed
  BEFORE UPDATE ON library_stock_check
  FOR EACH ROW EXECUTE FUNCTION library_stock_check_is_fixed();

CREATE FUNCTION library_stock_seen_while_open() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM library_stock_check c
                  WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.check_id AND c.state = 'open') THEN
    RAISE EXCEPTION 'A copy is seen only in an open stock check'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_stock_seen_while_open
  BEFORE INSERT ON library_stock_seen
  FOR EACH ROW EXECUTE FUNCTION library_stock_seen_while_open();

ALTER TABLE library_stock_check ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_stock_check FORCE  ROW LEVEL SECURITY;
ALTER TABLE library_stock_seen  ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_stock_seen  FORCE  ROW LEVEL SECURITY;

CREATE POLICY library_stock_check_isolation ON library_stock_check
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY library_stock_seen_isolation ON library_stock_seen
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON library_stock_check TO campus_os_app;
GRANT SELECT, INSERT ON library_stock_seen TO campus_os_app;

COMMENT ON TABLE library_stock_check IS
  'A walk of one campus''s shelves: open until closed, one open at a time. S4-API-130.';
COMMENT ON TABLE library_stock_seen IS
  'A copy found on the shelf during a stock check. Once per copy per check. S4-API-130.';
