import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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
import { BankChangesService } from './bank-changes.service';
import {
  ApproveForSchool,
  BankChange,
  BankChangeListQuery,
  CreateVendor,
  RecordBankChangeAccount,
  RejectBankChange,
  DecideKyc,
  RequestKycMove,
  RevokeForSchool,
  UpdateVendor,
  Vendor,
  VendorDetail,
  VendorListQuery,
} from './marketplace.dto';
import { VENDORS_MODULE, VendorsService } from './vendors.service';

/**
 * Vendors and their KYC, for the platform console's "Vendor marketplace"
 * (S4-MKT-01). Behind cells on `marketplace_vendors` in the platform tenant:
 * R reads, W creates and edits a draft and asks for the moves a vendor's
 * onboarding makes, A makes the decisions. A school is refused whatever it
 * authors for itself, because the guard refuses every tenant but the platform.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/vendors', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class VendorsController {
  constructor(
    private readonly vendors: VendorsService,
    private readonly bankChanges: BankChangesService,
  ) {}

  @Get()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listVendors', summary: 'Every vendor, optionally in one KYC state' })
  @ApiOkResponse({ type: [Vendor] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  list(@Query() query: VendorListQuery): Promise<Vendor[]> {
    return this.vendors.list(query.state);
  }

  @Get(':id')
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getVendor', summary: 'One vendor, its KYC history and the schools it sells at' })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such vendor.' })
  read(@Param('id', ParseUUIDPipe) id: string): Promise<VendorDetail> {
    return this.vendors.read(id);
  }

  @Post()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'createVendor',
    summary: 'Add a vendor, in draft',
    description: 'Any KYC detail may be given now or later. Whoever enters them may not approve them.',
  })
  @ApiCreatedResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not a platform user holding W on marketplace_vendors.' })
  @ApiConflictResponse({ description: 'The GSTIN or the linked account is already another vendor’s.' })
  @ApiUnprocessableEntityResponse({ description: 'A GSTIN that does not carry the PAN, or another rule.' })
  create(@Body() body: CreateVendor): Promise<VendorDetail> {
    return this.vendors.create(body);
  }

  @Patch(':id')
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'updateVendor',
    summary: 'Edit a vendor; KYC details only in draft',
    description: 'The name and contact change in any state. Changing a KYC detail makes the caller its enterer.',
  })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not a platform user holding W on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such vendor.' })
  @ApiConflictResponse({ description: 'A KYC detail outside draft, or a duplicate GSTIN or linked account.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateVendor): Promise<VendorDetail> {
    return this.vendors.update(id, body);
  }

  @Post(':id/kyc/request')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'requestVendorKycMove',
    summary: 'Submit a vendor for review, withdraw it, or reopen a rejected or suspended one',
    description: 'draft→submitted, submitted→draft, rejected|suspended→draft (reason required). Audited.',
  })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not a platform user holding W on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such vendor.' })
  @ApiConflictResponse({ description: 'Not a move the state machine allows from where the vendor is.' })
  @ApiUnprocessableEntityResponse({ description: 'A reopen without a reason.' })
  request(@Param('id', ParseUUIDPipe) id: string, @Body() body: RequestKycMove): Promise<VendorDetail> {
    return this.vendors.request(id, body);
  }

  @Post(':id/kyc/decision')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'decideVendorKyc',
    summary: 'Review, approve, reject, suspend or reinstate a vendor',
    description:
      'submitted→under_review, under_review→approved|rejected, approved→suspended, suspended→approved. ' +
      'Approval needs every KYC detail (legal name, GSTIN, PAN, bank, Route linked account, a category) and a ' +
      'decider who did not enter them. Reject, suspend and reinstate need a reason. Audited.',
  })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not holding A on marketplace_vendors, or approving details one entered.' })
  @ApiNotFoundResponse({ description: 'No such vendor.' })
  @ApiConflictResponse({ description: 'Not a move the state machine allows from where the vendor is.' })
  @ApiUnprocessableEntityResponse({ description: 'KYC details missing (code kyc_incomplete), or no reason.' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: DecideKyc): Promise<VendorDetail> {
    return this.vendors.decide(id, body);
  }

  @Post(':id/schools')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'approveVendorForSchool',
    summary: 'Let an approved vendor sell at a school',
    description: 'The school then sees the vendor’s live SKUs to choose from. Audited, with the reason.',
  })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not holding A on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such vendor or school.' })
  @ApiConflictResponse({ description: 'The vendor is not approved, or is already approved for that school.' })
  approveForSchool(@Param('id', ParseUUIDPipe) id: string, @Body() body: ApproveForSchool): Promise<VendorDetail> {
    return this.vendors.approveForSchool(id, body);
  }

  @Post(':id/schools/:schoolId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'revokeVendorForSchool',
    summary: 'Stop a vendor selling at a school',
    description: 'Its SKUs leave that school’s catalogue at once; its orders there stay. Audited, with the reason.',
  })
  @ApiOkResponse({ type: VendorDetail })
  @ApiForbiddenResponse({ description: 'Not holding A on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such vendor, or not approved for that school.' })
  revokeForSchool(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Body() body: RevokeForSchool,
  ): Promise<VendorDetail> {
    return this.vendors.revokeForSchool(id, schoolId, body);
  }

  // ------------------------------------------------- bank changes (S4-MKT-02)

  @Post(':id/bank-changes/:changeId/linked-account')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'recordVendorBankChangeAccount',
    summary: 'Record the Route linked account made for a vendor’s new bank',
    description: 'Whoever records it may not approve the change. Audited.',
  })
  @ApiOkResponse({ type: BankChange })
  @ApiForbiddenResponse({ description: 'Not holding W on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such bank change for this vendor.' })
  @ApiConflictResponse({ description: 'Already decided, or lapsed.' })
  recordBankChangeAccount(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('changeId', ParseUUIDPipe) changeId: string,
    @Body() body: RecordBankChangeAccount,
  ): Promise<BankChange> {
    return this.bankChanges.recordAccount(id, changeId, body.routeAccountId);
  }

  @Post(':id/bank-changes/:changeId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'approveVendorBankChange',
    summary: 'Approve a vendor’s bank change; the vendor is paid into it from now on',
    description:
      'Neither the proposer nor whoever recorded the linked account may approve. The vendor’s bank and linked ' +
      'account change in this transaction; orders already placed keep the account they named. Audited.',
  })
  @ApiOkResponse({ type: BankChange })
  @ApiForbiddenResponse({ description: 'Not holding A, or the proposer or the recorder of the linked account.' })
  @ApiNotFoundResponse({ description: 'No such bank change for this vendor.' })
  @ApiConflictResponse({ description: 'Already decided, lapsed, or the linked account is another vendor’s.' })
  @ApiUnprocessableEntityResponse({ description: 'No linked account recorded yet (code linked_account_missing).' })
  approveBankChange(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('changeId', ParseUUIDPipe) changeId: string,
  ): Promise<BankChange> {
    return this.bankChanges.approve(id, changeId);
  }

  @Post(':id/bank-changes/:changeId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'rejectVendorBankChange', summary: 'Reject a vendor’s bank change, with a reason' })
  @ApiOkResponse({ type: BankChange })
  @ApiForbiddenResponse({ description: 'Not holding A on marketplace_vendors.' })
  @ApiNotFoundResponse({ description: 'No such bank change for this vendor.' })
  @ApiConflictResponse({ description: 'Already decided, or lapsed.' })
  rejectBankChange(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('changeId', ParseUUIDPipe) changeId: string,
    @Body() body: RejectBankChange,
  ): Promise<BankChange> {
    return this.bankChanges.reject(id, changeId, body.reason);
  }
}

/**
 * Every vendor's bank changes in one queue, for the operators who decide them
 * (S4-MKT-02). Its own path so it does not sit under a vendor id.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/vendor-bank-changes', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class VendorBankChangesController {
  constructor(private readonly bankChanges: BankChangesService) {}

  @Get()
  @RequirePlatformPermission({ module: VENDORS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listVendorBankChanges', summary: 'Vendors’ bank changes, pending by default' })
  @ApiOkResponse({ type: [BankChange] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding marketplace_vendors.' })
  list(@Query() query: BankChangeListQuery): Promise<BankChange[]> {
    return this.bankChanges.list(query.state);
  }
}
