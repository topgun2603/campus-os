/*
 * 0098: push notifications - devices, preferences and the outbox (S3-MOB-10).
 *
 * Four tables, all tenant-scoped with row level security forced:
 *
 *   device_token             one row per phone a person is signed in on
 *   notification_preference  which events reach a person by push, WhatsApp, SMS
 *   notification_setting     the person's quiet-hours switch
 *   notification             the outbox: one row per message to be sent
 *
 * **branch_id.** The first three belong to a person, and a person (app_user)
 * has no campus - a parent can have children on two. They carry tenant_id and
 * nothing else, as app_user does. The outbox row carries the branch of the
 * thing it is about (the class, the invoice), nullable for the events that
 * have none.
 *
 * **A push never carries the thing.** The outbox payload is ids and a route:
 * no marks, no amounts, no message text. The app fetches the rest after
 * sign-in. That rule is enforced in code (notifications/events.ts) and
 * proved by a test; nothing in this schema can hold a body to send.
 *
 * **Idempotent by key.** `idempotency_key` is unique per school, so enqueueing
 * the same event twice - a webhook replayed, a sweep run by two tasks - is one
 * row, and a row already sent is never sent again.
 */

CREATE TABLE device_token (
  id              uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,
  -- Chosen by the app once per install, so one phone is one row however many
  -- times FCM rotates its token, and a second person signing in on the same
  -- phone takes the row over rather than adding a second.
  installation_id text NOT NULL,
  token           text NOT NULL,
  platform        text NOT NULL DEFAULT 'android',
  app_flavour     text,
  locale          text,
  app_version     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_token_pkey PRIMARY KEY (id),
  CONSTRAINT device_token_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT device_token_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT device_token_one_per_install UNIQUE (tenant_id, installation_id),
  CONSTRAINT device_token_token_unique UNIQUE (tenant_id, token),
  CONSTRAINT device_token_platform_known CHECK (platform IN ('android', 'ios')),
  CONSTRAINT device_token_shape
    CHECK (btrim(token) <> '' AND char_length(token) <= 4096
       AND btrim(installation_id) <> '' AND char_length(installation_id) <= 128)
);

COMMENT ON TABLE device_token IS
  'A phone a person is signed in on, reachable by FCM. Removed at sign-out and when FCM says the token is dead.';

CREATE INDEX device_token_by_user ON device_token (tenant_id, user_id);

CREATE TABLE notification_preference (
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  event_kind  text NOT NULL,
  push        boolean NOT NULL,
  whatsapp    boolean NOT NULL,
  sms         boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT notification_preference_pkey PRIMARY KEY (tenant_id, user_id, event_kind),
  CONSTRAINT notification_preference_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT notification_preference_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login'))
);

COMMENT ON TABLE notification_preference IS
  'A row only where a person changed the default for an event; no row means the product default (push on, WhatsApp and SMS off).';

CREATE TRIGGER notification_preference_touch BEFORE UPDATE ON notification_preference
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE notification_setting (
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,
  -- On by default: a family's evening is not the school's to interrupt.
  quiet_hours  boolean NOT NULL DEFAULT true,
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT notification_setting_pkey PRIMARY KEY (tenant_id, user_id),
  CONSTRAINT notification_setting_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);

CREATE TRIGGER notification_setting_touch BEFORE UPDATE ON notification_setting
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE notification (
  id               uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid,
  user_id          uuid NOT NULL,
  event_kind       text NOT NULL,
  channel          text NOT NULL,
  -- Set for a push (one row per phone); null once the token is pruned.
  device_token_id  uuid,
  idempotency_key  text NOT NULL,
  -- Ids and a route, never the thing itself. See the head of this file.
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  status           text NOT NULL DEFAULT 'queued',
  skip_reason      text,
  attempts         int NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  -- Quiet hours and a held chat message: not before this.
  deliver_after    timestamptz,
  provider         text,
  provider_ref     text,
  failure          text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz,

  CONSTRAINT notification_pkey PRIMARY KEY (id),
  CONSTRAINT notification_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT notification_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT notification_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT notification_device_same_tenant
    FOREIGN KEY (tenant_id, device_token_id) REFERENCES device_token (tenant_id, id)
    ON DELETE SET NULL (device_token_id),
  CONSTRAINT notification_once UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT notification_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login')),
  CONSTRAINT notification_channel_known CHECK (channel IN ('push', 'whatsapp', 'sms')),
  CONSTRAINT notification_status_known CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  CONSTRAINT notification_skip_has_a_reason
    CHECK ((status = 'skipped') = (skip_reason IS NOT NULL)),
  CONSTRAINT notification_sent_has_a_time CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  CONSTRAINT notification_attempts_sane CHECK (attempts >= 0)
);

COMMENT ON TABLE notification IS
  'The outbox: one message to one person on one channel (one phone, for a push). Carries ids and a route, never marks, amounts or message text.';

-- What the sweep reads: the queued rows, oldest due first.
CREATE INDEX notification_due ON notification (tenant_id, next_attempt_at) WHERE status = 'queued';
CREATE INDEX notification_by_user ON notification (tenant_id, user_id, created_at DESC);

-- -------------------------------------------------------------------- RLS

ALTER TABLE device_token            ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_token            FORCE  ROW LEVEL SECURITY;
ALTER TABLE notification_preference ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preference FORCE  ROW LEVEL SECURITY;
ALTER TABLE notification_setting    ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_setting    FORCE  ROW LEVEL SECURITY;
ALTER TABLE notification            ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification            FORCE  ROW LEVEL SECURITY;

CREATE POLICY device_token_isolation ON device_token
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY notification_preference_isolation ON notification_preference
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY notification_setting_isolation ON notification_setting
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY notification_isolation ON notification
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- ------------------------------------------------------------------ grants

REVOKE ALL ON device_token, notification_preference, notification_setting, notification
  FROM campus_os_app;

-- A token is registered, refreshed, taken over by the next person on the
-- phone, and deleted at sign-out or when FCM reports it dead.
GRANT SELECT, INSERT, DELETE ON device_token TO campus_os_app;
GRANT UPDATE (user_id, token, platform, app_flavour, locale, app_version, last_seen_at)
  ON device_token TO campus_os_app;

GRANT SELECT, INSERT ON notification_preference TO campus_os_app;
GRANT UPDATE (push, whatsapp, sms) ON notification_preference TO campus_os_app;
GRANT SELECT, INSERT ON notification_setting TO campus_os_app;
GRANT UPDATE (quiet_hours) ON notification_setting TO campus_os_app;

-- The outbox is appended to and its delivery columns move; nothing about what
-- it was about, or who it was for, ever changes, and nothing is deleted.
GRANT SELECT, INSERT ON notification TO campus_os_app;
GRANT UPDATE (status, skip_reason, attempts, next_attempt_at, provider, provider_ref, failure, sent_at)
  ON notification TO campus_os_app;
