-- The school's subdomain on the family's side of a link (S3-API-10).
--
-- A linked parent sees their child's school data by signing in to that school
-- with the same phone, and signing in names the school by its slug. The open
-- tenant cannot look the slug up later - another school's tenant row is
-- invisible to it, which is the point - so it is recorded when the link is
-- made, as the school's name already is.
--
-- NOT NULL with no default: 0042 created this table and nothing wrote to it
-- before this item, so there is no row to backfill. A database that somehow
-- has one fails here loudly rather than holding links nobody can follow.

ALTER TABLE family_school_link ADD COLUMN school_slug text NOT NULL;

ALTER TABLE family_school_link ADD CONSTRAINT family_school_link_slug_shape
  CHECK (school_slug ~ '^[a-z][a-z0-9-]{1,62}$');
