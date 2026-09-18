-- UPI AutoPay: a standing authorisation, and the notice that must precede
-- every debit taken under it.
--
-- The handoff calls recurring collection the single biggest lever on a
-- school's collection rate, and it is - a parent authorises once and the
-- fee arrives on time for the rest of the year. What makes it more than a
-- saved card is that NPCI puts two rules around it, and both of them are
-- structure rather than policy.
--
-- **The cap is enforced by the payer's bank.** A mandate authorises "up to
-- this much, this often, until this date", and a debit above the cap is
-- refused downstream. So the cap is a column, checked before a debit is
-- attempted - a school that raises its fees mid-year must find out here
-- rather than from a failed collection run.
--
-- **A debit must be preceded by a notice to the payer.** Not accompanied
-- by one: ahead of it. That single rule is why there are two tables. If
-- notifying and debiting were one operation they could be one row written
-- once, and they cannot be - a debit is scheduled, a notice goes out, and
-- only later does money move. `mandate_debit` is that gap made into a row,
-- and it is what lets the scheduler in S2-OPS-01 read a queue rather than
-- invent one.
--
-- What is deliberately not modelled here is the aggregator's own vocabulary.
-- ADR-0007 chose Razorpay Route and recorded no limits or timings, and this
-- follows it: the provider's token and customer references are two columns
-- and everything else it returns goes in a jsonb payload. A schema shaped
-- around one vendor's field names is a migration the day they rename one.

/*
 * `payment` could not be referenced, and now can.
 *
 * Every other table in this schema carries `UNIQUE (tenant_id, id)` so a
 * composite foreign key can point at it and carry the tenant through -
 * which is what stops one school's row referencing another's. `payment`
 * was written without one in 0011 and nothing had needed to reference it
 * until now, so the omission was invisible until `mandate_debit` tried.
 *
 * Adding it is free: `id` is already the primary key, so the pair is
 * unique by construction and the index is the only new thing. It is
 * first in this file because the table below points at it.
 */
ALTER TABLE payment ADD CONSTRAINT payment_tenant_scoped_key UNIQUE (tenant_id, id);

CREATE TABLE payment_mandate (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- Whose fees it pays. A guardian authorises it, but the mandate is
  -- about the child: guardians change and the authorisation follows the
  -- bill rather than the person who set it up.
  student_id    uuid NOT NULL,

  /*
   * Who authorised it, in words and by number.
   *
   * A label rather than a foreign key to app_user, for the same reason
   * audit_event carries one: the record has to stay readable after the
   * account is gone. The number is what the bank knows them by and what
   * the pre-debit notice is sent to.
   */
  payer_label   text,
  payer_phone   text,

  provider      text NOT NULL,
  -- The aggregator's customer and the token that represents the standing
  -- authorisation. The token is what a debit is charged against.
  provider_customer_ref text,
  provider_token_ref    text,
  provider_payload      jsonb,

  /*
   * The cap, which the payer's bank enforces.
   *
   * Not the fee. The mandate is authorised for a ceiling and each debit
   * is for whatever is actually due under it, so a school sets this high
   * enough to cover a term's worst case and debits the real amount.
   */
  max_amount_paise bigint NOT NULL,

  -- How often a debit may be taken. 'as_presented' is NPCI's own term for
  -- a mandate with no fixed period, which is what a school with irregular
  -- instalments actually needs.
  frequency     text NOT NULL DEFAULT 'monthly',

  starts_on     date NOT NULL,
  -- Mandates expire. A school that never looks at this discovers it in
  -- the term the collections stop.
  ends_on       date,

  status        text NOT NULL DEFAULT 'pending',
  -- Why it is not usable any more, where somebody said. A revoked
  -- mandate with no reason is the row a parent will ring about.
  ended_reason  text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payment_mandate_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payment_mandate_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_mandate_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_mandate_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * One token is one mandate.
   *
   * The aggregator's token is the authorisation; two rows sharing one
   * would mean two schedules debiting the same standing instruction, and
   * the parent seeing twice what they agreed to.
   */
  CONSTRAINT payment_mandate_token_unique UNIQUE (tenant_id, provider, provider_token_ref),

  CONSTRAINT payment_mandate_cap_positive CHECK (max_amount_paise > 0),
  CONSTRAINT payment_mandate_frequency_known
    CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'as_presented')),
  CONSTRAINT payment_mandate_status_known
    CHECK (status IN ('pending', 'active', 'paused', 'revoked', 'expired', 'failed')),
  CONSTRAINT payment_mandate_ends_after_it_starts
    CHECK (ends_on IS NULL OR ends_on >= starts_on),
  -- An active mandate has a token to charge against. One without is a
  -- registration that never completed, and calling it active would make
  -- every collection run fail at the last step.
  CONSTRAINT payment_mandate_active_has_a_token
    CHECK (status <> 'active' OR provider_token_ref IS NOT NULL),
  -- Ended one way or another, and somebody said why.
  CONSTRAINT payment_mandate_ended_explained
    CHECK (status NOT IN ('revoked', 'failed') OR btrim(coalesce(ended_reason, '')) <> ''),
  CONSTRAINT payment_mandate_phone_shape
    CHECK (payer_phone IS NULL OR payer_phone ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE TRIGGER payment_mandate_touch BEFORE UPDATE ON payment_mandate
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "Which children are on AutoPay", asked before every collection run.
CREATE INDEX payment_mandate_active_idx
  ON payment_mandate (tenant_id, student_id)
  WHERE status = 'active';

-- ------------------------------------------- the notice, then the debit

/*
 * One intended debit, from notice to money.
 *
 * This table is the pre-debit notification rule made into a row. A debit
 * is written when it is decided, the notice is sent against it, and the
 * charge happens afterwards - so at any moment there is a record saying
 * what is about to be taken, whether the payer was told, and when.
 *
 * It is also the queue. The scheduler reads "due, not yet notified" and
 * later "notified long enough ago, not yet charged", which is two index
 * scans rather than a second system keeping its own list.
 */
CREATE TABLE mandate_debit (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  mandate_id    uuid NOT NULL,

  -- What it is collecting. Null where a school debits against a mandate
  -- without an invoice behind it, which is unusual and worth allowing.
  invoice_id    uuid,

  amount_paise  bigint NOT NULL,
  -- The day the money is meant to move. The notice goes before this.
  due_on        date NOT NULL,

  /*
   * When the payer was told, and which message it was.
   *
   * Both, because "we notified them" is a claim and the message row is
   * the evidence. A reference rather than a foreign key with a cascade:
   * the log outlives whatever it was about.
   */
  notified_at   timestamptz,
  notice_message_id uuid,

  status        text NOT NULL DEFAULT 'scheduled',
  -- The payment this became, once money actually moved.
  payment_id    uuid,
  failure       text,

  /*
   * Names this attempt, so a collection run that repeats does not debit
   * a family twice. The same bargain payments and SMS already make, and
   * the one that matters most here: this one takes money.
   */
  idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mandate_debit_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT mandate_debit_mandate_fk
    FOREIGN KEY (tenant_id, mandate_id) REFERENCES payment_mandate (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT mandate_debit_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id)
    ON DELETE SET NULL (invoice_id),
  CONSTRAINT mandate_debit_payment_fk
    FOREIGN KEY (tenant_id, payment_id) REFERENCES payment (tenant_id, id)
    ON DELETE SET NULL (payment_id),
  CONSTRAINT mandate_debit_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT mandate_debit_idempotency_unique UNIQUE (tenant_id, idempotency_key),

  CONSTRAINT mandate_debit_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT mandate_debit_status_known
    CHECK (status IN ('scheduled', 'notified', 'charged', 'failed', 'cancelled')),
  /*
   * A notified debit has a time, and a time means it was notified.
   *
   * The pair that makes the notice period checkable at all: with a
   * timestamp on the row, "was this notified long enough before it was
   * charged" is a question the data can answer months later.
   */
  CONSTRAINT mandate_debit_notified_has_a_time
    CHECK ((status IN ('notified', 'charged')) = (notified_at IS NOT NULL)),
  -- Money moved, so there is a payment to point at.
  CONSTRAINT mandate_debit_charged_has_a_payment
    CHECK ((status = 'charged') = (payment_id IS NOT NULL)),
  CONSTRAINT mandate_debit_failure_explained
    CHECK (status <> 'failed' OR btrim(coalesce(failure, '')) <> ''),
  CONSTRAINT mandate_debit_idempotency_present CHECK (btrim(idempotency_key) <> '')
);

CREATE TRIGGER mandate_debit_touch BEFORE UPDATE ON mandate_debit
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The scheduler's two queries, as two partial indexes. "What is due and
-- nobody has told the parent about" and "what was told and may now be
-- charged".
CREATE INDEX mandate_debit_to_notify_idx
  ON mandate_debit (tenant_id, due_on)
  WHERE status = 'scheduled';

CREATE INDEX mandate_debit_to_charge_idx
  ON mandate_debit (tenant_id, notified_at)
  WHERE status = 'notified';

-- "What has this family been debited", the question after a dispute.
CREATE INDEX mandate_debit_by_mandate_idx ON mandate_debit (tenant_id, mandate_id, due_on DESC);

-- ---------------------------------------- a payment may come from a mandate

/*
 * Which standing authorisation a payment was taken under, where one was.
 *
 * Null for everything a parent pays by hand, which is most of it. It is
 * here rather than only on mandate_debit because the question "was this
 * charge automatic" is asked of the payment - by a parent looking at a
 * receipt, and by a clerk looking at the day's collection.
 */
ALTER TABLE payment ADD COLUMN mandate_id uuid;

ALTER TABLE payment ADD CONSTRAINT payment_mandate_fk
  FOREIGN KEY (tenant_id, mandate_id) REFERENCES payment_mandate (tenant_id, id)
  ON DELETE SET NULL (mandate_id);

CREATE INDEX payment_mandate_idx ON payment (tenant_id, mandate_id)
  WHERE mandate_id IS NOT NULL;

-- -------------------------------------------------------------------- RLS

ALTER TABLE payment_mandate ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_mandate FORCE  ROW LEVEL SECURITY;
ALTER TABLE mandate_debit ENABLE ROW LEVEL SECURITY;
ALTER TABLE mandate_debit FORCE  ROW LEVEL SECURITY;

CREATE POLICY payment_mandate_isolation ON payment_mandate
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY mandate_debit_isolation ON mandate_debit
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE on either.
 *
 * A mandate is revoked and a debit is cancelled; both leave the row
 * saying so. "Show me that you were allowed to take this" is the whole
 * question an AutoPay dispute asks, and a deleted authorisation is the
 * one answer that cannot be given.
 */
GRANT SELECT, INSERT, UPDATE ON payment_mandate TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON mandate_debit TO ai_school_app;
