-- Consent evidence: what the school tells us its pupils' guardians agreed to.
-- S4-API-06, from ADR-0018 (DEC-06).
--
-- For a school's pupils the school is the data fiduciary and collects
-- verifiable parental consent through its own admission process. The platform
-- is the processor: it does not collect consent and does not judge whether it
-- is valid. What it does is record the evidence the school supplies, so the
-- school can show it and the platform can show it acted on instruction - and
-- refuse processing the school has no consent on record for.
--
-- One table, pupil_consent, and it is a history:
--
--   one row per thing that happened - a guardian gave consent for a purpose,
--   or withdrew it - with who (the guardian, by name and relationship, and as
--   a user of this school when they are one), how (the evidence type and a
--   reference to the school's own record), when the guardian did it, and which
--   version of the school's notice they were given.
--
-- Five decisions this file makes.
--
-- **Append-only.** No UPDATE or DELETE is granted, and a trigger refuses both
-- even from the owner. A mistake is corrected by recording what is true now,
-- and the trail keeps both.
--
-- **The latest record is the state, and withdrawal is a record like any
-- other.** pupil_consent_current is the latest row per pupil and purpose. A
-- withdrawal takes effect the moment it is written: there is no queue and no
-- flag to clear. A re-grant after a withdrawal is another row, and the latest
-- wins. To keep "latest" meaning "latest", a record may not be dated before
-- the one already on file for that pupil and purpose (a paper grant found in
-- a drawer cannot undo a withdrawal recorded yesterday), and none is dated in
-- the future.
--
-- **Purposes are the ones processing actually asks about.** school_administration
-- is the admission consent ADR-0018 says covers the school's ordinary
-- processing; ai_answer_sheet_reading is ADR-0017's (a scanned sheet goes to
-- an outside model, a sub-processor); classroom_recording is ADR-0013's (a
-- recording of children goes to the video service only with consent on
-- record); photo_publication is a pupil's photograph used outside the school.
-- A new purpose is a CHECK change in a migration, deliberately.
--
-- **The AI service cannot file a read of a sheet the school has no consent
-- for.** A trigger on ai_proposal refuses an 'ocr' proposal naming a pupil
-- whose latest ai_answer_sheet_reading record is not a grant - absent or
-- withdrawn - with a check_violation the AI gateway already passes through to
-- the API in its own words (422). It is SECURITY DEFINER because the AI role
-- reads no table but the bank and its add-on (db/test/ai-proposal.test.mjs);
-- the owner's policy below lets it read this table inside the school the
-- proposal is for and no other (0072's pattern). The API asks the same
-- question again before a confirmed read becomes a mark, and before anything
-- is sent to a model (PupilConsentService.require).
--
-- **Tenant and campus on every row, forced under RLS.** branch_id is the
-- pupil's campus when the record was written.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates pupil_consent and pupil_consent_current. No existing row moves.
--   * Adds a BEFORE INSERT trigger to ai_proposal. No 'ocr' proposal has been
--     filed by a real pipeline yet (S4-AI-05 is unbuilt); existing rows are
--     untouched, and the trigger asks only about new ones.

CREATE TABLE pupil_consent (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  student_id            uuid NOT NULL,

  purpose               text NOT NULL,
  decision              text NOT NULL,

  -- Who: the guardian as the school knows them, and as a user of this school
  -- when they are one (the service checks they are this pupil's guardian).
  guardian_user_id      uuid,
  given_by_name         text NOT NULL,
  given_by_relationship text NOT NULL,

  -- How the school verified it, and where its own record of it is.
  method                text NOT NULL,
  evidence_ref          text,
  -- The version of the school's privacy notice the guardian was given.
  notice_version        text,
  -- When the guardian gave or withdrew it - not when it was typed in.
  decided_at            timestamptz NOT NULL,
  note                  text,

  recorded_by_user_id   uuid NOT NULL,
  recorded_by_label     text NOT NULL,
  recorded_at           timestamptz NOT NULL DEFAULT now(),
  -- One request, one record: a double submit answers with the first.
  idempotency_key       text NOT NULL,

  CONSTRAINT pupil_consent_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT pupil_consent_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_consent_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_consent_guardian_fk
    FOREIGN KEY (tenant_id, guardian_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_consent_recorder_fk
    FOREIGN KEY (tenant_id, recorded_by_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_consent_idempotency_unique UNIQUE (tenant_id, recorded_by_user_id, idempotency_key),

  CONSTRAINT pupil_consent_purpose_known CHECK (purpose IN (
    'school_administration', 'ai_answer_sheet_reading', 'classroom_recording', 'photo_publication'
  )),
  CONSTRAINT pupil_consent_decision_known CHECK (decision IN ('granted', 'withdrawn')),
  CONSTRAINT pupil_consent_method_known CHECK (method IN (
    'signed_form', 'digital_signature', 'otp', 'email', 'in_person', 'phone', 'other'
  )),
  -- A grant is evidence: it names the school's record and the notice given.
  -- A withdrawal must be easy, so it needs neither.
  CONSTRAINT pupil_consent_grant_has_evidence CHECK (
    decision <> 'granted' OR (evidence_ref IS NOT NULL AND notice_version IS NOT NULL)
  ),
  CONSTRAINT pupil_consent_name_present
    CHECK (btrim(given_by_name) <> '' AND char_length(given_by_name) <= 120),
  CONSTRAINT pupil_consent_relationship_present
    CHECK (btrim(given_by_relationship) <> '' AND char_length(given_by_relationship) <= 40),
  CONSTRAINT pupil_consent_evidence_ref_shape
    CHECK (evidence_ref IS NULL OR (btrim(evidence_ref) <> '' AND char_length(evidence_ref) <= 200)),
  CONSTRAINT pupil_consent_notice_version_shape
    CHECK (notice_version IS NULL OR (btrim(notice_version) <> '' AND char_length(notice_version) <= 40)),
  CONSTRAINT pupil_consent_note_shape CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT pupil_consent_label_present CHECK (btrim(recorded_by_label) <> ''),
  CONSTRAINT pupil_consent_key_shape
    CHECK (char_length(idempotency_key) BETWEEN 1 AND 200),
  -- Not in the future: a withdrawal "from next month" would leave consent in
  -- force until then, which is not what withdrawing means here.
  CONSTRAINT pupil_consent_not_in_future
    CHECK (decided_at <= recorded_at + interval '5 minutes')
);

CREATE INDEX pupil_consent_latest
  ON pupil_consent (tenant_id, student_id, purpose, decided_at DESC, recorded_at DESC, id DESC);
CREATE INDEX pupil_consent_by_campus ON pupil_consent (tenant_id, branch_id, purpose);

COMMENT ON TABLE pupil_consent IS
  'Consent evidence the school supplies (ADR-0018). Append-only; the latest row per pupil and purpose is the state.';

-- ------------------------------------------------------------ append-only

CREATE FUNCTION pupil_consent_is_history() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A consent record cannot be changed or removed; record what is true now instead'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER pupil_consent_is_history
  BEFORE UPDATE OR DELETE ON pupil_consent
  FOR EACH ROW EXECUTE FUNCTION pupil_consent_is_history();

-- -------------------------------------------------- the latest is the latest

/*
 * Plain, not a definer: whoever writes a record reads its school's records.
 * Serialised per pupil and purpose, so two records written at once are
 * ordered and neither is dated before the other's.
 */
CREATE FUNCTION pupil_consent_in_order() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  latest timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended(NEW.tenant_id::text || '/' || NEW.student_id::text || '/' || NEW.purpose, 6));

  SELECT c.decided_at INTO latest
    FROM pupil_consent c
   WHERE c.tenant_id = NEW.tenant_id
     AND c.student_id = NEW.student_id
     AND c.purpose = NEW.purpose
   ORDER BY c.decided_at DESC
   LIMIT 1;

  IF latest IS NOT NULL AND NEW.decided_at < latest THEN
    RAISE EXCEPTION 'A consent record for this pupil and purpose is already dated %; a new one cannot be dated before it',
                    latest
      USING ERRCODE = 'check_violation',
            HINT = 'Record what is true now, dated today.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pupil_consent_in_order
  BEFORE INSERT ON pupil_consent
  FOR EACH ROW EXECUTE FUNCTION pupil_consent_in_order();

/*
 * The state: the latest record per pupil and purpose. A pupil with no row for
 * a purpose has no consent on record for it - a gap the school sees.
 */
CREATE VIEW pupil_consent_current WITH (security_invoker = true) AS
SELECT DISTINCT ON (c.tenant_id, c.student_id, c.purpose)
       c.*
  FROM pupil_consent c
 ORDER BY c.tenant_id, c.student_id, c.purpose, c.decided_at DESC, c.recorded_at DESC, c.id DESC;

-- -------------------------------------------------------------------- RLS

ALTER TABLE pupil_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE pupil_consent FORCE  ROW LEVEL SECURITY;

CREATE POLICY pupil_consent_isolation ON pupil_consent
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The owner reads it inside one school, for the AI guard below (0072).
CREATE POLICY pupil_consent_owner_reads ON pupil_consent
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON pupil_consent TO ai_school_app;
GRANT SELECT ON pupil_consent_current TO ai_school_app;

-- ----------------------------------------- the AI cannot read without consent

/*
 * An 'ocr' proposal is a model's read of one child's answer sheet (0105,
 * ADR-0017): payload.studentId names the child. Refused unless the latest
 * ai_answer_sheet_reading record for that child is a grant.
 *
 * A read that names no child is left to the rules that already refuse it: it
 * can never become a mark (0105's trigger, the confirm route's applier).
 */
CREATE FUNCTION ai_proposal_needs_consent() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  pupil text;
  latest text;
BEGIN
  IF NEW.kind <> 'ocr' THEN
    RETURN NEW;
  END IF;
  pupil := NEW.payload ->> 'studentId';
  IF pupil IS NULL OR pupil !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NEW;
  END IF;

  SELECT c.decision INTO latest
    FROM pupil_consent c
   WHERE c.tenant_id = NEW.tenant_id
     AND c.student_id = pupil::uuid
     AND c.purpose = 'ai_answer_sheet_reading'
   ORDER BY c.decided_at DESC, c.recorded_at DESC, c.id DESC
   LIMIT 1;

  IF latest IS NULL THEN
    RAISE EXCEPTION 'No parental consent to AI reading of answer sheets is on record for this pupil'
      USING ERRCODE = 'check_violation',
            HINT = 'The school records the consent it collected (POST /v1/consent/pupils/{studentId}/grants).';
  ELSIF latest <> 'granted' THEN
    RAISE EXCEPTION 'Parental consent to AI reading of answer sheets has been withdrawn for this pupil'
      USING ERRCODE = 'check_violation',
            HINT = 'Mark this pupil''s sheet by hand.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_proposal_needs_consent
  BEFORE INSERT ON ai_proposal
  FOR EACH ROW EXECUTE FUNCTION ai_proposal_needs_consent();
