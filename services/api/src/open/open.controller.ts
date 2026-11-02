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
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OtpRequestedDto } from '../auth/auth.dto';
import type { DeviceInfo } from '../auth/auth.service';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { Public } from '../auth/public.decorator';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard, RequireOpenCell } from './open.guard';
import { OpenLearningService } from './open.service';
import {
  AddChildDto,
  ChildDto,
  ConsentTextDto,
  ConsentTextParams,
  FamilyDto,
  OpenFirebaseSignupDto,
  OpenOtpRequestDto,
  OpenSignupDto,
  OpenSignupResultDto,
  WithdrawConsentDto,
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
      'child_account before adding a child; school_link before linking to a school. ' +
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
      'Adults only (ADR-0020 section 4, as amended): a parent, an adult learner or a teacher. ' +
      'adultConfirmed must be true - the form’s one required "I am 18 or older. Parents add ' +
      'their children after signing up." - and is recorded, with its text version, in the ' +
      'sign-up’s audit event. Creates the account and family in the open learning tenant, ' +
      'with the open_adult preset, and signs them in. Anybody who already has an account is ' +
      'signed in to it and nothing new is created. A child never signs up: a parent adds ' +
      'them from their own account, and that needs a consent first.',
  })
  @ApiOkResponse({ type: OpenSignupResultDto })
  @ApiBadRequestResponse({ description: 'A malformed body, adultConfirmed missing among them.' })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired or already used code.' })
  @ApiUnprocessableEntityResponse({
    description: 'adultConfirmed is not true: only adults sign up; a parent adds their children.',
  })
  @ApiTooManyRequestsResponse({ description: 'Too many sign-up attempts from this address.' })
  signUp(@Body() body: OpenSignupDto, @Req() request: Request): Promise<OpenSignupResultDto> {
    return this.open.signUp(body, device(request));
  }

  @Post('signup/firebase')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signUpWithoutSchoolByFirebase',
    summary: 'Sign up with Google or an email link, with no school',
    description:
      'As signup, with a Firebase ID token in place of the phone code (ADR-0030, S4-PUB-26): the account is ' +
      'made with the verified email and no phone. Adults only, the confirmation recorded; an email that ' +
      'already has an account is signed in to it and nothing new is made. Refusals carry a reason: ' +
      'firebase_off (503: not set up here - use a phone code), firebase_token (401: the token did not ' +
      'verify or proved no email), disabled (403).',
  })
  @ApiOkResponse({ type: OpenSignupResultDto })
  @ApiBadRequestResponse({ description: 'A malformed body, adultConfirmed missing among them.' })
  @ApiUnauthorizedResponse({ description: 'reason firebase_token: the token did not verify, or proved no email.' })
  @ApiForbiddenResponse({ description: 'reason disabled: the email’s account is closed.' })
  @ApiUnprocessableEntityResponse({ description: 'adultConfirmed is not true: only adults sign up.' })
  @ApiTooManyRequestsResponse({ description: 'Too many sign-up attempts from this address.' })
  signUpWithFirebase(@Body() body: OpenFirebaseSignupDto, @Req() request: Request): Promise<OpenSignupResultDto> {
    return this.open.signUpWithFirebase(body, device(request));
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
