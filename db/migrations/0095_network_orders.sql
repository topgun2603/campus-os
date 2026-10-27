-- A network sale, in the seller's tenant (S3-API-16, ADR-0014).
--
-- An open learner buying a school's course is a sale by that school: its
-- supply, on its own tax invoice series, under its own GSTIN, settled to its
-- own linked account in the one leg ADR-0009 allows. So the order, the payment,
-- the invoice and the authoritative entitlement are written where every other
-- course sale is - 0043's tables, in the seller's tenant - and the capture
-- webhook, invoice numbering and settlement matching run on them unchanged.
--
-- What is new is the buyer. They are not a user of the seller's tenant and
-- never will be, and the owner's decision C6 is that the seller learns nothing
-- that identifies them. So a network order and its entitlement name the buyer
-- by an opaque reference (network_buyer_alias.ref, 0094) - a number, and the
-- buyer's state for the place of supply - and by nothing else.
--
-- Three rules, each a constraint or a trigger below:
--
--   * a network order names its buyer only by reference, and no user, child,
--     section or class;
--   * a network order is refused unless the listing is approved for the
--     network, on sale and the course published - whatever path writes it;
--   * a network seat is revoked only by its order's refund. A seller
--     withdrawing the course, or leaving, takes nothing back (C8).

-- ------------------------------------------------------------------ order

ALTER TABLE course_order ADD COLUMN network_buyer_ref uuid;

COMMENT ON COLUMN course_order.network_buyer_ref IS
  'For a network sale: the buyer, as an opaque number from the open tenant. The seller learns nothing else about them.';

ALTER TABLE course_order DROP CONSTRAINT course_order_kind_known;
ALTER TABLE course_order ADD CONSTRAINT course_order_kind_known
  CHECK (kind IN ('self', 'student', 'section', 'class', 'network'));

ALTER TABLE course_order DROP CONSTRAINT course_order_target_matches_kind;
ALTER TABLE course_order ADD CONSTRAINT course_order_target_matches_kind CHECK (
  CASE kind
    WHEN 'self'    THEN for_student_id IS NULL AND for_section_id IS NULL AND for_class_id IS NULL
    WHEN 'student' THEN for_section_id IS NULL AND for_class_id IS NULL
    WHEN 'section' THEN for_student_id IS NULL AND for_class_id IS NULL
    WHEN 'class'   THEN for_student_id IS NULL AND for_section_id IS NULL
    -- Nobody of the seller's: no user, no child, no room.
    WHEN 'network' THEN buyer_user_id IS NULL AND for_student_id IS NULL
                        AND for_section_id IS NULL AND for_class_id IS NULL
                        AND cardinality(student_ids) = 0
    ELSE false
  END
);

ALTER TABLE course_order ADD CONSTRAINT course_order_network_buyer_ref
  CHECK ((kind = 'network') = (network_buyer_ref IS NOT NULL));

/*
 * A network order is for an approved course.
 *
 * The API checks this before it asks for anybody's money; this is the floor
 * beneath it, so a second path into course_order cannot sell a course we have
 * not reviewed, or one whose lessons changed since we did (0094).
 */
CREATE FUNCTION course_order_network_needs_review() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM course_listing l
      JOIN course c ON c.id = l.course_id
     WHERE l.id = NEW.listing_id
       AND l.network_review_state = 'approved'
       AND l.on_sale
       AND c.status = 'published'
  ) THEN
    RAISE EXCEPTION 'listing % is not approved for sale to the network', NEW.listing_id
      USING ERRCODE = 'check_violation',
            HINT = 'The platform reviews a course before it is sold to learners with no school, and again after its lessons change.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER course_order_network_needs_review
  BEFORE INSERT ON course_order
  FOR EACH ROW
  WHEN (NEW.kind = 'network')
  EXECUTE FUNCTION course_order_network_needs_review();

-- ------------------------------------------------------------ entitlement

ALTER TABLE course_entitlement ADD COLUMN network_buyer_ref uuid;

COMMENT ON COLUMN course_entitlement.network_buyer_ref IS
  'For a network sale: the buyer''s opaque number. The seat is theirs, and is revoked only by a refund.';

ALTER TABLE course_entitlement DROP CONSTRAINT course_entitlement_one_holder;
ALTER TABLE course_entitlement ADD CONSTRAINT course_entitlement_one_holder CHECK (
  (holder_user_id IS NOT NULL)::int
  + (student_id IS NOT NULL)::int
  + (network_buyer_ref IS NOT NULL)::int = 1
);

CREATE UNIQUE INDEX course_entitlement_one_live_per_network_buyer
  ON course_entitlement (tenant_id, course_id, network_buyer_ref)
  WHERE status = 'active' AND network_buyer_ref IS NOT NULL;

/*
 * A network seat is kept until it is refunded (owner decision C8).
 *
 * A school's own seats can be revoked by the school for its own reasons; a
 * stranger who paid a seller that later withdrew the course, or left, keeps
 * what they paid for. The one way out is the order's refund, which revokes in
 * the same transaction as it marks the order refunded.
 */
CREATE FUNCTION course_entitlement_network_kept() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.network_buyer_ref IS NOT NULL
     AND OLD.status = 'active'
     AND NEW.status <> 'active'
     AND NOT EXISTS (SELECT 1 FROM course_order o WHERE o.id = NEW.order_id AND o.status = 'refunded')
  THEN
    RAISE EXCEPTION 'a network buyer''s seat is revoked only by refunding its order'
      USING ERRCODE = 'check_violation',
            HINT = 'Buyers keep access when the seller withdraws the course or leaves.';
  END IF;
  IF OLD.network_buyer_ref IS DISTINCT FROM NEW.network_buyer_ref THEN
    RAISE EXCEPTION 'a network seat cannot be handed to somebody else'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER course_entitlement_network_kept
  BEFORE UPDATE ON course_entitlement
  FOR EACH ROW EXECUTE FUNCTION course_entitlement_network_kept();
