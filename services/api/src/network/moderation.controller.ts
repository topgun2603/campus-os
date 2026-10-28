import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  CourseReportReceived,
  CreatorSuspension,
  MarketReport,
  MarketReportDetail,
  MarketReportQuery,
  ModerationDecision,
  ReportCourseDto,
} from './moderation.dto';
import { ModerationService } from './moderation.service';

/** Reports per address per window. A report is a write from a signed-in adult; this stops a flood. */
export const REPORT_LIMIT = Number(process.env['MARKET_REPORT_LIMIT'] ?? 10);
export const REPORT_WINDOW_MS = Number(process.env['MARKET_REPORT_WINDOW_MS'] ?? 3_600_000);

/** An adult reports a course. Children hold no account, so only an adult can. */
@ApiTags('open learning')
@Controller({ path: 'open', version: '1' })
@UseGuards(ThrottlerGuard, OpenLearningGuard)
export class CourseReportController {
  constructor(private readonly moderation: ModerationService) {}

  @Post('courses/:id/reports')
  @RequireOpenCell({ module: 'open_reports', level: 'W' })
  @Throttle({ default: { limit: REPORT_LIMIT, ttl: REPORT_WINDOW_MS } })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reportMarketCourse',
    summary: 'Report a course to the platform',
    description: 'One open report per person per course. The course stays on sale until the platform decides.',
  })
  @ApiCreatedResponse({ type: CourseReportReceived })
  @ApiNotFoundResponse({ description: 'No such course.' })
  @ApiConflictResponse({ description: 'This person has an open report on that course already.' })
  @ApiTooManyRequestsResponse({ description: 'Too many reports from this address.' })
  report(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReportCourseDto,
  ): Promise<CourseReportReceived> {
    return this.moderation.report(currentContext()?.userId ?? '', id, body);
  }
}

/** The platform's flagged-content queue, on the market_moderation cell. */
@ApiTags('platform')
@Controller({ path: 'platform/market', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class MarketModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get('reports')
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listMarketReports', summary: 'Reported courses, oldest first' })
  @ApiOkResponse({ type: MarketReport, isArray: true })
  @ApiForbiddenResponse({ description: 'No R on market_moderation in the platform tenant.' })
  queue(@Query() query: MarketReportQuery): Promise<MarketReport[]> {
    return this.moderation.queue(query);
  }

  @Get('reports/:id')
  @RequirePlatformPermission({ module: 'market_moderation', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMarketReport',
    summary: 'One report, with the course and its review history',
  })
  @ApiOkResponse({ type: MarketReportDetail })
  @ApiNotFoundResponse({ description: 'No such report.' })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<MarketReportDetail> {
    return this.moderation.detail(id);
  }

  @Post('reports/:id/dismiss')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'dismissMarketReport', summary: 'The report was not borne out; the course stays' })
  @ApiOkResponse({ type: MarketReport })
  @ApiConflictResponse({ description: 'Decided already.' })
  dismiss(@Param('id', ParseUUIDPipe) id: string, @Body() body: ModerationDecision): Promise<MarketReport> {
    return this.moderation.dismiss(id, body.reason);
  }

  @Post('reports/:id/delist')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'delistMarketCourse',
    summary: 'Take the course off sale',
    description: 'The catalogue copy goes. Anyone who already bought it keeps access.',
  })
  @ApiOkResponse({ type: MarketReport })
  @ApiConflictResponse({ description: 'Decided already.' })
  delist(@Param('id', ParseUUIDPipe) id: string, @Body() body: ModerationDecision): Promise<MarketReport> {
    return this.moderation.delist(id, body.reason);
  }

  @Post('creators/:sellerTenantId/suspend')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'market_moderation', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'suspendMarketCreator',
    summary: 'Suspend a creator: no new sales',
    description:
      'Every course of theirs leaves the shelf and checkout refuses them. Settled money is theirs; ' +
      'a leg still held follows ADR-0015 refunds.',
  })
  @ApiOkResponse({ type: CreatorSuspension })
  @ApiNotFoundResponse({ description: 'No such creator.' })
  @ApiConflictResponse({ description: 'Suspended already.' })
  suspend(
    @Param('sellerTenantId', ParseUUIDPipe) sellerTenantId: string,
    @Body() body: ModerationDecision,
  ): Promise<CreatorSuspension> {
    return this.moderation.suspend(sellerTenantId, body.reason);
  }
}
