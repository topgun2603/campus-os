import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { AuthService } from './auth.service';
import type { DeviceInfo } from './auth.service';
import type { AccessTokenClaims } from './tokens.service';
import { OTP_TTL_SECONDS } from './otp';
import { Public } from './public.decorator';
import { TwoFactorService } from './two-factor.service';
import { AllowWhileActingAs } from '../authz/acting-as.policy';
import {
  MeDto,
  OtpRequestedDto,
  PasswordLoginDto,
  RefreshDto,
  RequestOtpDto,
  TokenPairDto,
  TwoFactorChallengeDto,
  TwoFactorCodeDto,
  TwoFactorEnrolledDto,
  TwoFactorSetupDto,
  VerifyOtpDto,
  FirebaseSignInDto,
} from './auth.dto';

@ApiTags('auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(private readonly auth: AuthService,
    private readonly twoFactor: TwoFactorService) {}

  /** Recorded on the session so a person can recognise their own devices. */
  private device(request: Request): DeviceInfo {
    return {
      userAgent: request.header('user-agent') ?? undefined,
      ip: request.ip ?? undefined,
      // Whichever CDN is in front says this; a request with neither header has no country.
      country: request.header('cloudfront-viewer-country') ?? request.header('cf-ipcountry') ?? undefined,
    };
  }

  @Public()
  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'requestOtp',
    summary: 'Send a one-time code to a phone number',
    description:
      'Accepted whether or not the number belongs to a user of this school. Answering ' +
      'differently would let a stranger ask who attends. Codes expire in five minutes, ' +
      'allow five attempts, and are limited to three per number per quarter of an hour.',
  })
  @ApiOkResponse({ type: OtpRequestedDto })
  @ApiTooManyRequestsResponse({ description: 'Too many codes requested for this number.' })
  async requestOtp(@Body() body: RequestOtpDto): Promise<OtpRequestedDto> {
    await this.auth.requestOtp(body.tenantSlug, body.phone);
    return { accepted: true, expiresInSeconds: OTP_TTL_SECONDS };
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'verifyOtp', summary: 'Exchange a one-time code for tokens' })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Wrong, expired or already used code.' })
  verifyOtp(@Body() body: VerifyOtpDto, @Req() request: Request): Promise<TokenPairDto> {
    return this.auth.verifyOtp(body.tenantSlug, body.phone, body.code, this.device(request));
  }

  @Public()
  @Post('firebase')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'signInWithFirebase',
    summary: 'Sign in with a Firebase ID token',
    description:
      'Phone code, email link or Google, proved by Firebase; matched to this school by phone or verified email (ADR-0030).',
  })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Sign-in failed.' })
  signInWithFirebase(@Body() body: FirebaseSignInDto, @Req() request: Request): Promise<TokenPairDto> {
    return this.auth.signInWithFirebase(body.tenantSlug, body.idToken, this.device(request));
  }

  @Public()
  @Post('password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'signInWithPassword',
    summary: 'Sign in with an email address and password',
    description: 'For staff. Locks for fifteen minutes after ten consecutive failures.',
  })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Sign-in failed.' })
  signInWithPassword(@Body() body: PasswordLoginDto, @Req() request: Request): Promise<TokenPairDto> {
    return this.auth.loginWithPassword(
      body.tenantSlug,
      body.email,
      body.password,
      this.device(request),
    );
  }

  @Public()
  @Post('two-factor/setup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'startTwoFactorSetup', summary: 'The secret for an authenticator app, the first time a platform operator signs in (S4-PLT-46)' })
  @ApiOkResponse({ type: TwoFactorSetupDto })
  @ApiUnauthorizedResponse({ description: 'The sign-in has expired.' })
  startTwoFactorSetup(@Body() body: TwoFactorChallengeDto): Promise<TwoFactorSetupDto> {
    return this.twoFactor.enrol(body.challenge);
  }

  @Public()
  @Post('two-factor/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'confirmTwoFactorSetup', summary: 'The first code proves the app is set up: a session, and recovery codes shown once' })
  @ApiOkResponse({ type: TwoFactorEnrolledDto })
  @ApiUnauthorizedResponse({ description: 'Wrong code, or the sign-in has expired.' })
  confirmTwoFactorSetup(@Body() body: TwoFactorCodeDto, @Req() request: Request): Promise<TwoFactorEnrolledDto> {
    return this.twoFactor.confirm(body.challenge, body.code, this.device(request));
  }

  @Public()
  @Post('two-factor/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'verifyTwoFactor', summary: 'Finish a platform operator\u2019s sign-in with a code from the app or a recovery code' })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Wrong code, or the sign-in has expired.' })
  verifyTwoFactor(@Body() body: TwoFactorCodeDto, @Req() request: Request): Promise<TokenPairDto> {
    return this.twoFactor.verify(body.challenge, body.code, this.device(request));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'refreshTokens',
    summary: 'Exchange a refresh token for a new pair',
    description:
      'Single use. The presented token is revoked and a new one issued. Presenting one ' +
      'that has already been used revokes every session for that user, because at that ' +
      'point there is no way to tell the real client from a thief.',
  })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Unknown, expired or already used refresh token.' })
  refresh(@Body() body: RefreshDto, @Req() request: Request): Promise<TokenPairDto> {
    return this.auth.refresh(body.refreshToken, this.device(request));
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  // The way an acting-as session ends from the inside (S4-PLT-03).
  @AllowWhileActingAs()
  @ApiOperation({
    operationId: 'signOut',
    summary: 'Revoke the current session',
    description:
      'Inside a platform operator’s session in a school - acting as a user, or a whole-school ' +
      'support session - this ends that session’s grant, in the school’s own audit trail.',
  })
  async signOut(@Req() request: Request): Promise<void> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    if (!claims) throw new UnauthorizedException('Sign-in required.');
    if (claims.imp) {
      await this.auth.endImpersonation(claims.tid, claims.imp.grant, claims.imp.by);
      return;
    }
    await this.auth.logout(claims.tid, claims.sid, claims.sub);
  }

  @Get('me')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCurrentUser',
    summary: 'Who the current token belongs to',
    description: 'Read from the token, not the database - there is nothing here it does not carry.',
  })
  @ApiOkResponse({ type: MeDto })
  me(@Req() request: Request): MeDto {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return {
      userId: claims.sub,
      tenantId: claims.tid,
      name: claims.name,
      branches: claims.branches,
      roles: claims.roles ?? [],
    };
  }
}
