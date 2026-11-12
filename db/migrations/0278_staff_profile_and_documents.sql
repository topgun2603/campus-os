/*
 * 0278: a staff record a school can actually keep (S4-API-77, S4-API-78).
 *
 * Owner, 2026-11-12: "adding a staff does not contain enough information ...
 * the designation should come from the settings, the department also, an
 * option to upload the photo, their academic certificates and a preview".
 *
 * Three things.
 *
 * 1. The personal, contact, qualification and statutory fields an Indian
 *    school's staff register carries, as typed columns rather than a jsonb
 *    bag, so a CHECK can hold a PAN to its shape and a report can filter on
 *    them. Every one is optional: a cook joins with a name and a date.
 *
 *    Aadhaar is held as its last four digits only. The Aadhaar Act limits
 *    who may store the full number and how (a vault, s.29 and the 2016
 *    regulations); a school ERP is not that, and the last four is what a
 *    register needs to tell two people apart and match a paper form.
 *
 * 2. A photograph, as the student's (0026): an object key on the row, the
 *    bytes in the store, never in Postgres.
 *
 * 3. Documents - certificates, mark sheets, an experience letter - as rows of
 *    staff_document, each one object in the store. Same type and size limits
 *    as homework files (0073), held here too so a second writer cannot store
 *    more.
 *
 * And the lists behind the form's dropdowns, for schools opened before they
 * existed: Department, Employment type and Staff document type join Staff
 * designation in Settings. A school that already has a list of that key keeps
 * its own.
 */

ALTER TABLE staff
  ADD COLUMN gender                text,
  ADD COLUMN date_of_birth         date,
  ADD COLUMN blood_group           text,
  ADD COLUMN father_or_spouse_name text,
  ADD COLUMN address               text,
  ADD COLUMN alt_phone             text,
  ADD COLUMN emergency_name        text,
  ADD COLUMN emergency_phone       text,
  ADD COLUMN employment_type       text,
  ADD COLUMN qualification         text,
  ADD COLUMN specialization        text,
  ADD COLUMN experience_years      numeric(4,1),
  ADD COLUMN pan                   text,
  ADD COLUMN aadhaar_last4         text,
  ADD COLUMN uan                   text,
  ADD COLUMN photo_key             text,
  ADD COLUMN photo_content_type    text,
  ADD COLUMN photo_updated_at      timestamptz,

  ADD CONSTRAINT staff_pan_shape CHECK (pan IS NULL OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  ADD CONSTRAINT staff_aadhaar_last4_shape CHECK (aadhaar_last4 IS NULL OR aadhaar_last4 ~ '^[0-9]{4}$'),
  ADD CONSTRAINT staff_uan_shape CHECK (uan IS NULL OR uan ~ '^[0-9]{12}$'),
  ADD CONSTRAINT staff_experience_sane CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 60),
  ADD CONSTRAINT staff_born_before_joining CHECK (date_of_birth IS NULL OR date_of_birth < joined_on),
  ADD CONSTRAINT staff_photo_together CHECK ((photo_key IS NULL) = (photo_content_type IS NULL)),
  ADD CONSTRAINT staff_photo_type CHECK (
    photo_content_type IS NULL OR photo_content_type IN ('image/jpeg', 'image/png', 'image/webp')
  );

COMMENT ON COLUMN staff.aadhaar_last4 IS
  'The last four digits only. The full number is never stored: the Aadhaar Act limits that to a vault.';

CREATE TABLE staff_document (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  staff_id          uuid NOT NULL,

  -- From the school's "Staff document type" list, as its label: what the
  -- register prints. Free of a foreign key, as every lookup value is.
  doc_type          text NOT NULL,
  title             text NOT NULL,

  kind              text NOT NULL,
  content_type      text NOT NULL,
  byte_size         bigint NOT NULL,
  -- What it is shown and downloaded as, cleaned; never part of the key.
  file_name         text NOT NULL,
  object_key        text NOT NULL,

  uploaded_by_label text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  -- The staff member's own campus, so a campus-scoped grant reaches exactly
  -- the documents of the people it reaches.
  CONSTRAINT staff_document_staff_same_campus
    FOREIGN KEY (tenant_id, staff_id, branch_id) REFERENCES staff (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT staff_document_kind_known CHECK (kind IN ('photo', 'pdf')),
  CONSTRAINT staff_document_type_matches_kind CHECK (
    (kind = 'photo' AND content_type IN ('image/jpeg', 'image/png', 'image/webp'))
    OR (kind = 'pdf' AND content_type = 'application/pdf')
  ),
  CONSTRAINT staff_document_size_allowed CHECK (
    byte_size > 0 AND byte_size <= CASE kind WHEN 'photo' THEN 10485760 ELSE 20971520 END
  ),
  CONSTRAINT staff_document_text_present CHECK (
    btrim(doc_type) <> '' AND btrim(title) <> '' AND length(title) <= 120
    AND btrim(file_name) <> '' AND length(file_name) <= 130
  ),
  CONSTRAINT staff_document_key_unique UNIQUE (object_key)
);

CREATE INDEX staff_document_staff_idx ON staff_document (tenant_id, staff_id, created_at);

ALTER TABLE staff_document ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_document FORCE  ROW LEVEL SECURITY;

CREATE POLICY staff_document_isolation ON staff_document
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, DELETE ON staff_document TO campus_os_app;

COMMENT ON TABLE staff_document IS
  'A certificate or other document on a staff record; the bytes are in the file store. S4-API-78.';

-- The new lists, for every school that has lists at all (a school opened
-- before 0278). Written as the school's own rows; a key it already has wins.
DO $$
DECLARE
  seed record;
  school record;
  list_id uuid;
BEGIN
  FOR seed IN
    SELECT * FROM (VALUES
      ('staff_department', 'Department',
       'Departments on the staff register and the staff form.',
       ARRAY['academics','science','mathematics','languages','social_science','computer_science','physical_education','arts','administration','accounts','library','transport','housekeeping'],
       ARRAY['Academics','Science','Mathematics','Languages','Social Science','Computer Science','Physical Education','Arts','Administration','Accounts','Library','Transport','Housekeeping']),
      ('employment_type', 'Employment type',
       'How a member of staff is employed.',
       ARRAY['permanent','probation','contract','part_time','visiting'],
       ARRAY['Permanent','On probation','Contract','Part-time','Visiting']),
      ('staff_document_type', 'Staff document type',
       'What a document uploaded to a staff record is.',
       ARRAY['class_10','class_12','degree','post_graduation','b_ed','other_qualification','experience_letter','id_proof','address_proof','other'],
       ARRAY['Class 10 mark sheet','Class 12 mark sheet','Degree certificate','Post-graduation certificate','B.Ed. certificate','Other qualification','Experience letter','ID proof','Address proof','Other'])
    ) AS s(key, name, description, vals, labels)
  LOOP
    FOR school IN SELECT DISTINCT tenant_id FROM lookup_list LOOP
      INSERT INTO lookup_list (tenant_id, key, name, description, system)
      VALUES (school.tenant_id, seed.key, seed.name, seed.description, true)
      ON CONFLICT (tenant_id, key) DO NOTHING
      RETURNING id INTO list_id;
      IF list_id IS NOT NULL THEN
        FOR i IN 1 .. array_length(seed.vals, 1) LOOP
          INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal)
          VALUES (school.tenant_id, list_id, seed.vals[i], seed.labels[i], i - 1)
          ON CONFLICT DO NOTHING;
        END LOOP;
      END IF;
      list_id := NULL;
    END LOOP;
  END LOOP;
END
$$;
