-- Only a guardian or staff starts a course purchase. S3-API-20.
--
-- Owner decision, 2026-10-22: a pupil does not start a purchase. Buying one
-- seat on a course (POST /v1/learning/purchases) needed R on smart_lms and
-- reach to the child. The pupil preset (S3-API-15) holds smart_lms R - it is
-- how a child opens the catalogue and plays a lesson - and reaches its own
-- record, so a child with their own login could open an order on themselves.
--
-- Permissions are rows, so the rule is a cell: course_purchases, split out of
-- smart_lms in authz/default-matrix.json, W on it to open the order. The
-- parent, class teacher, HOD and principal presets hold it; the pupil preset
-- does not. See the matrix's $course_purchases_note and docs/design/README.md
-- for why no existing cell would do.
--
-- This file does one thing: course_purchases follows smart_lms wherever a
-- school's plan lists it, exactly as 0051 did for learning_progress. A school
-- whose modules_enabled is NULL has every module and needs nothing. A school
-- with an explicit list that includes smart_lms bought the LMS when buying a
-- course was part of it; without this, every purchase at that school - a
-- guardian's and the office's alike - would start failing closed the day the
-- route moved to the new module. A list without smart_lms has no courses to
-- sell and is left alone, as is the open learning tenant (0042), whose '[]'
-- reaches no module at all.
--
-- The cells themselves are not written here. role_permission is the school's
-- own, and the presets reach it through authz:sync and the seed, from the
-- matrix file, as every other cell does. A role a school authored itself, not
-- one of the presets, holds no course_purchases until the school grants it:
-- that fails closed - its holders cannot start a purchase - rather than this
-- file guessing which of a school's roles are a child's.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Appends "course_purchases" to modules_enabled where it lists
--     smart_lms. No such school exists in a seeded database, where
--     modules_enabled is NULL.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["course_purchases"]'::jsonb
 WHERE modules_enabled ? 'smart_lms'
   AND NOT modules_enabled ? 'course_purchases';
