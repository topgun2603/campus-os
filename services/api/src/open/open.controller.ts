import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OtpRequestedDto } from '../auth/auth.dto';
import type { DeviceInfo } from '../auth/auth.service';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { Public } from '../auth/public.decorator';
import { currentContext } from '../database/tenant-context';
import { MinorConsentService } from './minor-consent.service';
import { OpenLearningGuard, RequireOpenCell } from './open.guard';
import { OpenLearningService } from './open.service';
import {
  AddChildDto,
  ApproveMinorConsentDto,
  ChildDto,
  ConsentCodeSentDto,
  ConsentRequestParams,
  ConsentTextDto,
  ConsentTextParams,
  DeclineMinorConsentDto,
  FamilyDto,
  MinorConsentDecisionDto,
  MinorConsentRequestDto,
  MyParentalConsentDto,
  OpenOtpRequestDto,
  OpenSignupDto,
  OpenSignupResultDto,
  WithdrawConsentDto,
  WithdrawMinorConsentDto,
  WithdrawalCodeRequestDto,
} from './open.dto';

const device = (request: Request): DeviceInfo => ({
  userAgent: request.header('user-agent') ?? undefined,
  ip: request.ip ?? undefined,
});

/**
 * Signing up with no school: the doors open to anybody.
 *
 * Rate limited by address at the enquiry form's limit, for the enquiry form's
 * reason - these are the only other routes where a stranger can make the
 * database write something. The code itself is limited per number as well, by
 * the same challenge table every sign-in uses.
 */
@ApiTags('open learning')
@Controller({ path: 'open', version: '1' })
@UseGuards(ThrottlerGuard)
export class OpenSignupController {
  constructor(private readonly open: OpenLearningService) {}

  @Get('consent-texts/:purpose')
  @Public()
  @Throttle({ default: { limit: ENQUIRY_LIMIT * 4, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'getOpenConsentText',
    summary: 'The consent wording a parent is shown now',
    description:
      'child_account before adding a child; school_link before linking to a school; ' +
      'minor_self_signup on the consent page for a learner under 18 who signed up themselves. ' +
      'The version must be echoed back with the consent.',
  })
  @ApiOkResponse({ type: ConsentTextDto })
  consentText(@Param() params: ConsentTextParams): Promise<ConsentTextDto> {
    return this.open.consentText(params.purpose);
  }

  @Post('signup/otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'requestOpenSignupCode',
    summary: 'Send a sign-up code to a phone, for open learning',
    description:
      'The ordinary one-time code, in the open learning tenant. Accepted whether or not ' +
      'the number already has an account. Limited by address and by number.',
  })
  @ApiAcceptedResponse({ type: OtpRequestedDto })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address or for this number.' })
  async requestCode(@Body() body: OpenOtpRequestDto): Promise<OtpRequestedDto> {
    await this.open.requestCode(body.phone);
    return { accepted: true, expiresInSeconds: OTP_TTL_SECONDS };
  }

  @Post('signup')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signUpWithoutSchool',
    summary: 'Sign up with a phone code, with no school',
    description:
      'An adult: creates the account and family in the open learning tenant, with the ' +
      'open_adult preset, and signs them in. A learner whose year of birth says they may be ' +
      'under 18 (ADR-0020): creates a browse-only account (open_minor_pending, no family) and ' +
      'texts parentPhone a code and a link to MARKETPLACE_ORIGIN/consent/<token>; the account ' +
      'may do more only once the parent approves, and is deleted if they decline or do not ' +
      'answer in time. Under 13 is refused before anything is written. Anybody who already ' +
      'has an account is signed in to it and nothing new is created or sent. No child is ' +
      'created here: a child needs a consent first.',
  })
  @ApiOkResponse({ type: OpenSignupResultDto })
  @ApiBadRequestResponse({ description: 'Under 18 with no parent’s phone, or the learner’s own.' })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired or already used code.' })
  @ApiUnprocessableEntityResponse({ description: 'Under 13: a parent adds them from their own account.' })
  @ApiTooManyRequestsResponse({
    description: 'Too many sign-up attempts from this address, or requests to this parent’s phone.',
  })
  @ApiServiceUnavailableResponse({ description: 'Consent links cannot be built: no MARKETPLACE_ORIGIN.' })
  signUp(@Body() body: OpenSignupDto, @Req() request: Request): Promise<OpenSignupResultDto> {
    return this.open.signUp(body, device(request));
  }
}

/**
 * A parent answering a learner's consent request, and withdrawing one
 * (S4-API-15, ADR-0020 section 4).
 *
 * Public: the parent has no account and needs none. The link's token finds
 * the request; the code texted to the parent's phone is what proves it is the
 * parent, so every route that decides anything takes one. Limited by address
 * here, and by request and by parent's phone in the service.
 *
 * Every unknown, decided and lapsed link is the same 404, and every wrong
 * code the same 401.
 */
@ApiTags('open learning')
@Controller({ path: 'open', version: '1' })
@UseGuards(ThrottlerGuard)
export class MinorConsentController {
  constructor(private readonly consents: MinorConsentService) {}

  @Get('consent-requests/:token')
  @Public()
  @Throttle({ default: { limit: ENQUIRY_LIMIT * 4, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'getMinorConsentRequest',
    summary: 'What a parent is asked to consent to, from the link in their SMS',
    description:
      'The learner’s first name and year of birth, both phones masked, when it lapses, and ' +
      'the minor_self_signup text to show in full. Nothing is decided by opening the link.',
  })
  @ApiOkResponse({ type: MinorConsentRequestDto })
  @ApiNotFoundResponse({ description: 'Unknown, already answered, or lapsed.' })
  view(@Param() params: ConsentRequestParams): Promise<MinorConsentRequestDto> {
    return this.consents.view(params.token);
  }

  @Post('consent-requests/:token/otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'sendMinorConsentCode',
    summary: 'Text the parent a new code for this request',
    description:
      'Always to the parent’s phone on the request, never to a number the caller names. ' +
      'The new code retires the old. Limited per request and per parent’s phone.',
  })
  @ApiAcceptedResponse({ type: ConsentCodeSentDto })
  @ApiNotFoundResponse({ description: 'Unknown, already answered, or lapsed.' })
  @ApiTooManyRequestsResponse({ description: 'Too many codes for this request or this phone.' })
  resend(@Param() params: ConsentRequestParams, @Req() request: Request): Promise<ConsentCodeSentDto> {
    return this.consents.resendCode(params.token, device(request));
  }

  @Post('consent-requests/:token/approve')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'approveMinorConsent',
    summary: 'The parent approves, with the code texted to them',
    description:
      'Records who (the phone the code proves, and the name given), when, the text version ' +
      'and the method, and moves the learner from browse only to open_minor. A code is good ' +
      'once; the fifth wrong guess burns it.',
  })
  @ApiOkResponse({ type: MinorConsentDecisionDto })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired, burnt or already used code.' })
  @ApiNotFoundResponse({ description: 'Unknown, already answered, or lapsed.' })
  @ApiConflictResponse({ description: 'Consent was to a text version that is not current.' })
  approve(
    @Param() params: ConsentRequestParams,
    @Body() body: ApproveMinorConsentDto,
    @Req() request: Request,
  ): Promise<MinorConsentDecisionDto> {
    return this.consents.approve(params.token, body, device(request));
  }

  @Post('consent-requests/:token/decline')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'declineMinorConsent',
    summary: 'The parent declines, with the code texted to them',
    description:
      'The learner’s account and the request are deleted at once; an audit record that it ' +
      'happened, naming no phone and no name, is all that stays.',
  })
  @ApiOkResponse({ type: MinorConsentDecisionDto })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired, burnt or already used code.' })
  @ApiNotFoundResponse({ description: 'Unknown, already answered, or lapsed.' })
  decline(
    @Param() params: ConsentRequestParams,
    @Body() body: DeclineMinorConsentDto,
    @Req() request: Request,
  ): Promise<MinorConsentDecisionDto> {
    return this.consents.decline(params.token, body.code, device(request));
  }

  @Post('consent/withdraw/otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'requestMinorConsentWithdrawalCode',
    summary: 'Text a parent a code to withdraw a consent they gave',
    description:
      'Sent only when this pair of phones has an approved consent, but accepted either way, ' +
      'so this is no way to learn who consented for whom.',
  })
  @ApiAcceptedResponse({ type: ConsentCodeSentDto })
  @ApiTooManyRequestsResponse({ description: 'Too many codes to this phone.' })
  withdrawalCode(
    @Body() body: WithdrawalCodeRequestDto,
    @Req() request: Request,
  ): Promise<ConsentCodeSentDto> {
    return this.consents.withdrawalCode(body, device(request));
  }

  @Post('consent/withdraw')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'withdrawMinorConsent',
    summary: 'A parent withdraws their consent, with the code texted to them',
    description:
      'The consent is stamped withdrawn (never deleted) and the learner returns to browse ' +
      'only, pending again: approved again, or deleted when it lapses.',
  })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'No such consent, or a wrong, expired or used code.' })
  withdraw(@Body() body: WithdrawMinorConsentDto, @Req() request: Request): Promise<void> {
    return this.consents.withdraw(body, device(request));
  }
}

/** A learner's own view of their parent's consent. */
@ApiTags('open learning')
@Controller({ path: 'open/consent', version: '1' })
@UseGuards(OpenLearningGuard, ThrottlerGuard)
export class MyParentalConsentController {
  constructor(private readonly consents: MinorConsentService) {}

  @Get()
  @SkipThrottle()
  @RequireOpenCell({ module: 'open_catalogue', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyParentalConsent',
    summary: 'Whether this learner’s parent has approved',
    description: 'not_needed for an adult; pending or approved for a learner under 18.',
  })
  @ApiOkResponse({ type: MyParentalConsentDto })
  mine(): Promise<MyParentalConsentDto> {
    return this.consents.mine(userId());
  }

  /*
   * Behind the browse cell, which a pending learner holds, because asking a
   * parent again is the one thing a browse-only account must be able to do:
   * it is the way out of browse only, and it writes nothing about the learner.
   */
  @Post('remind')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @RequireOpenCell({ module: 'open_catalogue', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'remindParentToConsent',
    summary: 'Text the parent the consent link and a code again',
    description:
      'For a lost SMS, or a withdrawn consent the learner wants reconsidered. A new link: the ' +
      'old one stops working. Limited per request and per parent’s phone.',
  })
  @ApiAcceptedResponse({ type: ConsentCodeSentDto })
  @ApiForbiddenResponse({ description: 'Nothing waiting on a parent.' })
  @ApiTooManyRequestsResponse({ description: 'Too many codes for this request or this phone.' })
  remind(): Promise<ConsentCodeSentDto> {
    return this.consents.remind(userId());
  }
}

/** A family's own household, for a parent signed into open learning. */
@ApiTags('open learning')
@Controller({ path: 'open', version: '1' })
@UseGuards(OpenLearningGuard)
export class OpenFamilyController {
  constructor(private readonly open: OpenLearningService) {}

  @RequireOpenCell({ module: 'open_family', level: 'R' })
  @Get('family')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getOpenFamily', summary: 'This parent’s family and children' })
  @ApiOkResponse({ type: FamilyDto })
  @ApiForbiddenResponse({ description: 'Not signed into open learning.' })
  family(): Promise<FamilyDto> {
    return this.open.family(userId());
  }

  @RequireOpenCell({ module: 'open_family', level: 'W' })
  @Post('children')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addOpenChild',
    summary: 'Add a child, with the parent’s consent',
    description:
      'Records the consent - who, for which child, when, to which text version - and ' +
      'then the child, in one transaction. Without a consent to the current text, ' +
      'nothing is written. A repeated idempotency key returns the child it already ' +
      'made (200) rather than adding another (201).',
  })
  @ApiCreatedResponse({ type: ChildDto })
  @ApiOkResponse({ type: ChildDto, description: 'A replay; the child already existed.' })
  @ApiConflictResponse({ description: 'Consent was to a text version that is not current.' })
  async addChild(
    @Body() body: AddChildDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ChildDto> {
    const { child, replayed } = await this.open.addChild(userId(), body, device(request));
    response.status(replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return child;
  }

  @RequireOpenCell({ module: 'open_family', level: 'W' })
  @Post('children/:id/withdraw-consent')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawOpenChildConsent',
    summary: 'Withdraw consent for a child, removing their profile',
    description: 'The consent record stays, marked withdrawn. The profile is removed.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such child in this family.' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WithdrawConsentDto,
  ): Promise<void> {
    return this.open.withdrawConsent(userId(), id, body.reason);
  }
}

function userId(): string {
  const id = currentContext()?.userId;
  if (!id) throw new UnauthorizedException('Sign-in required.');
  return id;
}
