import { Body, Controller, ForbiddenException, HttpCode, HttpStatus, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { AuthService } from './auth.service';
import { ChangeMyPasswordDto } from './auth.dto';
import type { AccessTokenClaims } from './tokens.service';

/**
 * A person's own password (S4-API-66): /v1/me/password, beside the rest of
 * /v1/me. In the auth module because it is the credential the sign-in reads.
 *
 * No @RequirePermission: it is about the caller themselves, at a school or
 * on the platform, whatever they hold.
 */
@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class MyPasswordController {
  constructor(private readonly auth: AuthService) {}

  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'changeMyPassword',
    summary: 'Change your own password',
    description:
      'The current password and a new one of at least ten characters. A login with no password yet - one that ' +
      'signs in by phone code or Google - may set its first with `current` left out. Every other session of ' +
      'yours ends; this one stays signed in. Wrong guesses count towards the same fifteen-minute lock as ' +
      'signing in. Audited, without either password.',
  })
  @ApiNoContentResponse({ description: 'Changed.' })
  @ApiUnauthorizedResponse({ description: 'Sign-in required.' })
  @ApiForbiddenResponse({
    description: '`not_while_supporting`: a platform operator’s session in the school is not the person’s own.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      '`wrong_current`: not the current password (or left out when there is one), or locked after too many. ' +
      '`too_short`: under ten characters. `same`: the new one is the current one.',
  })
  async change(@Body() body: ChangeMyPasswordDto, @Req() request: Request): Promise<void> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    if (!claims || !currentContext()) throw new UnauthorizedException('Sign-in required.');
    // Acting as somebody, or a whole-school support session: the password is
    // the person's own act, never the operator's in their name.
    if (claims.imp) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'not_while_supporting',
        message: 'A password is changed by its owner, not in a support session.',
      });
    }
    await this.auth.changePassword({
      userId: claims.sub,
      sessionId: claims.sid,
      current: body.current,
      next: body.next,
    });
  }
}
