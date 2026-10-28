import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { currentContext } from '../database/tenant-context';
import { MARKET_LIMIT, MARKET_WINDOW_MS } from '../market/market.controller';
import { REPORT_LIMIT, REPORT_WINDOW_MS } from '../network/moderation.controller';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  FeedPageDto,
  FeedQuery,
  PlatformShortDto,
  PlatformShortQuery,
  ReportShortDto,
  ShortDecisionDto,
  ShortPlaybackDto,
  ShortReportReceivedDto,
} from './shorts.dto';
import { ShortsMarketService } from './shorts-market.service';
import { sendThumbnail } from './thumbnail-response';

/**
 * The platform's shorts queue (S4-API-27), on the market_moderation cell: the
 * same people who decide on reported courses decide what goes on the feed.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market/shorts', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class ShortsReviewController {
  constructor(private readonly shorts: ShortsMarketService) {}

  @Get()
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiOperation({ operationId: 'listPlatformShorts', summary: 'Shorts by status; pending oldest first' })
  @ApiOkResponse({ type: PlatformShortDto, isArray: true })
  list(@Query() query: PlatformShortQuery): Promise<PlatformShortDto[]> {
    return this.shorts.queue(query.status);
  }

  @Get(':id/playback')
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiOperation({ operationId: 'getPlatformShortPlayback', summary: 'Watch a short under review' })
  @ApiOkResponse({ type: ShortPlaybackDto })
  @ApiNotFoundResponse({ description: 'No such short.' })
  playback(@Param('id', ParseUUIDPipe) id: string): Promise<ShortPlaybackDto> {
    return this.shorts.reviewPlayback(id);
  }

  @Get(':id/thumbnail')
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiOperation({ operationId: 'getPlatformShortThumbnail', summary: 'The thumbnail of a short under review' })
  @ApiOkResponse({ description: 'The image bytes, or a 302 to a short-lived signed frame.' })
  async thumbnail(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request, @Res() response: Response): Promise<void> {
    await sendThumbnail(request, response, await this.shorts.reviewThumbnail(id), 'private');
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'approvePlatformShort', summary: 'Put a pending short on the feed' })
  @ApiOkResponse({ type: PlatformShortDto })
  @ApiConflictResponse({ description: 'Not pending, or the creator is suspended.' })
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<PlatformShortDto> {
    return this.shorts.approve(id);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'rejectPlatformShort', summary: 'Turn down a pending short, with the reason the creator sees' })
  @ApiOkResponse({ type: PlatformShortDto })
  @ApiConflictResponse({ description: 'Not pending.' })
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: ShortDecisionDto): Promise<PlatformShortDto> {
    return this.shorts.reject(id, body.reason);
  }

  @Post(':id/delist')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiOperation({ operationId: 'delistPlatformShort', summary: 'Take a short off the feed, closing its reports' })
  @ApiOkResponse({ type: PlatformShortDto })
  @ApiConflictResponse({ description: 'Neither pending nor listed.' })
  delist(@Param('id', ParseUUIDPipe) id: string, @Body() body: ShortDecisionDto): Promise<PlatformShortDto> {
    return this.shorts.delist(id, body.reason);
  }
}

/** The shorts feed, signed out, like the catalogue (ADR-0024). */
@ApiTags('marketplace')
@Controller({ path: 'market/shorts', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: MARKET_LIMIT, ttl: MARKET_WINDOW_MS } })
export class ShortsFeedController {
  constructor(private readonly shorts: ShortsMarketService) {}

  @Get()
  @ApiOperation({ operationId: 'listMarketShorts', summary: 'Approved shorts, newest first' })
  @ApiOkResponse({ type: FeedPageDto })
  feed(@Query() query: FeedQuery): Promise<FeedPageDto> {
    return this.shorts.feed(query.cursor);
  }

  @Get(':id/thumbnail')
  @ApiOperation({
    operationId: 'getMarketShortThumbnail',
    summary: 'The thumbnail of a short on the feed',
    description: 'Ask with the item’s thumbnailVersion as ?v=, so a new thumbnail is a new address.',
  })
  @ApiOkResponse({ description: 'The image bytes, or a 302 to a short-lived signed frame.' })
  @ApiNotFoundResponse({ description: 'No such short on the feed.' })
  async thumbnail(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request, @Res() response: Response): Promise<void> {
    await sendThumbnail(request, response, await this.shorts.publicThumbnail(id), 'public');
  }

  @Get(':id/playback')
  @ApiOperation({
    operationId: 'getMarketShortPlayback',
    summary: 'A short-lived playback URL for one approved short',
    description: 'Only for a short on the feed. A short taken off the feed gets no new token.',
  })
  @ApiOkResponse({ type: ShortPlaybackDto })
  @ApiNotFoundResponse({ description: 'No such short on the feed.' })
  playback(@Param('id', ParseUUIDPipe) id: string): Promise<ShortPlaybackDto> {
    return this.shorts.playback(id);
  }
}

/** An adult reports a short. Children hold no account, so only an adult can. */
@ApiTags('open learning')
@Controller({ path: 'open/shorts', version: '1' })
@UseGuards(ThrottlerGuard, OpenLearningGuard)
export class ShortReportController {
  constructor(private readonly shorts: ShortsMarketService) {}

  @Post(':id/reports')
  @RequireOpenCell({ module: 'open_reports', level: 'W' })
  @Throttle({ default: { limit: REPORT_LIMIT, ttl: REPORT_WINDOW_MS } })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'reportMarketShort', summary: 'Report a short to the platform' })
  @ApiCreatedResponse({ type: ShortReportReceivedDto })
  @ApiNotFoundResponse({ description: 'No such short on the feed.' })
  @ApiConflictResponse({ description: 'This person has an open report on it already.' })
  @ApiTooManyRequestsResponse({ description: 'Too many reports from this address.' })
  report(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReportShortDto): Promise<ShortReportReceivedDto> {
    return this.shorts.report(currentContext()?.userId ?? '', id, body);
  }
}
