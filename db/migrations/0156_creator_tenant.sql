-- A teacher with no school sells as a tenant of their own. S4-API-13, ADR-0020.
--
-- ADR-0020 section 2: an independent creator gets a tenant of kind `creator`,
-- one per creator. Not rows in the open tenant with a creator_id column - that
-- would leave creator A's drafts, sales and payouts apart from creator B's
-- only by an application filter, and row level security is the floor. With a
-- tenant each, every existing policy separates them, and the course, order,
-- invoice and settlement code serves a creator unchanged because the seller's
-- tenant keeps the sale (ADR-0014).
--
-- Three things here.
--
-- **A fourth kind.** Unlike the platform and the open tenant there are many,
-- so no one-of-a-kind index. What makes them one per creator is the phone
-- that proved itself at sign-up, carried on the tenant row as creator_phone
-- with a partial unique index. A replayed sign-up finds the creator's tenant
-- by it rather than opening a second. Only a creator tenant carries one.
--
-- **The creator's profile.** creator_profile, one per creator tenant: the
-- display name learners see, the legal name the bill of supply and KYC
-- (S4-PAY-01) need, and the GST state the creator supplies from. It lives in
-- the creator's tenant, so neither a school nor another creator can read it.
--
-- **Kind-checked.** A creator_profile row belongs only in a creator tenant,
-- by 0042's app_row_in_tenant_kind - a profile in a school would be a
-- stranger's legal name in a school's data.
--
-- Opening the tenant itself - the one write to `tenant` a request ever makes -
-- is 0157's, beside the preset it opens with.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Widens tenant_kind_known by one value; every existing row stays valid.
--   * Adds tenant.creator_phone, NULL on every existing row, which is what
--     the new check asks of a tenant that is not a creator's.
--   * Adds creator_profile, empty.

-- ---------------------------------------------------------- a fourth kind

ALTER TABLE tenant DROP CONSTRAINT tenant_kind_known;
ALTER TABLE tenant ADD CONSTRAINT tenant_kind_known
  CHECK (kind IN ('school', 'platform', 'open', 'creator'));

COMMENT ON COLUMN tenant.kind IS
  'A school; the single platform tenant whose users support them; the single open learning tenant for '
  'families with no school; or one independent creator who sells courses with no school (ADR-0020).';

ALTER TABLE tenant ADD COLUMN creator_phone text;

ALTER TABLE tenant
  ADD CONSTRAINT tenant_creator_phone_shape
    CHECK (creator_phone IS NULL OR creator_phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- A creator tenant names the phone it was opened for, and nothing else
  -- names one. A school with a creator_phone would be findable as a creator.
  ADD CONSTRAINT tenant_creator_phone_iff_creator
    CHECK ((kind = 'creator') = (creator_phone IS NOT NULL));

CREATE UNIQUE INDEX tenant_one_creator_per_phone
  ON tenant (creator_phone) WHERE kind = 'creator';

COMMENT ON COLUMN tenant.creator_phone IS
  'A creator tenant only: the phone whose one-time code opened it. One creator tenant per phone.';

-- ------------------------------------------------------- creator_profile

CREATE TABLE creator_profile (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  -- The creator: the app_user of this tenant who signed up.
  user_id        uuid NOT NULL,
  -- What learners see on the marketplace.
  display_name   text NOT NULL,
  -- The name on a PAN and a bank account: KYC and the bill of supply.
  legal_name     text NOT NULL,
  -- Two-digit GST state code the creator supplies from (0054's list).
  state_code     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT creator_profile_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT creator_profile_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT creator_profile_display_name_present
    CHECK (btrim(display_name) <> '' AND length(display_name) <= 120),
  CONSTRAINT creator_profile_legal_name_present
    CHECK (btrim(legal_name) <> '' AND length(legal_name) <= 160),
  CONSTRAINT creator_profile_state_code_known CHECK (gst_state_name(state_code) IS NOT NULL),
  -- One creator per creator tenant: the tenant is the creator.
  CONSTRAINT creator_profile_one_per_tenant UNIQUE (tenant_id),
  CONSTRAINT creator_profile_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER creator_profile_set_updated_at BEFORE UPDATE ON creator_profile
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER creator_profile_in_creator_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON creator_profile
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('creator');

ALTER TABLE creator_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_profile FORCE  ROW LEVEL SECURITY;

CREATE POLICY creator_profile_isolation ON creator_profile
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a creator who leaves is a closed tenant, and the profile is what
-- their past sales' bills of supply were made out from.
GRANT SELECT, INSERT, UPDATE ON creator_profile TO campus_os_app;

COMMENT ON TABLE creator_profile IS
  'An independent creator (ADR-0020): display, legal name and GST state. One per creator tenant.';
