-- A network buyer asks for their money back (S3-API-51, ADR-0014, owner
-- decision C7).
--
-- The promise was made before they paid, and copied onto their purchase: a
-- full refund within refund_days of paying while less than
-- refund_watch_limit_bp of the course has been watched (0094, 0102). A request
-- inside that promise is refunded at once, by the seller's own refund path,
-- with no person deciding. A request outside it is a dispute, and Campus OS
-- decides it - not the seller, who would be judging their own sale.
--
-- The request lives in the open tenant beside the purchase it is about,
-- because everything about the buyer does (C6): the learner's own words, how
-- much they watched, and who they are. The seller is told that an order was
-- refunded and why in a fixed phrase, and nothing else.
--
-- One request per purchase. A second press, a second tab or a retry after a
-- network drop finds the first and is refused, and the money is guarded twice
-- more beneath this: the seller's order is locked while it is refunded, and a
-- refunded order cannot be refunded again.

CREATE TABLE network_refund_request (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  user_id              uuid NOT NULL,
  purchase_id          uuid NOT NULL,

  /*
   * How it is decided, fixed when it is made:
   *
   *   policy   inside the promise; refunded at once, nobody decides
   *   dispute  outside it; Campus OS decides
   */
  route                text NOT NULL,

  /*
   *   refunding  the money is being returned now (a policy request, or a
   *              dispute just approved)
   *   open       a dispute waiting for Campus OS
   *   refunded   the money went back; final
   *   declined   Campus OS said no to a dispute; final
   *   failed     the aggregator refused a policy refund; asking again retries
   */
  status               text NOT NULL,

  -- The learner's own words. Kept here; the seller is never shown them (C6).
  reason               text NOT NULL,

  -- Why the policy alone did not cover it, for a dispute.
  policy_refusal       text,

  -- What the promise was measured against when the request was made.
  watched_bp           int NOT NULL,
  paid_at              timestamptz NOT NULL,
  refund_until         timestamptz NOT NULL,

  /*
   * Who decided a dispute: a platform operator. A label and an id, not a
   * foreign key - they are a user of the platform tenant, not of this one,
   * and the record has to stay readable if their account goes.
   */
  decided_by_user_id   uuid,
  decided_by_label     text,
  decided_at           timestamptz,
  -- Shown to the learner. Required to decline.
  decision_note        text,

  -- The outcome, once refunded: the aggregator's refund and the seller's
  -- credit note against their tax invoice (0110).
  provider_refund_ref  text,
  credit_note_number   text,
  refunded_at          timestamptz,

  -- The last thing that went wrong returning the money, in words.
  last_failure         text,
  attempts             int NOT NULL DEFAULT 0,

  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_refund_request_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_refund_request_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_refund_request_purchase_same_tenant
    FOREIGN KEY (tenant_id, purchase_id) REFERENCES network_purchase (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT network_refund_request_one_per_purchase UNIQUE (tenant_id, purchase_id),
  CONSTRAINT network_refund_request_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT network_refund_request_route_known CHECK (route IN ('policy', 'dispute')),
  CONSTRAINT network_refund_request_status_known
    CHECK (status IN ('refunding', 'open', 'refunded', 'declined', 'failed')),
  -- A dispute says which half of the promise it fell outside; a policy
  -- request fell inside both.
  CONSTRAINT network_refund_request_refusal_matches_route
    CHECK ((route = 'dispute') = (policy_refusal IS NOT NULL)),
  CONSTRAINT network_refund_request_refusal_known
    CHECK (policy_refusal IS NULL OR policy_refusal IN ('window_closed', 'watched_too_much')),
  -- Only a dispute waits for somebody, or is turned down.
  CONSTRAINT network_refund_request_policy_never_waits
    CHECK (route = 'dispute' OR status NOT IN ('open', 'declined')),
  -- And only a policy request is left failed: a dispute that could not be
  -- paid goes back to waiting for a decision.
  CONSTRAINT network_refund_request_dispute_never_failed
    CHECK (route = 'policy' OR status <> 'failed'),
  CONSTRAINT network_refund_request_reason_present
    CHECK (length(btrim(reason)) BETWEEN 3 AND 1000),
  CONSTRAINT network_refund_request_watched_sane CHECK (watched_bp BETWEEN 0 AND 10000),
  -- Not the credit note as well: an order the seller refunded before 0110
  -- has none, and the request still has to be able to say it was refunded.
  CONSTRAINT network_refund_request_refunded_is_dated
    CHECK ((status = 'refunded') = (refunded_at IS NOT NULL)),
  CONSTRAINT network_refund_request_declined_says_why
    CHECK (status <> 'declined' OR (decided_at IS NOT NULL AND length(btrim(coalesce(decision_note, ''))) >= 3)),
  CONSTRAINT network_refund_request_attempts_sane CHECK (attempts >= 0)
);

CREATE INDEX network_refund_request_queue_idx
  ON network_refund_request (tenant_id, route, status, created_at);

CREATE TRIGGER network_refund_request_touch BEFORE UPDATE ON network_refund_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER network_refund_request_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_refund_request
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

/*
 * A request is the purchase's own learner's, about a purchase they paid for,
 * and it cannot be moved to another. The API checks the first two before it
 * writes; this is the floor beneath it.
 */
CREATE FUNCTION network_refund_request_own_purchase() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.purchase_id, NEW.user_id, NEW.route)
       IS DISTINCT FROM (OLD.purchase_id, OLD.user_id, OLD.route) THEN
      RAISE EXCEPTION 'a refund request cannot be moved to another purchase, learner or route'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM network_purchase p
     WHERE p.id = NEW.purchase_id
       AND p.user_id = NEW.user_id
       AND p.status = 'paid'
  ) THEN
    RAISE EXCEPTION 'a refund is asked for only on the learner''s own paid purchase'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER network_refund_request_own_purchase
  BEFORE INSERT OR UPDATE ON network_refund_request
  FOR EACH ROW EXECUTE FUNCTION network_refund_request_own_purchase();

/*
 * Where a request may go next. Refunded and declined are final: money that
 * went back does not come back, and a decision once given is not quietly
 * changed - a learner who disagrees asks support, who can see this row.
 */
CREATE FUNCTION network_refund_request_status_moves() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;
  -- Straight to refunded from waiting or failed: the seller refunded the
  -- order themselves meanwhile, and the request records what happened.
  IF (OLD.status = 'refunding' AND NEW.status IN ('refunded', 'failed', 'open'))
     OR (OLD.status = 'failed' AND NEW.status IN ('refunding', 'refunded'))
     OR (OLD.status = 'open' AND NEW.status IN ('refunding', 'declined', 'refunded')) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a refund request cannot move from % to %', OLD.status, NEW.status
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER network_refund_request_status_moves
  BEFORE UPDATE OF status ON network_refund_request
  FOR EACH ROW EXECUTE FUNCTION network_refund_request_status_moves();

ALTER TABLE network_refund_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_refund_request FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_refund_request_isolation ON network_refund_request
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a request for money is a record, whatever became of it.
GRANT SELECT, INSERT, UPDATE ON network_refund_request TO campus_os_app;

COMMENT ON TABLE network_refund_request IS
  'An open learner''s request for their money back on a network purchase: refunded at once inside the promise (C7), or a dispute Campus OS decides. In the open tenant; never shown to the seller (C6).';

-- --------------------------------------------- the credit note, on the purchase

/*
 * The seller's GST credit note against their tax invoice, copied here when the
 * purchase is refunded - by a request above or by the seller's own refund,
 * which reconciliation brings over - so "my courses" can show it without
 * reaching across.
 */
ALTER TABLE network_purchase ADD COLUMN credit_note_number text;

COMMENT ON COLUMN network_purchase.credit_note_number IS
  'The seller''s GST credit note against their tax invoice, once refunded (0110). A copy, for the learner.';
