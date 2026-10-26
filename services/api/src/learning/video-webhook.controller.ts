import {
  BadRequestException,
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { LessonVideoService, type VideoWebhookOutcome } from './lesson-video.service';

/**
 * The one door Mux knocks on.
 *
 * Its own file for the reason the Razorpay webhook and the playback route have
 * theirs: an unauthenticated route among authenticated ones eventually gets a
 * guard by copy-paste, or one of its neighbours loses theirs and nobody
 * notices.
 *
 * "Public" means no session, not no credential. The credential is the
 * mux-signature header - an HMAC over the exact bytes of the body with the
 * webhook signing secret, no more than five minutes old - and nothing in the
 * body is believed until it has been checked.
 */
@ApiTags('learning')
@Controller({ path: 'public/video', version: '1' })
export class VideoWebhookController {
  constructor(private readonly videos: LessonVideoService) {}

  @Post('mux/webhook')
  @Public()
  // 200 for anything we have decided about, including "not ours" and "seen
  // it": Mux retries a non-2xx, and retrying will not make either different.
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  // Not in the contract: Mux calls it, the shape is Mux's, and a generated
  // client method for it would invite somebody to call it.
  @ApiExcludeEndpoint()
  async receive(@Req() request: Request): Promise<{ status: VideoWebhookOutcome }> {
    /*
     * The exact bytes, never the parsed object - see the Razorpay webhook for
     * why re-serialising JSON to check a signature fails every genuine one.
     * The application is created with `rawBody` for this.
     */
    const raw = (request as Request & { rawBody?: Buffer }).rawBody;
    if (!raw) throw new BadRequestException('The request body was not readable.');

    return { status: await this.videos.receiveWebhook(raw, request.headers) };
  }
}
