import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { CreateShortDto, CreatorShortDto, ShortUploadDto, UpdateShortDto } from './shorts.dto';
import { ShortsService } from './shorts.service';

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
  @ApiOperation({ operationId: 'listCreatorShorts', summary: 'The creator’s shorts, newest first, with where each stands' })
  @ApiOkResponse({ type: CreatorShortDto, isArray: true })
  list(): Promise<CreatorShortDto[]> {
    return this.shorts.list();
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

  @Post(':id/withdraw')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiOperation({ operationId: 'withdrawCreatorShort', summary: 'Take a short out of review or off the feed' })
  @ApiOkResponse({ type: CreatorShortDto })
  @ApiConflictResponse({ description: 'Neither in review nor on the feed.' })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorShortDto> {
    return this.shorts.withdraw(id);
  }
}
