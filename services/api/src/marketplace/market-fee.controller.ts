import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { MarketFeeChange, MarketFeeTerms, SetMarketFee } from './marketplace.dto';
import { MarketFeeService } from './market-fee.service';
import { SHOP_LIMIT, SHOP_WINDOW_MS } from './shop.controller';
import { VENDORS_MODULE } from './vendors.service';

/** What a buyer will be charged, open to read: it is shown before they sign in. */
@ApiTags('marketplace')
@Controller({ path: 'market', version: '1' })
@UseGuards(ThrottlerGuard)
@Public()
@Throttle({ default: { limit: SHOP_LIMIT, ttl: SHOP_WINDOW_MS } })
export class MarketFeeController {
  constructor(private readonly fee: MarketFeeService) {}

  @Get('fee')
  @ApiOperation({ operationId: 'getMarketFee', summary: 'The buyer’s platform fee in force now' })
  @ApiOkResponse({ type: MarketFeeTerms })
  current(): Promise<MarketFeeTerms> {
    return this.fee.current();
  }
}

/**
 * Changing it, for the vendor super admin panel (S4-PLT-51). Behind the same
 * `marketplace_vendors` cells as the vendors themselves: R reads, A decides.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market-fee', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformMarketFeeController {
  constructor(private readonly fee: MarketFeeService) {}

  @Get()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listMarketFeeChanges', summary: 'Every change to the buyer’s platform fee, newest first' })
  @ApiOkResponse({ type: [MarketFeeChange] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  history(): Promise<MarketFeeChange[]> {
    return this.fee.history();
  }

  @Post()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'setMarketFee', summary: 'Set the buyer’s platform fee from now or a later date', description: 'Orders already placed keep what they were charged.' })
  @ApiCreatedResponse({ type: MarketFeeChange })
  @ApiForbiddenResponse({ description: 'Not a platform user holding A on marketplace_vendors.' })
  @ApiUnprocessableEntityResponse({ description: 'A date in the past, or one a fee already starts at.' })
  set(@Body() body: SetMarketFee): Promise<MarketFeeChange> {
    return this.fee.set(body);
  }
}
