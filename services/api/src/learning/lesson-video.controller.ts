import {
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { LessonVideoService } from './lesson-video.service';
import { ContentVideoUpload } from './learning.dto';

/**
 * Uploading a lesson to the video service. S3-OPS-01, ADR-0013.
 *
 * Beside the library controller rather than inside it because it answers to a
 * different dependency: everything here can be a 503 when Mux is not
 * configured, and nothing in the library is.
 */
@ApiTags('learning')
@Controller({ path: 'learning/content', version: '1' })
export class LessonVideoController {
  constructor(private readonly videos: LessonVideoService) {}

  @Post(':id/video-upload')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createContentVideoUpload',
    summary: 'A one-time URL to upload a lesson video straight to Mux',
    description:
      'The browser PUTs the file to uploadUrl and it goes to Mux, never through this API. ' +
      'Mux then tells us by webhook when the film is processing, ready or failed, and ' +
      'GET /learning/content/{id} shows which. Captions are generated in the lesson’s ' +
      'language where Mux supports it - English, not Hindi. A new film sends approved ' +
      'content back to review, and replaces any file previously attached.',
  })
  @ApiCreatedResponse({ type: ContentVideoUpload })
  @ApiNotFoundResponse({ description: 'No such item at a campus this person works at.' })
  @ApiUnprocessableEntityResponse({ description: 'The item is not a video.' })
  @ApiServiceUnavailableResponse({ description: 'Video is not configured on this deployment.' })
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ContentVideoUpload> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    /*
     * The page the upload will come from, so Mux answers its CORS preflight.
     * A browser always sends Origin on a cross-origin POST; the fallback is for
     * a deployment that wants to pin it.
     */
    const origin =
      (typeof request.headers.origin === 'string' && request.headers.origin) ||
      process.env['MUX_CORS_ORIGIN']?.trim() ||
      '*';

    return this.videos.createUpload(context.tenantId, claims.sub, id, origin);
  }
}
