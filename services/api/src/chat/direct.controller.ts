import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ChatDirectService } from './direct.service';
import { ChatDirectResult, OpenChatDirect } from './direct.dto';

/**
 * Opening a one-to-one with a contact (S3-API-29).
 *
 * Its own controller, as the contacts routes are, so it can change on its own
 * branch. smart_lms R: the authority to open a particular line is the
 * relationship chat_contacts() finds, not the module level - the same reason
 * posting is R.
 */
@ApiTags('chat')
@Controller({ path: 'chat', version: '1' })
export class ChatDirectController {
  constructor(private readonly direct: ChatDirectService) {}

  @Post('direct')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openChatDirect',
    summary: 'Open (or return) my one-to-one with a contact',
    description:
      'Send a contact and the child the line is about, as GET /v1/chat/contacts offered them; ' +
      'the seats are taken from the same database row (chat_contacts, 0062), never from the ' +
      'request. Opens a direct conversation with exactly those two seats, moderated by the ' +
      'member of staff in it, or returns the one already open between the two of them about ' +
      'that child - asking twice, from either end, never makes two. Refused with 403 for ' +
      'anybody the picker would not offer: a parent talks one-to-one with their child’s ' +
      'teachers, a pupil with their own teachers, a member of staff with the pupils they ' +
      'teach, those pupils’ guardians and colleagues on their campus. Every seat is then ' +
      'checked again by the database’s own rules (0044). Opened, returned and refused are ' +
      'all recorded.',
  })
  @ApiOkResponse({ type: ChatDirectResult })
  @ApiBadRequestResponse({
    description: 'The same person is offered twice for that child and `relation` does not say which.',
  })
  @ApiForbiddenResponse({ description: 'Not somebody the rules let this person message one-to-one.' })
  open(@Body() body: OpenChatDirect, @Req() request: Request): Promise<ChatDirectResult> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.direct.open(context.tenantId, claims.sub, body);
  }
}
