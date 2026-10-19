import { pipeline } from 'node:stream/promises';
import { Controller, Get, Logger, NotFoundException, Param, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator';
import { parseRange } from '../storage/range';
import { FileStore } from '../storage/storage.service';
import { playbackSecret, readPlaybackGrant } from './playback-grant';

/**
 * Where a signed playback URL is redeemed.
 *
 * SEPARATE FROM THE LIBRARY CONTROLLER ON PURPOSE.
 *
 * This is the only route in the module marked @Public, and it is in a file of
 * its own so that it cannot be overlooked in a list of ten authenticated
 * handlers. Authentication is deny-by-default in this application; every
 * @Public is an exception somebody has to justify, and the justification is in
 * playback-grant.ts: a `<video>` element cannot send an Authorization header,
 * because the browser's media stack issues the range requests itself.
 *
 * "Public" means no session, not no credential. The grant in the path IS the
 * credential - an HMAC over one tenant, one object and an expiry - and it can
 * do exactly one thing for ten minutes. The permission that minted it was
 * checked when it was issued.
 *
 * WHAT A STRANGER IS TOLD.
 *
 * 404, always, whatever is wrong. A forged signature, an expired link, a
 * malformed one and an object that is not there all produce the same reply,
 * because anything else is an oracle for probing the library. The reason is
 * logged, not returned - the person debugging a player needs it and the person
 * guessing does not.
 */
@ApiTags('learning')
@Controller({ path: 'learning/media', version: '1' })
export class PlaybackController {
  private readonly logger = new Logger('Playback');

  constructor(private readonly files: FileStore) {}

  @Get(':grant')
  @Public()
  /*
   * Excluded from the contract on purpose.
   *
   * There is nothing for a generated client to call: the URL arrives whole in a
   * PlaybackGrant and goes into a `src` attribute. Publishing it as an
   * operation would hand every client a method taking an opaque string, and the
   * first thing somebody would do with it is try to construct one.
   */
  @ApiExcludeEndpoint()
  @ApiOperation({ operationId: 'streamContentMedia', summary: 'Redeem a playback grant' })
  async stream(
    @Param('grant') grant: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const read = readPlaybackGrant(grant, playbackSecret());
    if ('refused' in read) {
      // Logged at debug: an expired grant is the ordinary case for a long
      // lesson, not an incident, and a warn per range request of a video that
      // outlived its link would bury everything else.
      this.logger.debug(`Playback refused: ${read.refused}`);
      throw new NotFoundException('That link is no longer valid.');
    }

    /*
     * Only the bytes asked for are read from the store.
     *
     * The range goes down to the driver - a Range on GetObject, start and end
     * on a file stream - and what comes back is a stream of exactly those
     * bytes. A seek into a 300 MB lesson costs the store one range of it and
     * this process a few socket buffers, however many students are watching.
     */
    const object = await this.files.open(read.claim.mediaKey, parseRange(request.headers.range));
    if (!object) {
      // Signed correctly and the object is gone: the row was restored from a
      // backup taken before the file was written, or a replacement removed it
      // between the grant being minted and redeemed.
      this.logger.warn(`Playback grant named a missing object for ${read.claim.contentItemId}`);
      throw new NotFoundException('That lesson is not available.');
    }

    response.setHeader('content-type', object.contentType);
    // What makes seeking work at all: without it a browser will not issue a
    // range request and the player cannot scrub.
    response.setHeader('accept-ranges', 'bytes');
    /*
     * Private, and no longer than the grant.
     *
     * It is a lesson behind a permission check, so a shared cache must not hold
     * it. The max-age is short for the same reason the grant is: a cached
     * response that outlived the link it came from would be a link that did not
     * really expire.
     */
    response.setHeader('cache-control', 'private, max-age=60');
    // The link already expires; this stops it being extended by a referring
    // page carrying it somewhere else.
    response.setHeader('referrer-policy', 'no-referrer');

    if ('unsatisfiable' in object) {
      response.setHeader('content-range', `bytes */${object.size}`);
      response.status(416).end();
      return;
    }

    const { range, size } = object;
    if (range) {
      response.setHeader('content-range', `bytes ${range.start}-${range.end}/${size}`);
      response.setHeader('content-length', String(range.end - range.start + 1));
      response.status(206);
    } else {
      response.setHeader('content-length', String(size));
      response.status(200);
    }

    try {
      await pipeline(object.body, response);
    } catch (error) {
      // Almost always the player closing the connection mid-range, which it
      // does every time somebody seeks. pipeline has already destroyed the
      // store's stream, so nothing more is read for a socket that is gone.
      this.logger.debug(`Playback stream ended early: ${(error as Error).message}`);
    }
  }
}
