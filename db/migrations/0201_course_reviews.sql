-- Course reviews (S4-API-34): a buyer rates a course, the creator replies.
--
-- In the open tenant, beside the purchase it belongs to and the catalogue
-- entry it is about, so no policy here reaches another tenant's rows. The
-- creator reads their courses' reviews through the API by seller_tenant_id,
-- as the platform reads the payouts copy (0172).
--
--   market_review              one per purchase, by the account that holds
--                              it (a parent for a child's seat: children never
--                              sign up). 1-5 stars and optional words. The
--                              creator's one public reply is on the row.
--                              Hidden by the platform with a reason; a hidden
--                              review leaves the page and the average.
--   network_catalogue_entry    gains rating_count and rating_total, of the
--                              visible reviews, rewritten by the API in the
--                              same transaction as every review write, so a
--                              course card and a "best rated" sort read two
--                              numbers rather than an aggregate.

CREATE TABLE market_review (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  purchase_id        uuid NOT NULL,
  entry_id           uuid NOT NULL,
  user_id            uuid NOT NULL,
  seller_tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,

  stars              smallint NOT NULL,
  body               text,
  -- What the page shows for who wrote it: a first name, kept as it was when
  -- written, so a later change of name does not rewrite old reviews.
  reviewer_name      text NOT NULL,

  status             text NOT NULL DEFAULT 'visible',
  hidden_reason      text,
  hidden_by_label    text,
  hidden_at          timestamptz,

  reply_body         text,
  reply_by_label     text,
  replied_at         timestamptz,

  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  edited_at          timestamptz,

  CONSTRAINT market_review_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_review_purchase_same_tenant
    FOREIGN KEY (tenant_id, purchase_id) REFERENCES network_purchase (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_review_entry_same_tenant
    FOREIGN KEY (tenant_id, entry_id) REFERENCES network_catalogue_entry (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_review_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_review_one_per_purchase UNIQUE (tenant_id, purchase_id),
  CONSTRAINT market_review_stars_range CHECK (stars BETWEEN 1 AND 5),
  CONSTRAINT market_review_body_length CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT market_review_reviewer_present CHECK (btrim(reviewer_name) <> ''),
  CONSTRAINT market_review_status_known CHECK (status IN ('visible', 'hidden')),
  CONSTRAINT market_review_hidden_together
    CHECK ((status = 'hidden') = (hidden_at IS NOT NULL AND hidden_reason IS NOT NULL)),
  CONSTRAINT market_review_reply_length
    CHECK (reply_body IS NULL OR char_length(reply_body) BETWEEN 1 AND 2000),
  CONSTRAINT market_review_reply_together CHECK ((reply_body IS NULL) = (replied_at IS NULL)),
  CONSTRAINT market_review_to_another_tenant CHECK (seller_tenant_id <> tenant_id),
  CONSTRAINT market_review_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- The course page, newest first; the creator's list across their courses.
CREATE INDEX market_review_entry_idx ON market_review (tenant_id, entry_id, status, created_at DESC);
CREATE INDEX market_review_seller_idx ON market_review (tenant_id, seller_tenant_id, created_at DESC);

CREATE TRIGGER market_review_in_open_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_review
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('open');

ALTER TABLE market_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_review FORCE  ROW LEVEL SECURITY;
CREATE POLICY market_review_isolation ON market_review
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON market_review TO campus_os_app;

COMMENT ON TABLE market_review IS
  'A buyer''s rating of a course they hold, in the open tenant, with the creator''s one public reply.';

ALTER TABLE network_catalogue_entry
  ADD COLUMN rating_count int NOT NULL DEFAULT 0,
  ADD COLUMN rating_total int NOT NULL DEFAULT 0,
  ADD CONSTRAINT network_catalogue_entry_rating_sane
    CHECK (rating_count >= 0 AND rating_total BETWEEN rating_count AND rating_count * 5);

COMMENT ON COLUMN network_catalogue_entry.rating_count IS
  'Visible reviews of this entry; with rating_total, the average a card shows. Rewritten with every review write.';
