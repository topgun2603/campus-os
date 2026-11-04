import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { VendorSignUpCodeDto, VendorSignUpDto, VendorSignUpResultDto } from './marketplace.dto';
import { VendorSignUpService } from './vendor-signup.service';
import { OtpRequestedDto } from '../auth/auth.dto';
import { Public } from '../auth/public.decorator';

/** A seller's own way in (S4-API-48). Everything after it is /v1/vendor behind the portal's permission. */
@ApiTags('vendor-portal')
@Controller({ path: 'vendor/sign-up', version: '1' })
@UseGuards(ThrottlerGuard)
export class VendorSignUpController {
  constructor(private readonly signUps: VendorSignUpService) {}

  @Post('otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'requestVendorSignUpCode',
    summary: 'Send a sign-up code to a seller’s phone',
    description: 'Accepted whether or not the number already has an account. Limited by address and by number.',
  })
  @ApiAcceptedResponse({ type: OtpRequestedDto })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address or for this number.' })
  async requestCode(@Body() body: VendorSignUpCodeDto): Promise<OtpRequestedDto> {
    await this.signUps.requestCode(body.phone);
    return { accepted: true, expiresInSeconds: OTP_TTL_SECONDS };
  }

  @Post()
  @Public()
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signUpAsVendor',
    summary: 'A seller signs up, with a phone code or a Firebase proof',
    description:
      'Creates the vendor in KYC draft, the person, the link and the vendor role in one transaction, and signs in. ' +
      'A seller who already has a vendor is signed in and nothing is changed. Refusals carry a reason: ' +
      'firebase_off (503), firebase_token (401), account_taken (409: another platform role, or a revoked seller), disabled (403).',
  })
  @ApiCreatedResponse({ type: VendorSignUpResultDto })
  @ApiUnauthorizedResponse({ description: 'A wrong code, or a Firebase token that proves nothing verified.' })
  @ApiForbiddenResponse({ description: 'This account has been closed.' })
  @ApiConflictResponse({ description: 'These details cannot open a seller account.' })
  @ApiServiceUnavailableResponse({ description: 'Firebase is not set up on this server. Use a phone code.' })
  @ApiTooManyRequestsResponse({ description: 'Too many sign-up attempts from this address.' })
  signUp(@Body() body: VendorSignUpDto, @Req() request: Request): Promise<VendorSignUpResultDto> {
    return this.signUps.signUp(body, { userAgent: request.header('user-agent') ?? undefined, ip: request.ip ?? undefined });
  }
}
