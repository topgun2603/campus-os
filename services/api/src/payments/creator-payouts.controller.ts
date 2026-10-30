import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  CreatorCourseSalesPage,
  CreatorCourseSalesQuery,
  CreatorPayoutLinesPage,
  CreatorPayoutLinesQuery,
  CreatorPayoutRefresh,
  CreatorPayouts,
  CreatorSales,
  CreatorSalesQuery,
  FlagCreatorPayout,
  PlatformCreatorPayout,
  PlatformCreatorPayoutQuery,
} from './creator-payouts.dto';
import { CreatorPayoutsService } from './creator-payouts.service';

/** A creator's own payouts (S4-PAY-03), behind the creator preset's creator_profile cell. */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator/payouts', version: '1' })
export class CreatorPayoutsController {
  constructor(private readonly payouts: CreatorPayoutsService) {}

  @Get()
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'getCreatorPayouts',
    summary: 'The creator’s payouts: per settlement, sales, commission, its GST, refunds and net',
    description:
      'Pending and failed lines first, then each settlement latest first, with what the aggregator ' +
      'says reached the bank beside the net. A difference is shown, never adjusted.',
  })
  @ApiOkResponse({ type: CreatorPayouts })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  statement(): Promise<CreatorPayouts> {
    return this.payouts.statement();
  }

  @Get('sales')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'getCreatorSales',
    summary: 'The creator’s sales per course in a period: refunds, commission, its GST and net',
    description: 'By the day each sale was paid, India time. No buyer identity (C6).',
  })
  @ApiOkResponse({ type: CreatorSales })
  @ApiUnprocessableEntityResponse({ description: 'The period ends before it starts.' })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  sales(@Query() query: CreatorSalesQuery): Promise<CreatorSales> {
    return this.payouts.sales(query);
  }

  @Get('sales/courses')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorCourseSales',
    summary: 'Sales per course in a period, as a table: searched, sorted, paged (S4-PUB-23)',
  })
  @ApiOkResponse({ type: CreatorCourseSalesPage })
  @ApiUnprocessableEntityResponse({ description: 'The period ends before it starts.' })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  salesPage(@Query() query: CreatorCourseSalesQuery): Promise<CreatorCourseSalesPage> {
    return this.payouts.salesPage(query);
  }

  @Get('lines')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorPayoutLines',
    summary: 'The payout lines, as a table: by state and day settled, sorted, paged, with counts (S4-PUB-23)',
  })
  @ApiOkResponse({ type: CreatorPayoutLinesPage })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  linesPage(@Query() query: CreatorPayoutLinesQuery): Promise<CreatorPayoutLinesPage> {
    return this.payouts.linesPage(query);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({
    operationId: 'refreshCreatorPayouts',
    summary: 'Ask the aggregator what it has settled in the last 30 days, and record it',
    description:
      'The same import every school’s settlements go through, then the lines copied to the ' +
      'platform’s view. Safe to repeat. The daily settlement cycle does the same.',
  })
  @ApiOkResponse({ type: CreatorPayoutRefresh })
  @ApiForbiddenResponse({ description: 'No A on creator_profile.' })
  refresh(): Promise<CreatorPayoutRefresh> {
    return this.payouts.refresh();
  }
}

/** The platform's payout view over every creator, on the creator_payouts cell. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market/payouts', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformCreatorPayoutsController {
  constructor(private readonly payouts: CreatorPayoutsService) {}

  @Get()
  @RequirePlatformPermission({ module: 'creator_payouts', level: 'R' })
  @ApiOperation({
    operationId: 'listCreatorPayouts',
    summary: 'Creators’ payout lines: failed and reversed first, then by date',
    description: 'Copied from each creator’s tenant after every import; this reads the open tenant alone.',
  })
  @ApiOkResponse({ type: PlatformCreatorPayout, isArray: true })
  @ApiForbiddenResponse({ description: 'No R on creator_payouts in the platform tenant.' })
  list(@Query() query: PlatformCreatorPayoutQuery): Promise<PlatformCreatorPayout[]> {
    return this.payouts.list(query);
  }

  @Post(':id/flag')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'creator_payouts', level: 'A' })
  @ApiOperation({
    operationId: 'flagCreatorPayout',
    summary: 'Flag a payout line for follow-up: a failed transfer, a short settlement',
    description: 'Nothing is moved. The flag stays on the line when it is next copied. Audited.',
  })
  @ApiOkResponse({ type: PlatformCreatorPayout })
  @ApiNotFoundResponse({ description: 'No such payout line.' })
  @ApiConflictResponse({ description: 'Flagged already.' })
  @ApiForbiddenResponse({ description: 'No A on creator_payouts in the platform tenant.' })
  flag(@Param('id', ParseUUIDPipe) id: string, @Body() body: FlagCreatorPayout): Promise<PlatformCreatorPayout> {
    return this.payouts.flag(id, body.note);
  }
}
