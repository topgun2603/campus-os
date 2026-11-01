-- S3-API-61: the staff register carries what a school actually writes down
-- about a person, so a record can be corrected rather than only added.
--
-- department, phone and email are the register's own, not the login's: most
-- support staff have no app_user, and a login's phone is a different fact
-- (it is what the teacher app signs in to). status_note is why somebody is
-- on leave or has left, in the school's words.

ALTER TABLE staff
  ADD COLUMN department  text,
  ADD COLUMN phone       text,
  ADD COLUMN email       text,
  ADD COLUMN status_note text;
