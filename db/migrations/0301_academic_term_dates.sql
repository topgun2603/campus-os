-- The dates a term runs between. S4-API-90, building on 0277.
--
-- A term was a name and a position, which is enough for a kit to say "Term 2"
-- and not enough for anything that counts days: internal assessment marks
-- attendance over the term (ADR-0034), and a returnable kit is due back when the
-- term ends rather than on 31 March. Optional, because the board templates
-- carry names only and a school adds its dates when it has them.
--
-- Both or neither: a term that starts and never ends would count attendance to
-- the end of time. That two terms of a campus and year do not overlap is the
-- API's rule, not a constraint here - an exclusion constraint needs btree_gist,
-- and every writer of dates goes through one service.

ALTER TABLE academic_term
  ADD COLUMN starts_on date,
  ADD COLUMN ends_on   date,
  ADD CONSTRAINT academic_term_dates_together
    CHECK ((starts_on IS NULL) = (ends_on IS NULL)),
  ADD CONSTRAINT academic_term_dates_ordered
    CHECK (ends_on IS NULL OR ends_on >= starts_on);
