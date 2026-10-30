import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBadRequestResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { MarketAnalytics, MarketAnalyticsQuery } from './analytics.dto';
import { MarketAnalyticsService } from './analytics.service';

/** The platform's marketplace numbers (S4-API-18), on the marketplace_analytics cell. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market/analytics', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class MarketAnalyticsController {
  constructor(private readonly analytics: MarketAnalyticsService) {}

  @Get()
  @RequirePlatformPermission({ module: 'marketplace_analytics', level: 'R' })
  @ApiOperation({
    operationId: 'getMarketAnalytics',
    summary: 'Marketplace sales, commission, refunds, signups, top courses, completion and creators’ sales for a period',
    description:
      'From copies in the open tenant only. GMV is what learners paid, tax included; refunds count in the period they were ' +
      'made, whenever the purchase was paid; commission is net of the commission on refunds. A school’s own in-school sales ' +
      'are not marketplace sales and are not here. A count of people from 1 to 4 is withheld as null; money never is.',
  })
  @ApiOkResponse({ type: MarketAnalytics })
  @ApiBadRequestResponse({ description: 'Malformed dates, from after to, or more than 366 days.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding marketplace_analytics.' })
  read(@Query() query: MarketAnalyticsQuery): Promise<MarketAnalytics> {
    return this.analytics.read(query);
  }
}
