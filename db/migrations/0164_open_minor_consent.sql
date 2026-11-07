-- A learner aged 13 to 17 signs up themselves, and a parent consents. S4-API-15.
--
-- ADR-0020 section 4 settles what ADR-0018 point 4 left open: in the open
-- learning tenant the platform is the data fiduciary, so the platform collects
-- verifiable parental consent (DPDP s.9) for a learner under 18. The learner
-- gives their own phone and a parent's; the parent gets an SMS with a one-time
-- code and a link to the consent page; approving needs the code, because a link
-- alone can be forwarded to the child.
--
-- Three tables, split by how long each must live.
--
--   open_minor_consent_request  The ask, and the only place the minimum data
--                               lives before a parent says yes: first name,
--                               year of birth, the learner's phone and the
--                               parent's. Deleted outright on decline or
--                               expiry - "everything but an audit stub".
--
--   open_minor_consent_code     The one-time codes sent to the parent's phone,
--                               stored as hashes, each with its own attempt
--                               count. Go with their request.
--
--   open_minor_consent          The evidence of a yes: who, when, to which text
--                               version, by which method. Never deleted (no
--                               DELETE grant), stamped on withdrawal, and not a
--                               foreign key to the learner's account - "they
--                               agreed on the 3rd and withdrew on the 9th" is
--                               the record a regulator asks for, and it must
--                               outlive the account it was about.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Widens consent_text's purpose check by one value and publishes the first
--     text for it. Existing texts and records are untouched.
--   * Creates three empty tables in the open tenant's kind only.

-- ------------------------------------------------------------ the wording

ALTER TABLE consent_text DROP CONSTRAINT consent_text_purpose_known;
ALTER TABLE consent_text ADD CONSTRAINT consent_text_purpose_known
  CHECK (purpose IN ('child_account', 'school_link', 'minor_self_signup'));

-- 0042 wrote its texts before it forced row level security on; this table is
-- forced now, and the owner that runs migrations is not a superuser on RDS.
ALTER TABLE consent_text NO FORCE ROW LEVEL SECURITY;

INSERT INTO consent_text (tenant_id, branch_id, purpose, version, body)
SELECT t.id, b.id, 'minor_self_signup', '2026-10-v1',
       'I am the parent or lawful guardian of this learner, who is under 18. I allow Campus OS '
    || 'Open Learning to keep their account and to process their first name, year of birth, '
    || 'phone number and learning activity only to provide courses, course discussions and '
    || 'their progress. They cannot pay for anything themselves. Their data is not sold and '
    || 'not used for advertising. I can withdraw this consent at any time with a code sent to '
    || 'this phone, and their account then returns to browse only.'
  FROM tenant t JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'
 WHERE t.kind = 'open';

ALTER TABLE consent_text FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------- the ask

/*
 * One learner's request for one parent's consent.
 *
 * Exactly the four facts the ADR allows before a yes, and the bookkeeping to
 * reach the parent: a hash of the link's token (the token itself is sent and
 * never stored, like a guardian_link_code), when it lapses, how many SMS it
 * has cost.
 *
 * status is pending or approved. There is no declined or expired: both delete
 * the row. Withdrawal turns an approved request back to pending with a new
 * token and a new expiry, so a parent who changes their mind can approve again
 * and a parent who does not lets it lapse.
 *
 * learner_user_id cascades: if the account goes, its request goes. The
 * service deletes the request and the account together on purge anyway; the
 * cascade is so that no other path leaves a parent's phone behind.
 */
CREATE TABLE open_minor_consent_request (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  learner_user_id  uuid NOT NULL,

  first_name       text NOT NULL,
  birth_year       integer NOT NULL,
  learner_phone    text NOT NULL,
  parent_phone     text NOT NULL,

  token_hash       text NOT NULL,
  status           text NOT NULL DEFAULT 'pending',
  expires_at       timestamptz NOT NULL,
  -- Codes sent for this request, ever. Capped by the service.
  codes_sent       integer NOT NULL DEFAULT 0,

  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT open_minor_consent_request_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT open_minor_consent_request_learner_same_tenant
    FOREIGN KEY (tenant_id, learner_user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT open_minor_consent_request_status_known CHECK (status IN ('pending', 'approved')),
  CONSTRAINT open_minor_consent_request_first_name_only
    CHECK (btrim(first_name) <> '' AND first_name !~ '\s' AND length(first_name) <= 60),
  -- 13 to 17 by year alone means a span of 12 to 18 years ago; a little slack
  -- either side so a row written on 31 December still reads true on 1 January.
  CONSTRAINT open_minor_consent_request_birth_year_sane CHECK (birth_year BETWEEN 1990 AND 2100),
  CONSTRAINT open_minor_consent_request_learner_phone_shape CHECK (learner_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT open_minor_consent_request_parent_phone_shape CHECK (parent_phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- A child cannot be their own parent's phone.
  CONSTRAINT open_minor_consent_request_two_phones CHECK (parent_phone <> learner_phone),
  CONSTRAINT open_minor_consent_request_token_shape CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- The owner's default is seven days; nothing lives longer than a fortnight
  -- whatever the configuration says.
  CONSTRAINT open_minor_consent_request_short_lived
    CHECK (expires_at <= updated_at + interval '14 days'),
  CONSTRAINT open_minor_consent_request_codes_counted CHECK (codes_sent >= 0),

  CONSTRAINT open_minor_consent_request_token_unique UNIQUE (tenant_id, token_hash),
  -- One request per learner account, ever: a second sign-up signs them in.
  CONSTRAINT open_minor_consent_request_one_per_learner UNIQUE (tenant_id, learner_user_id),
  CONSTRAINT open_minor_consent_request_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX open_minor_consent_request_parent_idx
  ON open_minor_consent_request (tenant_id, parent_phone, created_at DESC);
CREATE INDEX open_minor_consent_request_expiry_idx
  ON open_minor_consent_request (expires_at) WHERE status = 'pending';

CREATE TRIGGER open_minor_consent_request_set_updated_at BEFORE UPDATE ON open_minor_consent_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER open_minor_consent_request_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON open_minor_consent_request
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- ------------------------------------------------------------ the codes

/*
 * A one-time code sent to the parent's phone for one request.
 *
 * use says what it may be spent on: 'decide' (approve or decline a pending
 * request) or 'withdraw' (take back an approved one). A code sent to decide is
 * no good for withdrawing and the other way round, so a code read off the
 * parent's phone during the yes cannot be replayed later to undo it.
 *
 * Attempts are counted before the code is compared, as otp_challenge does, and
 * the fifth wrong guess burns the code.
 */
CREATE TABLE open_minor_consent_code (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  request_id    uuid NOT NULL,
  parent_phone  text NOT NULL,
  use           text NOT NULL,
  code_hash     text NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  max_attempts  integer NOT NULL DEFAULT 5,
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT open_minor_consent_code_request_same_tenant
    FOREIGN KEY (tenant_id, request_id) REFERENCES open_minor_consent_request (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT open_minor_consent_code_use_known CHECK (use IN ('decide', 'withdraw')),
  CONSTRAINT open_minor_consent_code_phone_shape CHECK (parent_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT open_minor_consent_code_attempts_bounded
    CHECK (attempts >= 0 AND max_attempts BETWEEN 1 AND 10),
  CONSTRAINT open_minor_consent_code_short_lived
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '1 hour')
);

CREATE INDEX open_minor_consent_code_request_idx
  ON open_minor_consent_code (tenant_id, request_id, created_at DESC);
CREATE INDEX open_minor_consent_code_phone_idx
  ON open_minor_consent_code (tenant_id, parent_phone, created_at DESC);

CREATE TRIGGER open_minor_consent_code_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON open_minor_consent_code
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- --------------------------------------------------------- the evidence

/*
 * A parent's yes, as it was given.
 *
 * Who: the phone the code went to (which is what the code proves) and the
 * name the parent typed. For whom: the learner's account id, first name and
 * year of birth as they stood. When, from where, to which text and by which
 * method: the columns say. method is 'sms_otp', the only one there is.
 *
 * learner_user_ref and request_ref are not foreign keys, on purpose: a lapsed
 * or withdrawn learner's account is deleted, and this row is the proof that
 * what was processed in between was processed with consent.
 */
CREATE TABLE open_minor_consent (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  request_ref       uuid NOT NULL,
  learner_user_ref  uuid NOT NULL,
  learner_first_name text NOT NULL,
  learner_birth_year integer NOT NULL,

  parent_phone      text NOT NULL,
  given_by_label    text NOT NULL,
  method            text NOT NULL DEFAULT 'sms_otp',

  purpose           text NOT NULL DEFAULT 'minor_self_signup',
  consent_text_id   uuid NOT NULL,

  given_at          timestamptz NOT NULL DEFAULT now(),
  ip                inet,
  user_agent        text,

  withdrawn_at      timestamptz,
  withdrawn_reason  text,

  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT open_minor_consent_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT open_minor_consent_text_same_purpose
    FOREIGN KEY (tenant_id, consent_text_id, purpose)
    REFERENCES consent_text (tenant_id, id, purpose) ON DELETE RESTRICT,

  CONSTRAINT open_minor_consent_purpose CHECK (purpose = 'minor_self_signup'),
  CONSTRAINT open_minor_consent_method_known CHECK (method IN ('sms_otp')),
  CONSTRAINT open_minor_consent_label_present
    CHECK (btrim(given_by_label) <> '' AND length(given_by_label) <= 120),
  CONSTRAINT open_minor_consent_phone_shape CHECK (parent_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT open_minor_consent_withdrawn_after_given
    CHECK (withdrawn_at IS NULL OR withdrawn_at >= given_at),
  CONSTRAINT open_minor_consent_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- At most one live yes per request: a second approval of the same ask is a bug.
CREATE UNIQUE INDEX open_minor_consent_one_live
  ON open_minor_consent (tenant_id, request_ref) WHERE withdrawn_at IS NULL;
CREATE INDEX open_minor_consent_learner_idx
  ON open_minor_consent (tenant_id, learner_user_ref, given_at DESC);

CREATE TRIGGER open_minor_consent_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON open_minor_consent
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

/*
 * Evidence is stamped, never rewritten. Only the withdrawal columns may change,
 * and only from empty to set.
 */
CREATE FUNCTION open_minor_consent_is_evidence() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL
     OR NEW.withdrawn_at IS NULL
     OR (to_jsonb(NEW) - 'withdrawn_at' - 'withdrawn_reason')
        IS DISTINCT FROM (to_jsonb(OLD) - 'withdrawn_at' - 'withdrawn_reason') THEN
    RAISE EXCEPTION 'open_minor_consent is evidence: only a withdrawal may be stamped on it, once'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER open_minor_consent_is_evidence
  BEFORE UPDATE ON open_minor_consent
  FOR EACH ROW EXECUTE FUNCTION open_minor_consent_is_evidence();

-- ---------------------------------------------------- isolation and grants

ALTER TABLE open_minor_consent_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent_request FORCE  ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent_code    ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent_code    FORCE  ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent         ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent         FORCE  ROW LEVEL SECURITY;

CREATE POLICY open_minor_consent_request_isolation ON open_minor_consent_request
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY open_minor_consent_code_isolation ON open_minor_consent_code
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY open_minor_consent_isolation ON open_minor_consent
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The ask and its codes are deleted on decline and expiry; that is the point.
GRANT SELECT, INSERT, UPDATE, DELETE ON open_minor_consent_request TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON open_minor_consent_code TO campus_os_app;
-- The evidence is not.
GRANT SELECT, INSERT, UPDATE ON open_minor_consent TO campus_os_app;

COMMENT ON TABLE open_minor_consent_request IS
  'A learner aged 13-17 asking a parent to consent (ADR-0020). Holds first name, birth year and two phones, nothing else; deleted on decline or expiry.';
COMMENT ON TABLE open_minor_consent_code IS
  'One-time codes sent to the parent for a consent request, hashed. decide codes approve or decline; withdraw codes withdraw.';
COMMENT ON TABLE open_minor_consent IS
  'Verifiable parental consent for a self-signed-up minor (DPDP s.9): who, when, text version, method. Never deleted; withdrawal is stamped.';
