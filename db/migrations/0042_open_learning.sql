-- Learners without a school: the open learning tenant.
--
-- The owner's LMS vision (2026-10-19) has families who learn with no school at
-- all, and parents whose child's school also runs this ERP linking the two. The
-- obvious way to hold a family with no school is a row with no tenant, and that
-- is the one shape row level security cannot protect: every policy in this
-- schema is `tenant_id = app_current_tenant_id()`, and a NULL there matches
-- nothing - or, the moment somebody writes `OR tenant_id IS NULL` to make it
-- work, matches everybody.
--
-- So standalone families belong to a tenant: one, platform-owned, of a third
-- kind. Every policy keeps working unchanged. An open learner can never read a
-- school's rows and a school can never read theirs, for the same reason two
-- schools cannot read each other's - not because new code remembered to check.
--
-- Five decisions this file makes.
--
-- **The tenant is seeded here, not created at boot.** The application role
-- cannot insert a tenant: 0002 gives it no policy that would allow it, on
-- purpose, because provisioning is something the platform does with the owner
-- credential. Creating it at boot would mean either handing the API that
-- credential or adding an INSERT policy on `tenant` - both of which widen the
-- one table that every isolation guarantee hangs off. A migration already runs
-- as the owner, runs exactly once per database, and is checksummed. The API
-- finds the tenant by its slug through app_resolve_tenant, the keyhole that
-- already exists, and confirms its kind before trusting it.
--
-- **The tenant has no ERP modules.** modules_enabled is '[]', so
-- app_tenant_has_module answers false for every module, and every
-- PermissionService check inside this tenant fails closed. A role_grant
-- written here by mistake reaches nothing. Open learning endpoints are about a
-- family's own rows and are gated by ownership, not by the school matrix.
--
-- **A child profile cannot exist without a consent record.** DPDP 2023 s.9
-- requires verifiable parental consent before processing a child's data. That is
-- a NOT NULL foreign key here rather than a check in a service, so there is no
-- code path - including a future one - that writes a child first and asks
-- afterwards. The consent names the exact text version the parent agreed to,
-- and texts are append-only, so "what did they agree to" always has one answer.
--
-- **People are not shared across tenants.** 0001 says a person at two schools
-- is two app_user rows, and this keeps that rule. A parent who signs up here is
-- an app_user of the open tenant; linking to a school (S3-API-10) finds or
-- creates their app_user in that school, by the phone both sides verified. The
-- two rows are tied by the link tables below, never by one row spanning both.
--
-- **The link is two rows, one on each side.** A row has one tenant_id, and each
-- side needs to see its own: the school, to list and end the links to its
-- students; the family, to list and end its links to schools. guardian_link
-- lives in the school and is the one that matters - reach is decided there, by
-- student_guardian and role_grant, through the ordinary rules. The family's
-- family_school_link is its view of the same fact. Neither can read the other.

-- ------------------------------------------------------------ a third kind

ALTER TABLE tenant DROP CONSTRAINT tenant_kind_known;
ALTER TABLE tenant ADD CONSTRAINT tenant_kind_known
  CHECK (kind IN ('school', 'platform', 'open'));

-- One, for the same reason there is one platform tenant: two would be two
-- places a family might be, and the API would have to guess.
CREATE UNIQUE INDEX tenant_one_open ON tenant ((kind)) WHERE kind = 'open';

COMMENT ON COLUMN tenant.kind IS
  'A school; the single platform tenant whose users support them; or the single open learning tenant for families with no school.';

/*
 * The tenant itself, and its one campus.
 *
 * A branch because the schema expects every row to carry one, and a tenant
 * with none would make every branch_id here nullable for no reason but this.
 *
 * ON CONFLICT so that a database which already has a tenant on this slug -
 * none should - fails the kind check below loudly rather than this insert
 * silently doing nothing and the API trusting the wrong tenant.
 */
INSERT INTO tenant (slug, name, kind, modules_enabled)
VALUES ('open-learning', 'Open Learning', 'open', '[]'::jsonb)
ON CONFLICT (slug) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenant WHERE slug = 'open-learning' AND kind = 'open') THEN
    RAISE EXCEPTION 'The slug open-learning is taken by a tenant that is not the open learning tenant.';
  END IF;
END;
$$;

INSERT INTO branch (tenant_id, code, name)
SELECT id, 'OPEN', 'Open learning' FROM tenant WHERE kind = 'open'
ON CONFLICT (tenant_id, code) DO NOTHING;

/*
 * Whether a tenant is of the kind a table belongs to.
 *
 * Family rows belong only in the open tenant and link codes only in a school.
 * A family row in a school would be a household the school can read and that
 * consented to nothing of the sort; a link code in the open tenant would be a
 * code for a child no school holds. Composite foreign keys keep a row inside
 * its tenant; this keeps it inside the right kind of tenant.
 *
 * Invoker rights, deliberately. Under RLS the caller sees exactly its own
 * tenant row, and the row being written carries that tenant's id - so the
 * lookup succeeds for the right tenant and finds nothing for any other.
 */
CREATE FUNCTION app_row_in_tenant_kind() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  wanted text := TG_ARGV[0];
  actual text;
BEGIN
  SELECT kind INTO actual FROM tenant WHERE id = NEW.tenant_id;
  IF actual IS DISTINCT FROM wanted THEN
    RAISE EXCEPTION '% rows belong in a tenant of kind %, not %', TG_TABLE_NAME, wanted, coalesce(actual, 'an unknown one')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- -------------------------------------------------------- consent texts

/*
 * What a parent is shown and agrees to, by version.
 *
 * A consent record that says "agreed" without saying to what is no record at
 * all: the wording changes, and a dispute two years later asks about the
 * wording on the day. So a text is a row, a consent points at it, and a text
 * can never change once written - a new wording is a new version.
 *
 * The application may read these and nothing else. Wording is published by a
 * migration, reviewed like code, because it is a legal statement.
 */
CREATE TABLE consent_text (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- child_account: a parent allowing a profile for their child.
  -- school_link:   a parent allowing their child's school data to be joined
  --                to their open learning account.
  purpose       text NOT NULL,
  -- '2026-10-v1'. What the client echoes back to prove what it showed.
  version       text NOT NULL,
  body          text NOT NULL,
  published_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT consent_text_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT consent_text_purpose_known CHECK (purpose IN ('child_account', 'school_link')),
  CONSTRAINT consent_text_version_shape CHECK (version ~ '^[0-9]{4}-[0-9]{2}-v[0-9]+$'),
  CONSTRAINT consent_text_body_present CHECK (btrim(body) <> ''),
  CONSTRAINT consent_text_version_unique UNIQUE (tenant_id, purpose, version),
  CONSTRAINT consent_text_tenant_scoped_key UNIQUE (tenant_id, id),
  -- The target of consent_record's composite key, which is what makes a
  -- record's purpose and its text's purpose the same thing.
  CONSTRAINT consent_text_purpose_key UNIQUE (tenant_id, id, purpose)
);

CREATE FUNCTION consent_text_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'consent_text is append-only; % is not permitted', TG_OP
    USING HINT = 'Publish a new version. Consent records point at the old one and must keep meaning what they meant.';
END;
$$;

CREATE TRIGGER consent_text_is_final
  BEFORE UPDATE OR DELETE ON consent_text
  FOR EACH ROW EXECUTE FUNCTION consent_text_is_final();

CREATE TRIGGER consent_text_in_open_tenant
  BEFORE INSERT ON consent_text
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

INSERT INTO consent_text (tenant_id, branch_id, purpose, version, body)
SELECT t.id, b.id, 'child_account', '2026-10-v1',
       'I am the parent or lawful guardian of this child. I allow AI School Open Learning to '
    || 'create a learning profile for them and to process their name, age and learning '
    || 'activity only to provide courses and show me their progress. Their data is not sold, '
    || 'not used for advertising, and not shown to anybody I have not linked. I can withdraw '
    || 'this consent at any time, and their profile will then be removed.'
  FROM tenant t JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
 WHERE t.kind = 'open';

INSERT INTO consent_text (tenant_id, branch_id, purpose, version, body)
SELECT t.id, b.id, 'school_link', '2026-10-v1',
       'I am a parent or lawful guardian of this child. I allow their school to show me their '
    || 'attendance, published marks, homework and learning progress in this app, and I '
    || 'understand that the school will see that this account is linked. Either I or the '
    || 'school can end this link at any time, and the school''s data then stops being shown.'
  FROM tenant t JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
 WHERE t.kind = 'open';

-- ---------------------------------------------------------------- family

/*
 * A household with no school, owned by the parent who signed up.
 *
 * One per owner: a replayed sign-up finds the family it already made rather
 * than starting a second. The owner is an app_user of this tenant, signed in
 * by phone OTP like any parent.
 */
CREATE TABLE family (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  owner_user_id  uuid NOT NULL,
  display_name   text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT family_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT family_owner_same_tenant
    FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT family_display_name_present CHECK (btrim(display_name) <> ''),
  CONSTRAINT family_one_per_owner UNIQUE (tenant_id, owner_user_id),
  CONSTRAINT family_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER family_set_updated_at BEFORE UPDATE ON family
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER family_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON family
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- ------------------------------------------------------------- consent

/*
 * One parent agreeing to one text, for one purpose, at one moment.
 *
 * Who: the user, by id and by the name they gave - the id outlives nothing if
 * the account is removed, the label does. For which child: a child_account
 * consent is pointed at by exactly one learner_profile, and records the name
 * the parent gave for that child when they agreed, so the record reads on its
 * own. When, from where, and to what text version: the columns say.
 *
 * Never deleted: the application is granted no DELETE. Withdrawal is an
 * UPDATE that stamps withdrawn_at, because "they consented on the 3rd and
 * withdrew on the 9th" is the record a regulator asks for, and a deleted row
 * answers neither half.
 */
CREATE TABLE consent_record (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  family_id         uuid NOT NULL,

  given_by_user_id  uuid NOT NULL,
  given_by_label    text NOT NULL,

  purpose           text NOT NULL,
  consent_text_id   uuid NOT NULL,

  -- The child, as the parent named them when agreeing.
  subject_name      text NOT NULL,

  given_at          timestamptz NOT NULL DEFAULT now(),
  ip                inet,
  user_agent        text,

  withdrawn_at      timestamptz,
  withdrawn_reason  text,

  -- The client's key for the action that produced this consent, so a replay
  -- of "add my child" finds this row instead of writing a second consent.
  idempotency_key   text,

  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT consent_record_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT consent_record_family_same_tenant
    FOREIGN KEY (tenant_id, family_id) REFERENCES family (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT consent_record_user_same_tenant
    FOREIGN KEY (tenant_id, given_by_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  -- Purpose included, so a school_link text cannot back a child_account consent.
  CONSTRAINT consent_record_text_same_purpose
    FOREIGN KEY (tenant_id, consent_text_id, purpose)
    REFERENCES consent_text (tenant_id, id, purpose) ON DELETE RESTRICT,

  CONSTRAINT consent_record_purpose_known CHECK (purpose IN ('child_account', 'school_link')),
  CONSTRAINT consent_record_label_present CHECK (btrim(given_by_label) <> ''),
  CONSTRAINT consent_record_subject_present CHECK (btrim(subject_name) <> ''),
  CONSTRAINT consent_record_withdrawn_after_given
    CHECK (withdrawn_at IS NULL OR withdrawn_at >= given_at),
  CONSTRAINT consent_record_idempotency_key_shape
    CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 8 AND 100),

  CONSTRAINT consent_record_tenant_scoped_key UNIQUE (tenant_id, id),
  -- Targets for the composite keys below: a child's consent must be this
  -- family's, and of the child_account kind.
  CONSTRAINT consent_record_family_key UNIQUE (tenant_id, family_id, id),
  CONSTRAINT consent_record_family_purpose_key UNIQUE (tenant_id, family_id, id, purpose)
);

CREATE UNIQUE INDEX consent_record_idempotency_idx
  ON consent_record (tenant_id, family_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX consent_record_family_idx ON consent_record (tenant_id, family_id, given_at DESC);

-- --------------------------------------------------------------- learner

/*
 * A child with a learning profile and no school.
 *
 * consent_id is NOT NULL, UNIQUE, and a composite foreign key that carries
 * the family and the purpose: the consent must exist, must be this family's,
 * must be for a child account, and covers this one child only. The trigger
 * adds the one thing a key cannot say - that the consent has not been
 * withdrawn.
 */
CREATE TABLE learner_profile (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  family_id      uuid NOT NULL,

  consent_id     uuid NOT NULL,
  -- Always 'child_account'; a column so the composite key below can name it.
  consent_purpose text NOT NULL DEFAULT 'child_account',

  full_name      text NOT NULL,
  date_of_birth  date,
  -- What they are studying at, in the family's words: "Grade 6", "Class VIII".
  -- Free text; it picks courses, it does not enrol anybody anywhere.
  grade_label    text,

  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT learner_profile_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT learner_profile_family_same_tenant
    FOREIGN KEY (tenant_id, family_id) REFERENCES family (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT learner_profile_consent_for_this_child
    FOREIGN KEY (tenant_id, family_id, consent_id, consent_purpose)
    REFERENCES consent_record (tenant_id, family_id, id, purpose) ON DELETE RESTRICT,

  CONSTRAINT learner_profile_consent_purpose CHECK (consent_purpose = 'child_account'),
  CONSTRAINT learner_profile_one_child_per_consent UNIQUE (consent_id),
  CONSTRAINT learner_profile_name_present CHECK (btrim(full_name) <> ''),
  CONSTRAINT learner_profile_born_in_the_past
    CHECK (date_of_birth IS NULL OR date_of_birth <= current_date),
  CONSTRAINT learner_profile_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT learner_profile_family_key UNIQUE (tenant_id, family_id, id)
);

CREATE INDEX learner_profile_family_idx ON learner_profile (tenant_id, family_id);

CREATE TRIGGER learner_profile_set_updated_at BEFORE UPDATE ON learner_profile
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION learner_profile_consent_is_live() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM consent_record
     WHERE id = NEW.consent_id AND withdrawn_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'consent % has been withdrawn; a child profile cannot rest on it', NEW.consent_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learner_profile_consent_is_live
  BEFORE INSERT OR UPDATE OF consent_id ON learner_profile
  FOR EACH ROW EXECUTE FUNCTION learner_profile_consent_is_live();

-- ----------------------------------------------------- the school's side

/*
 * A one-time code a school issues so a parent can link to one student.
 *
 * In the school's tenant, because it is the school's act about the school's
 * student. The code itself is never stored, only its SHA-256: a code is
 * fifty random bits typed once, so a slow hash buys nothing a short expiry
 * and a one-use rule do not already, and the lookup has to be by hash.
 *
 * for_phone, when set, binds the code to the number the school has on file,
 * so a code read off a fridge by the wrong person is a code that does not
 * work for them.
 */
CREATE TABLE guardian_link_code (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  student_id         uuid NOT NULL,

  code_hash          text NOT NULL,
  for_phone          text,

  issued_by_user_id  uuid NOT NULL,
  expires_at         timestamptz NOT NULL,
  consumed_at        timestamptz,
  -- Withdrawn by the school before anybody used it.
  revoked_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT guardian_link_code_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT guardian_link_code_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT guardian_link_code_issuer_same_tenant
    FOREIGN KEY (tenant_id, issued_by_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT guardian_link_code_hash_shape CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT guardian_link_code_phone_shape
    CHECK (for_phone IS NULL OR for_phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- A code that lives for months is a standing credential; a week is plenty
  -- for a letter home to arrive, and anything longer is refused.
  CONSTRAINT guardian_link_code_short_lived
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '14 days'),
  CONSTRAINT guardian_link_code_used_once
    CHECK (consumed_at IS NULL OR revoked_at IS NULL),

  CONSTRAINT guardian_link_code_unique UNIQUE (tenant_id, code_hash),
  CONSTRAINT guardian_link_code_tenant_scoped_key UNIQUE (tenant_id, id),
  -- The target of guardian_link's key, which is what makes a code good for
  -- its own student and nobody else.
  CONSTRAINT guardian_link_code_student_key UNIQUE (tenant_id, id, student_id)
);

CREATE INDEX guardian_link_code_student_idx ON guardian_link_code (tenant_id, student_id, created_at DESC);

CREATE TRIGGER guardian_link_code_in_school
  BEFORE INSERT ON guardian_link_code
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

/*
 * One family linked to one student, as the school sees it.
 *
 * This is the row that matters. The parent's reach is the ordinary rule -
 * student_guardian and a parent grant scoped to own_children, both in this
 * school - and this records that the link put them there, so that ending it
 * takes away exactly what it added and nothing the school recorded itself.
 *
 *   guardian_created  this link wrote the student_guardian row, so ending it
 *                     deletes the row. False when the school already had the
 *                     parent as a guardian - ending the link is then not the
 *                     school removing a parent it registered.
 *   role_grant_id     the parent grant this link wrote, if it wrote one.
 *
 * family_ref is the family in the open tenant, and is not a foreign key for
 * the reason impersonation_grant.operator_user_id is not: it is another
 * tenant's row, and this record must stay readable whatever happens there.
 */
-- The target guardian_link's grant key needs. Every other table that is
-- pointed at across a composite key has had one since 0001; role_grant was
-- only ever pointed at by nothing.
ALTER TABLE role_grant ADD CONSTRAINT role_grant_tenant_scoped_key UNIQUE (tenant_id, id);

CREATE TABLE guardian_link (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  student_id         uuid NOT NULL,
  -- The parent, as a user of this school.
  user_id            uuid NOT NULL,
  code_id            uuid NOT NULL,

  family_ref         uuid NOT NULL,
  family_label       text NOT NULL,
  relationship       text NOT NULL,

  guardian_created   boolean NOT NULL,
  role_grant_id      uuid,

  linked_at          timestamptz NOT NULL DEFAULT now(),
  unlinked_at        timestamptz,
  unlinked_by_side   text,
  unlinked_by_label  text,
  unlink_reason      text,

  CONSTRAINT guardian_link_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT guardian_link_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT guardian_link_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  -- A code is good for its own student only.
  CONSTRAINT guardian_link_code_for_this_student
    FOREIGN KEY (tenant_id, code_id, student_id)
    REFERENCES guardian_link_code (tenant_id, id, student_id) ON DELETE CASCADE,
  CONSTRAINT guardian_link_grant_same_tenant
    FOREIGN KEY (tenant_id, role_grant_id) REFERENCES role_grant (tenant_id, id)
    ON DELETE SET NULL (role_grant_id),

  -- And it is good once.
  CONSTRAINT guardian_link_one_per_code UNIQUE (code_id),
  CONSTRAINT guardian_link_label_present CHECK (btrim(family_label) <> ''),
  CONSTRAINT guardian_link_relationship_present CHECK (btrim(relationship) <> ''),
  CONSTRAINT guardian_link_unlink_side_known
    CHECK (unlinked_by_side IS NULL OR unlinked_by_side IN ('school', 'family')),
  CONSTRAINT guardian_link_unlink_says_who
    CHECK ((unlinked_at IS NULL) = (unlinked_by_side IS NULL)),
  CONSTRAINT guardian_link_unlinked_after_linked
    CHECK (unlinked_at IS NULL OR unlinked_at >= linked_at),
  CONSTRAINT guardian_link_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- One live link per parent per child. Ended ones stay as history.
CREATE UNIQUE INDEX guardian_link_one_live
  ON guardian_link (tenant_id, student_id, user_id) WHERE unlinked_at IS NULL;
CREATE INDEX guardian_link_student_idx ON guardian_link (tenant_id, student_id, linked_at DESC);
CREATE INDEX guardian_link_user_idx ON guardian_link (tenant_id, user_id) WHERE unlinked_at IS NULL;

/*
 * A code that has expired, been withdrawn or been used does not make a link.
 *
 * The service checks all three under FOR UPDATE before it gets here, writes
 * the link, and only then stamps the code consumed; this is the floor beneath
 * it, so a second path into this table cannot skip them.
 */
CREATE FUNCTION guardian_link_code_is_live() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM guardian_link_code
     WHERE id = NEW.code_id
       AND revoked_at IS NULL
       AND expires_at > now()
       AND consumed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'link code % is expired, withdrawn or already used', NEW.code_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guardian_link_code_is_live
  BEFORE INSERT ON guardian_link
  FOR EACH ROW EXECUTE FUNCTION guardian_link_code_is_live();

-- ----------------------------------------------------- the family's side

/*
 * The same link, as the family sees it.
 *
 * Written in the open tenant after the school's row, and ended alongside it.
 * school_tenant_id is a real foreign key - to `tenant`, which every row in the
 * schema points at - so a link cannot name a school that does not exist. The
 * school's own ids (its link, its student) are not keys, because they are
 * another tenant's rows; they are what the API uses to end the right link
 * there.
 *
 * learner_id ties the school's student to a child profile the family already
 * has, when they have one; a parent linking a child who never had an open
 * profile leaves it empty.
 */
CREATE TABLE family_school_link (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  family_id          uuid NOT NULL,
  learner_id         uuid,
  consent_id         uuid NOT NULL,
  consent_purpose    text NOT NULL DEFAULT 'school_link',

  school_tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  school_name        text NOT NULL,
  school_link_id     uuid NOT NULL,
  school_student_id  uuid NOT NULL,
  student_label      text NOT NULL,

  linked_at          timestamptz NOT NULL DEFAULT now(),
  unlinked_at        timestamptz,
  unlinked_by_side   text,

  CONSTRAINT family_school_link_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT family_school_link_family_same_tenant
    FOREIGN KEY (tenant_id, family_id) REFERENCES family (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT family_school_link_learner_in_family
    FOREIGN KEY (tenant_id, family_id, learner_id)
    REFERENCES learner_profile (tenant_id, family_id, id) ON DELETE SET NULL (learner_id),
  CONSTRAINT family_school_link_consent_for_linking
    FOREIGN KEY (tenant_id, family_id, consent_id, consent_purpose)
    REFERENCES consent_record (tenant_id, family_id, id, purpose) ON DELETE RESTRICT,

  CONSTRAINT family_school_link_consent_purpose CHECK (consent_purpose = 'school_link'),
  CONSTRAINT family_school_link_one_per_consent UNIQUE (consent_id),
  CONSTRAINT family_school_link_one_per_school_link UNIQUE (tenant_id, school_link_id),
  -- Not to itself. A family cannot be linked to the open tenant as a school.
  CONSTRAINT family_school_link_to_another_tenant CHECK (school_tenant_id <> tenant_id),
  CONSTRAINT family_school_link_unlink_side_known
    CHECK (unlinked_by_side IS NULL OR unlinked_by_side IN ('school', 'family')),
  CONSTRAINT family_school_link_unlink_says_who
    CHECK ((unlinked_at IS NULL) = (unlinked_by_side IS NULL)),
  CONSTRAINT family_school_link_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX family_school_link_family_idx ON family_school_link (tenant_id, family_id, linked_at DESC);

-- ---------------------------------------------------- isolation and grants

ALTER TABLE consent_text        ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_text        FORCE  ROW LEVEL SECURITY;
ALTER TABLE family              ENABLE ROW LEVEL SECURITY;
ALTER TABLE family              FORCE  ROW LEVEL SECURITY;
ALTER TABLE consent_record      ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_record      FORCE  ROW LEVEL SECURITY;
ALTER TABLE learner_profile     ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_profile     FORCE  ROW LEVEL SECURITY;
ALTER TABLE guardian_link_code  ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_link_code  FORCE  ROW LEVEL SECURITY;
ALTER TABLE guardian_link       ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_link       FORCE  ROW LEVEL SECURITY;
ALTER TABLE family_school_link  ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_school_link  FORCE  ROW LEVEL SECURITY;

CREATE POLICY consent_text_isolation ON consent_text
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY family_isolation ON family
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY consent_record_isolation ON consent_record
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY learner_profile_isolation ON learner_profile
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY guardian_link_code_isolation ON guardian_link_code
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY guardian_link_isolation ON guardian_link
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY family_school_link_isolation ON family_school_link
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Wording is published by migration; the application only reads it.
GRANT SELECT ON consent_text TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON family TO ai_school_app;
-- No DELETE: a consent is withdrawn, never erased.
GRANT SELECT, INSERT, UPDATE ON consent_record TO ai_school_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON learner_profile TO ai_school_app;
-- No DELETE on either side of a link, or on a code: "who could see my child,
-- and since when" has to stay answerable after the link ends.
GRANT SELECT, INSERT, UPDATE ON guardian_link_code TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON guardian_link TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON family_school_link TO ai_school_app;

COMMENT ON TABLE family IS
  'A household in the open learning tenant, owned by the parent who signed up. One per owner.';
COMMENT ON TABLE consent_record IS
  'Verifiable parental consent (DPDP): who, for which child, when, and to which consent_text version. Withdrawn, never deleted.';
COMMENT ON TABLE learner_profile IS
  'A child learning with no school. Cannot exist without a live child_account consent from its own family.';
COMMENT ON TABLE guardian_link_code IS
  'A one-time, short-lived code a school issues so a parent can link to one student. Only the hash is stored.';
COMMENT ON TABLE guardian_link IS
  'A family linked to a student, as the school sees it. Records exactly what the link added, so ending it removes only that.';
COMMENT ON TABLE family_school_link IS
  'A family linked to a student at a school, as the family sees it. The school side (guardian_link) is authoritative.';
