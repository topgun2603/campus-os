-- Why a copy is off the shelf. S4-API-127.
--
-- 0106 gave a copy four statuses and only the loans could move one: a copy
-- went out and came back, or went out and was lost. Nothing could take a torn
-- book out of circulation, and nothing could put a lost one back when it turned
-- up under a desk. The catalogue's upkeep (withdraw, reinstate) does both now,
-- and a withdrawn copy says why on the catalogue rather than only in the
-- audit trail.
--
-- The note belongs to the status it explains: set when a copy is withdrawn,
-- cleared when it comes back to the shelf. Nothing else changes.

ALTER TABLE library_copy ADD COLUMN status_note text;

ALTER TABLE library_copy ADD CONSTRAINT library_copy_status_note_length
  CHECK (status_note IS NULL OR char_length(status_note) <= 300);

-- A copy on the shelf or out on loan has nothing to explain.
ALTER TABLE library_copy ADD CONSTRAINT library_copy_status_note_only_off_shelf
  CHECK (status_note IS NULL OR status IN ('withdrawn', 'lost'));
