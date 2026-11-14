/*
 * 0290: the student record holds the whole child (S4-API-97).
 *
 * Owner, 2026-11-14: "for student records, on click of view profile we should
 * see the details of the students, all kind of details" - and then chose every
 * group: address and contact, health basics, government IDs, background.
 *
 * Typed columns on student rather than a jsonb bag, as the staff record did
 * (0278): a CHECK can hold a PIN to its shape and a UDISE+ report can filter
 * on a social category. Every one is nullable - a child is admitted with a
 * name and a number, and the rest arrives over the first term.
 *
 * AADHAAR IS STORED WHOLE, which is the opposite of what 0278 decided for
 * staff (last four only). The difference is deliberate and the owner's: a
 * school must return a pupil's Aadhaar to UDISE+ and to scholarship portals,
 * and the last four cannot be returned to anybody. What keeps it from being
 * everybody's is the field mask, the same mechanism as the medical note:
 * `aadhaar` is denied in authz/default-matrix.json to every staff role that
 * cannot read the medical note, and those readers get "XXXX-XXXX-1234". The
 * Verhoeff check is the API's (students.dto.ts); the shape is held here too so
 * a second writer cannot store something that is not twelve digits.
 *
 * Blood group and allergies are health fields and are masked exactly as the
 * medical note is. Nothing else here is masked: an address is something a
 * class teacher who reads the child should be able to read too, which is the
 * default the matrix's denial-list design gives a new column.
 */

ALTER TABLE student
  -- Address and contact.
  ADD COLUMN address_line            text,
  ADD COLUMN city                    text,
  ADD COLUMN state                   text,
  ADD COLUMN pin_code                text,
  ADD COLUMN emergency_contact_name  text,
  -- Stored as +91 and ten digits, whatever the form was typed as. One shape,
  -- so a search or a dialler never has to guess.
  ADD COLUMN emergency_contact_phone text,

  -- Health basics. Masked with medical_notes.
  -- A value of the school's Blood group list (o_pos, ...), as the staff
  -- record holds it.
  ADD COLUMN blood_group             text,
  ADD COLUMN allergies               text,

  -- Government identifiers.
  ADD COLUMN aadhaar                 text,
  ADD COLUMN apaar_id                text,
  -- UDISE+ Permanent Education Number. Free of a shape check: the format has
  -- changed once already and a school copying it off a portal should not be
  -- refused by us.
  ADD COLUMN pen                     text,
  ADD COLUMN roll_number             text,

  -- Background.
  ADD COLUMN religion                text,
  -- UDISE+ categories, and what fee concessions are decided on.
  ADD COLUMN social_category         text,
  ADD COLUMN mother_tongue           text,
  ADD COLUMN nationality             text,
  ADD COLUMN previous_school         text,

  ADD CONSTRAINT student_pin_code_shape
    CHECK (pin_code IS NULL OR pin_code ~ '^[1-9][0-9]{5}$'),
  ADD CONSTRAINT student_emergency_phone_shape
    CHECK (emergency_contact_phone IS NULL OR emergency_contact_phone ~ '^\+91[0-9]{10}$'),
  ADD CONSTRAINT student_aadhaar_shape
    CHECK (aadhaar IS NULL OR aadhaar ~ '^[2-9][0-9]{11}$'),
  ADD CONSTRAINT student_apaar_id_shape
    CHECK (apaar_id IS NULL OR apaar_id ~ '^[0-9]{12}$'),
  ADD CONSTRAINT student_social_category_known
    CHECK (social_category IS NULL OR social_category IN ('General', 'OBC', 'SC', 'ST', 'EWS'));

COMMENT ON COLUMN student.aadhaar IS
  'All twelve digits, for UDISE+. Masked to the last four for every role whose student_records field mask denies it. S4-API-97.';

/*
 * The masks, for schools that already exist.
 *
 * The rule the matrix now states: a role that may not read a child's medical
 * note may not read their blood group, allergies or Aadhaar either. Applied
 * here to every student_records cell that denies medical_notes - preset or a
 * school's own clone - because it only ever tightens, and a school that wrote
 * its own mask hiding the diagnosis did not mean to show the allergy beside
 * it. A cell that already lists one of the new fields keeps its own list
 * otherwise; nothing is removed.
 *
 * Without this the new columns would be visible to a class teacher at every
 * school opened before today, which is the failure 0006's comment warns of.
 */
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

UPDATE role_permission
   SET field_mask = jsonb_set(
         field_mask,
         '{deny}',
         (SELECT jsonb_agg(DISTINCT f ORDER BY f)
            FROM jsonb_array_elements_text(
                   (field_mask -> 'deny') || '["blood_group", "allergies", "aadhaar"]'::jsonb
                 ) AS f)
       )
 WHERE module = 'student_records'
   AND field_mask -> 'deny' ? 'medical_notes';

ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
