import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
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
import { MAX_PRINT_BYTES, PrintFilesService } from './print-files.service';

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
  constructor(
    private readonly checkout: CheckoutService,
    private readonly printFiles: PrintFilesService,
  ) {}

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

  @Post('print-files')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_PRINT_BYTES, files: 1, fields: 2 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiOperation({
    operationId: 'uploadPrintFile',
    summary: 'Send a PDF or a picture to be printed',
    description: 'Up to 50 MB. The bytes decide the type, a PDF’s pages are read here, and it is scanned before it is kept. It goes after a day if no order uses it.',
  })
  @ApiCreatedResponse(SHAPED)
  @ApiForbiddenResponse({ description: 'No marketplace_purchase W.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a PDF or picture, unreadable, or refused by the scan.' })
  uploadPrintFile(@UploadedFile() file: { buffer: Buffer; originalname: string; size: number } | undefined) {
    return this.printFiles.upload(file);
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
