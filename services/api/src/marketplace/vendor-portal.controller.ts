import { pipeline } from 'node:stream/promises';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import type { ObjectStream } from '../storage/storage.service';
import {
  BankChange,
  OrderMove,
  ProposeBankChange,
  MAX_SKU_IMAGE_BYTES,
  SkuImageOrder,
  SkuImagePatch,
  SkuImageUpload,
  SkuInput,
  SkuPatch,
  SkuPriceTiers,
  SkuStockChange,
  SkuVariantInput,
  SkuVariantPatch,
  VendorKyc,
  VendorKycInput,
  VendorKycMove,
  VendorOrder,
  VendorPayouts,
  VendorShop,
  VendorShopInput,
  VendorSku,
} from './marketplace.dto';
import { SkuDetailService } from './sku-detail.service';
import type { UploadedImage } from './sku-detail.service';
import type { PrintRates } from './print-job';
import { VENDOR_PORTAL_MODULE, VendorPortalService } from './vendor-portal.service';

const NOT_A_VENDOR = 'Not holding vendor_portal at this level, or acting for no vendor.';
const NOT_THEIRS = 'Not this vendor’s SKU - another vendor’s is not found.';

/**
 * The vendor portal (S4-MKT-01, S4-MKT-02): the handoff's /v/catalog,
 * /v/orders and /v/payouts. `vendor_portal` in the platform tenant opens it -
 * R reads, W writes - and the caller's vendor_user link decides whose rows.
 * See VendorPortalService for what a vendor sees of a buyer, and why orders
 * are read one school at a time.
 */
@ApiTags('vendor')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'vendor', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class VendorPortalController {
  constructor(
    private readonly portal: VendorPortalService,
    private readonly detail: SkuDetailService,
  ) {}

  // ---------------------------------------------------------------- orders

  @Get('orders')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listVendorOrders', summary: 'The caller’s vendor’s paid orders, at every school' })
  @ApiOkResponse({ type: [VendorOrder] })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  orders(): Promise<VendorOrder[]> {
    return this.portal.orders();
  }

  @Get('orders/:id')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorOrder', summary: 'One of the caller’s vendor’s orders' })
  @ApiOkResponse({ type: VendorOrder })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Not this vendor’s order - another vendor’s is not found.' })
  order(@Param('id', ParseUUIDPipe) id: string): Promise<VendorOrder> {
    return this.portal.order(id);
  }

  @Post('orders/:id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'moveVendorOrder',
    summary: 'Accept, dispatch, deliver, hand over or call off one of the caller’s vendor’s orders',
    description:
      'paid or placed→accepted, accepted→shipped→delivered, accepted→ready_for_pickup→collected (with the code the buyer shows). A cash order can be cancelled with a reason until it is handed over. A suspended vendor accepts nothing new. ' +
      'The vendor’s leg stays on hold until the order ships (ADR-0022). Audited in the school’s own trail.',
  })
  @ApiOkResponse({ type: VendorOrder })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Not this vendor’s order - another vendor’s is not found.' })
  @ApiConflictResponse({ description: 'Not the next move from where the order is, or a suspended vendor accepting.' })
  moveOrder(@Param('id', ParseUUIDPipe) id: string, @Body() body: OrderMove): Promise<VendorOrder> {
    return this.portal.moveOrder(id, body);
  }

  @Put('shop/print-rates')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'setVendorPrintRates', summary: 'Set this shop’s print rate card', description: 'Prices with GST in them, as at the counter. Send null to stop taking print jobs; jobs already paid for carry on.' })
  @ApiOkResponse({ type: VendorShop })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiUnprocessableEntityResponse({ description: 'A rate that does not make sense; `field` names the card.' })
  setPrintRates(@Body() body: { rates: PrintRates | null }): Promise<VendorShop> {
    return this.portal.setPrintRates(body?.rates ?? null);
  }

  @Get('orders/:id/print-files/:fileId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorPrintFile', summary: 'The buyer’s file for a paid print job on this shop’s order', description: 'Audited each time. Never cached. An unpaid order, another shop’s or a deleted file is the same 404.' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'Not this shop’s to open.' })
  async printFile(@Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string, @Res() response: Response): Promise<void> {
    const { object, fileName, contentType } = await this.portal.printFile(id, fileId);
    response.setHeader('content-type', contentType);
    response.setHeader('content-length', String(object.size));
    // A buyer's document: a download for the shop, never held by anything in between.
    response.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    try {
      await pipeline(object.body, response);
    } catch {
      // The shop went away mid-file.
    }
  }

  @Get('shop')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorShop', summary: 'This seller’s place, hours and services' })
  @ApiOkResponse({ type: VendorShop })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  shop(): Promise<VendorShop> {
    return this.portal.shop();
  }

  @Put('shop')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'setVendorShop', summary: 'Set this seller’s place, hours and services', description: 'Orders already placed keep the place they named.' })
  @ApiOkResponse({ type: VendorShop })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiUnprocessableEntityResponse({ description: 'Hours that do not make sense.' })
  setShop(@Body() body: VendorShopInput): Promise<VendorShop> {
    return this.portal.setShop(body);
  }

  // ------------------------------------------------------------------- KYC

  @Get('kyc')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getVendorKyc',
    summary: 'The caller’s vendor’s own KYC, for its entry form',
    description: 'The PAN in full - here and nowhere else. The bank account is its last four digits.',
  })
  @ApiOkResponse({ type: VendorKyc })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  kyc(): Promise<VendorKyc> {
    return this.portal.kyc();
  }

  @Put('kyc')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'enterVendorKyc',
    summary: 'Enter the caller’s vendor’s KYC: GSTIN, PAN and bank, in draft only',
    description:
      'Only the fields sent change. The bank account number is kept as its last four digits. The entrant may ' +
      'never approve it. Audited, without the PAN or the account.',
  })
  @ApiOkResponse({ type: VendorKyc })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiConflictResponse({ description: 'Not in draft, or a GSTIN already another vendor’s.' })
  @ApiUnprocessableEntityResponse({ description: 'A GSTIN that does not carry the PAN, or another rule.' })
  enterKyc(@Body() body: VendorKycInput): Promise<VendorKyc> {
    return this.portal.enterKyc(body);
  }

  @Post('kyc/status')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'moveVendorKyc',
    summary: 'Submit the caller’s vendor’s KYC for review, or withdraw a submission',
  })
  @ApiOkResponse({ type: VendorKyc })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiConflictResponse({ description: 'Not draft→submitted or submitted→draft.' })
  moveKyc(@Body() body: VendorKycMove): Promise<VendorKyc> {
    return this.portal.moveKyc(body);
  }

  // ------------------------------------------------------------------- SKUs

  @Get('skus')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listVendorSkus', summary: 'The caller’s vendor’s catalogue, active and retired' })
  @ApiOkResponse({ type: [VendorSku] })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  skus(): Promise<VendorSku[]> {
    return this.portal.skus();
  }

  @Post('skus')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'createVendorSku',
    summary: 'List a SKU',
    description: 'In a category the vendor’s KYC names. Parents see it once the vendor is approved and a school offers it.',
  })
  @ApiCreatedResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiConflictResponse({ description: 'The vendor already has a SKU with that code.' })
  @ApiUnprocessableEntityResponse({ description: 'A category the vendor is not listed for.' })
  createSku(@Body() body: SkuInput): Promise<VendorSku> {
    return this.portal.createSku(body);
  }

  @Get('skus/:id')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getVendorSku',
    summary: 'One of the caller’s vendor’s SKUs, with its photographs, variants and bulk tiers',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  async sku(@Param('id', ParseUUIDPipe) id: string): Promise<VendorSku> {
    const { vendorId } = await this.portal.reach();
    return this.portal.sku(vendorId, id);
  }

  @Patch('skus/:id')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'updateVendorSku',
    summary: 'Edit or retire a SKU',
    description:
      'A new price applies to the next order; orders already placed keep theirs. There is no delete. ' +
      'Description, specifications (the whole list) and the SKU’s own stock are edited here too. A price below ' +
      'a bulk tier is refused (422): lower the tiers first.',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Not this vendor’s SKU - another vendor’s is not found.' })
  updateSku(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuPatch): Promise<VendorSku> {
    return this.portal.updateSku(id, body);
  }

  // ------------------------------------------------- SKU detail (S4-MKT-05)

  @Post('skus/:id/images')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_SKU_IMAGE_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image', 'altText'],
      properties: {
        image: { type: 'string', format: 'binary' },
        altText: { type: 'string', maxLength: 200 },
      },
    },
  })
  @ApiOperation({
    operationId: 'addVendorSkuImage',
    summary: 'Add a photograph to a SKU',
    description:
      'JPEG, PNG or WebP, up to 5 MB, at most 8 a product. The bytes decide the type, not the label; the ' +
      'picture is re-encoded, so its EXIF goes, and kept no larger than 2560 px a side. The first is the cover. ' +
      'Alt text is required. Audited.',
  })
  @ApiCreatedResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  @ApiConflictResponse({ description: 'Already eight photographs.' })
  @ApiPayloadTooLargeResponse({ description: 'Over 5 MB.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a JPEG, PNG or WebP picture.' })
  addImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() image: UploadedImage | undefined,
    @Body() form: SkuImageUpload,
  ): Promise<VendorSku> {
    return this.detail.addImage(id, image, form.altText);
  }

  @Get('skus/:id/images/:imageId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorSkuImage', summary: 'One of the caller’s vendor’s product photographs' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'Not this vendor’s photograph.' })
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await sendImage(request, response, await this.detail.imageBytes(id, imageId), 'private');
  }

  @Patch('skus/:id/images/:imageId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'updateVendorSkuImage', summary: 'Change a photograph’s alt text, or make it the cover' })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  updateImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body() body: SkuImagePatch,
  ): Promise<VendorSku> {
    return this.detail.updateImage(id, imageId, body);
  }

  @Put('skus/:id/images/order')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'orderVendorSkuImages', summary: 'Put a SKU’s photographs in a new order' })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  @ApiUnprocessableEntityResponse({ description: 'Not every photograph of the SKU, each once.' })
  orderImages(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuImageOrder): Promise<VendorSku> {
    return this.detail.reorderImages(id, body);
  }

  @Delete('skus/:id/images/:imageId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'removeVendorSkuImage',
    summary: 'Remove a photograph',
    description: 'The rest close up; if it was the cover, the first becomes the cover. Audited.',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ): Promise<VendorSku> {
    return this.detail.removeImage(id, imageId);
  }

  @Post('skus/:id/variants')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'addVendorSkuVariant',
    summary: 'Add a size and/or colour, with its own stock and optional price',
  })
  @ApiCreatedResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  @ApiConflictResponse({ description: 'That size and colour already, or sixty variants already.' })
  @ApiUnprocessableEntityResponse({ description: 'Neither a size nor a colour.' })
  addVariant(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuVariantInput): Promise<VendorSku> {
    return this.detail.addVariant(id, body);
  }

  @Patch('skus/:id/variants/:variantId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'updateVendorSkuVariant', summary: 'Edit a variant: size, colour, stock or price' })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  updateVariant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() body: SkuVariantPatch,
  ): Promise<VendorSku> {
    return this.detail.updateVariant(id, variantId, body);
  }

  @Delete('skus/:id/variants/:variantId')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'removeVendorSkuVariant', summary: 'Remove a variant' })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  removeVariant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ): Promise<VendorSku> {
    return this.detail.removeVariant(id, variantId);
  }

  @Post('skus/:id/stock')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'changeVendorSkuStock',
    summary: 'Record units received or gone, on the SKU or one variant',
    description: 'Worked by the database in one statement. Stock never goes below zero: such a change is refused (409).',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  @ApiConflictResponse({ description: 'Not enough stock.' })
  changeStock(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuStockChange): Promise<VendorSku> {
    return this.detail.changeStock(id, body);
  }

  @Put('skus/:id/tiers')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'setVendorSkuTiers',
    summary: 'Set a SKU’s bulk price tiers',
    description:
      'Replaces them all. From a quantity, a unit price - never above the base price, and never dearer for ' +
      'more units. The database refuses a tier above the base as well. Audited.',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: NOT_THEIRS })
  @ApiUnprocessableEntityResponse({ description: 'A tier above the base, two at one quantity, or dearer for more.' })
  setTiers(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuPriceTiers): Promise<VendorSku> {
    return this.detail.setTiers(id, body);
  }

  // ---------------------------------------------------------------- payouts

  @Get('payouts')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getVendorPayouts',
    summary: 'What the caller’s vendor is owed and paid, by escrow state and school. Read-only.',
  })
  @ApiOkResponse({ type: VendorPayouts })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  payouts(): Promise<VendorPayouts> {
    return this.portal.payouts();
  }

  @Post('bank-change')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'proposeVendorBankChange',
    summary: 'Propose paying an approved vendor into a new bank account',
    description:
      'Nothing changes until the platform records the new linked account and a second operator approves. ' +
      'Proposing again replaces the pending one. Lapses after seven days.',
  })
  @ApiCreatedResponse({ type: BankChange })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiConflictResponse({ description: 'The vendor is not approved, or that is already the account.' })
  proposeBankChange(@Body() body: ProposeBankChange): Promise<BankChange> {
    return this.portal.proposeBankChange(body);
  }

  @Post('bank-change/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'withdrawVendorBankChange', summary: 'Take back the pending bank change' })
  @ApiOkResponse({ type: BankChange })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Nothing pending.' })
  withdrawBankChange(): Promise<BankChange> {
    return this.portal.withdrawBankChange();
  }
}

/** A product photograph, streamed with a validator so a browser can skip what it holds. */
export async function sendImage(
  request: Request,
  response: Response,
  image: ObjectStream,
  cache: 'public' | 'private',
): Promise<void> {
  response.setHeader('content-type', image.contentType);
  response.setHeader('content-length', String(image.size));
  response.setHeader('cache-control', `${cache}, max-age=3600`);
  response.setHeader('etag', image.etag);
  response.setHeader('x-content-type-options', 'nosniff');
  if (request.fresh) {
    image.body.destroy();
    response.status(304).end();
    return;
  }
  try {
    await pipeline(image.body, response);
  } catch {
    // The viewer went away mid-image.
  }
}
