-- Course doubts (S4-API-35): a buyer asks about a course or one of its
-- lessons, the creator and other buyers comment, and the asker or the creator
-- marks the comment that answered it.
--
-- In the open tenant, beside the purchases and reviews, so no policy here
-- reaches another tenant's rows. Read only by the course's buyers and its
-- creator (the API checks both); the creator writes here through the API as
-- the open tenant, as replies to reviews do (0201).
--
--   market_doubt          one question on a catalogue entry, perhaps about one
--                         lesson (its title kept as it was when asked). Counts
--                         and the last activity kept on the row, for the list's
--                         "most discussed" and "recently active" orders.
--   market_doubt_comment  the thread: a buyer's comment carries their user, the
--                         creator's carries no open-tenant user and is marked.
--   market_doubt_report   a buyer's report of a doubt or a comment, for the
--                         platform's flagged-content queue.
--
-- A write is replayed under its idempotency key: the app queues them offline.

CREATE TABLE market_doubt (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  entry_id             uuid NOT NULL,
  seller_tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  purchase_id          uuid NOT NULL,
  user_id              uuid NOT NULL,
  author_name          text NOT NULL,

  lesson_id            uuid,
  lesson_title         text,

  title                text NOT NULL,
  body                 text NOT NULL,

  status               text NOT NULL DEFAULT 'visible',
  hidden_reason        text,
  hidden_by_label      text,
  hidden_at            timestamptz,

  answered_comment_id  uuid,
  answered_at          timestamptz,
  answered_by_label    text,

  comment_count        int NOT NULL DEFAULT 0,
  last_activity_at     timestamptz NOT NULL DEFAULT now(),
  idempotency_key      text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_doubt_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_entry_same_tenant
    FOREIGN KEY (tenant_id, entry_id) REFERENCES network_catalogue_entry (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_purchase_same_tenant
    FOREIGN KEY (tenant_id, purchase_id) REFERENCES network_purchase (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_title_length CHECK (char_length(btrim(title)) BETWEEN 3 AND 200),
  CONSTRAINT market_doubt_body_length CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  CONSTRAINT market_doubt_author_present CHECK (btrim(author_name) <> ''),
  CONSTRAINT market_doubt_lesson_together CHECK ((lesson_id IS NULL) = (lesson_title IS NULL)),
  CONSTRAINT market_doubt_status_known CHECK (status IN ('visible', 'hidden')),
  CONSTRAINT market_doubt_hidden_together
    CHECK ((status = 'hidden') = (hidden_at IS NOT NULL AND hidden_reason IS NOT NULL)),
  CONSTRAINT market_doubt_answered_together CHECK ((answered_comment_id IS NULL) = (answered_at IS NULL)),
  CONSTRAINT market_doubt_count_sane CHECK (comment_count >= 0),
  CONSTRAINT market_doubt_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT market_doubt_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT market_doubt_one_per_key UNIQUE (tenant_id, user_id, idempotency_key),
  CONSTRAINT market_doubt_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX market_doubt_entry_idx ON market_doubt (tenant_id, entry_id, status, last_activity_at DESC);
CREATE INDEX market_doubt_seller_idx ON market_doubt (tenant_id, seller_tenant_id, created_at DESC);

CREATE TABLE market_doubt_comment (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  doubt_id          uuid NOT NULL,
  author_kind       text NOT NULL,
  -- A buyer's user; null for the creator, who has no user in this tenant.
  user_id           uuid,
  author_name       text NOT NULL,
  body              text NOT NULL,

  status            text NOT NULL DEFAULT 'visible',
  hidden_reason     text,
  hidden_by_label   text,
  hidden_at         timestamptz,

  idempotency_key   text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_doubt_comment_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_comment_doubt_same_tenant
    FOREIGN KEY (tenant_id, doubt_id) REFERENCES market_doubt (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_comment_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_comment_kind_known CHECK (author_kind IN ('buyer', 'creator')),
  CONSTRAINT market_doubt_comment_user_by_kind CHECK ((author_kind = 'buyer') = (user_id IS NOT NULL)),
  CONSTRAINT market_doubt_comment_body_length CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  CONSTRAINT market_doubt_comment_author_present CHECK (btrim(author_name) <> ''),
  CONSTRAINT market_doubt_comment_status_known CHECK (status IN ('visible', 'hidden')),
  CONSTRAINT market_doubt_comment_hidden_together
    CHECK ((status = 'hidden') = (hidden_at IS NOT NULL AND hidden_reason IS NOT NULL)),
  CONSTRAINT market_doubt_comment_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT market_doubt_comment_one_per_key UNIQUE (tenant_id, doubt_id, author_kind, idempotency_key),
  CONSTRAINT market_doubt_comment_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX market_doubt_comment_thread_idx ON market_doubt_comment (tenant_id, doubt_id, created_at);

ALTER TABLE market_doubt
  ADD CONSTRAINT market_doubt_answer_same_tenant
    FOREIGN KEY (tenant_id, answered_comment_id) REFERENCES market_doubt_comment (tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE market_doubt_report (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  doubt_id           uuid NOT NULL,
  comment_id         uuid,
  reporter_user_id   uuid NOT NULL,
  reason             text NOT NULL,
  details            text,
  status             text NOT NULL DEFAULT 'open',
  decided_by_label   text,
  decided_at         timestamptz,
  decision_note      text,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_doubt_report_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_report_doubt_same_tenant
    FOREIGN KEY (tenant_id, doubt_id) REFERENCES market_doubt (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_report_comment_same_tenant
    FOREIGN KEY (tenant_id, comment_id) REFERENCES market_doubt_comment (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_report_reporter_same_tenant
    FOREIGN KEY (tenant_id, reporter_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_doubt_report_reason_known
    CHECK (reason IN ('inappropriate', 'spam', 'unsafe_for_children', 'off_topic', 'other')),
  CONSTRAINT market_doubt_report_details_length CHECK (details IS NULL OR char_length(details) <= 1000),
  CONSTRAINT market_doubt_report_status_known CHECK (status IN ('open', 'dismissed', 'actioned')),
  CONSTRAINT market_doubt_report_decided_together CHECK ((status = 'open') = (decided_at IS NULL)),
  CONSTRAINT market_doubt_report_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- One open report per person per doubt, and per comment.
CREATE UNIQUE INDEX market_doubt_report_one_open
  ON market_doubt_report (tenant_id, reporter_user_id, doubt_id, coalesce(comment_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status = 'open';
CREATE INDEX market_doubt_report_queue_idx ON market_doubt_report (tenant_id, status, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['market_doubt', 'market_doubt_comment', 'market_doubt_report'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF tenant_id ON %I FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind(''open'')', t || '_in_open_tenant', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO campus_os_app USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())', t || '_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO campus_os_app', t);
  END LOOP;
END $$;

COMMENT ON TABLE market_doubt IS
  'A buyer''s question on a course they hold, in the open tenant: read by the course''s buyers and its creator.';
COMMENT ON TABLE market_doubt_comment IS
  'A comment in a doubt''s thread, by a buyer of the course or by its creator.';
COMMENT ON TABLE market_doubt_report IS
  'A buyer''s report of a doubt or a comment, for the platform''s flagged-content queue.';
