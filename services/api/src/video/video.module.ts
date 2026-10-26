import { Module } from '@nestjs/common';
import { MuxVideoProvider } from './mux.provider';
import { VideoProvider } from './video-provider';

/**
 * Which video service this process uses. ADR-0013: Mux.
 *
 * The one line to change if that decision is ever reversed. Bound
 * unconditionally rather than only when configured: an unconfigured provider
 * answers every call with VideoNotConfiguredError, which the learning module
 * turns into a 503, and the rest of the API never notices.
 */
@Module({
  providers: [{ provide: VideoProvider, useClass: MuxVideoProvider }],
  exports: [VideoProvider],
})
export class VideoModule {}
