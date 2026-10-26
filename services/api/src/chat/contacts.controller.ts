import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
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
import { ChatContactsService } from './contacts.service';
import {
  ChatContactList,
  ChatContactQuery,
  ChatStaffDirectory,
  ChatStaffDirectoryQuery,
  ChatUnseatedList,
} from './contacts.dto';

/**
 * Who a new conversation may be with (S3-API-28).
 *
 * Its own controller rather than more routes on ChatController, so the
 * conversation routes and the people routes can change on separate branches
 * without colliding. Same module, same `smart_lms` cell, same reasoning: R to
 * take part in chat, W for what moderates it.
 */
@ApiTags('chat')
@Controller({ path: 'chat', version: '1' })
export class ChatContactsController {
  constructor(private readonly contacts: ChatContactsService) {}

  @Get('contacts')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatContacts',
    summary: 'Who I may message',
    description:
      'The new-chat picker. Only the people the child-safe rules would let this person open a ' +
      'conversation with, computed in the database by the same functions that refuse a seat ' +
      '(0044): a guardian is offered their children’s teachers; a pupil their own teachers; a ' +
      'member of staff the pupils they teach (with a login of their own), those pupils’ ' +
      'guardians, and colleagues on the staff register at their campus. Never a pupil to a ' +
      'pupil, a parent to a parent, an adult to a child they neither guard nor teach, anybody ' +
      'who has left, or anybody at another school. Each reason carries the seat both people ' +
      'would take, which is what POST /v1/chat/channels takes in `members`.',
  })
  @ApiOkResponse({ type: ChatContactList })
  list(@Query() query: ChatContactQuery, @Req() request: Request): Promise<ChatContactList> {
    const { tenantId, userId } = this.caller(request);
    return this.contacts.contacts(tenantId, userId, query.q);
  }

  @Get('staff-directory')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatStaffDirectory',
    summary: 'The staff who may moderate a conversation',
    description:
      'For choosing a moderator - a course discussion’s, or a requested group’s. Members of ' +
      'staff on the register who hold W or A on smart_lms, on the campuses this person works ' +
      'in: their login, name, designation and campus, and nothing from payroll or the HR ' +
      'record, so it needs no grant on staff_hr_payroll.',
  })
  @ApiOkResponse({ type: ChatStaffDirectory })
  staff(
    @Query() query: ChatStaffDirectoryQuery,
    @Req() request: Request,
  ): Promise<ChatStaffDirectory> {
    const { tenantId, userId } = this.caller(request);
    return this.contacts.staffDirectory(tenantId, userId, query);
  }

  @Get('channels/:id/unseated')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listChatUnseated',
    summary: 'Who is on the course but not yet in its discussion',
    description:
      'For a course discussion: every child on the course (a live seat or an active or ' +
      'completed enrolment, still a pupil here) and every guardian of one, who holds no live ' +
      'seat in it - with the reason: no login of their own, no adult from the school in the ' +
      'discussion yet, archived, a seat ended by hand, or simply not yet seated. The same ' +
      'rule (0052) that seats them decides who is on the course.',
  })
  @ApiOkResponse({ type: ChatUnseatedList })
  @ApiNotFoundResponse({ description: 'No such channel, or not a course’s discussion.' })
  @ApiForbiddenResponse({ description: 'A discussion on a campus this person does not work in.' })
  unseated(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ChatUnseatedList> {
    const { tenantId, userId } = this.caller(request);
    return this.contacts.unseated(tenantId, userId, id);
  }

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
