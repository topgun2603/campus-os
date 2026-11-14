/*
 * 0295: a pupil's Aadhaar is encrypted at rest (S4-API-100).
 *
 * Owner, 2026-11-14: "full number, encrypted". 0290 stored all twelve digits
 * in student.aadhaar, in plain text, because UDISE+ needs the whole number.
 * A database dump, a backup or a stray SELECT therefore carried every child's
 * Aadhaar. From here it is kept as:
 *
 *   aadhaar_cipher  AES-256-GCM under a key from CAMPUS_OS_PII_KEYS, which the
 *                   database never sees (services/api/src/common/pii-cipher.ts).
 *                   "<key id>:<base64 of IV, tag and ciphertext>", bound to the
 *                   school and the pupil, so it does not open on another row.
 *   aadhaar_last4   the last four digits: what a masked reader is shown
 *                   (XXXX-XXXX-1234) and what matches a card on the desk,
 *                   without the key.
 *
 * SQL cannot encrypt: the key is the API's alone. So this file does not move
 * the numbers. services/api/src/scripts/aadhaar-backfill.ts does, once, after
 * this is applied: it seals every plain value, sets the last four and nulls
 * the plain column, audited per pupil. It is idempotent.
 *
 * THE PLAIN COLUMN, from now on: student_aadhaar_sealed_only below is a CHECK
 * that it is NULL, added NOT VALID. NOT VALID means rows that already hold a
 * number are not checked now - so this applies on a fresh database, on the
 * development database and on the pilot whatever they hold - while every
 * INSERT, and every UPDATE of a row, is checked from this moment. Nothing can
 * put a plain number back, and a row still holding one cannot be changed
 * until the backfill has sealed it (the API says so in words; the backfill's
 * own UPDATE nulls the column and passes). Run the backfill straight after
 * applying this; deploy/pilot/server.sh does, on every release.
 *
 * Rejected:
 *   * Encrypting here with pgcrypto. The key would be a migration parameter,
 *     in the migration role's session and its logs - in the database after all.
 *   * Dropping student.aadhaar now. It holds the only copy of the numbers until
 *     the backfill has run. A later migration drops it (and 0290's shape CHECK
 *     with it) once every environment has been backfilled; VALIDATE CONSTRAINT
 *     student_aadhaar_sealed_only first proves none is left.
 *   * A CHECK added by the backfill. That needs the owner's DDL rights, and the
 *     backfill runs as campus_os_app, under row level security, like the API.
 */

ALTER TABLE student
  ADD COLUMN aadhaar_cipher text,
  ADD COLUMN aadhaar_last4  text,

  -- The shape of a sealed value, so a second writer cannot store the number
  -- here by mistake: a key id, a colon, base64. Twelve digits are not that.
  ADD CONSTRAINT student_aadhaar_cipher_shape
    CHECK (aadhaar_cipher IS NULL OR aadhaar_cipher ~ '^[a-z0-9]{1,16}:[A-Za-z0-9+/]{40,}={0,2}$'),
  ADD CONSTRAINT student_aadhaar_last4_shape
    CHECK (aadhaar_last4 IS NULL OR aadhaar_last4 ~ '^[0-9]{4}$'),
  -- Both or neither: a last four with nothing behind it, or a number the mask
  -- cannot show, is a half-written row.
  ADD CONSTRAINT student_aadhaar_sealed_pair
    CHECK ((aadhaar_cipher IS NULL) = (aadhaar_last4 IS NULL));

ALTER TABLE student
  ADD CONSTRAINT student_aadhaar_sealed_only CHECK (aadhaar IS NULL) NOT VALID;

COMMENT ON COLUMN student.aadhaar IS
  'Retired by 0295 (S4-API-100): must be NULL. Plain numbers from before 0295 are moved into aadhaar_cipher by services/api/src/scripts/aadhaar-backfill.ts; a later migration drops the column.';
COMMENT ON COLUMN student.aadhaar_cipher IS
  'The whole Aadhaar, AES-256-GCM under CAMPUS_OS_PII_KEYS (never in the database), bound to tenant and student. Opened only by the API, for readers whose student_records field mask shows aadhaar. S4-API-100.';
COMMENT ON COLUMN student.aadhaar_last4 IS
  'The last four digits of the Aadhaar: the mask XXXX-XXXX-1234 and matching a paper form, without the key. S4-API-100.';
