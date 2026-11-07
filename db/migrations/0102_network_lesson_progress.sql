-- How far a network buyer got, kept in the open tenant (S3-API-52, ADR-0014).
--
-- An open learner who bought a school's course plays the school's lessons:
-- the API finds the seat from their paid network_purchase, checks it against
-- the live course_entitlement in the seller's tenant, and mints the usual short
-- grant for the seller's media. That reach is a read, one tenant per
-- transaction, with the seller's id taken from a purchase row we wrote - the
-- shape ADR-0014 settled. Nothing here adds a policy that matches another
-- tenant's row, and nothing adds a SECURITY DEFINER function.
--
-- What the learner does with the lesson is theirs, and stays here. A school's
-- own content_progress (0034) is keyed to the school's pupils, and a network
-- buyer is not one and never will be: owner decision C6 is that the seller
-- learns nothing that identifies a buyer, and "watched lessons 1 to 4 on
-- Tuesday evening" about a numbered buyer is a profile. So the seller's tenant
-- is never written by playback, and this table is the only record of it.
--
-- It is also what the refund promise reads (C7): a full refund within the
-- window while less than refund_watch_limit_bp of the course has been watched.
-- network_purchase.watched_bp is recomputed from these rows, in the same
-- transaction as each write, and only ever rises - what has been watched
-- cannot be un-watched.

CREATE TABLE network_lesson_progress (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  user_id               uuid NOT NULL,
  purchase_id           uuid NOT NULL,

  /*
   * The seller's lesson. Not a foreign key: it is another tenant's row. The
   * API writes it only after reading it in the seller's course, under the
   * seat this purchase holds.
   */
  seller_content_item_id uuid NOT NULL,

  /*
   * The lesson's length when this was last written, from the seller's row.
   * Kept so the clamp below has a ceiling without reaching across tenants,
   * and so a dispute can see what the share was measured against.
   */
  duration_ms           bigint,

  -- A high-water mark, as in content_progress: only ever moves forward.
  furthest_position_ms  bigint NOT NULL DEFAULT 0,
  -- Time actually spent. Accumulates; may exceed the length.
  watched_ms            bigint NOT NULL DEFAULT 0,

  first_opened_at       timestamptz NOT NULL DEFAULT now(),
  completed_at          timestamptz,

  -- The device's clock, recorded and never trusted.
  last_client_ts        timestamptz NOT NULL,
  synced_at             timestamptz NOT NULL DEFAULT now(),
  last_idempotency_key  text NOT NULL,

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_lesson_progress_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_lesson_progress_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_lesson_progress_purchase_same_tenant
    FOREIGN KEY (tenant_id, purchase_id) REFERENCES network_purchase (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT network_lesson_progress_one_per_lesson
    UNIQUE (tenant_id, purchase_id, seller_content_item_id),
  CONSTRAINT network_lesson_progress_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT network_lesson_progress_duration_sane CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT network_lesson_progress_position_not_negative CHECK (furthest_position_ms >= 0),
  CONSTRAINT network_lesson_progress_watched_not_negative CHECK (watched_ms >= 0),
  CONSTRAINT network_lesson_progress_completed_after_opened
    CHECK (completed_at IS NULL OR completed_at >= first_opened_at),
  CONSTRAINT network_lesson_progress_idempotency_present
    CHECK (btrim(last_idempotency_key) <> ''),
  CONSTRAINT network_lesson_progress_client_ts_plausible
    CHECK (last_client_ts > synced_at - interval '365 days'
       AND last_client_ts < synced_at + interval '365 days')
);

CREATE INDEX network_lesson_progress_purchase_idx
  ON network_lesson_progress (tenant_id, purchase_id);

CREATE TRIGGER network_lesson_progress_touch BEFORE UPDATE ON network_lesson_progress
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER network_lesson_progress_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON network_lesson_progress
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

/*
 * Progress only moves forward, and a replay is a no-op rather than an error -
 * content_progress's rules (0034), for the same reason: a phone replaying an
 * old packet after a newer one is the normal case offline, and an exception
 * would stall the queue or teach it to drop rows.
 *
 * The clamp is against the duration on the row, which the API copies from the
 * seller's lesson on every write. A position past the end is the end.
 */
CREATE FUNCTION network_lesson_progress_only_moves_forward() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.duration_ms IS NOT NULL AND NEW.furthest_position_ms > NEW.duration_ms THEN
    NEW.furthest_position_ms := NEW.duration_ms;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.furthest_position_ms < OLD.furthest_position_ms THEN
      NEW.furthest_position_ms := OLD.furthest_position_ms;
    END IF;
    IF NEW.watched_ms < OLD.watched_ms THEN
      NEW.watched_ms := OLD.watched_ms;
    END IF;
    IF NEW.completed_at IS NULL THEN
      NEW.completed_at := OLD.completed_at;
    END IF;
    -- The purchase and the lesson are the row's identity.
    IF (NEW.purchase_id, NEW.seller_content_item_id, NEW.user_id)
       IS DISTINCT FROM (OLD.purchase_id, OLD.seller_content_item_id, OLD.user_id) THEN
      RAISE EXCEPTION 'a lesson''s progress cannot be moved to another purchase or lesson'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- A completion reported from before we first heard of the lesson: the open
  -- time moves back to meet it (0034's reasoning).
  IF NEW.completed_at IS NOT NULL AND NEW.completed_at < NEW.first_opened_at THEN
    NEW.first_opened_at := NEW.completed_at;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER network_lesson_progress_monotonic
  BEFORE INSERT OR UPDATE ON network_lesson_progress
  FOR EACH ROW EXECUTE FUNCTION network_lesson_progress_only_moves_forward();

/*
 * Progress belongs to the purchase's own learner, and only while it is paid.
 *
 * The API checks both before it writes; this is the floor beneath it, so a
 * second path cannot record watching against somebody else's purchase, or
 * against a refunded one (whose watched share is settled history).
 */
CREATE FUNCTION network_lesson_progress_needs_paid_purchase() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM network_purchase p
     WHERE p.id = NEW.purchase_id
       AND p.user_id = NEW.user_id
       AND p.status = 'paid'
  ) THEN
    RAISE EXCEPTION 'progress is recorded only against the learner''s own paid purchase'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER network_lesson_progress_needs_paid_purchase
  BEFORE INSERT OR UPDATE ON network_lesson_progress
  FOR EACH ROW EXECUTE FUNCTION network_lesson_progress_needs_paid_purchase();

ALTER TABLE network_lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_lesson_progress FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_lesson_progress_isolation ON network_lesson_progress
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: what was watched was watched, and the refund promise reads it.
GRANT SELECT, INSERT, UPDATE ON network_lesson_progress TO campus_os_app;

COMMENT ON TABLE network_lesson_progress IS
  'A network buyer''s progress through a lesson they bought, in the open tenant. Never written to the seller (C6); read by the refund promise (C7).';
COMMENT ON COLUMN network_purchase.watched_bp IS
  'How much of the course has been watched, in basis points: written by playback (S3-API-52) from network_lesson_progress, and only ever raised.';
