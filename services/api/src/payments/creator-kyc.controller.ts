import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import {
  CreatorKyc,
  CreatorKycDecision,
  CreatorKycDetails,
  CreatorKycQueueQuery,
  CreatorKycReview,
  SubmitCreatorKyc,
} from './creator-kyc.dto';
import { CREATOR_KYC_MODULE, CreatorKycService } from './creator-kyc.service';

/**
 * A creator's own KYC (S4-PAY-01, ADR-0020), behind the creator preset's
 * creator_kyc cell (0157) - a row, never a check of the tenant's kind.
 */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator/kyc', version: '1' })
export class CreatorKycController {
  constructor(private readonly kyc: CreatorKycService) {}

  @Get()
  @RequirePermission({ module: 'creator_kyc', level: 'R' })
  @ApiOperation({
    operationId: 'getCreatorKyc',
    summary: 'The signed-in creator’s KYC: state, masked facts, Route’s word, and whether they can sell',
  })
  @ApiOkResponse({ type: CreatorKyc })
  @ApiForbiddenResponse({ description: 'No creator_kyc cell: not signed in to a creator tenant.' })
  @ApiNotFoundResponse({ description: 'No creator profile in this tenant.' })
  mine(): Promise<CreatorKyc> {
    return this.kyc.mine();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'creator_kyc', level: 'W' })
  @ApiOperation({
    operationId: 'submitCreatorKyc',
    summary: 'Submit PAN, legal name and bank account; opens the creator’s Route linked account',
    description:
      'Recorded as submitted; screens show the PAN masked and the account’s last four digits and IFSC, and ' +
      'the whole PAN, account number, email and address are kept sealed (0275) and sent to Route. With no ' +
      'Route keys on the deployment the submission stands and says so. Route’s steps are recorded one by ' +
      'one, so submitting again after a failure resumes rather than opening a second account. From ' +
      'active this changes the bank account: the creator is off sale until Route verifies it and the ' +
      'platform approves again. Refused when rejected or suspended.',
  })
  @ApiOkResponse({ type: CreatorKyc })
  @ApiForbiddenResponse({ description: 'No creator_kyc cell.' })
  @ApiConflictResponse({ description: 'Rejected, suspended, or a different PAN once the linked account exists.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a valid PAN.' })
  @ApiBadGatewayResponse({ description: 'Route refused; the reason is recorded and shown. Correct and submit again.' })
  @ApiServiceUnavailableResponse({ description: 'Route did not answer. Submitting again is safe.' })
  submit(@Body() body: SubmitCreatorKyc): Promise<CreatorKyc> {
    return this.kyc.submit(body);
  }

  @Post('connect')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'creator_kyc', level: 'W' })
  @ApiOperation({
    operationId: 'connectCreatorKyc',
    summary: 'Send the details already submitted to Route, without typing them again',
    description:
      'For a submission that is still waiting for Route: submitted on a deployment with no Route keys, or ' +
      'when Route did not answer. Resumes from the step that failed, like submitting again.',
  })
  @ApiOkResponse({ type: CreatorKyc })
  @ApiNotFoundResponse({ description: 'Nothing submitted yet.' })
  @ApiConflictResponse({ description: 'Not submitted, or submitted before details were kept: submit once more.' })
  @ApiBadGatewayResponse({ description: 'Route refused; the reason is recorded and shown.' })
  @ApiServiceUnavailableResponse({ description: 'Route did not answer. Connecting again is safe.' })
  connect(): Promise<CreatorKyc> {
    return this.kyc.connectMine();
  }
}

/**
 * The platform's creator KYC queue, behind creator_kyc in the platform tenant
 * (0160): R reads, A decides. Every decision is audited in the creator's
 * tenant and in the platform's.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/creators/kyc', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class CreatorKycQueueController {
  constructor(private readonly kyc: CreatorKycService) {}

  @Get()
  @RequirePlatformPermission({ module: CREATOR_KYC_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listCreatorKyc', summary: 'Creators in one KYC state; submitted by default' })
  @ApiOkResponse({ type: [CreatorKycReview] })
  @ApiForbiddenResponse({ description: 'Not a platform user holding creator_kyc.' })
  list(@Query() query: CreatorKycQueueQuery): Promise<CreatorKycReview[]> {
    return this.kyc.queue(query.state);
  }

  @Get(':id')
  @RequirePlatformPermission({ module: CREATOR_KYC_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getCreatorKycReview', summary: 'One creator’s masked KYC and Route state' })
  @ApiOkResponse({ type: CreatorKycReview })
  @ApiForbiddenResponse({ description: 'Not a platform user holding creator_kyc.' })
  @ApiNotFoundResponse({ description: 'No such entry.' })
  read(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorKycReview> {
    return this.kyc.review(id);
  }

  @Post(':id/decision')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: CREATOR_KYC_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'decideCreatorKyc',
    summary: 'Approve, ask for information, reject or suspend a creator’s KYC',
    description:
      'Approve puts the creator on sale, only once Route has activated their linked account; it also ' +
      'reinstates a suspended creator. Asking for information, rejecting and suspending need a reason the ' +
      'creator reads. Approve, ask and reject name the revision reviewed, and a newer submission refuses ' +
      'them as stale. A decision that already holds is answered as it stands and recorded as a replay.',
  })
  @ApiOkResponse({ type: CreatorKycReview })
  @ApiForbiddenResponse({ description: 'Not a platform user holding A on creator_kyc.' })
  @ApiNotFoundResponse({ description: 'No such entry.' })
  @ApiConflictResponse({ description: 'A move the state machine does not allow, or a stale revision.' })
  @ApiUnprocessableEntityResponse({ description: 'A reason or revision missing, or Route has not activated the account.' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreatorKycDecision): Promise<CreatorKycReview> {
    return this.kyc.decide(id, body);
  }

  @Post(':id/connect')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: CREATOR_KYC_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'connectCreatorKycFor',
    summary: 'Send a creator’s kept details to Route for them',
    description: 'As the creator’s own connect, audited in both trails as the operator.',
  })
  @ApiOkResponse({ type: CreatorKycReview })
  @ApiForbiddenResponse({ description: 'Not a platform user holding A on creator_kyc.' })
  @ApiNotFoundResponse({ description: 'No such entry.' })
  @ApiConflictResponse({ description: 'Not submitted, or submitted before details were kept.' })
  @ApiBadGatewayResponse({ description: 'Route refused; the reason is recorded and shown.' })
  @ApiServiceUnavailableResponse({ description: 'Route did not answer. Connecting again is safe.' })
  connect(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorKycReview> {
    return this.kyc.connectFor(id);
  }

  @Post(':id/reveal')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePlatformPermission({ module: CREATOR_KYC_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'revealCreatorKyc',
    summary: 'The creator’s whole PAN, account number, email and address',
    description:
      'For the reviewers who decide (A on creator_kyc). A POST because it is an act: audited before the ' +
      'details are opened, in the creator’s trail and the platform’s, naming who read them and never the values.',
  })
  @ApiOkResponse({ type: CreatorKycDetails })
  @ApiForbiddenResponse({ description: 'Not a platform user holding A on creator_kyc.' })
  @ApiNotFoundResponse({ description: 'No such entry.' })
  @ApiConflictResponse({ description: 'Submitted before details were kept: the creator submits once more.' })
  reveal(@Param('id', ParseUUIDPipe) id: string): Promise<CreatorKycDetails> {
    return this.kyc.reveal(id);
  }
}
