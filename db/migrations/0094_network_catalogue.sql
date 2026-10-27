-- The network catalogue: courses a seller offers to learners with no school,
-- reviewed by us, and read by those learners from their own tenant (S3-API-16,
-- ADR-0014).
--
-- 0034 refused the obvious way to sell across tenants - a SELECT policy that
-- lets the open tenant read a school's 'network' rows - because Postgres ORs
-- permissive policies, and one such policy is every school's catalogue open to
-- everybody who can name a tenant. 0042 kept the refusal. So does this file.
-- **No policy here matches a row of another tenant.** Every table below is
-- `tenant_id = app_current_tenant_id()`, and nothing else.
--
-- What crosses instead is a copy, written by us. When our reviewer approves a
-- course, the API writes a catalogue entry into the open tenant - a projection
-- of the listing that holds a title, a price and a seller's name, and no row of
-- the seller's own. An open learner reads the copy through ordinary row level
-- security. The seller's tenant is reached only by the API, one tenant per
-- transaction, with the seller's id taken from a row we wrote and never from a
-- client - the same shape as the payment webhook and S3-API-10's links.
--
-- Three things live here:
--
--   the seller's half   course_listing gains a network review gate, copying
--                       content_item's second gate (0034): not submitted,
--                       pending, approved, rejected - plus changed, when a
--                       lesson moved after approval, and withdrawn. A trigger
--                       moves an approved or pending listing to changed the
--                       moment its lessons change (owner decision C5), so a
--                       course is never sold on a review of different lessons.
--
--   the review queue    network_review, in the open tenant. One row per
--                       submission, decided by our reviewer.
--
--   the buyer's half    network_catalogue_entry, network_buyer_alias and
--                       network_purchase, in the open tenant.
--
-- The review queue lives in the open tenant rather than the platform tenant on
-- purpose. A submission is made from a school's request, and nothing a school
-- request can reach finds the platform tenant: it is not seeded, and the only
-- definer function that lists tenants (0025's app_list_schools) is "the third
-- and last". The open tenant is found by slug through the keyhole sign-in
-- already uses (OpenTenant), it is ours, and it already holds everything else
-- about the network. A queue row holds a course title, a seller's name and a
-- reviewer's label - nothing about a learner and nothing about a school's
-- pupils.

-- ------------------------------------------------- the seller's review gate

ALTER TABLE course_listing
  ADD COLUMN network_review_state text NOT NULL DEFAULT 'not_submitted',
  -- Bumped by every lesson change. A review approves one revision, and an
  -- approval of an older one is refused.
  ADD COLUMN network_revision int NOT NULL DEFAULT 0,
  ADD COLUMN network_submitted_at timestamptz,
  ADD COLUMN network_reviewed_at timestamptz,
  -- Our reviewer, in words. Not a user id: they are a user of another tenant.
  ADD COLUMN network_reviewer_label text,
  ADD COLUMN network_review_note text;

ALTER TABLE course_listing
  ADD CONSTRAINT course_listing_network_review_state_known
    CHECK (network_review_state IN
           ('not_submitted', 'pending', 'approved', 'rejected', 'changed', 'withdrawn')),
  ADD CONSTRAINT course_listing_network_revision_sane CHECK (network_revision >= 0),
  -- Approved and rejected are decisions, and a decision says who and when.
  ADD CONSTRAINT course_listing_network_decision_complete CHECK (
    network_review_state NOT IN ('approved', 'rejected')
    OR (network_reviewed_at IS NOT NULL AND btrim(coalesce(network_reviewer_label, '')) <> '')
  ),
  ADD CONSTRAINT course_listing_network_submission_dated
    CHECK (network_review_state = 'not_submitted' OR network_submitted_at IS NOT NULL);

COMMENT ON COLUMN course_listing.network_review_state IS
  'The platform''s review for selling to learners with no school. Only approved sells to the network; a lesson change moves approved or pending to changed.';

/*
 * A lesson changed under a course that is offered to the network.
 *
 * Owner decision C5: we review every course before it is listed, and again
 * when its lessons change. The second half cannot be left to the API to
 * remember - there are four routes that change a playlist or a lesson today
 * and more will come - so the database moves the listing out of approved
 * itself, in the same transaction as the change. A network order then fails
 * against 0095's trigger until the school resubmits and we approve again.
 *
 * Invoker rights: the change and the listing are the same school's, and row
 * level security keeps it that way.
 */
CREATE FUNCTION course_listing_network_follows_lessons(p_course uuid) RETURNS void
  LANGUAGE sql
AS $$
  UPDATE course_listing
     SET network_review_state = 'changed',
         network_revision = network_revision + 1
   WHERE course_id = p_course
     AND network_review_state IN ('pending', 'approved');
$$;

CREATE FUNCTION course_item_network_change() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM course_listing_network_follows_lessons(OLD.course_id);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM course_listing_network_follows_lessons(NEW.course_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER course_item_network_change
  AFTER INSERT OR UPDATE OR DELETE ON course_item
  FOR EACH ROW EXECUTE FUNCTION course_item_network_change();

/*
 * A lesson's own content changed: what it is, what it says, what plays, or
 * who may see it. Review states and timestamps are not content.
 */
CREATE FUNCTION content_item_network_change() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (OLD.kind, OLD.title, OLD.description, OLD.media_key, OLD.duration_seconds, OLD.visibility)
     IS DISTINCT FROM
     (NEW.kind, NEW.title, NEW.description, NEW.media_key, NEW.duration_seconds, NEW.visibility)
  THEN
    PERFORM course_listing_network_follows_lessons(ci.course_id)
       FROM course_item ci
      WHERE ci.content_item_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER content_item_network_change
  AFTER UPDATE ON content_item
  FOR EACH ROW EXECUTE FUNCTION content_item_network_change();

/*
 * The price or the tax changed on a listing we approved.
 *
 * The catalogue shows the terms we approved, and the checkout refuses an
 * order whose price is not the one the learner was shown. A repriced listing
 * goes back for review rather than sitting on the shelf at a price nobody can
 * pay.
 */
CREATE FUNCTION course_listing_network_follows_terms() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.network_review_state IN ('pending', 'approved')
     AND NEW.network_review_state = OLD.network_review_state
     AND (OLD.price_paise, OLD.gst_rate_bp, OLD.hsn_sac)
         IS DISTINCT FROM (NEW.price_paise, NEW.gst_rate_bp, NEW.hsn_sac)
  THEN
    NEW.network_review_state := 'changed';
    NEW.network_revision := OLD.network_revision + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER course_listing_network_follows_terms
  BEFORE UPDATE ON course_listing
  FOR EACH ROW EXECUTE FUNCTION course_listing_network_follows_terms();

-- ------------------------------------------------------------ the queue

/*
 * One course offered to the network, waiting for, or given, our decision.
 *
 * In the open tenant (see the header). seller_tenant_id is a real foreign key
 * to tenant, as family_school_link's is; the seller's listing and course are
 * not, because they are another tenant's rows - they are what the API uses to
 * act in the seller's tenant, and they were written by the API from the
 * seller's own request, never by a client.
 *
 * One row per revision: a resubmission after a lesson change is a new row, and
 * the old one is closed as superseded. "What did we approve, and when" keeps
 * one answer per version of the course.
 */
CREATE TABLE network_review (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,

  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  seller_name         text NOT NULL,
  seller_listing_id   uuid NOT NULL,
  seller_course_id    uuid NOT NULL,
  revision            int NOT NULL,
  course_title        text NOT NULL,
  lesson_count        int NOT NULL,

  submitted_at        timestamptz NOT NULL DEFAULT now(),
  submitted_by_label  text NOT NULL,

  decision            text NOT NULL DEFAULT 'pending',
  decided_at          timestamptz,
  decided_by_label    text,
  note                text,

  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_review_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_review_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT network_review_decision_known
    CHECK (decision IN ('pending', 'approved', 'rejected', 'superseded')),
  CONSTRAINT network_review_decision_complete CHECK (
    (decision = 'pending') = (decided_at IS NULL)
    AND (decision NOT IN ('approved', 'rejected') OR btrim(coalesce(decided_by_label, '')) <> '')
  ),
  -- A refusal is explained to the school, in words it can act on.
  CONSTRAINT network_review_rejection_explained
    CHECK (decision <> 'rejected' OR btrim(coalesce(note, '')) <> ''),
  CONSTRAINT network_review_title_present CHECK (btrim(course_title) <> ''),
  CONSTRAINT network_review_lessons_sane CHECK (lesson_count >= 0),
  CONSTRAINT network_review_one_per_revision
    UNIQUE (tenant_id, seller_tenant_id, seller_listing_id, revision),
  CONSTRAINT network_review_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- One open review per listing: a second submission supersedes the first.
CREATE UNIQUE INDEX network_review_one_pending
  ON network_review (tenant_id, seller_tenant_id, seller_listing_id) WHERE decision = 'pending';
CREATE INDEX network_review_queue_idx ON network_review (tenant_id, decision, submitted_at);

CREATE TRIGGER network_review_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_review
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- -------------------------------------------------------- the catalogue

/*
 * One approved course, as an open learner sees it.
 *
 * A projection written at approval, not a view of the seller's rows: the
 * title, the summary, the class and subject as words, the lesson count, the
 * seat price and its GST, and who sells it. Nothing about the seller's pupils,
 * staff or other courses. The seller's ids are carried for the API's use only.
 *
 *   listed        on sale to the network
 *   under_review  its lessons changed, or it was resubmitted; not on sale
 *   withdrawn     the seller took it off the network, or we did
 *
 * The price is a copy, and the checkout never trusts it: an order is priced
 * from the seller's listing, in the seller's tenant, as every course order is.
 * The copy is what the shelf shows; a mismatch refuses the checkout rather
 * than charging a number the learner was not shown.
 */
CREATE TABLE network_catalogue_entry (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,

  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  seller_name         text NOT NULL,
  seller_listing_id   uuid NOT NULL,
  seller_course_id    uuid NOT NULL,
  revision            int NOT NULL,
  review_id           uuid NOT NULL,

  title               text NOT NULL,
  summary             text,
  class_label         text,
  subject_label       text,
  lesson_count        int NOT NULL,
  price_paise         bigint NOT NULL,
  gst_rate_bp         int NOT NULL,

  status              text NOT NULL DEFAULT 'listed',
  listed_at           timestamptz NOT NULL DEFAULT now(),
  status_changed_at   timestamptz NOT NULL DEFAULT now(),

  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_catalogue_entry_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_catalogue_entry_review_same_tenant
    FOREIGN KEY (tenant_id, review_id) REFERENCES network_review (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_catalogue_entry_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT network_catalogue_entry_status_known
    CHECK (status IN ('listed', 'under_review', 'withdrawn')),
  CONSTRAINT network_catalogue_entry_title_present CHECK (btrim(title) <> ''),
  CONSTRAINT network_catalogue_entry_price_sane
    CHECK (price_paise > 0 AND price_paise <= 100000000),
  CONSTRAINT network_catalogue_entry_gst_rate_sane CHECK (gst_rate_bp >= 0 AND gst_rate_bp <= 5000),
  CONSTRAINT network_catalogue_entry_lessons_sane CHECK (lesson_count >= 0),
  -- One entry per listing, kept and re-pointed at each new approval, so a
  -- learner's purchase keeps pointing at the course it bought.
  CONSTRAINT network_catalogue_entry_one_per_listing
    UNIQUE (tenant_id, seller_tenant_id, seller_listing_id),
  CONSTRAINT network_catalogue_entry_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX network_catalogue_entry_shelf_idx
  ON network_catalogue_entry (tenant_id, status, listed_at DESC);

CREATE TRIGGER network_catalogue_entry_touch BEFORE UPDATE ON network_catalogue_entry
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER network_catalogue_entry_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_catalogue_entry
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- ------------------------------------------------------- the buyer's alias

/*
 * Who a seller thinks bought: a number, never a person (owner decision C6).
 *
 * One per learner per seller. Per seller rather than one for life, so two
 * sellers comparing their buyer lists cannot tell they share a customer. The
 * seller's tenant holds the ref and a state code, and nothing else about the
 * buyer - no name, no phone, no child. The consent a parent gave
 * (child_account 2026-10-v1) says their child's data is "not shown to anybody
 * I have not linked", and a seller is not linked.
 */
CREATE TABLE network_buyer_alias (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  user_id             uuid NOT NULL,
  seller_tenant_id    uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  ref                 uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_buyer_alias_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_buyer_alias_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_buyer_alias_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT network_buyer_alias_one_per_seller UNIQUE (tenant_id, user_id, seller_tenant_id),
  CONSTRAINT network_buyer_alias_ref_unique UNIQUE (ref),
  CONSTRAINT network_buyer_alias_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER network_buyer_alias_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_buyer_alias
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

-- ------------------------------------------------------- the buyer's record

/*
 * One purchase, as the learner sees it.
 *
 * The sale itself - order, payment, tax invoice, entitlement - is in the
 * seller's tenant, where it is the seller's supply on the seller's invoice
 * series (ADR-0014). This is the learner's record of it: which entry, from
 * whom, for how much, and where it stands. Its status follows the seller's
 * order and is read from it (the API reconciles a pending row against the
 * seller's order), never set from a client.
 *
 * **Access is kept when the seller leaves** (owner decision C8). Nothing here
 * moves a paid purchase anywhere but refunded. A seller withdrawing a course,
 * or leaving the platform, changes the catalogue entry and nothing else.
 *
 * **The refund terms are a snapshot** (owner decision C7): a full refund within
 * refund_days of payment, while under refund_watch_limit_bp of the course has
 * been watched. Fixed here at purchase so the terms a learner was shown are the
 * terms they hold, whatever the policy says next year. watched_bp is written by
 * playback (S3-API-52) and is zero until then.
 */
CREATE TABLE network_purchase (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  user_id              uuid NOT NULL,
  -- Which child it is for, if the parent said. Never sent to the seller.
  learner_id           uuid,
  entry_id             uuid NOT NULL,
  alias_id             uuid NOT NULL,

  seller_tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  seller_order_id      uuid NOT NULL,
  seller_payment_id    uuid NOT NULL,

  course_title         text NOT NULL,
  seller_name          text NOT NULL,
  price_paise          bigint NOT NULL,
  tax_paise            bigint NOT NULL,
  total_paise          bigint NOT NULL,

  status               text NOT NULL DEFAULT 'pending',
  paid_at              timestamptz,
  invoice_number       text,
  refunded_at          timestamptz,

  refund_days          int NOT NULL,
  refund_watch_limit_bp int NOT NULL,
  watched_bp           int NOT NULL DEFAULT 0,

  idempotency_key      text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_purchase_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_purchase_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_purchase_learner_same_tenant
    FOREIGN KEY (tenant_id, learner_id) REFERENCES learner_profile (tenant_id, id)
    ON DELETE SET NULL (learner_id),
  CONSTRAINT network_purchase_entry_same_tenant
    FOREIGN KEY (tenant_id, entry_id) REFERENCES network_catalogue_entry (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT network_purchase_alias_same_tenant
    FOREIGN KEY (tenant_id, alias_id) REFERENCES network_buyer_alias (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT network_purchase_to_another_tenant CHECK (seller_tenant_id <> tenant_id),

  CONSTRAINT network_purchase_status_known
    CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  CONSTRAINT network_purchase_paid_is_dated
    CHECK ((status IN ('paid', 'refunded')) = (paid_at IS NOT NULL)),
  CONSTRAINT network_purchase_refund_is_dated
    CHECK ((status = 'refunded') = (refunded_at IS NOT NULL)),
  CONSTRAINT network_purchase_amounts_sane
    CHECK (price_paise > 0 AND tax_paise >= 0 AND total_paise = price_paise + tax_paise),
  CONSTRAINT network_purchase_refund_terms_sane
    CHECK (refund_days BETWEEN 0 AND 30 AND refund_watch_limit_bp BETWEEN 0 AND 10000),
  CONSTRAINT network_purchase_watched_sane CHECK (watched_bp BETWEEN 0 AND 10000),
  CONSTRAINT network_purchase_idempotency_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT network_purchase_idempotency_unique UNIQUE (tenant_id, user_id, idempotency_key),
  CONSTRAINT network_purchase_one_per_order UNIQUE (seller_tenant_id, seller_order_id),
  CONSTRAINT network_purchase_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- One paid purchase per learner per course: a second would be a second charge
-- for one course. A refunded or failed one is history.
CREATE UNIQUE INDEX network_purchase_one_paid
  ON network_purchase (tenant_id, user_id, entry_id) WHERE status = 'paid';
CREATE INDEX network_purchase_user_idx ON network_purchase (tenant_id, user_id, created_at DESC);

CREATE TRIGGER network_purchase_touch BEFORE UPDATE ON network_purchase
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER network_purchase_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_purchase
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

/*
 * Access is kept (C8). A paid purchase becomes refunded and nothing else; a
 * refunded or failed one does not come back. Whatever path writes the row -
 * the reconciliation, the refund item to come, a hand-written fix.
 */
CREATE FUNCTION network_purchase_status_moves() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;
  IF (OLD.status = 'pending' AND NEW.status IN ('paid', 'failed', 'refunded'))
     OR (OLD.status = 'paid' AND NEW.status = 'refunded') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a network purchase cannot move from % to %', OLD.status, NEW.status
    USING ERRCODE = 'check_violation',
          HINT = 'A paid course is kept until it is refunded, whatever happens to its seller.';
END;
$$;

CREATE TRIGGER network_purchase_status_moves
  BEFORE UPDATE OF status ON network_purchase
  FOR EACH ROW EXECUTE FUNCTION network_purchase_status_moves();

-- ---------------------------------------------------- isolation and grants

ALTER TABLE network_review          ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_review          FORCE  ROW LEVEL SECURITY;
ALTER TABLE network_catalogue_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_catalogue_entry FORCE  ROW LEVEL SECURITY;
ALTER TABLE network_buyer_alias     ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_buyer_alias     FORCE  ROW LEVEL SECURITY;
ALTER TABLE network_purchase        ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_purchase        FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_review_isolation ON network_review
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY network_catalogue_entry_isolation ON network_catalogue_entry
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY network_buyer_alias_isolation ON network_buyer_alias
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY network_purchase_isolation ON network_purchase
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE on any of them: a review is decided, an entry withdrawn, a
-- purchase refunded, and each row says so.
GRANT SELECT, INSERT, UPDATE ON network_review TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON network_catalogue_entry TO ai_school_app;
GRANT SELECT, INSERT ON network_buyer_alias TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON network_purchase TO ai_school_app;

COMMENT ON TABLE network_review IS
  'A course offered to learners with no school, waiting for or given the platform''s review. In the open tenant; one row per revision.';
COMMENT ON TABLE network_catalogue_entry IS
  'An approved course as open learners see it: a projection written by the platform at approval, never a view of the seller''s rows.';
COMMENT ON TABLE network_buyer_alias IS
  'The number a seller knows a buyer by: one per learner per seller, and nothing else about them.';
COMMENT ON TABLE network_purchase IS
  'An open learner''s record of a course bought from another tenant. The sale is the seller''s; this follows it. Kept when the seller leaves.';
