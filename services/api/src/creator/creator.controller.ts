import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OtpRequestedDto } from '../auth/auth.dto';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { Public } from '../auth/public.decorator';
import { RequirePermission } from '../authz/permission.decorator';
import { CreatorService } from './creator.service';
import {
  CreatorOtpRequestDto,
  CreatorProfileDto,
  CreatorSignInDto,
  CreatorSignInResultDto,
  CreatorSignupDto,
  CreatorSignupResultDto,
} from './creator.dto';

/**
 * Signing up as a creator (S4-API-13, ADR-0020): open to anybody with a
 * phone, so rate limited by address at the enquiry form's limit, as the open
 * learning sign-up is (S3-API-09). The code is limited per number as well, by
 * the challenge table every sign-in uses.
 */
@ApiTags('creator')
@Controller({ path: 'creator', version: '1' })
@UseGuards(ThrottlerGuard)
export class CreatorSignupController {
  constructor(private readonly creators: CreatorService) {}

  @Post('signup/otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'requestCreatorSignupCode',
    summary: 'Send a sign-up code to a phone, to become a creator',
    description:
      'The ordinary one-time code. Accepted whether or not the number already has an account. ' +
      'Limited by address and by number.',
  })
  @ApiAcceptedResponse({ type: OtpRequestedDto })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address or for this number.' })
  async requestCode(@Body() body: CreatorOtpRequestDto): Promise<OtpRequestedDto> {
    await this.creators.requestCode(body.phone);
    return { accepted: true, expiresInSeconds: OTP_TTL_SECONDS };
  }

  @Post('signup')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signUpAsCreator',
    summary: 'Sign up as a creator with a phone code, with no school',
    description:
      'Opens the creator’s own tenant - a campus, the account, the creator preset and the profile - ' +
      'and signs in to it. A phone that already has a creator tenant is signed in to it and nothing ' +
      'is changed. A phone that is a member of a school keeps that membership; this is a second one, ' +
      'signed in to by its own tenant slug.',
  })
  @ApiOkResponse({ type: CreatorSignupResultDto })
  @ApiBadRequestResponse({ description: 'A field is missing or malformed, or the state code is unknown.' })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired or already used code.' })
  @ApiTooManyRequestsResponse({ description: 'Too many sign-up attempts from this address.' })
  signUp(@Body() body: CreatorSignupDto, @Req() request: Request): Promise<CreatorSignupResultDto> {
    return this.creators.signUp(body, {
      userAgent: request.header('user-agent') ?? undefined,
      ip: request.ip ?? undefined,
    });
  }

  @Post('signin')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'signInOnMarketplace',
    summary: 'Sign in on the marketplace with a code, to the creator account or the learner account',
    description:
      'The code is the one asked for in the open learning tenant (auth/otp/request with its slug). It is ' +
      'spent there, and only then is the phone’s creator tenant looked up - nobody can ask which creator ' +
      'a phone is without its code. A phone holding both accounts gets the one it prefers (creator by ' +
      'default); a phone holding one gets that one. A phone holding neither is answered as a wrong code.',
  })
  @ApiOkResponse({ type: CreatorSignInResultDto })
  @ApiBadRequestResponse({ description: 'A field is missing or malformed.' })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired or used code, or no account for this phone.' })
  signIn(@Body() body: CreatorSignInDto, @Req() request: Request): Promise<CreatorSignInResultDto> {
    return this.creators.signIn(body, {
      userAgent: request.header('user-agent') ?? undefined,
      ip: request.ip ?? undefined,
    });
  }
}

/** The signed-in creator's own profile, behind the preset's creator_profile cell. */
@ApiTags('creator')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'creator', version: '1' })
export class CreatorProfileController {
  constructor(private readonly creators: CreatorService) {}

  @Get('me')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({ operationId: 'getCreatorMe', summary: 'The signed-in creator’s profile' })
  @ApiOkResponse({ type: CreatorProfileDto })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  @ApiNotFoundResponse({ description: 'No creator profile in this tenant.' })
  me(): Promise<CreatorProfileDto> {
    return this.creators.me();
  }
}
