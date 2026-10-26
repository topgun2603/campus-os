-- The learning app is a fourth app, and the build floor knows it. S3-API-39.
--
-- app_build_floor.flavor was checked against the three school apps. The
-- standalone learning app (S3-MOB-20) sends X-App-Flavor: learn on every
-- request, and the API refused every one of them - sign-up included - because
-- the header named an app that was not on the list. The list is in code
-- (releases/app-build.ts) and here; this is here.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces one CHECK constraint on app_build_floor with the same one that
--     also allows 'learn'. Every existing row already satisfies it. No rows
--     change, and no floor is created: an app with no floor is held to none,
--     which is where the learning app starts.
--   * Briefly takes an ACCESS EXCLUSIVE lock on app_build_floor to swap the
--     constraint. The table has a handful of rows (one per app per tenant).
--
-- HOW TO UNDO IT: put the three-name constraint back, after removing any
-- 'learn' row:
--
--   DELETE FROM app_build_floor WHERE flavor = 'learn';
--   ALTER TABLE app_build_floor DROP CONSTRAINT app_build_floor_flavor_known;
--   ALTER TABLE app_build_floor ADD CONSTRAINT app_build_floor_flavor_known
--     CHECK (flavor IN ('parent', 'student', 'teacher'));

ALTER TABLE app_build_floor DROP CONSTRAINT app_build_floor_flavor_known;
ALTER TABLE app_build_floor ADD CONSTRAINT app_build_floor_flavor_known
  CHECK (flavor IN ('parent', 'student', 'teacher', 'learn'));
