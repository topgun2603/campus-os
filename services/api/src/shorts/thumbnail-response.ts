import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import type { Thumbnail } from './shorts.service';

/**
 * Answers a thumbnail request: an uploaded cover streamed from the store, or
 * a redirect to the provider's signed frame. The redirect is never cached
 * longer than its token lives; a cover is cached as the caller says, and the
 * page asks with a version, so a new thumbnail is a new address.
 */
export async function sendThumbnail(
  request: Request,
  response: Response,
  thumbnail: Thumbnail,
  cache: 'public' | 'private',
): Promise<void> {
  response.setHeader('x-content-type-options', 'nosniff');
  if (thumbnail.kind === 'frame') {
    response.setHeader('cache-control', `${cache}, max-age=240`);
    response.redirect(302, thumbnail.url);
    return;
  }
  const { object } = thumbnail;
  response.setHeader('content-type', object.contentType);
  response.setHeader('content-length', String(object.size));
  response.setHeader('cache-control', `${cache}, max-age=3600`);
  response.setHeader('etag', object.etag);
  if (request.fresh) {
    object.body.destroy();
    response.status(304).end();
    return;
  }
  try {
    await pipeline(object.body, response);
  } catch {
    // The viewer went away mid-image.
  }
}
