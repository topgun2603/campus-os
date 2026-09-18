import { useEffect, useState } from 'react';
import { authedFetch } from '../auth/session.js';

/**
 * Turning an authenticated photo endpoint into something `<img>` can show.
 *
 * This exists because of a bug that survived three rounds of "it works": the
 * upload was tested end to end, the bytes came back byte-identical, the record
 * carried photoUpdatedAt - and no photograph ever appeared on screen. An
 * `<img src="/v1/students/x/photo">` issues a plain GET with no Authorization
 * header, and the endpoint answers 401. Every time. There was nothing wrong
 * with the upload; the image simply could not be requested that way.
 *
 * The endpoint is authenticated on purpose - it is a child's face, and a
 * signed URL outlives the permission that produced it - so the answer is to
 * fetch the bytes with the token and hand the tag a blob URL instead.
 */

/**
 * Object URLs already made, keyed by the endpoint they came from.
 *
 * A roster draws fifty avatars, pages, and draws them again. Without this
 * every page turn refetches every face, and every mount leaks another object
 * URL. Bounded, because a blob URL holds its bytes in memory until revoked and
 * an afternoon of scrolling would otherwise keep every photograph the clerk
 * has ever seen.
 */
const made = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();
const LIMIT = 200;

function remember(url: string, objectUrl: string): void {
  made.set(url, objectUrl);
  while (made.size > LIMIT) {
    // Oldest first: Map iterates in insertion order, so this is the one least
    // recently asked for that has not been re-inserted.
    const oldest = made.keys().next();
    if (oldest.done) break;
    const stale = made.get(oldest.value);
    made.delete(oldest.value);
    if (stale) URL.revokeObjectURL(stale);
  }
}

async function load(url: string): Promise<string | null> {
  const already = made.get(url);
  if (already) return already;

  const pending = inFlight.get(url);
  // Fifty rows mount at once and a dozen may share a photograph after a page
  // turn. One request each, not one per render.
  if (pending) return pending;

  const work = (async () => {
    try {
      const response = await authedFetch(url);
      // 404 is a student with no photograph, which is not an error: the avatar
      // falls back to initials, exactly as it did before photographs existed.
      if (!response.ok) return null;
      const objectUrl = URL.createObjectURL(await response.blob());
      remember(url, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inFlight.delete(url);
    }
  })();

  inFlight.set(url, work);
  return work;
}

/**
 * The blob URL for a photo endpoint, once it has been fetched.
 *
 * `undefined` until it arrives and if it never does, which is what Avatar and
 * the form already treat as "no photograph" - so a slow or missing image is
 * initials rather than a broken-image icon.
 */
export function usePhotoSrc(url: string | undefined): string | undefined {
  const [src, setSrc] = useState<string | undefined>(() => (url ? made.get(url) : undefined));

  useEffect(() => {
    if (!url) {
      setSrc(undefined);
      return;
    }
    const cached = made.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }

    let live = true;
    setSrc(undefined);
    void load(url).then((objectUrl) => {
      // Not revoked here. The URL belongs to the cache, and revoking it on
      // unmount would break every other row still showing the same face.
      if (live) setSrc(objectUrl ?? undefined);
    });
    return () => {
      live = false;
    };
  }, [url]);

  return src;
}

/**
 * Forgets a photograph, so the next look fetches it again.
 *
 * Called after an upload: the endpoint is the same URL and the browser has
 * the old face against it, which is how somebody replaces a photograph and
 * watches the previous one stay exactly where it was.
 */
export function forgetPhoto(url: string): void {
  const stale = made.get(url);
  if (stale) {
    made.delete(url);
    URL.revokeObjectURL(stale);
  }
}
