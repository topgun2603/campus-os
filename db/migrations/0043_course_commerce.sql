-- Courses that can be bought (S3-API-11).
--
-- 0034 gave content a 'premium' visibility - "paid catalogue" - and nothing
-- that could be paid. This is the rest of the sentence: a price on a course, an
-- order that goes through the aggregator, a GST invoice when the money lands,
-- an entitlement that the playback grant checks, and the creator's share of
-- every sale written down to the paisa.
--
-- Five decisions, and each one is a table or a constraint below.
--
-- **The course is the unit of sale, not the lesson.** 0034's course is already
-- "a set of content items in order", which is exactly what somebody buys. A
-- price per lesson would make a forty-lesson course forty invoices.
--
-- **A sale is a snapshot.** Price, rate, SAC code, creator and share are copied
-- onto the order when it is opened, because a listing repriced next week must
-- not rewrite last week's invoice - the same rule invoice_line follows when it
-- copies a fee head's name.
--
-- **One settlement leg, still.** ADR-0009 says every rupee settles to the
-- school's own linked account, and that a share the school holds for somebody
-- else is a ledger fact rather than a settlement fact. A creator's share is
-- exactly that. So the split here is recorded, not routed: the order carries
-- the creator's paise and the school's paise, they sum to the taxable value
-- by CHECK, and the split's state follows the payment through escrow -
-- held while the aggregator has the money, owed once it has settled to the
-- school, reversed if it is refunded. A creator paid directly by the
-- aggregator would be a Route transfer leg, and that supersedes ADR-0009
-- rather than arriving as a column.
--
-- **The leftover paisa goes to the school, always.** A share in basis points
-- does not divide every price - 33.33% of ₹99.99 is not a whole number of
-- paise - so the creator's share is floored and the school takes the
-- remainder. The school is the supplier on the invoice; the rounding belongs
-- to it, consistently, and a CHECK proves the two halves meet.
--
-- **An entitlement belongs to a person, never to a room.** A school buying for
-- a section buys a seat for every child in it on the day, and each child gets
-- their own row. A row for "section 8-C" would quietly cover every child moved
-- into 8-C afterwards, which is a price paid for forty and access given to
-- forty-five. A user buying for themselves - an open learner, once S3-DAT-06's
-- tenant exists - holds one by user id. Both are ordinary tenant-scoped rows,
-- so an open-learning tenant needs nothing from this file.

-- --------------------------------------------------------- the financial year

/*
 * The Indian financial year a moment falls in, written '2026-27'.
 *
 * April to March, in India's time zone - an invoice raised at 00:30 IST on 1
 * April is next year's, even though it is still 31 March in UTC. 0016 keys the
 * invoice series on this string, and every caller computing it for itself is
 * how two of them disagree about one invoice.
 */
CREATE FUNCTION app_financial_year(at timestamptz) RETURNS text
  LANGUAGE sql
  -- STABLE rather than IMMUTABLE: it reads the time zone database, which a
  -- server upgrade can change.
  STABLE
AS $$
  SELECT format(
    '%s-%s',
    y,
    lpad(((y + 1) % 100)::text, 2, '0')
  )
  FROM (
    SELECT extract(year FROM ((at AT TIME ZONE 'Asia/Kolkata') - interval '3 months'))::int AS y
  ) AS start_year
$$;

GRANT EXECUTE ON FUNCTION app_financial_year(timestamptz) TO ai_school_app;

-- ------------------------------------------------------------- the listing

/*
 * A course that is for sale, and on what terms.
 *
 * One per course. A course is a course in a year (0034), so "the same course
 * next year" is a different row with its own listing - which is right, because
 * it is a different set of lessons.
 */
CREATE TABLE course_listing (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  -- The course's campus. Every table carries one; this one copies it from
  -- the course so a campus's sales are a filter rather than a join.
  branch_id     uuid NOT NULL,
  course_id     uuid NOT NULL,

  /*
   * The taxable value of one seat, in paise. GST is added on top.
   *
   * Exclusive of tax on purpose. The invoice has to show the taxable value
   * and the tax separately, and backing tax out of an inclusive price is a
   * division that rounds - the rounding rule would then live in two places.
   */
  price_paise   bigint NOT NULL,

  -- Basis points, as on fee_head (0016): 1800 is 18%. Zero is an exempt
  -- supply and is invoiced in the exempt series.
  gst_rate_bp   int NOT NULL,

  -- The SAC code the return wants against the line. Required whatever the
  -- rate: an exempt supply is still reported, under its code.
  hsn_sac       text NOT NULL,

  /*
   * Who made it, and what share of each sale is theirs.
   *
   * A user in this school, checked by the service to hold W or better on the
   * LMS - an author. Not a role name: permissions are rows.
   *
   * The share is of the taxable value only. The GST is the school's to remit
   * as the supplier on the invoice, and a creator paid a share of the tax
   * would be paid money that belongs to the exchequer.
   */
  creator_user_id uuid NOT NULL,
  creator_share_bp int NOT NULL,

  -- Withdrawn stops new orders. It changes nothing about entitlements
  -- already bought: somebody who paid for a course keeps it.
  on_sale       boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_listing_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_listing_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_listing_course_fk
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE RESTRICT,
  -- RESTRICT: a creator with sales against their name cannot be deleted out
  -- from under the sales. They are deactivated, like everybody else.
  CONSTRAINT course_listing_creator_fk
    FOREIGN KEY (tenant_id, creator_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT course_listing_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT course_listing_one_per_course UNIQUE (tenant_id, course_id),

  -- A price of nothing is not a sale; it is an enrolment, which 0034 has.
  CONSTRAINT course_listing_price_sane CHECK (price_paise > 0 AND price_paise <= 100000000),
  CONSTRAINT course_listing_gst_rate_sane CHECK (gst_rate_bp >= 0 AND gst_rate_bp <= 5000),
  CONSTRAINT course_listing_hsn_sac_shape CHECK (hsn_sac ~ '^[0-9]{4,8}$'),
  CONSTRAINT course_listing_share_sane CHECK (creator_share_bp >= 0 AND creator_share_bp <= 10000)
);

CREATE TRIGGER course_listing_touch BEFORE UPDATE ON course_listing
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- the order

/*
 * One purchase: who bought what, for whom, for how much, and where the money
 * is. It is also the tax invoice once it is paid - the number, the series and
 * the serial live here, allocated from 0016's gapless counter.
 */
CREATE TABLE course_order (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  course_id     uuid NOT NULL,
  listing_id    uuid NOT NULL,

  /*
   * Who the seats are for.
   *
   *   self     the buyer, by user id - an open learner, or anybody buying
   *            for their own account
   *   student  one child, bought by a guardian or by staff who reach them
   *   section  every child in a section on the day it is paid for
   *   class    every child in a class's sections on that day
   *
   * The section and class are recorded for the record; the entitlements
   * themselves are per child (see the header).
   */
  kind          text NOT NULL,
  buyer_user_id uuid,
  for_student_id uuid,
  for_section_id uuid,
  for_class_id  uuid,
  -- The children a bulk order covers, fixed when it is opened. The order is
  -- priced for these seats and grants these seats, not whoever is in the
  -- room when the webhook arrives.
  student_ids   uuid[] NOT NULL DEFAULT '{}',
  seats         int NOT NULL,

  -- The snapshot. See the header: last week's invoice is not repriced.
  unit_price_paise bigint NOT NULL,
  -- unit_price_paise * seats: the taxable value of the whole supply.
  price_paise   bigint NOT NULL,
  gst_rate_bp   int NOT NULL,
  tax_paise     bigint NOT NULL,
  total_paise   bigint NOT NULL,
  hsn_sac       text NOT NULL,

  -- The split, exact to the paisa. creator + school = price, by CHECK.
  creator_user_id uuid,
  creator_share_bp int NOT NULL,
  creator_paise bigint NOT NULL,
  school_paise  bigint NOT NULL,

  /*
   * Where the creator's share is, following the payment through escrow.
   *
   *   none      nothing has been paid, so nothing is anybody's
   *   held      captured; the aggregator holds it
   *   owed      settled to the school, which now owes the creator their share
   *   reversed  refunded; nobody is owed anything
   *
   * The school pays the creator outside the payment rail (ADR-0009), so
   * there is no 'paid' here. That is a payout record for the school to keep,
   * and it is not this table's to invent.
   */
  split_state   text NOT NULL DEFAULT 'none',
  split_settled_at timestamptz,

  status        text NOT NULL DEFAULT 'pending',

  -- The tax invoice, once there is one. 0016's series and counter.
  series_id     uuid,
  serial        int,
  invoice_number text,
  invoiced_on   date,
  place_of_supply text,
  paid_at       timestamptz,

  -- The refund, in the words of whoever gave it.
  refunded_at   timestamptz,
  refund_reason text,
  refunded_by_user_id uuid,
  provider_refund_ref text,

  idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_order_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_order_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_order_course_fk
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_order_listing_fk
    FOREIGN KEY (tenant_id, listing_id) REFERENCES course_listing (tenant_id, id)
    ON DELETE RESTRICT,
  -- People leave; their purchases do not. SET NULL, like audit_event.
  CONSTRAINT course_order_buyer_fk
    FOREIGN KEY (tenant_id, buyer_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (buyer_user_id),
  CONSTRAINT course_order_student_fk
    FOREIGN KEY (tenant_id, for_student_id) REFERENCES student (tenant_id, id)
    ON DELETE SET NULL (for_student_id),
  CONSTRAINT course_order_section_fk
    FOREIGN KEY (tenant_id, for_section_id) REFERENCES section (tenant_id, id)
    ON DELETE SET NULL (for_section_id),
  CONSTRAINT course_order_class_fk
    FOREIGN KEY (tenant_id, for_class_id) REFERENCES class (tenant_id, id)
    ON DELETE SET NULL (for_class_id),
  CONSTRAINT course_order_creator_fk
    FOREIGN KEY (tenant_id, creator_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (creator_user_id),
  CONSTRAINT course_order_refunder_fk
    FOREIGN KEY (tenant_id, refunded_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (refunded_by_user_id),
  CONSTRAINT course_order_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES invoice_series (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT course_order_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT course_order_idempotency_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT course_order_idempotency_present CHECK (btrim(idempotency_key) <> ''),

  CONSTRAINT course_order_kind_known CHECK (kind IN ('self', 'student', 'section', 'class')),
  CONSTRAINT course_order_status_known
    CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  CONSTRAINT course_order_split_state_known
    CHECK (split_state IN ('none', 'held', 'owed', 'reversed')),

  CONSTRAINT course_order_seats_sane CHECK (seats >= 1),
  -- A bulk order's seats are its children; a single one is one seat.
  CONSTRAINT course_order_seats_match
    CHECK (CASE WHEN kind IN ('section', 'class') THEN seats = cardinality(student_ids)
                ELSE seats = 1 END),

  -- The arithmetic, enforced rather than trusted.
  CONSTRAINT course_order_price_is_seats CHECK (price_paise = unit_price_paise * seats),
  CONSTRAINT course_order_total_is_price_and_tax CHECK (total_paise = price_paise + tax_paise),
  CONSTRAINT course_order_split_is_exact CHECK (creator_paise + school_paise = price_paise),
  CONSTRAINT course_order_amounts_sane
    CHECK (unit_price_paise > 0 AND tax_paise >= 0 AND creator_paise >= 0 AND school_paise >= 0),
  CONSTRAINT course_order_gst_rate_sane CHECK (gst_rate_bp >= 0 AND gst_rate_bp <= 5000),
  CONSTRAINT course_order_share_sane CHECK (creator_share_bp >= 0 AND creator_share_bp <= 10000),
  CONSTRAINT course_order_hsn_sac_shape CHECK (hsn_sac ~ '^[0-9]{4,8}$'),

  -- Whose seat this is, one answer per kind. Written as "the kind names
  -- this, and nothing else" so that a self purchase cannot also carry a child.
  CONSTRAINT course_order_target_matches_kind CHECK (
    CASE kind
      WHEN 'self'    THEN for_student_id IS NULL AND for_section_id IS NULL AND for_class_id IS NULL
      WHEN 'student' THEN for_section_id IS NULL AND for_class_id IS NULL
      WHEN 'section' THEN for_student_id IS NULL AND for_class_id IS NULL
      WHEN 'class'   THEN for_student_id IS NULL AND for_section_id IS NULL
    END
  ),

  -- Paid money has an invoice; unpaid money does not. A refunded order keeps
  -- the invoice it was given - a refund is a credit against it, not an
  -- erasure of it.
  CONSTRAINT course_order_invoice_when_paid CHECK (
    (status IN ('paid', 'refunded'))
      = (invoice_number IS NOT NULL AND series_id IS NOT NULL AND serial IS NOT NULL
         AND invoiced_on IS NOT NULL AND paid_at IS NOT NULL)
  ),
  CONSTRAINT course_order_invoice_number_shape
    CHECK (invoice_number IS NULL OR length(invoice_number) <= 16),
  CONSTRAINT course_order_place_of_supply_shape
    CHECK (place_of_supply IS NULL OR place_of_supply ~ '^[0-9]{2}$'),

  -- A refund has a date and a reason, and only a refunded order has either.
  CONSTRAINT course_order_refund_is_complete CHECK (
    (status = 'refunded')
      = (refunded_at IS NOT NULL AND btrim(coalesce(refund_reason, '')) <> '')
  ),

  -- The split follows the money. Nothing held before capture, nothing still
  -- held or owed after a refund.
  CONSTRAINT course_order_split_follows_status CHECK (
    CASE status
      WHEN 'pending'  THEN split_state = 'none'
      WHEN 'failed'   THEN split_state = 'none'
      WHEN 'paid'     THEN split_state IN ('held', 'owed')
      WHEN 'refunded' THEN split_state = 'reversed'
    END
  ),
  CONSTRAINT course_order_owed_has_a_date
    CHECK (split_state <> 'owed' OR split_settled_at IS NOT NULL)
);

CREATE TRIGGER course_order_touch BEFORE UPDATE ON course_order
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * The register, unique within a series - the same index 0016 puts on invoice.
 * Fee invoices and course invoices draw from one counter per series, so the
 * counter is what keeps them from colliding; this is what proves it.
 */
CREATE UNIQUE INDEX course_order_serial_unique
  ON course_order (tenant_id, series_id, serial)
  WHERE series_id IS NOT NULL;

-- "What has this creator sold, and what is owed to them": the payout screen.
CREATE INDEX course_order_creator_idx
  ON course_order (tenant_id, creator_user_id, split_state);

-- "Who bought this course".
CREATE INDEX course_order_course_idx ON course_order (tenant_id, course_id, status);

-- ------------------------------------------ the payment that pays an order

/*
 * A payment may pay a course order rather than a fee invoice or a mandate.
 *
 * The same payment row, the same webhook, the same reconciliation and the
 * same settlement matching: a course is paid through exactly the path a fee
 * is, and 0021's rule that a payment belongs to something is widened by one
 * rather than worked around.
 */
ALTER TABLE payment ADD COLUMN course_order_id uuid;

ALTER TABLE payment ADD CONSTRAINT payment_course_order_fk
  FOREIGN KEY (tenant_id, course_order_id) REFERENCES course_order (tenant_id, id)
  ON DELETE RESTRICT;

ALTER TABLE payment DROP CONSTRAINT payment_belongs_to_something;
ALTER TABLE payment ADD CONSTRAINT payment_belongs_to_something
  CHECK (invoice_id IS NOT NULL OR mandate_id IS NOT NULL OR course_order_id IS NOT NULL);

-- One payment per order. The order is opened once at the aggregator, and a
-- second payment row for it would be a second order a family could pay.
CREATE UNIQUE INDEX payment_one_per_course_order
  ON payment (tenant_id, course_order_id)
  WHERE course_order_id IS NOT NULL;

/*
 * A refunded payment keeps the batch it arrived in.
 *
 * 0023 wrote `payment_in_a_batch_has_settled` as "a payment naming a batch is
 * settled", and fixed the same defect in `payment_settled_has_a_date` in the
 * same file: a payment that settles and is then refunded moves to escrow_state
 * 'refunded', and the constraint forced its settlement_id back to null -
 * erasing which payout the money reached the school in before it went back.
 * Nothing refunded a payment until course refunds, so it never bit. Now it
 * would, on the first refund of a sale that had already settled.
 */
ALTER TABLE payment DROP CONSTRAINT payment_in_a_batch_has_settled;
ALTER TABLE payment ADD CONSTRAINT payment_in_a_batch_has_settled
  CHECK (settlement_id IS NULL OR escrow_state IN ('settled', 'refunded'));

COMMENT ON COLUMN payment.course_order_id IS
  'The course purchase this pays, when it pays one rather than a fee invoice or a mandate.';

-- --------------------------------------------------------- the entitlement

/*
 * One person's right to a paid course.
 *
 * Exactly one holder: a user (buying for themselves) or a student (bought for
 * them). Revoked rather than deleted - "this family had it and it was taken
 * back on the 12th, because of a refund" is the answer to a complaint, and a
 * deleted row cannot give it.
 */
CREATE TABLE course_entitlement (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  course_id     uuid NOT NULL,
  order_id      uuid NOT NULL,

  holder_user_id uuid,
  student_id    uuid,

  status        text NOT NULL DEFAULT 'active',
  granted_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  revoke_reason text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_entitlement_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_entitlement_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_entitlement_course_fk
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_entitlement_order_fk
    FOREIGN KEY (tenant_id, order_id) REFERENCES course_order (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_entitlement_user_fk
    FOREIGN KEY (tenant_id, holder_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT course_entitlement_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT course_entitlement_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT course_entitlement_one_holder
    CHECK ((holder_user_id IS NULL) <> (student_id IS NULL)),
  CONSTRAINT course_entitlement_status_known CHECK (status IN ('active', 'revoked')),
  CONSTRAINT course_entitlement_revoked_is_complete CHECK (
    (status = 'revoked')
      = (revoked_at IS NOT NULL AND btrim(coalesce(revoke_reason, '')) <> '')
  )
);

CREATE TRIGGER course_entitlement_touch BEFORE UPDATE ON course_entitlement
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * One live entitlement per person per course.
 *
 * Partial, because a revoked one is history and a person may buy again after
 * a refund. This is also what makes a second capture for somebody who already
 * has the course a no-op rather than a second right to the same thing.
 */
CREATE UNIQUE INDEX course_entitlement_one_live_per_student
  ON course_entitlement (tenant_id, course_id, student_id)
  WHERE status = 'active' AND student_id IS NOT NULL;

CREATE UNIQUE INDEX course_entitlement_one_live_per_user
  ON course_entitlement (tenant_id, course_id, holder_user_id)
  WHERE status = 'active' AND holder_user_id IS NOT NULL;

CREATE INDEX course_entitlement_order_idx ON course_entitlement (tenant_id, order_id);

/*
 * Whether a person may play a piece of premium content.
 *
 * Yes when a live entitlement to a course containing it is held by them, or
 * by a child they are a guardian of. SECURITY INVOKER - the default, stated
 * because it matters: row level security applies inside, so an entitlement at
 * another school cannot answer yes here.
 */
CREATE FUNCTION course_content_entitled(p_content uuid, p_user uuid) RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM course_entitlement e
      JOIN course_item ci ON ci.course_id = e.course_id AND ci.tenant_id = e.tenant_id
     WHERE ci.content_item_id = p_content
       AND e.status = 'active'
       AND (
         e.holder_user_id = p_user
         OR e.student_id IN (SELECT g.student_id FROM student_guardian g WHERE g.user_id = p_user)
       )
  )
$$;

GRANT EXECUTE ON FUNCTION course_content_entitled(uuid, uuid) TO ai_school_app;

-- -------------------------------------------------------------------- RLS

ALTER TABLE course_listing     ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_listing     FORCE  ROW LEVEL SECURITY;
ALTER TABLE course_order       ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_order       FORCE  ROW LEVEL SECURITY;
ALTER TABLE course_entitlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_entitlement FORCE  ROW LEVEL SECURITY;

CREATE POLICY course_listing_isolation ON course_listing
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY course_order_isolation ON course_order
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY course_entitlement_isolation ON course_entitlement
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE on any of them. A listing is taken off sale, an order is refunded
 * and an entitlement is revoked; each leaves the row saying so. These are
 * money and tax records, and a deleted one is a hole in a register.
 */
GRANT SELECT, INSERT, UPDATE ON course_listing TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON course_order TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON course_entitlement TO ai_school_app;
