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
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ChatClassGroupsService } from './class-groups.service';
import { ChatClassGroupResult, ChatMyClasses, OpenChatClassGroup } from './class-groups.dto';

/**
 * A teacher's classes and their two class groups (S4-API-111).
 *
 * Its own controller, as the contacts and direct routes are, so it can change
 * on its own branch. The list is chat R - it is a teacher's view of where
 * they take part - and opening is chat W, because opening a room with a class
 * in it is moderation, as POST /v1/chat/channels is. Which sections are the
 * caller's is the database's answer (chat_section_teacher, 0306), not the
 * module level.
 */
@ApiTags('chat')
@Controller({ path: 'chat', version: '1' })
export class ChatClassGroupsController {
  constructor(private readonly groups: ChatClassGroupsService) {}

  @Get('my-classes')
  @RequirePermission({ module: 'chat', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listMyChatClasses',
    summary: 'The sections I teach, with their parents and pupils groups',
    description:
      'Every section the caller teaches - its class teacher, or timetabled in it, while on the ' +
      'staff register - on a campus within their reach, with what they teach it, how many ' +
      'pupils and guardians it has, and its two class groups: "<section> Parents" and ' +
      '"<section> Pupils". A group nobody has opened has a null channelId. Unread counts, last ' +
      'message times and previews are bounded by the caller’s seat as the channel list is; a ' +
      'withdrawn message is never previewed. Anybody who teaches nothing gets an empty list.',
  })
  @ApiOkResponse({ type: ChatMyClasses })
  myClasses(@Req() request: Request): Promise<ChatMyClasses> {
    const { tenantId, userId } = this.caller(request);
    return this.groups.myClasses(tenantId, userId);
  }

  @Post('sections/:sectionId/groups')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'chat', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openChatClassGroup',
    summary: 'Open (or return) a section’s parents or pupils group',
    description:
      'For a teacher of the section only. Opens "<section> Parents" - the section’s teachers ' +
      'and the guardians of its pupils - or "<section> Pupils" - its teachers and its pupils ' +
      'who have a login - with everybody seated in the same transaction, moderated by the ' +
      'section’s class teacher (or, when it has none, by the caller). Nobody is sent: the ' +
      'database seats the class from the register, and from then on moves the seats itself as ' +
      'pupils join and leave the section, guardians are linked and unlinked, and teachers are ' +
      'timetabled in and out (0306). Guardians and pupils are members and may post; the ' +
      'moderator keeps every moderation power. When the group already exists the caller is ' +
      'made sure of a seat and it is returned - asking twice never makes two. Opened, returned ' +
      'and refused are all recorded.',
  })
  @ApiOkResponse({ type: ChatClassGroupResult })
  @ApiForbiddenResponse({
    description: 'Not a teacher of that section, or a section on a campus out of reach; or no chat W.',
  })
  @ApiNotFoundResponse({ description: 'No such section in this school.' })
  open(
    @Param('sectionId', new ParseUUIDPipe()) sectionId: string,
    @Body() body: OpenChatClassGroup,
    @Req() request: Request,
  ): Promise<ChatClassGroupResult> {
    const { tenantId, userId } = this.caller(request);
    return this.groups.open(tenantId, userId, sectionId, body.audience);
  }

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
