import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiNotImplementedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { CheckoutService, PURCHASE_MODULE, type SchoolOrderInput } from './checkout.service';

const SHAPED = { description: 'In the shape apps/market/src/market-api.ts declares.', schema: { type: 'object', additionalProperties: true } };

/**
 * A school buying for itself (S4-MKT-06). The order rows are the school's, so
 * every read and write here runs under the caller's tenant and its policy.
 * Permissions are the marketplace_purchase cell, unscoped: a money module, so a
 * grant narrowed to a class or to one's own children reaches none of it.
 */
@ApiTags('marketplace')
@Controller({ path: 'market', version: '1' })
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get('me')
  @ApiOperation({ operationId: 'getMarketBuyer', summary: 'Who is signed in, as the storefront draws a buyer' })
  @ApiOkResponse(SHAPED)
  me() {
    return this.checkout.me();
  }

  @Get('me/orders')
  @RequirePermission({ module: PURCHASE_MODULE, level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listMarketOrders', summary: 'This school’s own marketplace orders' })
  @ApiOkResponse(SHAPED)
  @ApiForbiddenResponse({ description: 'No marketplace_purchase access.' })
  orders() {
    return this.checkout.orders();
  }

  @Post('orders')
  @RequirePermission({ module: PURCHASE_MODULE, level: 'W', unscoped: true })
  @ApiOperation({
    operationId: 'placeMarketOrder',
    summary: 'Place an order for the school',
    description:
      'Priced here, never by the page. Stock comes off in the same transaction. One order per seller; the same idempotency key returns the first order. Audited in both tenants.',
  })
  @ApiCreatedResponse(SHAPED)
  @ApiForbiddenResponse({ description: 'No marketplace_purchase W.' })
  @ApiConflictResponse({ description: 'No longer on sale, or not enough stock.' })
  @ApiUnprocessableEntityResponse({ description: 'A field was refused; `field` names it.' })
  place(@Body() body: SchoolOrderInput) {
    return this.checkout.place(body);
  }

  @Get('orders/:id')
  @RequirePermission({ module: PURCHASE_MODULE, level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getMarketOrder', summary: 'One of this school’s marketplace orders' })
  @ApiOkResponse(SHAPED)
  @ApiNotFoundResponse({ description: 'Not this school’s.' })
  order(@Param('id') id: string) {
    return this.checkout.order(id);
  }

  @Post('orders/:id/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: PURCHASE_MODULE, level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'payMarketOrder', summary: 'Open the payment for an unpaid order: a held transfer to each seller' })
  @ApiOkResponse(SHAPED)
  @ApiConflictResponse({ description: 'Already paid or cancelled.' })
  @ApiNotImplementedResponse({ description: 'This deployment has no payment keys. The order stands, unpaid.' })
  @ApiServiceUnavailableResponse({ description: 'The aggregator did not answer. Nothing was charged.' })
  pay(@Param('id') id: string) {
    return this.checkout.pay(id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: PURCHASE_MODULE, level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'cancelMarketOrder', summary: 'Cancel an unpaid order; its stock goes back' })
  @ApiOkResponse(SHAPED)
  @ApiConflictResponse({ description: 'Already paid or cancelled.' })
  cancel(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.checkout.cancel(id, body?.reason);
  }
}
