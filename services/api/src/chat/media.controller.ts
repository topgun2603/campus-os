import { pipeline } from 'node:stream/promises';
import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { parseRange } from '../storage/range';
import { ChatMediaService } from './media.service';
import type { UploadedChatFile } from './media.service';
import { ATTACHMENT_KINDS, MAX_UPLOAD_BYTES, MAX_VOICE_MS } from './media';
import { ChatAttachmentRecord, ChatAttachmentUpload } from './media.dto';

/**
 * Photos, documents and voice notes in chat (S3-API-26).
 *
 * Its own controller, beside ChatController rather than inside it, so files
 * and conversations can change on separate branches. R on smart_lms for both
 * routes, as for posting and reading: the authority over a particular
 * conversation is the seat in it, which the database holds.
 *
 * Sending a file is two calls. Upload it here, and get an id back; then post
 * the message with `attachments: [{ "id": … }]`. The database turns that into
 * the file's own facts and attaches it, once. An upload never sent stays its
 * uploader's alone.
 */
@ApiTags('chat')
@Controller({ path: 'chat', version: '1' })
export class ChatMediaController {
  private readonly logger = new Logger('ChatMedia');

  constructor(private readonly media: ChatMediaService) {}

  @Post('channels/:id/attachments')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @UseInterceptors(
    FileInterceptor('file', {
      // In memory, as a student photograph is: the store decides where bytes
      // land, and a temp file would be a second copy nobody cleans up.
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4 },
    }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'kind'],
      properties: {
        file: { type: 'string', format: 'binary' },
        kind: { type: 'string', enum: [...ATTACHMENT_KINDS] },
        durationMs: { type: 'integer', minimum: 1, maximum: MAX_VOICE_MS, deprecated: true },
      },
    },
  })
  @ApiOperation({
    operationId: 'uploadChatAttachment',
    summary: 'Upload a photo, document or voice note into a conversation',
    description:
      'The first of two calls: the answer’s id goes into the next message’s attachments as ' +
      '{"id": …}. Only somebody who may post here may upload here - a live seat, not an ' +
      'observer’s. The bytes decide the type, not the label. A photo is re-encoded with its ' +
      'metadata - EXIF location included - removed before it is stored, and comes back no ' +
      'larger than 2560 px on its longest side. Limits: images 10 MB, documents (PDF, Office) ' +
      '20 MB, voice notes 10 MB and five minutes, the length measured by the server from the file; a message carries at most 10 files and one ' +
      'voice note. A document is scanned for macros, scripts and launch actions: one that has them is refused (422) and quarantined, one that cannot be scanned is stored flagged (scanStatus). A file never sent is deleted after 7 days. Stored only once it has fully arrived; never public.',
  })
  @ApiOkResponse({ type: ChatAttachmentRecord })
  @ApiForbiddenResponse({ description: 'Not seated in this conversation, or an observer in it.' })
  @ApiPayloadTooLargeResponse({ description: 'Over the limit for its kind.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a kind of file chat carries.' })
  @ApiUnprocessableEntityResponse({
    description:
      'A document with a macro, script or launch action, or a recording whose length cannot be read.',
  })
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedChatFile | undefined,
    @Body() form: ChatAttachmentUpload,
    @Req() request: Request,
  ): Promise<ChatAttachmentRecord> {
    const { tenantId, userId } = this.caller(request);
    return this.media.upload(tenantId, userId, id, file, form);
  }

  @Get('attachments/:id')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/mp4', 'application/octet-stream')
  @ApiOperation({
    operationId: 'getChatAttachment',
    summary: 'A file from a conversation',
    description:
      'Streamed through the API on every request, to a reader the seat rule allows: whoever ' +
      'reads the message it went out in (a seat that has ended reads what it held, and no ' +
      'more), the conversation’s moderator, a safeguarding review at A within its campus, and ' +
      'before it is sent only its uploader. A withdrawn message’s files go only to a role that ' +
      'may read a withdrawn body. Range requests are honoured, for seeking in a voice note. ' +
      'Never cached by anybody but the reader’s own device.',
  })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No such file, or not this person’s to read.' })
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = this.caller(request);
    const { record, object } = await this.media.open(
      tenantId,
      userId,
      id,
      parseRange(request.headers.range),
    );

    response.setHeader('content-type', record.contentType);
    response.setHeader('accept-ranges', 'bytes');
    // Whether this reader may still have it is asked again next time: a seat
    // ends, a message is withdrawn. No shared cache, and no reuse without asking.
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'no-referrer');
    // A PDF opened in a browser runs no script and loads nothing.
    response.setHeader('content-security-policy', "default-src 'none'; sandbox");
    response.setHeader(
      'content-disposition',
      `${record.kind === 'document' ? 'attachment' : 'inline'}; ` +
        `filename="${record.fileName.replace(/[^\x20-\x7e]|"/g, '_')}"; ` +
        `filename*=UTF-8''${encodeURIComponent(record.fileName)}`,
    );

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
      this.logger.debug(`Chat file stream ended early: ${(error as Error).message}`);
    }
  }

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
