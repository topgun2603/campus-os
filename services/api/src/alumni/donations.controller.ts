import { Body, Controller, Get, Header, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import { caller } from './alumni.controller';
import { DonationsService } from './donations.service';
import {
  CampaignList,
  CampaignParams,
  CampaignView,
  CloseCampaign,
  CreateCampaign,
  DonationCheckout,
  DonationListQuery,
  DonationPage,
  DonationParams,
  DonationsCampusQuery,
  DonationsOverview,
  DonationView,
  Form10bdExport,
  Form10bdQuery,
  ReceiptView,
  RecordDonation,
  RefundDonation,
  RegistrationAnswer,
  SetRegistration,
  StartDonationCheckout,
} from './donations.dto';

/**
 * Donations (S4-API-10). See DonationsService for the rules.
 *
 * `donations` is a money module: every route declares `unscoped`, so only a
 * grant that names no scope - the whole school or a whole campus - reaches
 * it, and a parent's grant, narrowed to their own children, reaches none.
 * R reads; W records a donation received by hand, opens an online one and
 * adds a campaign; A refunds, closes a campaign and records the 80G
 * registration. A donor's PAN is whole only for the finance permission.
 */
@ApiTags('donations')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'donations', version: '1' })
export class DonationsController {
  constructor(private readonly donations: DonationsService) {}

  @Get('overview')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getDonationsOverview', summary: 'Raised this financial year, donors, open campaigns, pending' })
  @ApiOkResponse({ type: DonationsOverview })
  @ApiForbiddenResponse({ description: 'No read access to donations through a grant with no scope.' })
  overview(@Query() query: DonationsCampusQuery, @Req() request: Request): Promise<DonationsOverview> {
    const { tenantId, userId } = caller(request);
    return this.donations.overview(tenantId, userId, query);
  }

  @Get('registration')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getDonationRegistration', summary: 'The school’s 80G registration and its validity' })
  @ApiOkResponse({ type: RegistrationAnswer })
  @ApiForbiddenResponse({ description: 'No read access to donations.' })
  registration(@Req() request: Request): Promise<RegistrationAnswer> {
    const { tenantId, userId } = caller(request);
    return this.donations.registration(tenantId, userId);
  }

  @Put('registration')
  @RequirePermission({ module: 'donations', level: 'A', unscoped: true })
  @ApiOperation({
    operationId: 'setDonationRegistration',
    summary: 'Record the school’s 80G registration number and validity',
    description: 'Receipts already issued keep the registration they were issued under. Audited.',
  })
  @ApiOkResponse({ type: RegistrationAnswer })
  @ApiBadRequestResponse({ description: 'A PAN or registration number that is not one, or a window that ends before it starts.' })
  @ApiForbiddenResponse({ description: 'Not donations A.' })
  setRegistration(@Body() body: SetRegistration, @Req() request: Request): Promise<RegistrationAnswer> {
    const { tenantId, userId } = caller(request);
    return this.donations.setRegistration(tenantId, userId, body);
  }

  @Get('campaigns')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listDonationCampaigns', summary: 'Campaigns with what each has raised and from how many donors' })
  @ApiOkResponse({ type: CampaignList })
  @ApiForbiddenResponse({ description: 'No read access to donations.' })
  campaigns(@Query() query: DonationsCampusQuery, @Req() request: Request): Promise<CampaignList> {
    const { tenantId, userId } = caller(request);
    return this.donations.campaigns(tenantId, userId, query);
  }

  @Post('campaigns')
  @RequirePermission({ module: 'donations', level: 'W', unscoped: true, branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'createDonationCampaign', summary: 'Open a campaign', description: 'Audited.' })
  @ApiCreatedResponse({ type: CampaignView })
  @ApiConflictResponse({ description: 'The campus already has a campaign with that name.' })
  @ApiForbiddenResponse({ description: 'Not donations W, or a campus the caller does not reach.' })
  createCampaign(@Body() body: CreateCampaign, @Req() request: Request): Promise<CampaignView> {
    const { tenantId, userId } = caller(request);
    return this.donations.createCampaign(tenantId, userId, body);
  }

  @Post('campaigns/:campaignId/close')
  @RequirePermission({ module: 'donations', level: 'A', unscoped: true })
  @ApiOperation({ operationId: 'closeDonationCampaign', summary: 'Close a campaign', description: 'One-way. Audited.' })
  @ApiCreatedResponse({ type: CampaignView })
  @ApiConflictResponse({ description: 'Already closed.' })
  @ApiForbiddenResponse({ description: 'Not donations A, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such campaign at this school.' })
  closeCampaign(@Param() params: CampaignParams, @Body() body: CloseCampaign, @Req() request: Request): Promise<CampaignView> {
    const { tenantId, userId } = caller(request);
    return this.donations.closeCampaign(tenantId, userId, params.campaignId, body);
  }

  @Get()
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({
    operationId: 'listDonations',
    summary: 'Donations, newest first, each with its receipt',
    description: 'The donor’s PAN is masked unless the caller holds invoicing_payments R through a grant with no scope.',
  })
  @ApiOkResponse({ type: DonationPage })
  @ApiForbiddenResponse({ description: 'No read access to donations.' })
  list(@Query() query: DonationListQuery, @Req() request: Request): Promise<DonationPage> {
    const { tenantId, userId } = caller(request);
    return this.donations.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({ module: 'donations', level: 'W', unscoped: true })
  @ApiOperation({
    operationId: 'recordDonation',
    summary: 'Record a donation received by cash, cheque or bank transfer, and issue its receipt',
    description:
      'Receipted at once from the campus’s gap-free series. Cash above Rs 2,000 is receipted without 80G and the ' +
      'receipt says why. An 80G donation above Rs 2,000 needs the donor’s PAN. The same idempotency key twice is ' +
      'one donation and one receipt. Audited.',
  })
  @ApiCreatedResponse({ type: DonationView })
  @ApiBadRequestResponse({ description: 'An invalid PAN, a cheque with no number, or a day still to come.' })
  @ApiUnprocessableEntityResponse({ description: 'An 80G donation above the threshold with no PAN.' })
  @ApiConflictResponse({ description: 'The campaign is closed, or the key was used for a different donation.' })
  @ApiForbiddenResponse({ description: 'Not donations W, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such campaign or alumnus.' })
  record(@Body() body: RecordDonation, @Req() request: Request): Promise<DonationView> {
    const { tenantId, userId } = caller(request);
    return this.donations.record(tenantId, userId, body);
  }

  @Post('checkout')
  @RequirePermission({ module: 'donations', level: 'W', unscoped: true })
  @ApiOperation({
    operationId: 'startDonationCheckout',
    summary: 'Open an online donation: an order to the school’s own linked account',
    description:
      'The money goes to the school’s Route linked account with no platform leg. The receipt is issued when the ' +
      'signed webhook says the money arrived, never because a browser said so. Audited.',
  })
  @ApiCreatedResponse({ type: DonationCheckout })
  @ApiUnprocessableEntityResponse({ description: 'No active linked account, or an 80G donation above the threshold with no PAN.' })
  @ApiConflictResponse({ description: 'The campaign is closed, or this key already opened a checkout.' })
  @ApiServiceUnavailableResponse({ description: 'The aggregator gave no order. Nothing was charged.' })
  @ApiForbiddenResponse({ description: 'Not donations W, or a campus the caller does not reach.' })
  checkout(@Body() body: StartDonationCheckout, @Req() request: Request): Promise<DonationCheckout> {
    const { tenantId, userId } = caller(request);
    return this.donations.checkout(tenantId, userId, body);
  }

  @Get('form-10bd')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({
    operationId: 'getForm10bdData',
    summary: 'Form 10BD data for a financial year',
    description:
      'One row per donor, donation type and mode, of the 80G receipts in force. Carries whole PANs, so it also needs ' +
      'invoicing_payments R through a grant with no scope. Data only: the school files it on the portal.',
  })
  @ApiOkResponse({ type: Form10bdExport })
  @ApiForbiddenResponse({ description: 'No donations R, or no finance permission.' })
  form10bd(@Query() query: Form10bdQuery, @Req() request: Request): Promise<Form10bdExport> {
    const { tenantId, userId } = caller(request);
    return this.donations.form10bd(tenantId, userId, query.financialYear);
  }

  @Get('form-10bd/csv')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @Header('cache-control', 'no-store')
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'downloadForm10bdCsv',
    summary: 'Form 10BD data as CSV, in the form’s column order',
    description: 'Finance permission only, as the JSON. Every download is audited.',
  })
  @ApiOkResponse({ description: 'text/csv' })
  @ApiForbiddenResponse({ description: 'No donations R, or no finance permission.' })
  async form10bdCsv(@Query() query: Form10bdQuery, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId, userId } = caller(request);
    const csv = await this.donations.form10bdCsv(tenantId, userId, query.financialYear);
    response
      .status(200)
      .type('text/csv; charset=utf-8')
      .setHeader('content-disposition', `attachment; filename="form-10bd-${query.financialYear}.csv"`)
      .send(csv);
  }

  @Get(':donationId')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getDonation', summary: 'One donation and its receipt' })
  @ApiOkResponse({ type: DonationView })
  @ApiForbiddenResponse({ description: 'No read access to donations.' })
  @ApiNotFoundResponse({ description: 'No such donation at a campus the caller reaches.' })
  get(@Param() params: DonationParams, @Req() request: Request): Promise<DonationView> {
    const { tenantId, userId } = caller(request);
    return this.donations.get(tenantId, userId, params.donationId);
  }

  @Get(':donationId/receipt')
  @RequirePermission({ module: 'donations', level: 'R', unscoped: true })
  @ApiOperation({
    operationId: 'getDonationReceipt',
    summary: 'A donation’s receipt, as the donor’s copy prints it',
    description: 'The 80G registration and validity it was issued under, the PAN masked, the amount in words and the mode.',
  })
  @ApiOkResponse({ type: ReceiptView })
  @ApiForbiddenResponse({ description: 'No read access to donations.' })
  @ApiNotFoundResponse({ description: 'No such donation, or it has not been received.' })
  receipt(@Param() params: DonationParams, @Req() request: Request): Promise<ReceiptView> {
    const { tenantId, userId } = caller(request);
    return this.donations.receipt(tenantId, userId, params.donationId);
  }

  @Post(':donationId/refund')
  @RequirePermission({ module: 'donations', level: 'A', unscoped: true })
  @ApiOperation({
    operationId: 'refundDonation',
    summary: 'Give a donation back and cancel its receipt with a note',
    description:
      'Online: refunded from the school’s linked account at the aggregator first. The receipt keeps its number, ' +
      'marked cancelled with the note. Audited. Not repeatable.',
  })
  @ApiCreatedResponse({ type: DonationView })
  @ApiBadRequestResponse({ description: 'No note.' })
  @ApiConflictResponse({ description: 'Already refunded, or never received.' })
  @ApiForbiddenResponse({ description: 'Not donations A, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such donation at this school.' })
  refund(@Param() params: DonationParams, @Body() body: RefundDonation, @Req() request: Request): Promise<DonationView> {
    const { tenantId, userId } = caller(request);
    return this.donations.refund(tenantId, userId, params.donationId, body);
  }
}
