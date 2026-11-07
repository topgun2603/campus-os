import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { PermissionService } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { ChatPush } from './chat-push';
import { CONVENIENCE_COLUMNS, SHOWN_JOIN } from './chat-conveniences';
import { messageRecord } from './chat.records';
import type { MessageRow } from './chat.records';
import { ChatService } from './chat.service';
import { holdExpression, quietHours } from './quiet-hours';
import { registerJob, runJob } from '../common/job-runs';

/** Where the socket listens. Versioned beside the REST routes it complements. */
export const CHAT_SOCKET_PATH = '/v1/chat/socket';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Who is on the other end of a connection, from the token they connected with. */
interface Caller {
  readonly tenantId: string;
  readonly userId: string;
  readonly label: string;
  readonly roles: readonly string[];
  readonly exp: number;
  readonly ip: string | undefined;
  readonly impersonatedBy?: { readonly userId: string; readonly label: string } | undefined;
}

type Ack = (answer: Record<string, unknown>) => void;

/** At most one "typing" relayed per person per conversation in this long. */
const TYPING_INTERVAL_MS = 2_000;

/**
 * Chat in real time, over Socket.IO. S3-API-25.
 *
 * ## What the socket is for, and what it is not
 *
 * It tells a handset that something happened, the moment it happens: a
 * message, a withdrawal, a reaction, an edit or a pin (S3-API-27), somebody
 * typing, the ticks on the handset's own
 * messages moving, its own seat beginning or ending. It carries two
 * acknowledgements back - delivered and read - because those are what a
 * handset does as messages land.
 *
 * It does not carry sends. A message is sent over REST (`POST
 * /v1/chat/channels/:id/messages`), which is idempotent on the key the handset
 * minted, audited, held for quiet hours and refused by the database where the
 * room is not safe. A second write path would be a second place for each of
 * those to have been forgotten; one path, pushed from after it commits, is the
 * same rules by construction.
 *
 * ## Who is let in
 *
 * The access token, the same one as REST, in the handshake's `auth.token` (or
 * an `Authorization: Bearer` header). Verified as the REST middleware
 * verifies it; a support session's grant re-read; and the caller must hold
 * smart_lms at all, as every chat route requires. The connection is closed
 * when the token expires - fifteen minutes - and the handset reconnects with a
 * fresh one, so a revoked session cannot go on listening on an old token.
 *
 * ## Who hears what
 *
 * Every connection joins one room: its own person, in its own school. Every
 * event is addressed when it happens, from the roster as it stands then -
 * see chat-push.ts for why there are no per-conversation rooms. A seat that
 * has ended hears nothing more, whichever code path ended it.
 *
 * ## Across API tasks
 *
 * With REDIS_URL set, the Redis adapter carries each event to every task, and
 * each delivers to the connections it holds. Without it, an event reaches
 * only connections on the task that sent it - said at startup, so nobody
 * discovers it from a parent's complaint. Two things are deliberately not
 * broadcast through Redis, because every task already hears them and would
 * otherwise deliver them twice: a seat beginning or ending (Postgres NOTIFY,
 * which every task listens to) and a quiet-hours hold ending (each task sweeps
 * for the schools it has connections from). Both are delivered locally.
 */
@Injectable()
export class ChatGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatGateway.name);
  private io: Server | undefined;
  private redis: ReturnType<typeof createClient>[] = [];
  private listener: { close(): Promise<void> } | undefined;
  private sweeper: NodeJS.Timeout | undefined;
  private sweeping = false;

  /** Schools with a connection on this task, and how many. */
  private readonly tenants = new Map<string, number>();
  /** Per school, the moment up to which held messages have been released here. */
  private readonly releasedUpTo = new Map<string, string>();

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly auth: AuthService,
    private readonly permissions: PermissionService,
    private readonly db: DatabaseService,
    private readonly chat: ChatService,
    private readonly push: ChatPush,
  ) {}

  // ---------------------------------------------------------------- lifecycle

  async onApplicationBootstrap(): Promise<void> {
    const httpServer: unknown = this.adapterHost.httpAdapter?.getHttpServer();
    if (!httpServer) return;

    const io = new Server(httpServer as never, {
      path: CHAT_SOCKET_PATH,
      /*
       * WebSocket only. Long-polling needs every request of a session to reach
       * the same task, which behind the load balancer means sticky sessions -
       * and a fallback that works on one task and fails at random on two is
       * worse than none. Every client this serves speaks WebSocket.
       */
      transports: ['websocket'],
      serveClient: false,
    });
    this.io = io;

    await this.useRedis(io);

    io.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        (error: Error) => next(error),
      );
    });
    io.on('connection', (socket) => this.connected(socket));

    this.push.attach(io);

    if (process.env['DATABASE_URL']) {
      this.listener = this.db.listen('chat_seat', (payload) => this.seatChanged(payload));
    }

    const every = Number(process.env['CHAT_RELEASE_SWEEP_MS'] ?? 30_000);
    registerJob('chat_releases', 'Chat releases', every > 0 ? every : 30_000);
    this.sweeper = setInterval(() => void runJob('chat_releases', () => this.releaseHeld()), every > 0 ? every : 30_000);
    this.sweeper.unref();
  }

  /**
   * Before the HTTP server closes, because it waits for every open connection
   * and a WebSocket is open until somebody closes it.
   */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.sweeper) clearInterval(this.sweeper);
    this.push.attach(null);
    if (this.io) {
      this.io.local.disconnectSockets(true);
      // Not io.close(): that closes the HTTP server too, which is Nest's to close.
      this.io.engine.close();
    }
    await this.listener?.close();
    await Promise.all(this.redis.map((client) => client.quit().catch(() => undefined)));
  }

  private async useRedis(io: Server): Promise<void> {
    const url = process.env['REDIS_URL'];
    if (!url) {
      this.logger.warn(
        'No REDIS_URL: chat events reach only connections on this API task. Fine for one task; ' +
          'with two, half the handsets hear half the conversation until they reconnect.',
      );
      return;
    }

    const pub = createClient({
      url,
      socket: { connectTimeout: 5_000, reconnectStrategy: (tries) => Math.min(tries * 500, 5_000) },
    });
    const sub = pub.duplicate();
    for (const client of [pub, sub]) {
      // An unhandled 'error' from a Redis client takes the process down.
      client.on('error', (error: Error) => this.logger.warn(`Redis: ${error.message}`));
    }

    try {
      await Promise.race([
        Promise.all([pub.connect(), sub.connect()]),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('timed out after 5s')), 5_000).unref(),
        ),
      ]);
    } catch (error) {
      this.logger.error(
        `Could not reach Redis at REDIS_URL (${(error as Error).message}). Chat events reach only ` +
          'this task; REST and catch-up are unaffected.',
      );
      await Promise.all([pub, sub].map((client) => client.disconnect().catch(() => undefined)));
      return;
    }

    this.redis = [pub, sub];
    io.adapter(
      createAdapter(pub, sub, { key: process.env['CHAT_SOCKET_REDIS_KEY'] || 'campus-os:chat' }),
    );
    this.logger.log('Chat events cross API tasks through Redis.');
  }

  // ----------------------------------------------------------------- arrival

  /**
   * The access token, verified as REST verifies it. Refused with a reason a
   * client can act on: `unauthorized` (no token, a bad one, an expired one, a
   * support session that has ended - sign in again) or `forbidden` (signed
   * in, but chat is not theirs - do not retry).
   */
  private async authenticate(socket: Socket): Promise<void> {
    const token = tokenOf(socket);
    if (!token) throw refusal('unauthorized', 'Sign-in required.');

    let claims: AccessTokenClaims;
    try {
      claims = await this.auth.verifyAccessToken(token);
    } catch {
      throw refusal('unauthorized', 'That token is not valid. Sign in again.');
    }

    if (claims.imp) {
      /*
       * Acting as a user (S4-PLT-03) does not reach chat at all: a message
       * is words sent to other people in somebody's name, and the HTTP
       * guard that bounds the session does not stand on this socket.
       */
      if (claims.imp.mode === 'user') {
        throw refusal('forbidden', 'Chat is not available while acting as somebody.');
      }
      const live = await this.db.impersonationIsLive(claims.tid, claims.imp.grant, claims.imp.by);
      if (!live) throw refusal('unauthorized', 'That support session is over.');
    } else {
      const access = await this.permissions.accessTo({
        tenantId: claims.tid,
        userId: claims.sub,
        module: 'smart_lms',
      });
      if (!access) throw refusal('forbidden', 'Chat is not part of this account.');
    }

    const caller: Caller = {
      tenantId: claims.tid,
      userId: claims.sub,
      label: claims.name,
      roles: claims.roles ?? [],
      exp: claims.exp ?? 0,
      ip: socket.handshake.address || undefined,
      impersonatedBy: claims.imp ? { userId: claims.imp.by, label: claims.imp.label } : undefined,
    };
    socket.data = { caller };
  }

  private connected(socket: Socket): void {
    const caller = (socket.data as { caller: Caller }).caller;
    void socket.join(ChatPush.room(caller.tenantId, caller.userId));
    this.track(caller.tenantId, 1);

    // The token's life is the connection's. The handset reconnects with a
    // fresh one; a session revoked meanwhile cannot.
    const expiry = setTimeout(
      () => {
        socket.emit('session.expired', {});
        socket.disconnect(true);
      },
      Math.max(caller.exp * 1000 - Date.now(), 0),
    );
    expiry.unref();

    const typing = new Map<string, { at: number; state: 'start' | 'stop' }>();

    socket.on('typing', (raw: unknown, ack?: Ack) => {
      void this.typing(caller, typing, raw).then((answer) => reply(ack, answer));
    });
    socket.on('delivered', (raw: unknown, ack?: Ack) => {
      void this.acknowledge(socket, caller, raw, 'delivered').then((answer) => reply(ack, answer));
    });
    socket.on('read', (raw: unknown, ack?: Ack) => {
      void this.acknowledge(socket, caller, raw, 'read').then((answer) => reply(ack, answer));
    });
    socket.on('disconnect', () => {
      clearTimeout(expiry);
      this.track(caller.tenantId, -1);
    });

    // Which conversations this connection will hear about, as of now: the
    // live seats. A handset starts its catch-up after this, not before.
    void this.db
      .withTenant(caller.tenantId, async (client) => {
        const { rows } = await client.query<{ channel_id: string }>(
          `SELECT channel_id FROM chat_channel_member
            WHERE tenant_id = $1 AND user_id = $2 AND left_at IS NULL
            ORDER BY channel_id`,
          [caller.tenantId, caller.userId],
        );
        return rows.map((row) => row.channel_id);
      })
      .then(
        (channels) =>
          socket.emit('ready', {
            userId: caller.userId,
            channels,
            expiresAt: new Date(caller.exp * 1000).toISOString(),
          }),
        (error: Error) => {
          this.logger.warn(`Could not greet a chat connection: ${error.message}`);
          socket.disconnect(true);
        },
      );
  }

  private track(tenantId: string, by: 1 | -1): void {
    const now = (this.tenants.get(tenantId) ?? 0) + by;
    if (now > 0) {
      this.tenants.set(tenantId, now);
      /*
       * Released-up-to starts a minute back, on this task's clock. A message
       * whose hold ended in that minute may be pushed to a handset that already
       * caught up on it - which it recognises by id - rather than risk one that
       * ended between the handset's catch-up and the first sweep being pushed
       * to nobody.
       */
      if (!this.releasedUpTo.has(tenantId)) {
        this.releasedUpTo.set(tenantId, new Date(Date.now() - 60_000).toISOString());
      }
    } else {
      this.tenants.delete(tenantId);
      this.releasedUpTo.delete(tenantId);
    }
  }

  // ----------------------------------------------------------------- typing

  /**
   * "Typing", relayed to the others seated in the conversation - when the
   * typist could post there, and when a message posted now would not be held.
   *
   * Could post: a live seat that is not an observer, in an open conversation,
   * whose seat still proves what it says (0044) and, in a course discussion,
   * whose child is still on the course (0052) - the rules a send meets, asked
   * of the same functions. A refusal does not say which: "no such
   * conversation" and "not yours" are one answer, as on REST.
   *
   * Not held: quiet hours exist so that a family's evening is not a teacher's
   * working day. A message at 21:40 is held until morning; a "Ms Rao is
   * typing…" at 21:40 would be the same intrusion without the message. Asked
   * with the same expression the send uses, so the two cannot disagree about
   * when it is night.
   *
   * Not a write, so nothing is recorded. Throttled per conversation, so a
   * handset sending one per keystroke costs one query every two seconds.
   */
  private async typing(
    caller: Caller,
    recent: Map<string, { at: number; state: 'start' | 'stop' }>,
    raw: unknown,
  ): Promise<Record<string, unknown>> {
    const { channelId, state } = (raw ?? {}) as { channelId?: unknown; state?: unknown };
    if (typeof channelId !== 'string' || !UUID.test(channelId)) {
      return { ok: false, status: 400, error: 'channelId must be a UUID.' };
    }
    if (state !== 'start' && state !== 'stop') {
      return { ok: false, status: 400, error: 'state is start or stop.' };
    }

    const last = recent.get(channelId);
    if (state === 'start' && last?.state === 'start' && Date.now() - last.at < TYPING_INTERVAL_MS) {
      return { ok: true, relayed: false, reason: 'throttled' };
    }
    if (state === 'stop' && last?.state !== 'start') {
      return { ok: true, relayed: false, reason: 'not_typing' };
    }

    const window = quietHours();
    const found = await this.db.withTenant(caller.tenantId, async (client) => {
      const { rows } = await client.query<{ awake: boolean; others: string[] }>(
        `SELECT (${holdExpression('$4', '$5::int', '$6::int')}) IS NULL AS awake,
                ARRAY(SELECT o.user_id FROM chat_channel_member o
                       WHERE o.tenant_id = c.tenant_id AND o.channel_id = c.id
                         AND o.left_at IS NULL AND o.user_id <> $3) AS others
           FROM chat_channel c
           JOIN chat_channel_member me
             ON me.tenant_id = c.tenant_id AND me.channel_id = c.id AND me.user_id = $3
          WHERE c.tenant_id = $1 AND c.id = $2
            AND c.status = 'open'
            AND me.left_at IS NULL
            AND me.member_role <> 'observer'
            AND chat_seat_problem(me.tenant_id, me.user_id, me.party_kind,
                                  me.on_behalf_of_student_id) IS NULL
            AND (c.course_id IS NULL OR me.party_kind = 'staff'
                 OR chat_course_learner(c.tenant_id, c.course_id, me.on_behalf_of_student_id))`,
        [caller.tenantId, channelId, caller.userId, window.timezone, window.startHour, window.endHour],
      );
      return rows[0];
    });

    if (!found) {
      return { ok: false, status: 404, error: 'No such conversation, or not one you can write in.' };
    }
    if (!found.awake) {
      return { ok: true, relayed: false, reason: 'quiet_hours' };
    }

    recent.set(channelId, { at: Date.now(), state });
    this.push.emit(
      found.others.map((userId) => ChatPush.room(caller.tenantId, userId)),
      'typing',
      { channelId, userId: caller.userId, label: caller.label, state },
    );
    return { ok: true, relayed: true };
  }

  // -------------------------------------------------------- acknowledgements

  /**
   * Delivered or read, over the socket: the same service method REST calls,
   * inside a request context built from this connection's token - so the
   * audit event names the person, the role they held and, for a support
   * session, the operator, exactly as the REST call would.
   */
  private async acknowledge(
    socket: Socket,
    caller: Caller,
    raw: unknown,
    kind: 'delivered' | 'read',
  ): Promise<Record<string, unknown>> {
    const { channelId, messageId } = (raw ?? {}) as { channelId?: unknown; messageId?: unknown };
    if (typeof channelId !== 'string' || !UUID.test(channelId)) {
      return { ok: false, status: 400, error: 'channelId must be a UUID.' };
    }
    if (typeof messageId !== 'string' || !UUID.test(messageId)) {
      return { ok: false, status: 400, error: 'messageId must be a UUID.' };
    }

    try {
      const result = await runInTenantContext(
        {
          tenantId: caller.tenantId,
          userId: caller.userId,
          actorLabel: caller.label,
          actorRole: caller.roles.length ? caller.roles.join(',') : undefined,
          ip: caller.ip,
          requestId: `socket:${socket.id}`,
          ...(caller.impersonatedBy ? { impersonatedBy: caller.impersonatedBy } : {}),
        },
        () =>
          kind === 'delivered'
            ? this.chat.markDelivered(caller.tenantId, caller.userId, channelId, messageId)
            : this.chat.markRead(caller.tenantId, caller.userId, channelId, messageId),
      );
      return { ok: true, ...result };
    } catch (error) {
      if (error instanceof HttpException) {
        return { ok: false, status: error.getStatus(), error: error.message };
      }
      this.logger.error(`Chat ${kind} acknowledgement failed: ${(error as Error).message}`);
      return { ok: false, status: 500, error: 'That could not be recorded. Try again.' };
    }
  }

  // ------------------------------------------------------------ said out loud

  /**
   * A seat began or ended (0059's NOTIFY). Every task hears it, so each tells
   * only its own connections - once each, with no Redis in between.
   */
  private seatChanged(payload: string): void {
    let parsed: { t?: unknown; c?: unknown; u?: unknown; s?: unknown };
    try {
      parsed = JSON.parse(payload) as typeof parsed;
    } catch {
      return;
    }
    const { t, c, u, s } = parsed;
    if (typeof t !== 'string' || typeof c !== 'string' || typeof u !== 'string') return;
    if (s !== 'seated' && s !== 'ended') return;
    this.io?.local.to(ChatPush.room(t, u)).emit('seat', { channelId: c, state: s });
  }

  /**
   * Messages whose quiet-hours hold has ended, pushed as they are now.
   *
   * Nothing is written when a hold ends - the hold is a column, applied when
   * read (quiet-hours.ts) - so nothing would otherwise tell a handset that has
   * been connected all night. Each task sweeps the schools it holds
   * connections from, and tells only those connections: every task would
   * otherwise send every school's morning to every handset twice. Addressed
   * like any other message, from the live roster and what each seat reads.
   */
  private async releaseHeld(): Promise<void> {
    if (this.sweeping || !this.io) return;
    this.sweeping = true;
    try {
      for (const tenantId of [...this.tenants.keys()]) {
        const since = this.releasedUpTo.get(tenantId);
        if (!since) continue;

        const swept = await this.db.withTenant(tenantId, async (client) => {
          const { rows: clock } = await client.query<{ now: string }>('SELECT now()::text AS now');
          const { rows } = await client.query<MessageRow & { da: string }>(
            /*
             * One record for every live seat that reads it, so rendered for
             * none of them in particular: the latest edit (an author may
             * correct a message while it is held - S3-API-27), no reader's own
             * reaction, and no withdrawn body. A held message takes no
             * reactions and no pin, so there are none to differ by seat.
             */
            `SELECT m.id, m.channel_id, m.author_user_id, m.author_label,
                    ${CONVENIENCE_COLUMNS('NULL::uuid', 'true', 'false')},
                    m.attachments, m.reply_to_message_id, m.client_ts, m.received_at,
                    m.deliver_after, m.deleted_at, m.deleted_reason, m.deleted_by_user_id,
                    m.deliver_after::text AS da
               FROM chat_message m
               ${SHOWN_JOIN('NULL::uuid', 'true')}
              WHERE m.tenant_id = $1
                AND m.deliver_after > $2::timestamptz
                AND m.deliver_after <= now()
              ORDER BY m.deliver_after, m.id
              LIMIT 500`,
            [tenantId, since],
          );
          const out: { record: ReturnType<typeof messageRecord>; rooms: string[] }[] = [];
          for (const row of rows) {
            out.push({
              record: messageRecord(row),
              rooms: await this.push.readersNow(client, tenantId, row.id),
            });
          }
          // Up to the last one sent when the page was full, else up to now.
          const last = rows.length === 500 ? rows[rows.length - 1] : undefined;
          return { out, upTo: last?.da ?? clock[0]?.now ?? since };
        });

        for (const { record, rooms } of swept.out) {
          if (rooms.length) this.io.local.to(rooms).emit('message', record);
        }
        if (this.releasedUpTo.has(tenantId)) this.releasedUpTo.set(tenantId, swept.upTo);
      }
    } catch (error) {
      this.logger.warn(`Quiet-hours release sweep failed: ${(error as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }
}

/** `auth.token` in the handshake, or a Bearer header for clients that cannot set one. */
function tokenOf(socket: Socket): string | null {
  const fromAuth = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof fromAuth === 'string' && fromAuth) return fromAuth;
  const header = socket.handshake.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

/** A refused handshake, as the client's connect_error sees it. */
function refusal(code: 'unauthorized' | 'forbidden', message: string): Error {
  const error = new Error(code) as Error & { data?: unknown };
  error.data = { code, message };
  return error;
}

function reply(ack: Ack | undefined, answer: Record<string, unknown>): void {
  if (typeof ack === 'function') ack(answer);
}
