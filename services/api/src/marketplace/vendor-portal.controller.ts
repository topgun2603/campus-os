import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  BankChange,
  OrderMove,
  ProposeBankChange,
  SkuInput,
  SkuPatch,
  VendorKyc,
  VendorKycInput,
  VendorKycMove,
  VendorOrder,
  VendorPayouts,
  VendorSku,
} from './marketplace.dto';
import { VENDOR_PORTAL_MODULE, VendorPortalService } from './vendor-portal.service';

const NOT_A_VENDOR = 'Not holding vendor_portal at this level, or acting for no vendor.';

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
  constructor(private readonly portal: VendorPortalService) {}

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
    summary: 'Accept, dispatch or deliver one of the caller’s vendor’s orders',
    description:
      'paid→accepted, accepted→shipped, shipped→delivered. A suspended vendor accepts nothing new. ' +
      'The vendor’s leg stays on hold until the order ships (ADR-0022). Audited in the school’s own trail.',
  })
  @ApiOkResponse({ type: VendorOrder })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Not this vendor’s order - another vendor’s is not found.' })
  @ApiConflictResponse({ description: 'Not the next move from where the order is, or a suspended vendor accepting.' })
  moveOrder(@Param('id', ParseUUIDPipe) id: string, @Body() body: OrderMove): Promise<VendorOrder> {
    return this.portal.moveOrder(id, body);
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

  @Patch('skus/:id')
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'updateVendorSku',
    summary: 'Edit or retire a SKU',
    description: 'A new price applies to the next order; orders already placed keep theirs. There is no delete.',
  })
  @ApiOkResponse({ type: VendorSku })
  @ApiForbiddenResponse({ description: NOT_A_VENDOR })
  @ApiNotFoundResponse({ description: 'Not this vendor’s SKU - another vendor’s is not found.' })
  updateSku(@Param('id', ParseUUIDPipe) id: string, @Body() body: SkuPatch): Promise<VendorSku> {
    return this.portal.updateSku(id, body);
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
