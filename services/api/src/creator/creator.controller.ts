import { pipeline } from 'node:stream/promises';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OtpRequestedDto } from '../auth/auth.dto';
import { OTP_TTL_SECONDS } from '../auth/otp';
import { Public } from '../auth/public.decorator';
import { RequirePermission } from '../authz/permission.decorator';
import { CreatorService } from './creator.service';
import { CreatorCommission } from '../network/commission-rates.dto';
import {
  CreatorGstDto,
  CreatorOtpRequestDto,
  CreatorProfileDto,
  CreatorSignInDto,
  CreatorSignInResultDto,
  CreatorSignupDto,
  CreatorSignupResultDto,
  MarketFirebaseSignInDto,
  MarketFirebaseSignInResultDto,
  SetCreatorGstDto,
  SignInMethodsDto,
  UpdateCreatorProfileDto,
} from './creator.dto';

/** What a profile photograph may be, as a student's (S1-API-14). */
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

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

  @Post('signin/firebase')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'signInOnMarketplaceByFirebase',
    summary: 'Sign in on the marketplace with Google or an email link, to the creator or the learner account',
    description:
      'A Firebase ID token (ADR-0030, S4-PUB-26) in place of the phone code. The verified email finds the ' +
      'learner account in open learning and the creator tenant that holds it; the preferred one wins when ' +
      'it holds both, and with strict only the preferred one counts. Refusals carry a reason: firebase_off ' +
      '(503: not set up here - use a phone code), firebase_token (401: the token did not verify or proved no ' +
      'email), no_account (404: the email holds no account - offer sign-up, or a phone code with ' +
      'firebaseIdToken to add this email to the phone’s account).',
  })
  @ApiOkResponse({ type: MarketFirebaseSignInResultDto })
  @ApiBadRequestResponse({ description: 'A field is missing or malformed.' })
  @ApiUnauthorizedResponse({ description: 'reason firebase_token.' })
  @ApiNotFoundResponse({ description: 'reason no_account: no account uses this email.' })
  @ApiServiceUnavailableResponse({ description: 'reason firebase_off: Firebase is not set up on this server.' })
  signInWithFirebase(@Body() body: MarketFirebaseSignInDto, @Req() request: Request): Promise<MarketFirebaseSignInResultDto> {
    return this.creators.signInWithFirebase(body, {
      userAgent: request.header('user-agent') ?? undefined,
      ip: request.ip ?? undefined,
    });
  }

  @Get('sign-in-methods')
  @Public()
  @SkipThrottle()
  @ApiOperation({
    operationId: 'getMarketplaceSignInMethods',
    summary: 'Which ways in this server offers: the phone code, Google, an email link',
    description: 'Google and the email link are on when the server trusts a Firebase project (ADR-0030).',
  })
  @ApiOkResponse({ type: SignInMethodsDto })
  signInMethods(): SignInMethodsDto {
    return this.creators.signInMethods();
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

  @Patch('me')
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({
    operationId: 'updateCreatorMe',
    summary: 'Change the display name, bio or subjects learners see',
    description:
      'Absent fields stay as they are; a null or blank bio clears it; subjects replace the list, trimmed, ' +
      'blanks dropped and repeats folded. The legal name and GST state are not editable here: KYC and past ' +
      'bills of supply were made out from them. Audited.',
  })
  @ApiOkResponse({ type: CreatorProfileDto })
  @ApiBadRequestResponse({ description: 'Nothing to change, a blank display name, or a field too long.' })
  @ApiForbiddenResponse({ description: 'No A on creator_profile.' })
  @ApiNotFoundResponse({ description: 'No creator profile in this tenant.' })
  updateMe(@Body() body: UpdateCreatorProfileDto): Promise<CreatorProfileDto> {
    return this.creators.updateMe(body);
  }

  @Put('me/photo')
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @UseInterceptors(
    FileInterceptor('photo', { storage: memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['photo'], properties: { photo: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({
    operationId: 'setCreatorPhoto',
    summary: 'Upload or replace the creator’s photograph',
    description: 'JPEG, PNG or WebP, up to 2 MB. Replacing one removes the old object once the profile names the new one. Audited.',
  })
  @ApiOkResponse({ type: CreatorProfileDto })
  @ApiBadRequestResponse({ description: 'No photograph was sent.' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a JPEG, PNG or WebP.' })
  @ApiForbiddenResponse({ description: 'No A on creator_profile. Nothing is stored.' })
  setPhoto(
    @UploadedFile() photo: { buffer: Buffer; mimetype: string; size: number } | undefined,
  ): Promise<CreatorProfileDto> {
    if (!photo) throw new BadRequestException('No photograph was sent.');
    if (!PHOTO_TYPES.includes(photo.mimetype)) {
      throw new UnsupportedMediaTypeException('A photograph must be a JPEG, PNG or WebP.');
    }
    return this.creators.setPhoto(photo.buffer, photo.mimetype);
  }

  @Get('me/photo')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({ operationId: 'getCreatorPhoto', summary: 'The creator’s own photograph' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No photograph yet.' })
  async photo(@Req() request: Request, @Res() response: Response): Promise<void> {
    const photo = await this.creators.photo();
    response.setHeader('content-type', photo.contentType);
    response.setHeader('content-length', String(photo.size));
    response.setHeader('cache-control', 'private, max-age=300');
    response.setHeader('etag', photo.etag);
    if (request.fresh) {
      photo.body.destroy();
      response.status(304).end();
      return;
    }
    try {
      await pipeline(photo.body, response);
    } catch {
      // The client went away mid-photograph; there is nobody left to answer.
    }
  }

  @Get('commission')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'getCreatorCommission',
    summary: 'What the platform takes from a sale of each of the creator’s courses now, and why',
    description:
      'Per catalogue course: the rate, its GST, and the rule that set it - the course, the creator, its ' +
      'category or the creators’ default - with a promotion’s name and end. The checkout picks by the ' +
      'same rule, and snapshots it on each order, so a later change never reaches a sale already made.',
  })
  @ApiOkResponse({ type: CreatorCommission })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  commission(): Promise<CreatorCommission> {
    return this.creators.commission();
  }

  @Get('gst')
  @RequirePermission({ module: 'creator_profile', level: 'R' })
  @ApiOperation({
    operationId: 'getCreatorGst',
    summary: 'The creator’s GST standing: a GSTIN, the below-threshold declaration, or neither',
    description:
      'What the seller check asks of a creator besides KYC (ADR-0020), and whether a learner who buys now ' +
      'gets a tax invoice or a bill of supply.',
  })
  @ApiOkResponse({ type: CreatorGstDto })
  @ApiForbiddenResponse({ description: 'No creator_profile cell: not signed in to a creator tenant.' })
  @ApiNotFoundResponse({ description: 'No creator profile in this tenant.' })
  gst(): Promise<CreatorGstDto> {
    return this.creators.gst();
  }

  @Put('gst')
  @RequirePermission({ module: 'creator_profile', level: 'A' })
  @ApiOperation({
    operationId: 'setCreatorGst',
    summary: 'Record the creator’s GSTIN, or declare their turnover below the GST threshold',
    description:
      'One of the two. A GSTIN must be registered in the state the creator supplies from; sales are then ' +
      'tax invoices. The declaration clears any GSTIN; sales are then bills of supply with no GST, and a ' +
      'course priced with GST cannot be sold. Audited. Orders already opened keep what they were opened under.',
  })
  @ApiOkResponse({ type: CreatorGstDto })
  @ApiBadRequestResponse({ description: 'Neither or both of gstin and belowThreshold.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a valid GSTIN, or one registered in another state.' })
  @ApiForbiddenResponse({ description: 'No A on creator_profile.' })
  setGst(@Body() body: SetCreatorGstDto): Promise<CreatorGstDto> {
    return this.creators.setGst(body);
  }
}
