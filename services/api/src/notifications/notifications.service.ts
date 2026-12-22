import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { quietHours } from '../chat/quiet-hours';
import { SmsService } from '../sms/sms.service';
import {
  DEFAULT_CHANNELS,
  EVENTS,
  EVENT_KINDS,
  pushContent,
  type Channel,
  type EventKind,
  type PushRef,
} from './events';
import {
  FCM_SENDER,
  FcmSender,
  InvalidTokenError,
  TransientProviderError,
  WHATSAPP_SENDER,
  WhatsAppSender,
} from './senders';
import { NOTIFY_LANGUAGES, NOTIFY_TEMPLATES, notifyLanguage, toWhatsApp } from './templates';
import type { NotifyLanguage } from './templates';
import type {
  NotificationPreferences,
  RegisterDevice,
  SetNotificationPreferences,
  SetWhatsAppTemplate,
  WhatsAppTemplateView,
} from './notifications.dto';
import { registerJob, runJob } from '../common/job-runs';
import { heldModulesForJob } from '../platform/held-modules';

/** Tries before a message is given up on: the first plus four retries. */
export const MAX_ATTEMPTS = 5;
const LEASE = "interval '2 minutes'";
const ACTOR = 'System: notifications';
const LANGUAGES = NOTIFY_LANGUAGES;

/**
 * The live grants that put a person on the transport desk: transport at write,
 * and not a crew member's grant, which reaches only their own route.
 */
const TRANSPORT_DESK_GRANTS = `role_grant g
  JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
 WHERE g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
   AND (g.scope -> 'own_route')::boolean IS NOT TRUE
   AND p.module = 'transport' AND p.level IN ('W', 'A')
   AND app_tenant_has_module(g.tenant_id, 'transport')`;

interface Recipient {
  readonly userId: string;
  /** Set where the person is known not to want this one (a muted chat). */
  readonly skip?: string;
  /** This channel only, if the person allows it; otherwise every channel they chose. */
  readonly only?: Channel;
}

export interface EnqueueInput {
  readonly tenantId: string;
  readonly kind: EventKind;
  readonly branchId?: string | null;
  readonly ref: PushRef;
  /** One event, once: the same key twice is one set of rows. */
  readonly dedupe: string;
  readonly recipients: readonly Recipient[];
  /** Not before this - a chat message quiet hours are still holding. */
  readonly deliverAfter?: Date | null;
}

export interface EnqueueResult {
  readonly queued: number;
  readonly skipped: number;
}

export interface DispatchResult {
  readonly sent: number;
  readonly failed: number;
  readonly skipped: number;
  readonly retrying: number;
  readonly pruned: number;
}

interface Claimed {
  id: string;
  user_id: string;
  event_kind: EventKind;
  channel: Channel;
  device_token_id: string | null;
  idempotency_key: string;
  payload: { ref?: PushRef; lang?: NotifyLanguage };
  attempts: number;
}

type Outcome =
  | { id: string; status: 'sent'; provider: string; ref: string | null }
  | { id: string; status: 'failed'; provider: string | null; why: string; prune?: string }
  | { id: string; status: 'skipped'; reason: string }
  | { id: string; status: 'retry'; why: string; attempts: number };

/**
 * Telling people, without telling them anything.
 *
 * Three steps, kept apart:
 *
 * 1. **Decide** (`enqueue`). For each person an event concerns, read what they
 *    chose - per event, per channel - and write one outbox row per message that
 *    should leave: one per phone for a push, one for WhatsApp, one for SMS. A
 *    person who opted out, a muted chat and a person with no phone to reach are
 *    rows too, `skipped` with the reason, so "why did I not get it" has an
 *    answer. Quiet hours set `deliver_after`; they do not drop anything.
 * 2. **Send** (`dispatchDue`). Claim due rows with a lease (so two API tasks
 *    never send the same one), call the provider outside any transaction, then
 *    write every outcome and one audit event in a transaction of its own.
 * 3. **Sweep.** A timer runs step 2 for every school, which is also what
 *    releases rows held for quiet hours and retries rows whose provider failed.
 *
 * Nothing here can fail the thing it is telling people about: the hooks other
 * services call (`chatMessageSent` and the rest) run after that service has
 * committed, swallow their own errors, and are never awaited by the request.
 *
 * The AI service has no path here. This sends what people and schools did.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer: NodeJS.Timeout | undefined;
  private sweeping = false;
  private lastFeeSweep = 0;

  constructor(
    private readonly db: DatabaseService,
    @Inject(FCM_SENDER) private readonly fcm: FcmSender,
    @Inject(WHATSAPP_SENDER) private readonly whatsapp: WhatsAppSender,
    private readonly sms: SmsService,
  ) {}

  onModuleInit(): void {
    // Off under test (the tests call the sweep themselves, when they mean to).
    const fallback = process.env['NODE_ENV'] === 'test' ? 0 : 15_000;
    const every = Number(process.env['NOTIFICATIONS_SWEEP_MS'] ?? fallback);
    if (!(every > 0)) return;
    registerJob('notifications', 'Notifications', every);
    this.timer = setInterval(() => void runJob('notifications', () => this.sweep()), every);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------- devices

  /**
   * A phone, for this person. The row is keyed by the install, so a person
   * signing in on a phone somebody else used takes it over, and a rotated FCM
   * token replaces the old one rather than adding to it.
   */
  async registerDevice(tenantId: string, userId: string, body: RegisterDevice): Promise<void> {
    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      // The same token on another install is a reinstall that kept it; the
      // newest registration wins.
      await client.query(
        'DELETE FROM device_token WHERE token = $1 AND installation_id <> $2',
        [body.token, body.installationId],
      );
      const { rows } = await client.query<{ id: string; inserted: boolean }>(
        `INSERT INTO device_token
           (tenant_id, user_id, installation_id, token, platform, app_flavour, locale, app_version)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, installation_id) DO UPDATE
            SET user_id = excluded.user_id, token = excluded.token,
                platform = excluded.platform, app_flavour = excluded.app_flavour,
                locale = excluded.locale, app_version = excluded.app_version,
                last_seen_at = now()
         RETURNING id, (xmax = 0) AS inserted`,
        [
          userId,
          body.installationId,
          body.token,
          body.platform,
          body.appFlavour ?? null,
          body.locale ?? null,
          body.appVersion ?? null,
        ],
      );
      audit({
        action: 'device.registered',
        entityType: 'device_token',
        entityId: rows[0]?.id,
        // The token is a credential for sending to this phone; it is not
        // written to the trail.
        summary: `A ${body.appFlavour ?? 'mobile'} app registered for push`,
        after: { installationId: body.installationId, platform: body.platform },
      });
    });
  }

  /** At sign-out. Idempotent, and only ever the caller's own phone. */
  async removeDevice(tenantId: string, userId: string, installationId: string): Promise<void> {
    const mine = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query(
        'SELECT 1 FROM device_token WHERE installation_id = $1 AND user_id = $2',
        [installationId, userId],
      );
      return (rowCount ?? 0) > 0;
    });
    if (!mine) return;
    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      await client.query('DELETE FROM device_token WHERE installation_id = $1 AND user_id = $2', [
        installationId,
        userId,
      ]);
      audit({
        action: 'device.removed',
        entityType: 'device_token',
        summary: 'A phone stopped receiving push (signed out)',
        after: { installationId },
      });
    });
  }

  // --------------------------------------------------------- preferences

  async preferences(tenantId: string, userId: string): Promise<NotificationPreferences> {
    return this.db.withTenant(tenantId, (client) => this.readPreferences(client, userId));
  }

  private async readPreferences(client: PoolClient, userId: string): Promise<NotificationPreferences> {
    const [user, prefs, setting, desk, guardian] = await Promise.all([
      client.query<{ phone: string | null }>('SELECT phone FROM app_user WHERE id = $1', [userId]),
      client.query<{ event_kind: EventKind; push: boolean; whatsapp: boolean; sms: boolean }>(
        'SELECT event_kind, push, whatsapp, sms FROM notification_preference WHERE user_id = $1',
        [userId],
      ),
      client.query<{ quiet_hours: boolean }>(
        'SELECT quiet_hours FROM notification_setting WHERE user_id = $1',
        [userId],
      ),
      client.query(`SELECT 1 FROM ${TRANSPORT_DESK_GRANTS} AND g.user_id = $1 LIMIT 1`, [userId]),
      client.query('SELECT 1 FROM student_guardian WHERE user_id = $1 LIMIT 1', [userId]),
    ]);
    const chosen = new Map(prefs.rows.map((row) => [row.event_kind, row]));
    // Only the desk hears about a bus failing or a paper running out, and only a
    // guardian about a stop change, so nobody else has a choice to make about them.
    const kinds = EVENT_KINDS.filter(
      (kind) =>
        (!['pre_trip_failed', 'paper_due'].includes(kind) || desk.rowCount) &&
        (kind !== 'stop_change_decided' || guardian.rowCount),
    );
    return {
      quietHours: setting.rows[0]?.quiet_hours ?? true,
      hasPhone: Boolean(user.rows[0]?.phone),
      events: kinds.map((kind) => {
        const row = chosen.get(kind);
        return {
          kind,
          push: row?.push ?? DEFAULT_CHANNELS.push,
          whatsapp: row?.whatsapp ?? DEFAULT_CHANNELS.whatsapp,
          sms: row?.sms ?? DEFAULT_CHANNELS.sms,
        };
      }),
    };
  }

  /**
   * Changes the caller's own choices, and says so in the audit trail - WhatsApp
   * and SMS reach a person outside the app, so turning them on is a consent
   * worth being able to show later.
   */
  async setPreferences(
    tenantId: string,
    userId: string,
    body: SetNotificationPreferences,
  ): Promise<NotificationPreferences> {
    const before = await this.preferences(tenantId, userId);
    const next = new Map(before.events.map((e) => [e.kind, { ...e }]));
    for (const change of body.events ?? []) next.set(change.kind, { ...change });
    const quietHoursNext = body.quietHours ?? before.quietHours;

    const changed = [...next.values()].filter((e) => {
      const was = before.events.find((b) => b.kind === e.kind);
      return !was || was.push !== e.push || was.whatsapp !== e.whatsapp || was.sms !== e.sms;
    });
    const quietChanged = quietHoursNext !== before.quietHours;
    if (!changed.length && !quietChanged) return before;

    if (!before.hasPhone && changed.some((e) => e.whatsapp || e.sms)) {
      throw new UnprocessableEntityException(
        'WhatsApp and SMS go to a mobile number, and this account has none. Ask the school to add yours.',
      );
    }

    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      for (const e of changed) {
        await client.query(
          `INSERT INTO notification_preference (tenant_id, user_id, event_kind, push, whatsapp, sms)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, user_id, event_kind) DO UPDATE
              SET push = excluded.push, whatsapp = excluded.whatsapp, sms = excluded.sms`,
          [userId, e.kind, e.push, e.whatsapp, e.sms],
        );
      }
      if (quietChanged) {
        await client.query(
          `INSERT INTO notification_setting (tenant_id, user_id, quiet_hours)
           VALUES (app_current_tenant_id(), $1, $2)
           ON CONFLICT (tenant_id, user_id) DO UPDATE SET quiet_hours = excluded.quiet_hours`,
          [userId, quietHoursNext],
        );
      }
      audit({
        action: 'notification.preferences_changed',
        entityType: 'notification_preference',
        entityId: userId,
        summary: `Notification choices changed: ${[
          ...changed.map((e) => e.kind),
          ...(quietChanged ? ['quiet hours'] : []),
        ].join(', ')}`,
        before: {
          quietHours: before.quietHours,
          events: before.events.filter((e) => changed.some((c) => c.kind === e.kind)),
        },
        after: { quietHours: quietHoursNext, events: changed },
      });
    });

    return this.preferences(tenantId, userId);
  }

  // ----------------------------------------------------------- templates

  async templates(tenantId: string): Promise<WhatsAppTemplateView[]> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<{
        key: string;
        language: string;
        bsp_template_name: string | null;
        dlt_template_id: string | null;
        status: string;
      }>('SELECT key, language, bsp_template_name, dlt_template_id, status FROM whatsapp_template');
      return found;
    });
    const stored = new Map(rows.map((row) => [`${row.key}/${row.language}`, row]));
    return EVENT_KINDS.flatMap((kind) =>
      LANGUAGES.map((language) => {
        const template = NOTIFY_TEMPLATES[kind];
        const row = stored.get(`${template.key}/${language}`);
        const status = row?.status ?? 'draft';
        return {
          key: template.key,
          language,
          name: template.name,
          body: toWhatsApp(template[language]),
          variables: [...template.variables],
          category: 'utility',
          bspTemplateName: row?.bsp_template_name ?? null,
          dltTemplateId: row?.dlt_template_id ?? null,
          status,
          usable: status === 'approved' && Boolean(row?.bsp_template_name),
        };
      }),
    );
  }

  async setTemplate(
    tenantId: string,
    userId: string,
    key: string,
    language: string,
    body: SetWhatsAppTemplate,
  ): Promise<WhatsAppTemplateView> {
    const kind = EVENT_KINDS.find((k) => NOTIFY_TEMPLATES[k].key === key);
    if (!kind || !(LANGUAGES as readonly string[]).includes(language)) {
      throw new NotFoundException('That is not a template this product sends.');
    }
    const name = body.bspTemplateName?.trim() || null;
    if (body.status === 'approved' && !name) {
      throw new UnprocessableEntityException(
        'An approved template is sent by the name the provider approved it under; enter that name.',
      );
    }
    const template = NOTIFY_TEMPLATES[kind];

    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      await client.query(
        `INSERT INTO whatsapp_template
           (tenant_id, key, language, name, body, variables, bsp_template_name, dlt_template_id, status)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, key, language) DO UPDATE
            SET bsp_template_name = excluded.bsp_template_name,
                dlt_template_id = excluded.dlt_template_id,
                status = excluded.status`,
        [
          key,
          language,
          template.name,
          toWhatsApp(template[language as NotifyLanguage]),
          [...template.variables],
          name,
          body.dltTemplateId?.trim() || null,
          body.status,
        ],
      );
      audit({
        action: 'whatsapp_template.set',
        entityType: 'whatsapp_template',
        summary: `WhatsApp template ${key} (${language}) is ${body.status}`,
        after: { key, language, status: body.status, bspTemplateName: name },
      });
    });

    const view = (await this.templates(tenantId)).find((t) => t.key === key && t.language === language);
    if (!view) throw new NotFoundException('The template could not be saved.');
    return view;
  }

  // ------------------------------------------------------------- deciding

  /**
   * Writes the outbox rows for one event. Idempotent on `dedupe`.
   */
  async enqueue(input: EnqueueInput): Promise<EnqueueResult> {
    if (!input.recipients.length) return { queued: 0, skipped: 0 };
    return this.db.mutateAsTenant({ tenantId: input.tenantId, actorLabel: ACTOR }, (client, audit) =>
      this.enqueueWithin(client, audit, input),
    );
  }

  /**
   * `enqueue`, inside a transaction somebody else holds: a person's decision
   * that a message should go - a confirmed fee nudge (S4-AI-06) - and the
   * outbox rows it writes commit or roll back together, with that person's
   * audit trail. The same rules: the recipient's choices, quiet hours, skipped
   * rows with a reason. Idempotent on `dedupe`.
   */
  async enqueueWithin(client: PoolClient, audit: AuditRecorder, input: EnqueueInput): Promise<EnqueueResult> {
    const userIds = [...new Set(input.recipients.map((r) => r.userId))];
    if (!userIds.length) return { queued: 0, skipped: 0 };
    const [users, prefs, settings, devices] = await Promise.all([
      client.query<{ id: string; phone: string | null }>(
        "SELECT id, phone FROM app_user WHERE id = ANY($1::uuid[]) AND status <> 'disabled'",
        [userIds],
      ),
      client.query<{ user_id: string; push: boolean; whatsapp: boolean; sms: boolean }>(
        `SELECT user_id, push, whatsapp, sms FROM notification_preference
          WHERE event_kind = $1 AND user_id = ANY($2::uuid[])`,
        [input.kind, userIds],
      ),
      client.query<{ user_id: string; quiet_hours: boolean }>(
        'SELECT user_id, quiet_hours FROM notification_setting WHERE user_id = ANY($1::uuid[])',
        [userIds],
      ),
      client.query<{ id: string; user_id: string; locale: string | null }>(
        `SELECT id, user_id, locale FROM device_token
          WHERE user_id = ANY($1::uuid[]) ORDER BY last_seen_at DESC, id`,
        [userIds],
      ),
    ]);
    const hold = EVENTS[input.kind].quiet ? await this.quietHold(client) : null;

    const phones = new Map(users.rows.map((u) => [u.id, u.phone]));
    const chosen = new Map(prefs.rows.map((p) => [p.user_id, p]));
    const quiet = new Map(settings.rows.map((s) => [s.user_id, s.quiet_hours]));
    const byUser = new Map<string, typeof devices.rows>();
    for (const device of devices.rows) {
      byUser.set(device.user_id, [...(byUser.get(device.user_id) ?? []), device]);
    }

    let queued = 0;
    let skipped = 0;
    const reasons: Record<string, number> = {};
    // Per user: how many rows of this event are actually going out.
    const going = new Map<string, number>();
    const fresh = new Set<string>(); // rows written now, not a replay
    // A safety notice that no phone will carry: the in-app notice is all the
    // guardian gets, so the school is told (S3-API-55).
    const unreachable: string[] = [];

    const insert = async (
      userId: string,
      channel: Channel,
      deviceId: string | null,
      suffix: string,
      lang: NotifyLanguage,
      after: Date | null,
      skip?: string,
    ) => {
      const { rowCount } = await client.query(
        `INSERT INTO notification
           (tenant_id, branch_id, user_id, event_kind, channel, device_token_id,
            idempotency_key, payload, status, skip_reason, deliver_after, next_attempt_at)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz,
                 COALESCE($10::timestamptz, now()))
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
        [
          input.branchId ?? null,
          userId,
          input.kind,
          channel,
          deviceId,
          `${input.dedupe}:${userId}:${suffix}`,
          JSON.stringify({ ref: input.ref, lang }),
          skip ? 'skipped' : 'queued',
          skip ?? null,
          skip ? null : after,
        ],
      );
      if (!rowCount) return;
      fresh.add(userId);
      if (skip) {
        skipped += 1;
        reasons[skip] = (reasons[skip] ?? 0) + 1;
      } else {
        queued += 1;
        going.set(userId, (going.get(userId) ?? 0) + 1);
      }
    };

    for (const { userId, skip, only } of input.recipients) {
      if (!phones.has(userId)) continue; // gone or disabled
      const mine = byUser.get(userId) ?? [];
      const lang = notifyLanguage(mine[0]?.locale);
      if (skip) {
        await insert(userId, 'push', null, 'skipped', lang, null, skip);
        continue;
      }
      const row = chosen.get(userId);
      const safety = EVENTS[input.kind].safety === true;
      // A guardian who never chose, with no app on any phone, would get only the
      // in-app notice nobody sees: a safety notice goes to their phone by SMS
      // instead. An explicit choice is always respected (S3-API-55).
      const chosenChannels =
        row ?? (safety && !mine.length ? { push: false, whatsapp: false, sms: true } : DEFAULT_CHANNELS);
      // A message meant for one channel goes on that one only, and only if
      // the person still allows it there (a confirmed fee nudge, S4-AI-06).
      const choice = only
        ? {
            push: only === 'push' && chosenChannels.push,
            whatsapp: only === 'whatsapp' && chosenChannels.whatsapp,
            sms: only === 'sms' && chosenChannels.sms,
          }
        : chosenChannels;
      if (only && !choice[only] && (chosenChannels.push || chosenChannels.whatsapp || chosenChannels.sms)) {
        await insert(userId, only, null, `${only}:off`, lang, null, 'channel_turned_off');
        continue;
      }
      if (!choice.push && !choice.whatsapp && !choice.sms) {
        // A safety notice is never dropped: the in-app notice written with the
        // event is the delivery, and the row says so (S3-API-54).
        const reason = EVENTS[input.kind].safety ? 'in_app_only' : 'opted_out';
        await insert(userId, 'push', null, 'skipped', lang, null, reason);
        if (safety && fresh.has(userId)) unreachable.push(userId);
        continue;
      }
      // The later of "the message is still held" and "it is the small hours".
      const heldByQuiet = (quiet.get(userId) ?? true) ? hold : null;
      const after =
        [input.deliverAfter ?? null, heldByQuiet].filter((d): d is Date => d !== null)
          .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

      if (choice.push) {
        if (!mine.length) await insert(userId, 'push', null, 'push:none', lang, null, 'no_device');
        for (const device of mine) {
          await insert(userId, 'push', device.id, `push:${device.id}`, lang, after);
        }
      }
      for (const channel of ['whatsapp', 'sms'] as const) {
        if (!choice[channel]) continue;
        if (!phones.get(userId)) {
          await insert(userId, channel, null, `${channel}:none`, lang, null, 'no_phone');
        } else await insert(userId, channel, null, channel, lang, after);
      }
      if (safety && fresh.has(userId) && !going.get(userId)) unreachable.push(userId);
    }

    if (unreachable.length) {
      audit({
        action: 'notification.guardian_unreachable',
        entityType: 'notification',
        ...(input.branchId ? { branchId: input.branchId } : {}),
        summary: `${input.kind}: ${unreachable.length} recipient(s) can only see the in-app notice`,
        after: { kind: input.kind, dedupe: input.dedupe, userIds: unreachable },
      });
    }

    audit({
      action: 'notification.queued',
      entityType: 'notification',
      ...(input.branchId ? { branchId: input.branchId } : {}),
      summary: `${input.kind}: ${queued} queued, ${skipped} skipped`,
      after: { kind: input.kind, dedupe: input.dedupe, queued, skipped, reasons },
    });
    return { queued, skipped };
  }

  /**
   * Not before when? Null inside the school day; otherwise the next opening
   * hour. Computed by the database, for the reason quiet-hours.ts gives for chat.
   */
  private async quietHold(client: PoolClient): Promise<Date | null> {
    const window = quietHours();
    const { rows } = await client.query<{ hold: Date | null }>(
      `SELECT CASE
                WHEN h >= $2::int AND h < $3::int THEN NULL
                ELSE (date_trunc('day', now() AT TIME ZONE $1)
                      + make_interval(hours => $2::int)
                      + CASE WHEN h < $2::int THEN interval '0' ELSE interval '1 day' END
                     ) AT TIME ZONE $1
              END AS hold
         FROM (SELECT extract(hour FROM now() AT TIME ZONE $1) AS h) x`,
      [window.timezone, window.startHour, window.endHour],
    );
    return rows[0]?.hold ?? null;
  }

  // -------------------------------------------------------------- sending

  /** Sends whatever is due for one school. Safe to run from several tasks. */
  async dispatchDue(tenantId: string, limit = 100): Promise<DispatchResult> {
    const claimed = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Claimed>(
        `UPDATE notification n
            SET next_attempt_at = now() + ${LEASE}
          WHERE n.id IN (SELECT id FROM notification
                          WHERE status = 'queued' AND next_attempt_at <= now()
                          ORDER BY next_attempt_at, id
                          LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING n.id, n.user_id, n.event_kind, n.channel, n.device_token_id,
                n.idempotency_key, n.payload, n.attempts`,
        [limit],
      );
      return rows;
    });
    const none: DispatchResult = { sent: 0, failed: 0, skipped: 0, retrying: 0, pruned: 0 };
    if (!claimed.length) return none;

    const world = await this.db.withTenant(tenantId, async (client) => {
      const [people, devices, school, templates] = await Promise.all([
        client.query<{ id: string; full_name: string; phone: string | null }>(
          'SELECT id, full_name, phone FROM app_user WHERE id = ANY($1::uuid[])',
          [claimed.map((c) => c.user_id)],
        ),
        client.query<{ id: string; token: string }>(
          'SELECT id, token FROM device_token WHERE id = ANY($1::uuid[])',
          [claimed.map((c) => c.device_token_id).filter((id): id is string => id !== null)],
        ),
        client.query<{ name: string }>('SELECT name FROM tenant'),
        client.query<{
          key: string;
          language: string;
          bsp_template_name: string | null;
          dlt_template_id: string | null;
        }>(
          `SELECT key, language, bsp_template_name, dlt_template_id
             FROM whatsapp_template WHERE status = 'approved' AND bsp_template_name IS NOT NULL`,
        ),
      ]);
      return {
        people: new Map(people.rows.map((p) => [p.id, p])),
        tokens: new Map(devices.rows.map((d) => [d.id, d.token])),
        school: school.rows[0]?.name ?? 'your school',
        templates: new Map(templates.rows.map((t) => [`${t.key}/${t.language}`, t])),
      };
    });

    const outcomes: Outcome[] = [];
    for (const row of claimed) {
      outcomes.push(await this.deliver(tenantId, row, world));
    }

    return this.db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, async (client, audit) => {
      const result = { sent: 0, failed: 0, skipped: 0, retrying: 0, pruned: 0 };
      for (const o of outcomes) {
        if (o.status === 'sent') {
          result.sent += 1;
          await client.query(
            `UPDATE notification
                SET status = 'sent', sent_at = now(), attempts = attempts + 1,
                    provider = $2, provider_ref = $3, failure = NULL
              WHERE id = $1`,
            [o.id, o.provider, o.ref],
          );
        } else if (o.status === 'failed') {
          result.failed += 1;
          await client.query(
            `UPDATE notification
                SET status = 'failed', attempts = attempts + 1, provider = $2, failure = $3
              WHERE id = $1`,
            [o.id, o.provider, o.why.slice(0, 500) || 'The provider gave no reason.'],
          );
          if (o.prune) {
            await client.query('DELETE FROM device_token WHERE id = $1', [o.prune]);
            result.pruned += 1;
          }
        } else if (o.status === 'skipped') {
          result.skipped += 1;
          await client.query(
            "UPDATE notification SET status = 'skipped', skip_reason = $2 WHERE id = $1",
            [o.id, o.reason],
          );
        } else {
          result.retrying += 1;
          // 30s, 1m, 2m, 4m ... never more than an hour.
          const seconds = Math.min(3600, 30 * 2 ** (o.attempts - 1));
          await client.query(
            `UPDATE notification
                SET attempts = attempts + 1, failure = $2,
                    next_attempt_at = now() + make_interval(secs => $3::int)
              WHERE id = $1`,
            [o.id, o.why.slice(0, 500), seconds],
          );
        }
      }
      audit({
        action: 'notification.dispatched',
        entityType: 'notification',
        summary:
          `${result.sent} sent, ${result.failed} failed, ${result.skipped} skipped, ` +
          `${result.retrying} to retry, ${result.pruned} dead tokens removed`,
        after: result,
      });
      return result;
    });
  }

  private async deliver(
    tenantId: string,
    row: Claimed,
    world: {
      people: Map<string, { id: string; full_name: string; phone: string | null }>;
      tokens: Map<string, string>;
      school: string;
      templates: Map<
        string,
        { key: string; language: string; bsp_template_name: string | null; dlt_template_id: string | null }
      >;
    },
  ): Promise<Outcome> {
    const failure = (error: unknown, provider: string): Outcome => {
      const why = (error as Error).message || 'The provider gave no reason.';
      if (error instanceof TransientProviderError) {
        // The attempt that just failed is attempt row.attempts + 1.
        return row.attempts + 1 >= MAX_ATTEMPTS
          ? { id: row.id, status: 'failed', provider, why: `Gave up after ${MAX_ATTEMPTS} tries: ${why}` }
          : { id: row.id, status: 'retry', why, attempts: row.attempts + 1 };
      }
      return { id: row.id, status: 'failed', provider, why };
    };

    try {
      const person = world.people.get(row.user_id);
      if (!person) return { id: row.id, status: 'skipped', reason: 'user_gone' };
      const ref = row.payload.ref ?? {};

      if (row.channel === 'push') {
        const token = row.device_token_id ? world.tokens.get(row.device_token_id) : undefined;
        if (!token) return { id: row.id, status: 'skipped', reason: 'token_removed' };
        const content = pushContent(row.event_kind, ref);
        try {
          const sent = await this.fcm.send({
            token,
            titleLocKey: content.titleLocKey,
            bodyLocKey: content.bodyLocKey,
            data: content.data,
            tag: createHash('sha256').update(row.idempotency_key).digest('hex').slice(0, 16),
          });
          return { id: row.id, status: 'sent', provider: this.fcm.provider, ref: sent.ref };
        } catch (error) {
          if (error instanceof InvalidTokenError) {
            // Dead for good: prune it, so the next event does not try it.
            return {
              id: row.id,
              status: 'failed',
              provider: this.fcm.provider,
              why: `token_invalid: ${error.message}`,
              ...(row.device_token_id ? { prune: row.device_token_id } : {}),
            };
          }
          return failure(error, this.fcm.provider);
        }
      }

      if (!person.phone) return { id: row.id, status: 'skipped', reason: 'no_phone' };
      const template = NOTIFY_TEMPLATES[row.event_kind];
      const lang = notifyLanguage(row.payload.lang);

      if (row.channel === 'whatsapp') {
        // The person's language if that wording is approved, else English, else nothing:
        // a template the provider has not approved is never attempted.
        const approved =
          world.templates.get(`${template.key}/${lang}`) ?? world.templates.get(`${template.key}/en`);
        if (!approved?.bsp_template_name) {
          return { id: row.id, status: 'skipped', reason: 'template_not_approved' };
        }
        try {
          const sent = await this.whatsapp.send({
            to: person.phone,
            templateName: approved.bsp_template_name,
            language: notifyLanguage(approved.language),
            variables: [person.full_name, world.school],
            dltTemplateId: approved.dlt_template_id,
            idempotencyKey: row.idempotency_key,
          });
          return { id: row.id, status: 'sent', provider: this.whatsapp.provider, ref: sent.ref };
        } catch (error) {
          return failure(error, this.whatsapp.provider);
        }
      }

      return await this.deliverSms(tenantId, row, person, world.school, template);
    } catch (error) {
      this.logger.warn(`Notification ${row.id} could not be delivered: ${(error as Error).message}`);
      return failure(error, row.channel);
    }
  }

  /**
   * SMS goes through the school's own registered sender and DLT template
   * (S2-OPS-03). A school that has not registered one is not an error: the row
   * is skipped, saying so.
   */
  private async deliverSms(
    tenantId: string,
    row: Claimed,
    person: { full_name: string; phone: string | null },
    school: string,
    template: (typeof NOTIFY_TEMPLATES)[EventKind],
  ): Promise<Outcome> {
    const to = person.phone as string;
    return runInTenantContext({ tenantId, actorLabel: ACTOR }, async () => {
      try {
        const offered = await this.db.withCurrentTenant(async (client) => {
          const { rowCount } = await client.query('SELECT 1 FROM sms_template WHERE key = $1', [
            template.key,
          ]);
          return (rowCount ?? 0) > 0;
        });
        if (!offered) {
          await this.db.mutate(async (client, audit) => {
            await client.query(
              `INSERT INTO sms_template (tenant_id, key, name, body, variables, category)
               VALUES (app_current_tenant_id(), $1, $2, $3, $4, 'service_implicit')
               ON CONFLICT (tenant_id, key) DO NOTHING`,
              [template.key, template.name, template.en, [...template.variables]],
            );
            audit({
              action: 'sms.template_offered',
              entityType: 'sms_template',
              summary: `Template ${template.key} offered for registration`,
            });
          });
        }
        const sent = await this.sms.send({
          to,
          template: template.key,
          values: { name: person.full_name, school },
          // A fresh key per try: the SMS service answers a repeated key with the
          // message it already holds, failed or not.
          idempotencyKey: `${row.idempotency_key}:${row.attempts}`,
          aboutType: 'notification',
          aboutId: row.id,
        });
        if (sent.status === 'failed') {
          return row.attempts + 1 >= MAX_ATTEMPTS
            ? ({ id: row.id, status: 'failed', provider: sent.provider, why: sent.failure ?? 'SMS failed' } as const)
            : ({ id: row.id, status: 'retry', why: sent.failure ?? 'SMS failed', attempts: row.attempts + 1 } as const);
        }
        return { id: row.id, status: 'sent', provider: sent.provider ?? 'sms', ref: sent.providerRef } as const;
      } catch (error) {
        if (error instanceof UnprocessableEntityException || error instanceof NotFoundException) {
          return { id: row.id, status: 'skipped', reason: 'sms_not_registered' } as const;
        }
        return { id: row.id, status: 'retry', why: (error as Error).message, attempts: row.attempts + 1 } as const;
      }
    });
  }

  /** One pass over every school: send what is due, and raise fee reminders. */
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const dueForFees = Date.now() - this.lastFeeSweep > 60 * 60_000;
      for (const school of await this.db.listSchools()) {
        try {
          // Only the modules it holds (ADR-0029). What is already queued is sent either way.
          if (dueForFees) {
            const held = await heldModulesForJob(this.db, school.id, this.logger);
            if (held.holds('invoicing_payments')) await this.feeDue(school.id);
            if (held.holds('transport')) await this.transportPapersDue(school.id);
            if (held.holds('library')) await this.libraryDue(school.id);
          }
          await this.dispatchDue(school.id);
        } catch (error) {
          this.logger.warn(`Notification sweep failed for one school: ${(error as Error).message}`);
        }
      }
      if (dueForFees) this.lastFeeSweep = Date.now();
    } finally {
      this.sweeping = false;
    }
  }

  // ---------------------------------------------------------------- hooks
  //
  // What other services call, after they have committed. None throws and none
  // is awaited by a request; each ends by sending what it queued.

  private async fire(tenantId: string, what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      await this.dispatchDue(tenantId);
    } catch (error) {
      this.logger.warn(`Could not notify about ${what}: ${(error as Error).message}`);
    }
  }

  /**
   * A chat message landed: everyone seated who reads it now - a parent observing
   * a child's group included - except its author, and except a seat that has muted the conversation (recorded, as skipped).
   * An announcement channel's post is a notice.
   */
  chatMessageSent(tenantId: string, messageId: string): Promise<void> {
    return this.fire(tenantId, 'a message', async () => {
      const found = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{
          channel_id: string;
          kind: string;
          branch_id: string;
          deliver_after: Date | null;
          user_id: string;
          muted: boolean;
        }>(
          `SELECT m.channel_id, c.kind, c.branch_id, m.deliver_after, s.user_id,
                  (s.muted_until IS NOT NULL AND s.muted_until > now()) AS muted
             FROM chat_message m
             JOIN chat_channel c ON c.tenant_id = m.tenant_id AND c.id = m.channel_id
             JOIN chat_channel_member s ON s.tenant_id = m.tenant_id AND s.channel_id = m.channel_id
            WHERE m.id = $1
              AND s.left_at IS NULL
              AND s.user_id <> m.author_user_id
              AND chat_seat_reads(m.tenant_id, m.channel_id, s.user_id,
                                  m.author_user_id, m.received_at, m.deliver_after)`,
          [messageId],
        );
        return rows;
      });
      const first = found[0];
      if (!first) return;
      await this.enqueue({
        tenantId,
        kind: first.kind === 'announcement' ? 'notice' : 'chat_message',
        branchId: first.branch_id,
        ref: { channelId: first.channel_id, messageId },
        dedupe: `msg:${messageId}`,
        deliverAfter: first.deliver_after && first.deliver_after > new Date() ? first.deliver_after : null,
        recipients: found.map((r) => (r.muted ? { userId: r.user_id, skip: 'muted' } : { userId: r.user_id })),
      });
    });
  }

  /** Homework was set: the section's pupils and their guardians. */
  homeworkSet(tenantId: string, homeworkIds: readonly string[]): Promise<void> {
    return this.fire(tenantId, 'homework', async () => {
      const rows = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<{
          id: string;
          branch_id: string;
          user_id: string;
        }>(
          `SELECT h.id, h.branch_id, u.user_id
             FROM homework h
             JOIN student st ON st.tenant_id = h.tenant_id AND st.section_id = h.section_id
                            AND st.status = 'enrolled'
             CROSS JOIN LATERAL (
               SELECT st.user_id WHERE st.user_id IS NOT NULL
               UNION
               SELECT g.user_id FROM student_guardian g
                WHERE g.tenant_id = st.tenant_id AND g.student_id = st.id
             ) u
            WHERE h.id = ANY($1::uuid[])`,
          [homeworkIds],
        );
        return found;
      });
      for (const id of new Set(rows.map((r) => r.id))) {
        const mine = rows.filter((r) => r.id === id);
        await this.enqueue({
          tenantId,
          kind: 'homework',
          branchId: mine[0]?.branch_id ?? null,
          ref: { homeworkId: id },
          dedupe: `homework:${id}`,
          recipients: mine.map((r) => ({ userId: r.user_id })),
        });
      }
    });
  }

  /**
   * A school event was published (S4-API-04): the guardians and the pupils of
   * its audience, as a `notice` - so each person's choices about notices (push,
   * WhatsApp, SMS, quiet hours) decide how they hear. Once per event however
   * often it is called.
   */
  eventPublished(tenantId: string, eventId: string): Promise<void> {
    return this.fire(tenantId, 'an event', () => this.eventAudience(tenantId, eventId, 'published'));
  }

  /** A published school event was called off: the same people, once. */
  eventCancelled(tenantId: string, eventId: string): Promise<void> {
    return this.fire(tenantId, 'a cancelled event', () => this.eventAudience(tenantId, eventId, 'cancelled'));
  }

  private async eventAudience(tenantId: string, eventId: string, what: 'published' | 'cancelled'): Promise<void> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; user_id: string }>(
        `SELECT e.branch_id, u.user_id
           FROM school_event e
           JOIN student st ON st.tenant_id = e.tenant_id AND st.branch_id = e.branch_id
                          AND st.status = 'enrolled'
           LEFT JOIN section sec ON sec.id = st.section_id
           CROSS JOIN LATERAL (
             SELECT st.user_id WHERE st.user_id IS NOT NULL
             UNION
             SELECT g.user_id FROM student_guardian g
              WHERE g.tenant_id = st.tenant_id AND g.student_id = st.id
           ) u
          WHERE e.id = $1
            AND (e.section_id IS NULL AND e.class_id IS NULL
                 OR e.section_id = st.section_id
                 OR (e.section_id IS NULL AND e.class_id = sec.class_id))`,
        [eventId],
      );
      return rows;
    });
    const first = found[0];
    if (!first) return;
    await this.enqueue({
      tenantId,
      kind: 'notice',
      branchId: first.branch_id,
      ref: { eventId },
      dedupe: `event:${eventId}:${what}`,
      recipients: [...new Set(found.map((r) => r.user_id))].map((userId) => ({ userId })),
    });
  }

  /**
   * A bus failed its pre-trip check (S4-TRA-09): the desk at that bus's campus and
   * the school-wide desk, but not whoever recorded it. Once per check.
   */
  preTripFailed(tenantId: string, check: { id: string; routeId: string; branchId: string; recordedBy: string }): Promise<void> {
    return this.fire(tenantId, 'a failed pre-trip check', async () => {
      const desk = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ user_id: string }>(
          `SELECT DISTINCT g.user_id FROM ${TRANSPORT_DESK_GRANTS}
              AND (g.branch_id IS NULL OR g.branch_id = $1) AND g.user_id <> $2`,
          [check.branchId, check.recordedBy],
        );
        return rows;
      });
      await this.enqueue({
        tenantId,
        kind: 'pre_trip_failed',
        branchId: check.branchId,
        ref: { checkId: check.id, routeId: check.routeId },
        dedupe: `pre_trip:${check.id}`,
        recipients: desk.map((r) => ({ userId: r.user_id })),
      });
    });
  }

  /** The transport desk decided a stop change (S4-TRA-07): the child's guardians, once per decision. */
  stopChangeDecided(tenantId: string, change: { id: string; studentId: string; status: 'approved' | 'rejected' }): Promise<void> {
    return this.fire(tenantId, 'a stop change', () =>
      this.guardiansOf(tenantId, change.studentId, {
        kind: 'stop_change_decided',
        ref: { stopChangeId: change.id, studentId: change.studentId },
        dedupe: `stop_change:${change.id}:${change.status}`,
      }),
    );
  }

  /** Children marked absent on a date: their guardians, once per child per day. */
  absences(tenantId: string, studentIds: readonly string[], date: string): Promise<void> {
    return this.fire(tenantId, 'an absence', async () => {
      for (const studentId of new Set(studentIds)) {
        await this.guardiansOf(tenantId, studentId, {
          kind: 'absence_alert',
          ref: { studentId },
          dedupe: `absence:${studentId}:${date}`,
        });
      }
    });
  }

  /** A payment on a bill went through: the child's guardians get the receipt note. */
  paymentCaptured(tenantId: string, paymentId: string): Promise<void> {
    return this.fire(tenantId, 'a payment', async () => {
      const bill = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ invoice_id: string; student_id: string }>(
          `SELECT i.id AS invoice_id, i.student_id
             FROM payment p JOIN invoice i ON i.tenant_id = p.tenant_id AND i.id = p.invoice_id
            WHERE p.id = $1`,
          [paymentId],
        );
        return rows[0];
      });
      if (!bill) return;
      await this.guardiansOf(tenantId, bill.student_id, {
        kind: 'payment_receipt',
        ref: { invoiceId: bill.invoice_id, studentId: bill.student_id },
        dedupe: `payment:${paymentId}`,
      });
    });
  }

  /**
   * A pupil signed in: their guardians. The caller names the login, so the same
   * login is told once (S3-API-48 calls this from the pupil sign-in path).
   */
  pupilLogin(tenantId: string, studentId: string, loginId: string): Promise<void> {
    return this.fire(tenantId, 'a pupil login', () =>
      this.guardiansOf(tenantId, studentId, {
        kind: 'pupil_login',
        ref: { studentId },
        dedupe: `login:${loginId}`,
      }),
    );
  }

  /**
   * Bills falling due within `NOTIFY_FEE_DUE_DAYS` (3) that still have a
   * balance: their guardians, once per bill per due date however often this runs.
   */
  async feeDue(tenantId: string): Promise<void> {
    const days = Number(process.env['NOTIFY_FEE_DUE_DAYS'] ?? 3);
    const bills = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        student_id: string;
        due_on: string;
      }>(
        `SELECT id, student_id, due_on::text AS due_on FROM invoice
          WHERE status IN ('issued', 'part_paid')
            AND net_paise > paid_paise
            AND due_on BETWEEN current_date AND current_date + $1::int`,
        [days],
      );
      return rows;
    });
    for (const bill of bills) {
      await this.guardiansOf(tenantId, bill.student_id, {
        kind: 'fee_due',
        ref: { invoiceId: bill.id, studentId: bill.student_id },
        dedupe: `fee_due:${bill.id}:${bill.due_on}`,
      });
    }
  }

  /**
   * Bus and crew papers running out (S4-TRA-08): the desk at their campus, at 30, 15
   * and 7 days and on the day. A paper first seen with 3 days left is told once, for
   * 7. Renewing changes the date, so the next round starts over.
   */
  async transportPapersDue(tenantId: string): Promise<void> {
    const papers = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; branch_id: string; dedupe: string; user_id: string }>(
        `WITH due AS (
           SELECT p.id, p.branch_id, to_char(p.expires_on, 'YYYY-MM-DD') AS expires_on,
                  CASE WHEN left_days <= 0 THEN 0 WHEN left_days <= 7 THEN 7 WHEN left_days <= 15 THEN 15 ELSE 30 END AS mark
             FROM transport_paper p
             LEFT JOIN transport_vehicle v ON v.tenant_id = p.tenant_id AND v.id = p.vehicle_id
             LEFT JOIN transport_crew c ON c.tenant_id = p.tenant_id AND c.id = p.crew_id
            CROSS JOIN LATERAL (SELECT p.expires_on - (now() AT TIME ZONE 'Asia/Kolkata')::date AS left_days) d
            WHERE d.left_days <= 30 AND coalesce(v.status, c.status) = 'active'
         )
         SELECT d.id, d.branch_id, 'paper:' || d.id || ':' || d.expires_on || ':' || d.mark AS dedupe, g.user_id
           FROM due d
           JOIN LATERAL (SELECT DISTINCT g.user_id FROM ${TRANSPORT_DESK_GRANTS}
                          AND (g.branch_id IS NULL OR g.branch_id = d.branch_id)) g ON true
          WHERE NOT EXISTS (SELECT 1 FROM notification n
                             WHERE n.event_kind = 'paper_due'
                               AND n.idempotency_key LIKE 'paper:' || d.id || ':' || d.expires_on || ':' || d.mark || ':%')`,
      );
      return rows;
    });
    for (const dedupe of new Set(papers.map((p) => p.dedupe))) {
      const mine = papers.filter((p) => p.dedupe === dedupe);
      await this.enqueue({
        tenantId,
        kind: 'paper_due',
        branchId: mine[0]?.branch_id ?? null,
        ref: { paperId: mine[0]?.id as string },
        dedupe,
        recipients: mine.map((p) => ({ userId: p.user_id })),
      });
    }
  }

  /**
   * The library's reminders (S4-API-129): the day before a book is due, the first
   * sweep after it goes overdue, and when a copy is set aside for a hold that is
   * still being kept. Once each - a renewal moves the due day, so the next round
   * starts over - and only about books still out and holds still ready.
   *
   * Who hears is the borrower: a member of staff by their own login, a pupil by
   * theirs if they have one and by every guardian on their record. The push says
   * which loan or hold and nothing else: no title, no fine (the content rule).
   */
  async libraryDue(tenantId: string): Promise<void> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<LibraryNotice>(
        `WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d),
              due AS (
           SELECT l.id AS loan_id, NULL::uuid AS hold_id, l.branch_id, l.student_id, l.staff_id,
                  CASE WHEN l.due_on > t.d THEN 'due' ELSE 'overdue' END || ':' || l.id || ':' || l.due_on AS what
             FROM library_loan l CROSS JOIN today t
            WHERE l.returned_on IS NULL
              AND (l.due_on = t.d + 1 OR l.due_on BETWEEN t.d - 7 AND t.d - 1)
           UNION ALL
           SELECT NULL, h.id, h.branch_id, h.student_id, h.staff_id, 'ready:' || h.id
             FROM library_hold h CROSS JOIN today t
            WHERE h.state = 'ready' AND h.ready_until >= t.d
         )
         ${LIBRARY_RECIPIENTS}`,
      );
      return rows;
    });
    await this.sendLibrary(tenantId, found);
  }

  /** A copy was set aside for a hold: tell its borrower now rather than at the next sweep. */
  libraryHoldsReady(tenantId: string): Promise<void> {
    return this.fire(tenantId, 'a library hold', async () => {
      const found = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<LibraryNotice>(
          `WITH due AS (
             SELECT NULL::uuid AS loan_id, h.id AS hold_id, h.branch_id, h.student_id, h.staff_id,
                    'ready:' || h.id AS what
               FROM library_hold h
              WHERE h.state = 'ready' AND h.ready_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date
           )
           ${LIBRARY_RECIPIENTS}`,
        );
        return rows;
      });
      await this.sendLibrary(tenantId, found);
    });
  }

  private async sendLibrary(tenantId: string, found: readonly LibraryNotice[]): Promise<void> {
    for (const what of new Set(found.map((r) => r.what))) {
      const mine = found.filter((r) => r.what === what);
      const first = mine[0] as LibraryNotice;
      const ref: Record<string, string> = {};
      if (first.loan_id) ref['loanId'] = first.loan_id;
      if (first.hold_id) ref['holdId'] = first.hold_id;
      if (first.student_id) ref['studentId'] = first.student_id;
      await this.enqueue({
        tenantId,
        kind: 'library',
        branchId: first.branch_id,
        ref,
        dedupe: `library:${what}`,
        recipients: mine.map((r) => ({ userId: r.user_id })),
      });
    }
  }

  private async guardiansOf(
    tenantId: string,
    studentId: string,
    event: Pick<EnqueueInput, 'kind' | 'ref' | 'dedupe'>,
  ): Promise<void> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; user_id: string }>(
        `SELECT s.branch_id, g.user_id
           FROM student s
           JOIN student_guardian g ON g.tenant_id = s.tenant_id AND g.student_id = s.id
          WHERE s.id = $1`,
        [studentId],
      );
      return rows;
    });
    if (!found.length) return;
    await this.enqueue({
      tenantId,
      ...event,
      branchId: found[0]?.branch_id ?? null,
      recipients: found.map((r) => ({ userId: r.user_id })),
    });
  }
}

/** One person to tell about one library loan or hold. */
interface LibraryNotice {
  loan_id: string | null;
  hold_id: string | null;
  branch_id: string;
  student_id: string | null;
  what: string;
  user_id: string;
}

/**
 * From a CTE `due` of loans and holds, everyone to tell: the member of staff who
 * borrowed, the pupil by their own login, and the pupil's guardians. A notice
 * already queued for the same thing is left alone, so a second sweep sends nothing.
 */
const LIBRARY_RECIPIENTS = `
  SELECT DISTINCT d.loan_id, d.hold_id, d.branch_id, d.student_id, d.what, who.user_id
    FROM due d
    JOIN LATERAL (
          SELECT sf.user_id FROM staff sf WHERE sf.id = d.staff_id AND sf.user_id IS NOT NULL
          UNION SELECT st.user_id FROM student st WHERE st.id = d.student_id AND st.user_id IS NOT NULL
          UNION SELECT g.user_id FROM student_guardian g WHERE g.student_id = d.student_id
         ) who ON true
   WHERE NOT EXISTS (SELECT 1 FROM notification n
                      WHERE n.event_kind = 'library'
                        AND n.idempotency_key LIKE 'library:' || d.what || ':%')`;
