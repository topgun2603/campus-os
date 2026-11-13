import { parseEvent } from '../transport/live.source.js';

/**
 * The bell's push channel (S4-WEB-74): `GET /v1/me/notices/stream`, read with
 * fetch because the browser's EventSource cannot carry the access token. Each
 * `notice` event only says that something arrived; the bell reads the list.
 * A stream that drops is opened again after a pause that grows, and a refusal
 * (401, 403) is not retried - the slow poll still covers that person.
 */
const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];

export function apiNoticeStream(
  baseUrl: string,
  token: () => Promise<string | null>,
): (onNotice: () => void) => () => void {
  return (onNotice) => {
    let stopped = false;
    let abort: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let tries = 0;

    const again = () => {
      if (stopped) return;
      const wait = BACKOFF_MS[Math.min(tries, BACKOFF_MS.length - 1)] ?? 30_000;
      tries += 1;
      timer = setTimeout(() => void open(), wait);
    };

    const open = async () => {
      if (stopped) return;
      abort = new AbortController();
      try {
        const bearer = await token();
        if (stopped) return;
        const response = await fetch(`${baseUrl}/v1/me/notices/stream`, {
          headers: { accept: 'text/event-stream', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
          signal: abort.signal,
        });
        if (response.status === 401 || response.status === 403) return;
        if (!response.ok || !response.body) return again();
        // A notice that landed while the stream was down is picked up now.
        if (tries > 0) onNotice();
        tries = 0;
        await readNotices(response.body, onNotice);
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
  };
}

/** Calls back for every `notice` event until the stream ends. Pings (comments) are skipped. */
export async function readNotices(body: ReadableStream<Uint8Array>, onNotice: () => void): Promise<void> {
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
      if (parseEvent(chunk)?.type === 'notice') onNotice();
    }
  }
}
