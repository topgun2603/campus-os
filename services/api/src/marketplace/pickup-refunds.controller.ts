import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { RefundUncollectedOrder, UncollectedOrder } from './marketplace.dto';
import { PickupRefundsService } from './pickup-refunds.service';
import { VENDORS_MODULE } from './vendors.service';

/** Pick-ups paid online and never collected (S4-MKT-22): R reads the queue, A makes the refund. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/market/uncollected-orders', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PickupRefundsController {
  constructor(private readonly refunds: PickupRefundsService) {}

  @Get()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listUncollectedOrders', summary: 'Paid pick-ups past their days to collect, and refunds not yet finished' })
  @ApiOkResponse({ type: [UncollectedOrder] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  list(): Promise<UncollectedOrder[]> {
    return this.refunds.list();
  }

  @Post(':tenantId/:orderId/refund')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'refundUncollectedOrder',
    summary: 'Refund a paid pick-up nobody collected, or carry on with one that stopped',
    description: 'Reverses this order’s share of each transfer and refunds that amount, with its part of the buyer’s fee. Stock goes back, the shop can no longer hand it over, and every step is audited.',
  })
  @ApiNoContentResponse({ description: 'Refunded.' })
  @ApiForbiddenResponse({ description: 'Not holding A on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such order.' })
  @ApiConflictResponse({ description: 'Not due, not a paid pick-up, already refunded, or being refunded now.' })
  @ApiServiceUnavailableResponse({ description: 'The aggregator stopped it part way. Asking again carries on.' })
  refund(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('orderId', ParseUUIDPipe) orderId: string, @Body() body: RefundUncollectedOrder): Promise<void> {
    return this.refunds.refund(tenantId, orderId, body.note);
  }
}
