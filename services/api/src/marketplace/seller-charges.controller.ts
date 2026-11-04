import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiNotImplementedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { MarkChargePaid, RaiseCharges, SellerChargeView, SellerConcessionInput, SellerConcessionView, SellerPricingInput, SellerPricingView, VendorPlan } from './marketplace.dto';
import { SellerChargesService } from './seller-charges.service';
import { VENDOR_PORTAL_MODULE, VendorPortalService } from './vendor-portal.service';
import { VENDORS_MODULE } from './vendors.service';

/** What sellers pay, for the vendor super admin panel (S4-PLT-51): R reads, A decides. */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/seller-charges', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformSellerChargesController {
  constructor(private readonly charges: SellerChargesService) {}

  @Get()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listSellerCharges', summary: 'Sellers’ monthly charges, newest first' })
  @ApiQuery({ name: 'state', required: false, enum: ['due', 'paid', 'nil'] })
  @ApiOkResponse({ type: [SellerChargeView] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  list(@Query('state') state?: string): Promise<SellerChargeView[]> {
    return this.charges.list(state);
  }

  @Post('raise')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'raiseSellerCharges', summary: 'Raise a closed month’s charges', description: 'Happens by itself after each month closes. Running it again changes nothing.' })
  @ApiOkResponse({ description: 'How many were raised.' })
  @ApiConflictResponse({ description: 'That month has not ended.' })
  raise(@Body() body: RaiseCharges) {
    return this.charges.raise(body.month);
  }

  @Post(':id/paid')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'markSellerChargePaid', summary: 'Record money that reached us some other way, with its reference' })
  @ApiOkResponse({ type: SellerChargeView })
  @ApiConflictResponse({ description: 'Not due.' })
  markPaid(@Param('id', ParseUUIDPipe) id: string, @Body() body: MarkChargePaid): Promise<SellerChargeView> {
    return this.charges.markPaid(id, body);
  }

  @Get('pricing')
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getSellerPricing', summary: 'The subscription, threshold, rate and dates in force' })
  @ApiOkResponse({ type: SellerPricingView })
  pricing(): Promise<SellerPricingView> {
    return this.charges.pricing();
  }

  @Post('pricing')
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'setSellerPricing', summary: 'Change those numbers from now or a later date' })
  @ApiCreatedResponse({ type: SellerPricingView })
  setPricing(@Body() body: SellerPricingInput): Promise<SellerPricingView> {
    return this.charges.setPricing(body);
  }

  @Post('concessions')
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'grantSellerConcession', summary: 'Waive a seller’s subscription for some months, with a reason' })
  @ApiCreatedResponse({ type: SellerConcessionView })
  @ApiNotFoundResponse({ description: 'No such seller.' })
  concede(@Body() body: SellerConcessionInput): Promise<SellerConcessionView> {
    return this.charges.grantConcession(body);
  }
}

/** A seller's own plan and charges, in the vendor portal. Another seller's charge is not found. */
@ApiTags('vendor')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'vendor/plan', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class VendorPlanController {
  constructor(
    private readonly charges: SellerChargesService,
    private readonly portal: VendorPortalService,
  ) {}

  @Get()
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendorPlan', summary: 'What this seller pays, where the month stands, and its charges' })
  @ApiOkResponse({ type: VendorPlan })
  async plan(): Promise<VendorPlan> {
    const me = await this.portal.reach();
    return this.charges.plan(me.vendorId);
  }

  @Post('charges/:id/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDOR_PORTAL_MODULE, level: 'W' })
  @ApiOperation({ operationId: 'payVendorCharge', summary: 'Open a payment for one of this seller’s charges', description: 'A signed capture of the right amount is what marks it paid.' })
  @ApiOkResponse({ description: 'What the checkout needs.' })
  @ApiNotImplementedResponse({ description: 'No payment keys on this deployment. The charge stands.' })
  async pay(@Param('id', ParseUUIDPipe) id: string) {
    const me = await this.portal.reach();
    return this.charges.pay(me.vendorId, id);
  }
}
