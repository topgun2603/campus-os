import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Observable, Subject, filter, map } from 'rxjs';
import { DatabaseService } from '../database/database.service';

export interface NoticeSignal {
  id: string;
}

interface Arrival extends NoticeSignal {
  key: string;
}

const HEARTBEAT_MS = 25_000;

/**
 * New notices, said to the one person they are for (S4-API-80).
 *
 * 0279's trigger pg_notifies the tenant, user and notice ids when a notice
 * commits. Every API instance LISTENs for itself and fans out in process to the
 * streams open on it, so two instances need no Redis between them. The key is
 * tenant and user together: the same user id in another school is nobody.
 *
 * A signal carries an id and nothing else. What the notice says is read by the
 * person's own GET /me/notices, under row-level security.
 */
@Injectable()
export class NoticeStream implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NoticeStream.name);
  private readonly arrivals = new Subject<Arrival>();
  private listener?: { close(): Promise<void> };
  private open = 0;

  constructor(private readonly db: DatabaseService) {}

  onModuleInit(): void {
    // The process that only emits the OpenAPI contract has no database.
    if (!process.env['DATABASE_URL']) return;
    this.listener = this.db.listen('user_notice', (payload) => this.arrived(payload));
  }

  async onModuleDestroy(): Promise<void> {
    this.arrivals.complete();
    await this.listener?.close();
  }

  /** How many streams are open on this instance. */
  get subscribers(): number {
    return this.open;
  }

  /** Notices for one person, with a `ping` heartbeat so a proxy keeps the connection. */
  stream(tenantId: string, userId: string): Observable<{ type: string; data: NoticeSignal | '' }> {
    const key = `${tenantId}:${userId}`;
    return new Observable((subscriber) => {
      this.open += 1;
      const arrivals = this.arrivals
        .pipe(
          filter((arrival) => arrival.key === key),
          map((arrival) => ({ type: 'notice', data: { id: arrival.id } })),
        )
        .subscribe(subscriber);
      const beat = setInterval(() => subscriber.next({ type: 'ping', data: '' }), HEARTBEAT_MS);
      return () => {
        this.open -= 1;
        clearInterval(beat);
        arrivals.unsubscribe();
      };
    });
  }

  private arrived(payload: string): void {
    try {
      const { tenantId, userId, id } = JSON.parse(payload) as Record<string, unknown>;
      if (typeof tenantId === 'string' && typeof userId === 'string' && typeof id === 'string') {
        this.arrivals.next({ key: `${tenantId}:${userId}`, id });
      }
    } catch {
      this.logger.warn('Ignored a user_notice signal that was not JSON.');
    }
  }
}
