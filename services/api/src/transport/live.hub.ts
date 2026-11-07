import { Injectable, Logger, OnApplicationBootstrap, BeforeApplicationShutdown } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { createClient } from 'redis';

/** The newest fix of a running trip, as the live map and the parent app see it. */
export interface LiveFix {
  routeId: string;
  tripId: string;
  lat: number;
  lng: number;
  speedKmh: number | null;
  heading: number | null;
  recordedAt: string;
}

/** What a stream subscriber hears: a newer fix, or the trip ending. */
export type LiveSignal = { kind: 'position'; fix: LiveFix } | { kind: 'ended'; routeId: string; tripId: string };

type Redis = ReturnType<typeof createClient>;

/**
 * Where a running bus is now, and who is told when it moves (S4-TRA-02).
 *
 * With REDIS_URL set, the newest fix per route lives in Redis - a hash for the
 * fix and a geo set beside it, both keyed by school - and every fix is
 * published on the route's channel, so a parent streaming from one API task
 * hears a phone that posted to another. Without it, or when Redis cannot be
 * reached, the same work happens in this process only: fine for one task, and
 * said at startup, as chat says it. Postgres keeps the history either way, so
 * a lost Redis costs the live map a few seconds, never a record.
 *
 * Every key and channel carries the school's id. Nothing here decides who may
 * read: the service asks that before it calls in.
 */
@Injectable()
export class LiveHub implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LiveHub.name);
  private readonly prefix = process.env['TRANSPORT_LIVE_REDIS_KEY'] || 'campus-os:transport';

  private pub: Redis | undefined;
  private sub: Redis | undefined;

  /** This process's copy: the fallback store, and the fan-out to local streams. */
  private readonly local = new Map<string, LiveFix>();
  private readonly bus = new EventEmitter().setMaxListeners(0);
  /** Channels this task is subscribed to in Redis, and how many local listeners each has. */
  private readonly listening = new Map<string, number>();

  async onApplicationBootstrap(): Promise<void> {
    const url = process.env['REDIS_URL'];
    if (!url) {
      this.logger.warn(
        'No REDIS_URL: live bus positions reach only streams on this API task. Fine for one task; ' +
          'with two, a parent may watch a bus that never moves until they reconnect.',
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
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 5s')), 5_000).unref()),
      ]);
    } catch (error) {
      this.logger.error(
        `Could not reach Redis at REDIS_URL (${(error as Error).message}). Live bus positions stay on ` +
          'this task; trips and their history are unaffected.',
      );
      await Promise.all([pub, sub].map((client) => client.disconnect().catch(() => undefined)));
      return;
    }
    this.pub = pub;
    this.sub = sub;
    this.logger.log('Live bus positions cross API tasks through Redis.');
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.bus.removeAllListeners();
    const clients = [this.pub, this.sub].filter((client): client is Redis => !!client);
    await Promise.all(clients.map((client) => client.quit().catch(() => undefined)));
    this.pub = undefined;
    this.sub = undefined;
  }

  // ------------------------------------------------------------------ keys

  private fixesKey(tenantId: string): string {
    return `${this.prefix}:${tenantId}:fix`;
  }
  private geoKey(tenantId: string): string {
    return `${this.prefix}:${tenantId}:geo`;
  }
  private channel(tenantId: string, routeId: string): string {
    return `${this.prefix}:${tenantId}:route:${routeId}`;
  }

  // ------------------------------------------------------------- the store

  /** The newest fix this hub holds for a route, if its trip is still running here. */
  async latest(tenantId: string, routeId: string): Promise<LiveFix | null> {
    if (this.pub) {
      try {
        const raw = await this.pub.hGet(this.fixesKey(tenantId), routeId);
        return raw ? (JSON.parse(raw) as LiveFix) : null;
      } catch (error) {
        this.logger.warn(`Redis read failed, using this task's copy: ${(error as Error).message}`);
      }
    }
    return this.local.get(this.channel(tenantId, routeId)) ?? null;
  }

  /**
   * A fix from a running trip. Kept and announced only when it is newer than
   * the one held: a phone draining an old queue must not drag the bus back.
   */
  async publish(tenantId: string, fix: LiveFix): Promise<void> {
    const held = await this.latest(tenantId, fix.routeId);
    if (held && held.tripId === fix.tripId && held.recordedAt >= fix.recordedAt) return;

    const channel = this.channel(tenantId, fix.routeId);
    this.local.set(channel, fix);
    const signal: LiveSignal = { kind: 'position', fix };
    if (this.pub) {
      try {
        await this.pub
          .multi()
          .hSet(this.fixesKey(tenantId), fix.routeId, JSON.stringify(fix))
          .geoAdd(this.geoKey(tenantId), { longitude: fix.lng, latitude: fix.lat, member: fix.routeId })
          .publish(channel, JSON.stringify(signal))
          .exec();
        return;
      } catch (error) {
        this.logger.warn(`Redis publish failed, telling this task only: ${(error as Error).message}`);
      }
    }
    this.bus.emit(channel, signal);
  }

  /** The trip ended: the route has no live position, and its listeners are told. */
  async ended(tenantId: string, routeId: string, tripId: string): Promise<void> {
    const channel = this.channel(tenantId, routeId);
    this.local.delete(channel);
    const signal: LiveSignal = { kind: 'ended', routeId, tripId };
    if (this.pub) {
      try {
        await this.pub
          .multi()
          .hDel(this.fixesKey(tenantId), routeId)
          .zRem(this.geoKey(tenantId), routeId)
          .publish(channel, JSON.stringify(signal))
          .exec();
        return;
      } catch (error) {
        this.logger.warn(`Redis clear failed, telling this task only: ${(error as Error).message}`);
      }
    }
    this.bus.emit(channel, signal);
  }

  // ------------------------------------------------------------- listening

  /** Hear one route's signals until the returned function is called. */
  listen(tenantId: string, routeId: string, onSignal: (signal: LiveSignal) => void): () => void {
    const channel = this.channel(tenantId, routeId);
    this.bus.on(channel, onSignal);

    const sub = this.sub;
    const count = this.listening.get(channel) ?? 0;
    this.listening.set(channel, count + 1);
    if (sub && count === 0) {
      sub
        .subscribe(channel, (message) => {
          try {
            this.bus.emit(channel, JSON.parse(message) as LiveSignal);
          } catch {
            this.logger.warn(`Unreadable live signal on ${channel}`);
          }
        })
        .catch((error: Error) => this.logger.warn(`Redis subscribe failed: ${error.message}`));
    }

    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.bus.off(channel, onSignal);
      const left = (this.listening.get(channel) ?? 1) - 1;
      if (left > 0) {
        this.listening.set(channel, left);
        return;
      }
      this.listening.delete(channel);
      sub?.unsubscribe(channel).catch(() => undefined);
    };
  }
}
