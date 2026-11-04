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
import { CheckoutService, type SchoolOrderInput } from './checkout.service';

const SHAPED = { description: 'In the shape apps/market/src/market-api.ts declares.', schema: { type: 'object', additionalProperties: true } };

/**
 * A school buying for itself (S4-MKT-06), or anyone with a verified phone buying
 * for themselves (S4-MKT-13). The rows are the buyer's tenant's, so every read and
 * write here runs under that tenant and its policy. Who may is the service's to
 * decide, because it differs by buyer: a school's people need the marketplace_purchase
 * cell, unscoped (a money module, so a grant narrowed to a class or to one's own
 * children reaches none of it); a shopper reaches only their own orders.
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
  @ApiOperation({ operationId: 'listMarketOrders', summary: 'This school’s own marketplace orders' })
  @ApiOkResponse(SHAPED)
  @ApiForbiddenResponse({ description: 'No marketplace_purchase access.' })
  orders() {
    return this.checkout.orders();
  }

  @Post('orders')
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
  @ApiOperation({ operationId: 'getMarketOrder', summary: 'One of this school’s marketplace orders' })
  @ApiOkResponse(SHAPED)
  @ApiNotFoundResponse({ description: 'Not this school’s.' })
  order(@Param('id') id: string) {
    return this.checkout.order(id);
  }

  @Post('orders/:id/pay')
  @HttpCode(HttpStatus.OK)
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
  @ApiOperation({ operationId: 'cancelMarketOrder', summary: 'Cancel an unpaid order; its stock goes back' })
  @ApiOkResponse(SHAPED)
  @ApiConflictResponse({ description: 'Already paid or cancelled.' })
  cancel(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.checkout.cancel(id, body?.reason);
  }
}
