-- Alumni and donations: an opt-in alumni register, what alumni give back,
-- donation campaigns, donations, and gap-free 80G receipts. S4-API-10.
--
-- The handoff's screen map has "Alumni & donations - campaigns, donations,
-- give-back" at /alumni, and the prototype draws it: alumni on record,
-- campaigns with a goal and a bar, recent donations ("80G receipt sent",
-- "gateway pending"), and an "alumni give back" card. Its footnote is the
-- rule: "Receipts carry 80G details; donations never appear on a student's
-- fee statement." Nothing in the schema could hold any of it.
--
-- Eight things, and the decisions each one makes.
--
-- **An alumnus is on the register because they asked to be.** opted_in_at
-- and its source are NOT NULL: there is no row for a former pupil who never
-- agreed. Being on the register and being contacted are two consents, not
-- one, so email and phone may be held only while contact consent stands,
-- and withdrawing it clears them (a CHECK, not a habit). Opting out is
-- one-way and clears everything but the name and batch, which donations
-- already made still point at.
--
-- **Money goes where fee money goes.** An online donation is paid through
-- the same payment row, webhook, reconciliation and settlement as a fee
-- (0011, 0021, 0043): payment gains donation_id and 0021's rule that a
-- payment belongs to something is widened by one. The order names the
-- school's own Route linked account (0053) and carries no platform leg - no
-- ADR gives the platform a commission on a donation (ADR-0007, ADR-0015).
--
-- **A receipt number is never lost.** The same answer 0015 and 0016 gave:
-- a counter row taken FOR UPDATE, not a sequence, so a capture that rolls
-- back hands its number to the next receipt. One series per campus per
-- financial year (April to March). A cancelled receipt keeps its number and
-- stays in the register with the note that cancelled it.
--
-- **The 80G rules the database can state, it states.** A receipt claims 80G
-- only if it names the school's registration; a cash donation above
-- Rs 2,000 never claims it (section 80G(5D)); an 80G receipt above the PAN
-- threshold carries a PAN. The receipt keeps a snapshot of the registration
-- and validity it was issued under, so renewing the registration later does
-- not rewrite receipts already given to donors.
--
-- **A PAN is held once, whole, and shown masked.** donation.donor_pan is the
-- only full copy and is read whole only through the finance permission (the
-- service decides; 0142 explains the cell). The receipt holds the masked
-- form a donor's copy prints.
--
-- The 80G registration is the trust's, not a campus's: like payout_account
-- (0023) it is one row per school. Every other table carries branch_id.

-- -------------------------------------------------------------- alumni

CREATE TABLE alumnus (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  -- The pupil record they were, when the school still has it.
  student_id  uuid,

  full_name   text NOT NULL,
  -- The year they left: "Rakesh Malhotra - 2004".
  batch_year  int  NOT NULL,

  opted_in_at   timestamptz NOT NULL DEFAULT now(),
  opt_in_source text NOT NULL,

  status        text NOT NULL DEFAULT 'active',
  opted_out_at  timestamptz,

  contact_consent    boolean NOT NULL DEFAULT false,
  contact_consent_at timestamptz,
  email       text,
  phone       text,
  city        text,
  occupation  text,

  recorded_by_label text NOT NULL,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT alumnus_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT alumnus_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT alumnus_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT alumnus_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT alumnus_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT alumnus_name_present CHECK (btrim(full_name) <> '' AND char_length(full_name) <= 120),
  CONSTRAINT alumnus_batch_sane CHECK (batch_year BETWEEN 1900 AND 2200),
  CONSTRAINT alumnus_source_known
    CHECK (opt_in_source IN ('form', 'email', 'event', 'in_person', 'phone', 'other')),
  CONSTRAINT alumnus_status_known CHECK (status IN ('active', 'opted_out')),
  CONSTRAINT alumnus_opted_out_dated CHECK ((status = 'opted_out') = (opted_out_at IS NOT NULL)),
  CONSTRAINT alumnus_consent_dated CHECK (contact_consent = (contact_consent_at IS NOT NULL)),
  -- The rule: no way to reach them is held without their consent to be reached.
  CONSTRAINT alumnus_contact_needs_consent
    CHECK (contact_consent OR (email IS NULL AND phone IS NULL)),
  -- Opted out: nothing about them beyond who they were.
  CONSTRAINT alumnus_opted_out_holds_nothing CHECK (
    status = 'active'
    OR (NOT contact_consent AND email IS NULL AND phone IS NULL AND city IS NULL AND occupation IS NULL)
  ),
  CONSTRAINT alumnus_email_shape
    CHECK (email IS NULL OR (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(email) <= 200)),
  CONSTRAINT alumnus_phone_shape CHECK (phone IS NULL OR phone ~ '^\+?[0-9]{10,15}$'),
  CONSTRAINT alumnus_extras_sane CHECK (
    (city IS NULL OR char_length(city) <= 80) AND (occupation IS NULL OR char_length(occupation) <= 120)
  )
);

CREATE TRIGGER alumnus_touch BEFORE UPDATE ON alumnus
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE UNIQUE INDEX alumnus_one_per_student
  ON alumnus (tenant_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX alumnus_by_campus ON alumnus (tenant_id, branch_id, batch_year DESC, full_name);

CREATE OR REPLACE FUNCTION alumnus_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.opted_in_at IS DISTINCT FROM OLD.opted_in_at
     OR NEW.opt_in_source IS DISTINCT FROM OLD.opt_in_source THEN
    RAISE EXCEPTION 'An alumnus keeps the campus, record and opt-in they were registered with'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'opted_out' AND (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.contact_consent OR NEW.email IS NOT NULL OR NEW.phone IS NOT NULL) THEN
    RAISE EXCEPTION 'An alumnus who opted out cannot be opted back in by the school'
      USING ERRCODE = 'check_violation',
            HINT = 'They opt in again as a new registration, with its own consent.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER alumnus_fixed
  BEFORE UPDATE ON alumnus
  FOR EACH ROW EXECUTE FUNCTION alumnus_is_fixed();

-- --------------------------------------------------------- give-back

CREATE TABLE alumni_give_back (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  alumnus_id  uuid NOT NULL,

  -- The prototype's four: career talks, mentorship, internships, content.
  kind        text NOT NULL,
  note        text NOT NULL,
  happened_on date NOT NULL,

  recorded_by_label text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT alumni_give_back_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT alumni_give_back_alumnus_fk
    FOREIGN KEY (tenant_id, alumnus_id, branch_id) REFERENCES alumnus (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT alumni_give_back_kind_known
    CHECK (kind IN ('career_talk', 'mentorship', 'internship', 'content', 'other')),
  CONSTRAINT alumni_give_back_note_present CHECK (btrim(note) <> '' AND char_length(note) <= 300)
);

CREATE INDEX alumni_give_back_by_campus ON alumni_give_back (tenant_id, branch_id, happened_on DESC);

-- ------------------------------------------------- the 80G registration

CREATE TABLE donation_registration (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,

  -- The trust or society that holds the registration, as the receipt names it.
  trust_name  text NOT NULL,
  trust_pan   text NOT NULL,
  trust_address text,
  -- The unique registration number under section 80G(5), as the approval reads.
  registration_no text NOT NULL,
  valid_from  date NOT NULL,
  valid_until date NOT NULL,

  updated_by_label text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT donation_registration_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT donation_registration_one_per_school UNIQUE (tenant_id),
  CONSTRAINT donation_registration_name_present
    CHECK (btrim(trust_name) <> '' AND char_length(trust_name) <= 200),
  CONSTRAINT donation_registration_pan_shape CHECK (trust_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  CONSTRAINT donation_registration_no_shape CHECK (registration_no ~ '^[A-Z0-9][A-Z0-9/().-]{5,49}$'),
  CONSTRAINT donation_registration_window CHECK (valid_until >= valid_from),
  CONSTRAINT donation_registration_address_sane
    CHECK (trust_address IS NULL OR char_length(trust_address) <= 400)
);

CREATE TRIGGER donation_registration_touch BEFORE UPDATE ON donation_registration
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------ campaigns

CREATE TABLE donation_campaign (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,

  name        text NOT NULL,
  purpose     text,
  goal_paise  bigint,
  starts_on   date NOT NULL,
  ends_on     date,
  -- How Form 10BD classifies what is given to it.
  donation_type text NOT NULL DEFAULT 'others',

  status      text NOT NULL DEFAULT 'open',
  closed_at   timestamptz,
  created_by_label text NOT NULL,
  closed_by_label  text,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT donation_campaign_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT donation_campaign_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_campaign_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT donation_campaign_campus_key UNIQUE (tenant_id, id, branch_id),
  CONSTRAINT donation_campaign_name_unique UNIQUE (tenant_id, branch_id, name),
  CONSTRAINT donation_campaign_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT donation_campaign_purpose_sane CHECK (purpose IS NULL OR char_length(purpose) <= 600),
  CONSTRAINT donation_campaign_goal_positive CHECK (goal_paise IS NULL OR goal_paise > 0),
  CONSTRAINT donation_campaign_window CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT donation_campaign_type_known CHECK (donation_type IN ('corpus', 'specific_grant', 'others')),
  CONSTRAINT donation_campaign_status_known CHECK (status IN ('open', 'closed')),
  CONSTRAINT donation_campaign_closed_together CHECK (
    (status = 'open' AND closed_at IS NULL AND closed_by_label IS NULL)
    OR (status = 'closed' AND closed_at IS NOT NULL AND closed_by_label IS NOT NULL)
  )
);

CREATE TRIGGER donation_campaign_touch BEFORE UPDATE ON donation_campaign
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION donation_campaign_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.donation_type IS DISTINCT FROM OLD.donation_type THEN
    RAISE EXCEPTION 'A campaign keeps its campus and the kind of donation it collects'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'closed' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A closed campaign cannot be reopened'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donation_campaign_fixed
  BEFORE UPDATE ON donation_campaign
  FOR EACH ROW EXECUTE FUNCTION donation_campaign_is_fixed();

-- ------------------------------------------------------------ donations

CREATE TABLE donation (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  -- Null: the school's general fund.
  campaign_id uuid,
  alumnus_id  uuid,

  donor_name    text NOT NULL,
  donor_email   text,
  donor_phone   text,
  donor_address text,
  -- The only whole copy. Read whole only through the finance permission.
  donor_pan     text,

  amount_paise  bigint NOT NULL,
  -- online: through the aggregator to the school's linked account.
  -- cash, cheque, bank_transfer: received by the school and recorded here.
  mode          text NOT NULL,
  -- A cheque number or a bank reference (UTR). Never an account number.
  instrument_ref text,
  -- The donor asked for an 80G receipt. Whether it is one is the receipt's.
  wants_80g     boolean NOT NULL DEFAULT true,

  -- pending: an online order not yet paid. received: the money is the
  -- school's and a receipt was issued. failed: never paid. refunded: given
  -- back, its receipt cancelled.
  status        text NOT NULL DEFAULT 'pending',
  received_on   date,
  refunded_at   timestamptz,
  refund_note   text,

  idempotency_key text NOT NULL,
  recorded_by_label text NOT NULL,
  refunded_by_label text,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT donation_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT donation_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- A campaign's donation is at the campaign's campus.
  CONSTRAINT donation_campaign_fk
    FOREIGN KEY (tenant_id, campaign_id, branch_id) REFERENCES donation_campaign (tenant_id, id, branch_id)
    ON DELETE RESTRICT,
  CONSTRAINT donation_alumnus_fk
    FOREIGN KEY (tenant_id, alumnus_id) REFERENCES alumnus (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT donation_idempotency_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT donation_idempotency_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT donation_name_present CHECK (btrim(donor_name) <> '' AND char_length(donor_name) <= 160),
  CONSTRAINT donation_email_shape
    CHECK (donor_email IS NULL OR (donor_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(donor_email) <= 200)),
  CONSTRAINT donation_phone_shape CHECK (donor_phone IS NULL OR donor_phone ~ '^\+?[0-9]{10,15}$'),
  CONSTRAINT donation_address_sane CHECK (donor_address IS NULL OR char_length(donor_address) <= 400),
  -- The Income Tax Department's shape: five letters, four digits, a letter.
  CONSTRAINT donation_pan_shape CHECK (donor_pan IS NULL OR donor_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  CONSTRAINT donation_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT donation_mode_known CHECK (mode IN ('online', 'cash', 'cheque', 'bank_transfer')),
  CONSTRAINT donation_instrument_sane
    CHECK (instrument_ref IS NULL OR (btrim(instrument_ref) <> '' AND char_length(instrument_ref) <= 60)),
  CONSTRAINT donation_status_known CHECK (status IN ('pending', 'received', 'failed', 'refunded')),
  -- Only an aggregator order waits or fails; money in hand is received at once.
  CONSTRAINT donation_offline_is_received
    CHECK (mode = 'online' OR status IN ('received', 'refunded')),
  CONSTRAINT donation_received_dated
    CHECK ((status IN ('received', 'refunded')) = (received_on IS NOT NULL)),
  CONSTRAINT donation_refunded_together CHECK (
    (status = 'refunded' AND refunded_at IS NOT NULL AND refunded_by_label IS NOT NULL
       AND btrim(coalesce(refund_note, '')) <> '')
    OR (status <> 'refunded' AND refunded_at IS NULL AND refund_note IS NULL AND refunded_by_label IS NULL)
  )
);

CREATE TRIGGER donation_touch BEFORE UPDATE ON donation
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX donation_by_campus ON donation (tenant_id, branch_id, created_at DESC);
CREATE INDEX donation_by_campaign ON donation (tenant_id, campaign_id) WHERE campaign_id IS NOT NULL;

CREATE OR REPLACE FUNCTION donation_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.campaign_id IS DISTINCT FROM OLD.campaign_id THEN
    RAISE EXCEPTION 'A donation keeps its amount, mode, campus and campaign'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Forward only: pending to received or failed, received to refunded.
  IF OLD.status <> NEW.status AND NOT (
       (OLD.status = 'pending' AND NEW.status IN ('received', 'failed'))
       OR (OLD.status = 'received' AND NEW.status = 'refunded')) THEN
    RAISE EXCEPTION 'A donation cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  -- Once money is the school's, who gave it and their PAN are what the receipt says.
  IF OLD.status <> 'pending' AND (
       NEW.donor_name IS DISTINCT FROM OLD.donor_name
       OR NEW.donor_pan IS DISTINCT FROM OLD.donor_pan
       OR NEW.wants_80g IS DISTINCT FROM OLD.wants_80g) THEN
    RAISE EXCEPTION 'A receipted donation cannot change its donor, PAN or 80G request'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donation_fixed
  BEFORE UPDATE ON donation
  FOR EACH ROW EXECUTE FUNCTION donation_is_fixed();

-- ------------------------------------------- the payment that pays one

ALTER TABLE payment ADD COLUMN donation_id uuid;

ALTER TABLE payment ADD CONSTRAINT payment_donation_fk
  FOREIGN KEY (tenant_id, donation_id) REFERENCES donation (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE payment DROP CONSTRAINT payment_belongs_to_something;
ALTER TABLE payment ADD CONSTRAINT payment_belongs_to_something
  CHECK (invoice_id IS NOT NULL OR mandate_id IS NOT NULL OR course_order_id IS NOT NULL
         OR donation_id IS NOT NULL);

-- One payment per donation: a second would be a second order a donor could pay.
CREATE UNIQUE INDEX payment_one_per_donation
  ON payment (tenant_id, donation_id) WHERE donation_id IS NOT NULL;

-- A donation is the school's alone: no commission leg (ADR-0015 is about network sales).
ALTER TABLE payment ADD CONSTRAINT payment_donation_has_no_platform_leg
  CHECK (donation_id IS NULL OR (platform_leg_paise = 0 AND platform_leg_account_ref IS NULL));

COMMENT ON COLUMN payment.donation_id IS
  'The donation this pays, when it pays one. Never on a fee statement: a donation is not an invoice.';

-- ------------------------------------------------------ the receipt series

CREATE TABLE donation_receipt_series (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  -- April to March, written '2026-27'.
  financial_year text NOT NULL,
  -- DON- and the campus code, so two campuses' receipts never share a number.
  prefix        text NOT NULL,
  width         int  NOT NULL DEFAULT 5,
  next_number   int  NOT NULL DEFAULT 1,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT donation_receipt_series_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_series_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_series_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT donation_receipt_series_unique UNIQUE (tenant_id, branch_id, financial_year),
  CONSTRAINT donation_receipt_series_year_shape CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT donation_receipt_series_prefix_shape CHECK (prefix ~ '^[A-Z0-9][A-Z0-9-]{0,15}$'),
  CONSTRAINT donation_receipt_series_width_sane CHECK (width BETWEEN 1 AND 9),
  CONSTRAINT donation_receipt_series_next_sane CHECK (next_number >= 1)
);

CREATE TRIGGER donation_receipt_series_touch BEFORE UPDATE ON donation_receipt_series
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A counter only moves forward, one at a time: never back, never skipping.
CREATE OR REPLACE FUNCTION donation_receipt_series_is_gapless() RETURNS trigger AS $$
BEGIN
  IF NEW.next_number <> OLD.next_number AND NEW.next_number <> OLD.next_number + 1 THEN
    RAISE EXCEPTION 'A receipt series moves forward by one: % to % would leave a gap or reuse a number',
      OLD.next_number, NEW.next_number
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.financial_year IS DISTINCT FROM OLD.financial_year
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR (OLD.next_number > 1 AND (NEW.prefix IS DISTINCT FROM OLD.prefix OR NEW.width IS DISTINCT FROM OLD.width)) THEN
    RAISE EXCEPTION 'A receipt series that has numbered a receipt keeps its year, campus and format'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donation_receipt_series_gapless
  BEFORE UPDATE ON donation_receipt_series
  FOR EACH ROW EXECUTE FUNCTION donation_receipt_series_is_gapless();

-- ------------------------------------------------------------- receipts

CREATE TABLE donation_receipt (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  donation_id   uuid NOT NULL,
  series_id     uuid NOT NULL,
  serial        int  NOT NULL,
  number        text NOT NULL,
  financial_year text NOT NULL,
  issued_on     date NOT NULL,

  -- What the donor's copy says, fixed when it was issued.
  donor_name    text NOT NULL,
  donor_address text,
  donor_pan_masked text,
  amount_paise  bigint NOT NULL,
  amount_words  text NOT NULL,
  mode          text NOT NULL,
  instrument_ref text,
  campaign_name text,
  donation_type text NOT NULL,

  eligible_80g  boolean NOT NULL,
  -- Why not, in words the receipt prints. Null exactly when it is eligible.
  not_eligible_reason text,
  trust_name    text,
  trust_pan     text,
  registration_no text,
  registration_valid_from  date,
  registration_valid_until date,

  status        text NOT NULL DEFAULT 'issued',
  cancelled_at  timestamptz,
  cancel_note   text,
  cancelled_by_label text,

  issued_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT donation_receipt_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_donation_fk
    FOREIGN KEY (tenant_id, donation_id) REFERENCES donation (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES donation_receipt_series (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT donation_receipt_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One receipt per donation: a webhook replayed is not a second receipt.
  CONSTRAINT donation_receipt_one_per_donation UNIQUE (tenant_id, donation_id),
  CONSTRAINT donation_receipt_serial_unique UNIQUE (tenant_id, series_id, serial),
  CONSTRAINT donation_receipt_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT donation_receipt_serial_sane CHECK (serial >= 1),
  CONSTRAINT donation_receipt_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT donation_receipt_words_present CHECK (btrim(amount_words) <> ''),
  CONSTRAINT donation_receipt_mode_known CHECK (mode IN ('online', 'cash', 'cheque', 'bank_transfer')),
  CONSTRAINT donation_receipt_type_known CHECK (donation_type IN ('corpus', 'specific_grant', 'others')),
  CONSTRAINT donation_receipt_pan_masked_shape
    CHECK (donor_pan_masked IS NULL OR donor_pan_masked ~ '^X{6}[0-9]{3}[A-Z]$'),
  -- The rules. 80G names a registration; cash above Rs 2,000 is never 80G
  -- (section 80G(5D)); a receipt that is not 80G says why.
  CONSTRAINT donation_receipt_80g_names_registration CHECK (
    NOT eligible_80g OR (registration_no IS NOT NULL AND trust_pan IS NOT NULL
      AND registration_valid_from IS NOT NULL AND registration_valid_until IS NOT NULL)
  ),
  CONSTRAINT donation_receipt_no_80g_on_cash_over_2000
    CHECK (NOT (eligible_80g AND mode = 'cash' AND amount_paise > 200000)),
  CONSTRAINT donation_receipt_reason_when_not_eligible
    CHECK (eligible_80g = (not_eligible_reason IS NULL)),
  CONSTRAINT donation_receipt_status_known CHECK (status IN ('issued', 'cancelled')),
  CONSTRAINT donation_receipt_cancelled_together CHECK (
    (status = 'issued' AND cancelled_at IS NULL AND cancel_note IS NULL AND cancelled_by_label IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_label IS NOT NULL
        AND btrim(coalesce(cancel_note, '')) <> '')
  )
);

CREATE TRIGGER donation_receipt_touch BEFORE UPDATE ON donation_receipt
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX donation_receipt_by_year ON donation_receipt (tenant_id, financial_year, branch_id, serial);

-- What a donor holds is fixed. The one change is issued to cancelled, with a note.
CREATE OR REPLACE FUNCTION donation_receipt_is_fixed() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'A cancelled receipt cannot be changed or reissued'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'cancelled_at', 'cancel_note', 'cancelled_by_label', 'updated_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status', 'cancelled_at', 'cancel_note', 'cancelled_by_label', 'updated_at']) THEN
    RAISE EXCEPTION 'An issued receipt cannot be edited; cancel it with a note'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER donation_receipt_fixed
  BEFORE UPDATE ON donation_receipt
  FOR EACH ROW EXECUTE FUNCTION donation_receipt_is_fixed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE alumnus                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE alumnus                  FORCE  ROW LEVEL SECURITY;
ALTER TABLE alumni_give_back         ENABLE ROW LEVEL SECURITY;
ALTER TABLE alumni_give_back         FORCE  ROW LEVEL SECURITY;
ALTER TABLE donation_registration    ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation_registration    FORCE  ROW LEVEL SECURITY;
ALTER TABLE donation_campaign        ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation_campaign        FORCE  ROW LEVEL SECURITY;
ALTER TABLE donation                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation                 FORCE  ROW LEVEL SECURITY;
ALTER TABLE donation_receipt_series  ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation_receipt_series  FORCE  ROW LEVEL SECURITY;
ALTER TABLE donation_receipt         ENABLE ROW LEVEL SECURITY;
ALTER TABLE donation_receipt         FORCE  ROW LEVEL SECURITY;

CREATE POLICY alumnus_isolation ON alumnus
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY alumni_give_back_isolation ON alumni_give_back
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY donation_registration_isolation ON donation_registration
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY donation_campaign_isolation ON donation_campaign
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY donation_isolation ON donation
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY donation_receipt_series_isolation ON donation_receipt_series
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY donation_receipt_isolation ON donation_receipt
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE anywhere: an alumnus opts out, a campaign closes, a donation is
-- refunded, and a receipt is cancelled - each kept, with who and why.
GRANT SELECT, INSERT, UPDATE ON alumnus                 TO ai_school_app;
GRANT SELECT, INSERT         ON alumni_give_back        TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON donation_registration   TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON donation_campaign       TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON donation                TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON donation_receipt_series TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON donation_receipt        TO ai_school_app;

COMMENT ON COLUMN donation.donor_pan IS
  'The donor''s PAN, whole. Shown whole only to a holder of the finance permission; everyone else, and every receipt, sees it masked.';
COMMENT ON TABLE donation_receipt IS
  'A donation receipt, numbered gaplessly per campus and financial year. Cancelled, never deleted or edited.';
