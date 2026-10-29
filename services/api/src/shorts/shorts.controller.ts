import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { RequirePermission } from '../authz/permission.decorator';
import { CreateShortDto, CreatorShortDto, CreatorShortsPage, CreatorShortsQuery, ShortUploadDto, UpdateShortDto } from './shorts.dto';
import { ShortsService } from './shorts.service';
import { sendThumbnail } from './thumbnail-response';

const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_COVER_BYTES = 2 * 1024 * 1024;

/**
 * A creator's shorts (S4-API-26, ADR-0024), behind the creator preset's
 * smart_lms cell: authoring a short is authoring content.
 */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator/shorts', version: '1' })
export class ShortsController {
  constructor(private readonly shorts: ShortsService) {}

  @Get()
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorShorts',
    summary: 'The creator’s shorts with where each stands: searched, filtered by state and course, sorted, paged (S4-PUB-23)',
  })
  @ApiOkResponse({ type: CreatorShortsPage })
  list(@Query() query: CreatorShortsQuery): Promise<CreatorShortsPage> {
    return this.shorts.page(query);
  }

  @Get(':id')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({ operationId: 'getCreatorShort', summary: 'One short' })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiNotFoundResponse({ description: 'No such short in this studio.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorShortDto> {
    return this.shorts.get(id);
  }

  @Post()
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'createCreatorShort',
    summary: 'Start a short: a caption, an optional course of the creator’s own, and the clip’s length',
    description: 'A clip over two minutes is refused here, before it is uploaded. Audited.',
  })
  @ApiCreatedResponse({ type: CreatorShortDto })
  @ApiNotFoundResponse({ description: 'The course is not this creator’s.' })
  @ApiForbiddenResponse({ description: 'No W on smart_lms.' })
  create(@Body() body: CreateShortDto): Promise<CreatorShortDto> {
    return this.shorts.create(body);
  }

  @Post(':id/upload')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'createCreatorShortUpload',
    summary: 'A one-time URL the browser sends the clip to',
    description: 'Replacing the clip of a short in review or on the feed needs it withdrawn first.',
  })
  @ApiCreatedResponse({ type: ShortUploadDto })
  @ApiConflictResponse({ description: 'In review or on the feed.' })
  upload(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<ShortUploadDto> {
    const origin =
      (typeof request.headers.origin === 'string' && request.headers.origin) ||
      process.env['MUX_CORS_ORIGIN']?.trim() ||
      '*';
    return this.shorts.upload(id, origin);
  }

  @Patch(':id')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'updateCreatorShort', summary: 'Change the caption or the linked course' })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiConflictResponse({ description: 'In review or on the feed: withdraw it first.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateShortDto): Promise<CreatorShortDto> {
    return this.shorts.update(id, body);
  }

  @Post(':id/submit')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({
    operationId: 'submitCreatorShort',
    summary: 'Send a short for review',
    description:
      'It must be processed, vertical and at most two minutes by the provider’s measurement. Nothing is on the ' +
      'feed until the platform approves it.',
  })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiUnprocessableEntityResponse({ description: 'Not uploaded or not processed yet, not vertical, or too long.' })
  @ApiConflictResponse({ description: 'Already in review or on the feed.' })
  submit(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorShortDto> {
    return this.shorts.submit(id);
  }

  @Put(':id/cover')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @UseInterceptors(FileInterceptor('cover', { storage: memoryStorage(), limits: { fileSize: MAX_COVER_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['cover'], properties: { cover: { type: 'string', format: 'binary' } } } })
  @ApiOperation({
    operationId: 'setCreatorShortCover',
    summary: 'Upload a thumbnail image for a short, used instead of a frame',
    description: 'JPEG, PNG or WebP, up to 2 MB. Only while the short is a draft, rejected or withdrawn. Audited.',
  })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiConflictResponse({ description: 'In review or on the feed: withdraw it first.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a JPEG, PNG or WebP.' })
  setCover(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() cover: { buffer: Buffer; mimetype: string } | undefined,
  ): Promise<CreatorShortDto> {
    if (!cover) throw new BadRequestException('No image was sent.');
    if (!COVER_TYPES.includes(cover.mimetype)) throw new UnsupportedMediaTypeException('A thumbnail must be a JPEG, PNG or WebP.');
    return this.shorts.setCover(id, cover.buffer, cover.mimetype);
  }

  @Delete(':id/cover')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'removeCreatorShortCover', summary: 'Go back to a frame of the clip as the thumbnail' })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiConflictResponse({ description: 'In review or on the feed: withdraw it first.' })
  @ApiNotFoundResponse({ description: 'No thumbnail image to remove.' })
  removeCover(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorShortDto> {
    return this.shorts.removeCover(id);
  }

  @Get(':id/thumbnail')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiOperation({ operationId: 'getCreatorShortThumbnail', summary: 'The short’s thumbnail: the image, or a redirect to a signed frame' })
  @ApiOkResponse({ description: 'The image bytes, or a 302 to a short-lived signed frame.' })
  @ApiNotFoundResponse({ description: 'No such short, or the clip is not processed yet.' })
  async thumbnail(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request, @Res() response: Response): Promise<void> {
    await sendThumbnail(request, response, await this.shorts.thumbnail(id), 'private');
  }

  @Post(':id/withdraw')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'withdrawCreatorShort', summary: 'Take a short out of review or off the feed' })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiConflictResponse({ description: 'Neither in review nor on the feed.' })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorShortDto> {
    return this.shorts.withdraw(id);
  }
}
