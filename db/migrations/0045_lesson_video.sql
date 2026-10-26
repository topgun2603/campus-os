-- Lesson video on Mux: which upload and asset a library item is, where it is
-- in processing, and the transcript Mux generated for it. S3-OPS-01, and
-- docs/adr/0012-lesson-video-on-mux.md for why Mux.
--
-- 0034 kept the media as an object key in our own store. A Mux-hosted lesson
-- has no object key - the bytes go from the teacher's browser straight to
-- Mux and never pass through this service - so it needs somewhere else to
-- say what it is. That is content_video: one row per library item that is
-- (or is becoming) a Mux asset.
--
-- Four decisions worth saying out loud.
--
-- **The tenant is resolved from our ids, never from the payload.** A Mux
-- webhook arrives with no session and no school, exactly like a Razorpay one,
-- and 0018 already set the pattern for that: a SECURITY DEFINER function that
-- takes the vendor's opaque id and returns our row and its tenant, reading
-- nothing else. Mux will happily echo a `passthrough` string back to us, and
-- it would be the easy way to carry a tenant id - but a tenant id the payload
-- names is a tenant id whoever holds the signing secret names, and a row we
-- wrote when we created the upload is a fact about our own database.
--
-- **No branch_id, by the argument content_transcript_cue makes.** This row is
-- a one-to-one child of content_item, which carries the campus. A copy here
-- would be a second column for the same fact with nothing keeping the two
-- true. Row level security isolates by tenant; campus reach is asked through
-- the item.
--
-- **Webhook replays are answered from a ledger.** Mux retries an event until
-- it is answered 2xx, and a retry of a transition we already applied must be
-- a no-op rather than a second audit event saying the lesson became ready
-- twice. Each applied event id is written in the same transaction as the
-- change it caused, so "applied" and "recorded as applied" cannot disagree.
--
-- **The transcript is text, not cues.** Mux's generated transcript carries no
-- per-line confidence, and 0034 requires one of every machine cue - which is
-- the right rule, so it is not loosened here to make room. The plain text is
-- stored with its own search vector, which is what the library search needs;
-- turning Mux's WebVTT into seekable cues is a separate item that has to
-- decide what a vendor cue's confidence is.

-- ------------------------------------------------------------- the video

CREATE TABLE content_video (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  content_item_id uuid NOT NULL,

  /*
   * Which service holds the bytes. One value today; a column rather than an
   * assumption so that ADR-0012's "switching provider is one adapter" is true
   * of the data as well as the code.
   */
  provider        text NOT NULL DEFAULT 'mux',

  -- The direct upload we created. Known from the moment the row exists.
  upload_id       text NOT NULL,
  -- The asset the upload became, and the signed playback id it plays from.
  -- Both arrive by webhook.
  asset_id        text,
  playback_id     text,

  status          text NOT NULL DEFAULT 'awaiting_upload',
  failure_reason  text,

  /*
   * The language captions were requested in, or NULL when none were.
   *
   * NULL is the ordinary case for a Hindi lesson: Mux does not generate Hindi
   * captions, and asking it to transcribe Hindi audio as English produces a
   * transcript that looks like it worked and matches nothing anybody types.
   */
  caption_language text,

  transcript_track_id text,
  transcript_text     text,
  transcript_stored_at timestamptz,
  -- 'simple', like content_transcript_cue.search and for its reason: English
  -- stemming applied to anything else produces tokens that match nothing.
  transcript_search tsvector
    GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(transcript_text, ''))) STORED,

  created_by_user_id uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT content_video_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  -- CASCADE for the transcript's reason: this row describes one library item
  -- and means nothing without it.
  CONSTRAINT content_video_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT content_video_creator_fk
    FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (created_by_user_id),

  CONSTRAINT content_video_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One video per lesson. A re-upload replaces this row's upload, which is
  -- what makes a late webhook for the old one resolve to nothing.
  CONSTRAINT content_video_one_per_item UNIQUE (tenant_id, content_item_id),

  /*
   * A vendor id names one row across the platform.
   *
   * Not per tenant, deliberately: the resolve function below looks these up
   * before it knows the tenant, and two schools' rows claiming one upload is
   * the ambiguity that would let one school's webhook land on another's
   * lesson. Mux ids are unique across Mux, so this costs nothing real.
   */
  CONSTRAINT content_video_upload_once UNIQUE (provider, upload_id),
  CONSTRAINT content_video_asset_once UNIQUE (provider, asset_id),

  CONSTRAINT content_video_provider_known CHECK (provider IN ('mux')),
  CONSTRAINT content_video_status_known
    CHECK (status IN ('awaiting_upload', 'processing', 'ready', 'errored')),
  CONSTRAINT content_video_upload_present CHECK (btrim(upload_id) <> ''),

  -- Ready means playable, and nothing is playable without both ids.
  CONSTRAINT content_video_ready_is_playable
    CHECK (status <> 'ready' OR (asset_id IS NOT NULL AND playback_id IS NOT NULL)),
  -- A teacher whose upload failed gets told why, as with a rejected item.
  CONSTRAINT content_video_failure_has_a_reason
    CHECK ((status = 'errored') = (btrim(coalesce(failure_reason, '')) <> '')),
  -- A transcript is of an asset, and arrives with a time.
  CONSTRAINT content_video_transcript_is_of_an_asset
    CHECK (transcript_text IS NULL OR (asset_id IS NOT NULL AND transcript_stored_at IS NOT NULL)),
  CONSTRAINT content_video_caption_language_shape
    CHECK (caption_language IS NULL OR caption_language ~ '^[a-z]{2}(-[a-z0-9]{2,8})*$')
);

CREATE TRIGGER content_video_touch BEFORE UPDATE ON content_video
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX content_video_transcript_search_idx
  ON content_video USING gin (transcript_search);

COMMENT ON TABLE content_video IS
  'A library item hosted on a video service (Mux). Ids, processing state and the generated transcript.';
COMMENT ON COLUMN content_video.transcript_text IS
  'Plain text of the provider''s generated captions, for search. Not cues: it has no confidence.';

-- ------------------------------------------------------ the webhook ledger

/*
 * Every vendor event we have acted on, by the vendor's event id.
 *
 * Insert-only. It is the record that makes a retried webhook a no-op, and a
 * row that could be deleted is a replay that could be applied twice.
 */
CREATE TABLE video_webhook_event (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  provider        text NOT NULL,
  event_id        text NOT NULL,
  event_type      text NOT NULL,
  content_video_id uuid,
  received_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT video_webhook_event_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  -- SET NULL: deleting a lesson must not reopen its events for replay.
  CONSTRAINT video_webhook_event_video_fk
    FOREIGN KEY (tenant_id, content_video_id) REFERENCES content_video (tenant_id, id)
    ON DELETE SET NULL (content_video_id),

  -- Across the platform, for the reason content_video_upload_once gives.
  CONSTRAINT video_webhook_event_once UNIQUE (provider, event_id),
  CONSTRAINT video_webhook_event_provider_known CHECK (provider IN ('mux')),
  CONSTRAINT video_webhook_event_id_present CHECK (btrim(event_id) <> '')
);

-- ---------------------------------------------------- finding the tenant

/*
 * Maps a vendor's upload or asset id to our row and its tenant, for a webhook
 * that arrives with no session.
 *
 * The same shape as app_resolve_payment in 0018 and safe for the same reason:
 * the ids are long, random, generated by Mux and unique across it, and what a
 * caller learns is which internal row and which tenant - nothing about the
 * lesson, the school or anybody in it. Everything after this runs inside
 * app.tenant_id like any other statement.
 *
 * Either id may be given. A webhook for an upload carries the upload id; one
 * for an asset carries the asset id and, when the asset came from a direct
 * upload, the upload id too - and video.asset.ready can arrive before
 * video.upload.asset_created has told us the asset id, so both are tried.
 */
CREATE FUNCTION app_resolve_video(provider text, upload_ref text, asset_ref text)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT v.id, v.tenant_id
    FROM content_video v
   WHERE v.provider = app_resolve_video.provider
     AND ((app_resolve_video.asset_ref IS NOT NULL AND v.asset_id = app_resolve_video.asset_ref)
       OR (app_resolve_video.upload_ref IS NOT NULL AND v.upload_id = app_resolve_video.upload_ref))
   LIMIT 1
$$;

COMMENT ON FUNCTION app_resolve_video(text, text, text) IS
  'Maps a video provider''s upload or asset id to a content_video row and its tenant, for webhooks that arrive with no session. Returns nothing else, by design.';

REVOKE ALL ON FUNCTION app_resolve_video(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_video(text, text, text) TO ai_school_app;

-- ------------------------------------------------------------- isolation

ALTER TABLE content_video       ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_video       FORCE  ROW LEVEL SECURITY;
ALTER TABLE video_webhook_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_webhook_event FORCE  ROW LEVEL SECURITY;

CREATE POLICY content_video_isolation ON content_video
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY video_webhook_event_isolation ON video_webhook_event
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- DELETE on content_video: replacing a Mux lesson with a file in our own store
-- removes the video row, so that a lesson has one source of media and not two.
GRANT SELECT, INSERT, UPDATE, DELETE ON content_video TO ai_school_app;
-- No UPDATE or DELETE on the ledger, for the reason above its table.
GRANT SELECT, INSERT ON video_webhook_event TO ai_school_app;
