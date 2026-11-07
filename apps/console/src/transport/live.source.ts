import type { ApiClient, components } from '@campus-os/api-client';
import { TransportError } from './transport.source.js';
import type { RouteView } from './transport.source.js';

/**
 * The live view, from `/v1/transport` (S4-TRA-02; the screen is S4-WEB-02).
 *
 * The routes and one route's live view are ordinary reads. Watching is the
 * route's server-sent event stream, read with fetch because the browser's
 * EventSource cannot carry the access token. A stream that drops is opened
 * again after a pause that grows; a refusal is not retried.
 */
export type LiveRoute = components['schemas']['LiveRoute'];
export type TripView = components['schemas']['TripView'];
export type LivePosition = components['schemas']['LivePosition'];

/** live: events are arriving. reconnecting: the stream dropped and is being opened again. refused: 403, given up. */
export type WatchState = 'live' | 'reconnecting' | 'refused';

export interface LiveSource {
  routes(): Promise<RouteView[]>;
  live(routeId: string): Promise<LiveRoute>;
  /** Calls back with every live view for the route until the returned function is called. */
  watch(routeId: string, onLive: (live: LiveRoute) => void, onState: (state: WatchState) => void): () => void;
}

const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 20_000];

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new TransportError(0);
  }
}

export function apiLiveSource(
  client: ApiClient,
  baseUrl: string,
  token: () => Promise<string | null>,
): LiveSource {
  return {
    async routes() {
      const { data, response } = await reach(() => client.GET('/v1/transport/routes', { params: { query: {} } }));
      if (!response.ok || !data) throw new TransportError(response.status);
      return data.items;
    },
    async live(routeId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/transport/routes/{routeId}/live', { params: { path: { routeId } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status);
      return data;
    },
    watch(routeId, onLive, onState) {
      let stopped = false;
      let abort: AbortController | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let tries = 0;

      const again = () => {
        if (stopped) return;
        onState('reconnecting');
        const wait = BACKOFF_MS[Math.min(tries, BACKOFF_MS.length - 1)] ?? 20_000;
        tries += 1;
        timer = setTimeout(() => void open(), wait);
      };

      const open = async () => {
        if (stopped) return;
        abort = new AbortController();
        try {
          const bearer = await token();
          const response = await fetch(`${baseUrl}/v1/transport/routes/${encodeURIComponent(routeId)}/live/stream`, {
            headers: { accept: 'text/event-stream', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
            signal: abort.signal,
          });
          if (response.status === 403) {
            onState('refused');
            return;
          }
          if (!response.ok || !response.body) return again();
          await read(response.body, (live) => {
            tries = 0;
            onState('live');
            onLive(live);
          });
          // The server closes a stream after 30 minutes; that is a reconnect, not a failure.
          again();
        } catch {
          if (!stopped) again();
        }
      };

      void open();
      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        abort?.abort();
      };
    },
  };
}

/** Reads `live` events off a server-sent event stream until it ends. Comments (pings) are skipped. */
export async function read(body: ReadableStream<Uint8Array>, onLive: (live: LiveRoute) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = parseEvent(chunk);
      if (event?.type === 'live') onLive(event.data as LiveRoute);
    }
  }
}

/** One event block: `event:` names it, `data:` lines carry JSON. A comment-only block is null. */
export function parseEvent(chunk: string): { type: string; data: unknown } | null {
  let type = 'message';
  const data: string[] = [];
  for (const line of chunk.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) type = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null;
  try {
    return { type, data: JSON.parse(data.join('\n')) };
  } catch {
    return null;
  }
}
