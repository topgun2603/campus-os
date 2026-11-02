import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { AdoptionOverview, AdoptionService, SchoolAdoption } from './adoption.service';
import { ModuleUsageOverview } from './module-usage';
import { ResetSandbox, SandboxReset, SandboxService } from './sandbox.service';
import {
  AddSupportNote,
  AssignSupportTicket,
  CloseSupportTicket,
  ReopenSupportTicket,
  SavedReply,
  SaveReply,
  SetSupportPriority,
  PlatformSupportTicket,
  RaiseSupportTicket,
  RateSupportTicket,
  ReplyToSupportTicket,
  SupportQueue,
  SupportTicket,
  SupportTicketList,
} from './support.dto';
import { SupportService } from './support.service';

/**
 * The school's half of the support desk (S4-API-22): raise a ticket, follow
 * the thread, reply. Behind the school's own `support` cell, and the rows are
 * the school's own under row level security: another school's ticket id is a
 * 404, never a ticket.
 */
@ApiTags('support')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'support/tickets', version: '1' })
export class SchoolSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({ operationId: 'listSupportTickets', summary: 'The school’s own support tickets, newest activity first' })
  @ApiOkResponse({ type: SupportTicketList })
  @ApiForbiddenResponse({ description: 'No support R.' })
  list(): Promise<SupportTicketList> {
    return this.support.mine();
  }

  @Get(':id')
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({ operationId: 'getSupportTicket', summary: 'One of the school’s tickets with its thread' })
  @ApiOkResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support R.' })
  @ApiNotFoundResponse({ description: 'No such ticket - including a ticket of another school.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<SupportTicket> {
    return this.support.mineOne(id);
  }

  @Post()
  @RequirePermission({ module: 'support', level: 'W' })
  @ApiOperation({ operationId: 'raiseSupportTicket', summary: 'Raise a ticket with the platform', description: 'Audited in the school’s trail.' })
  @ApiCreatedResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support W.' })
  raise(@Body() body: RaiseSupportTicket): Promise<SupportTicket> {
    return this.support.raise(body);
  }

  @Post(':id/replies')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission({ module: 'support', level: 'W' })
  @ApiOperation({ operationId: 'replyToSupportTicket', summary: 'Add to the thread', description: 'Audited. A closed ticket takes no reply.' })
  @ApiCreatedResponse({ type: SupportTicket })
  @ApiForbiddenResponse({ description: 'No support W.' })
  @ApiNotFoundResponse({ description: 'No such ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  reply(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReplyToSupportTicket): Promise<SupportTicket> {
    return this.support.replyAsSchool(id, body);
  }

  @Post(':id/rating')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'support', level: 'W' })
  @ApiOperation({ operationId: 'rateSupportTicket', summary: 'How the help was, 1 to 5, once the ticket is closed - once', description: 'Audited.' })
  @ApiOkResponse({ type: SupportTicket })
  @ApiConflictResponse({ description: 'Not closed yet, or already rated.' })
  rate(@Param('id', ParseUUIDPipe) id: string, @Body() body: RateSupportTicket): Promise<SupportTicket> {
    return this.support.rate(id, body);
  }
}

/**
 * The platform's half: the queue across schools, and triage. Behind
 * platform_support in the platform tenant (R reads, W assigns and replies, A
 * closes) - a permission row, never the operator role's name. A school,
 * whatever cells it authors for itself, is refused by the guard.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/support', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformSupportController {
  constructor(private readonly support: SupportService) {}

  @Get('tickets')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({
    operationId: 'getSupportQueue',
    summary: 'Every school’s tickets: open work first, with the counts by status',
    description: 'Headers only; open a ticket to read its thread.',
  })
  @ApiOkResponse({ type: SupportQueue })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_support.' })
  queue(): Promise<SupportQueue> {
    return this.support.queue();
  }

  @Get('schools/:schoolId/tickets/:id')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolSupportTicket', summary: 'One ticket with its thread' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  get(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PlatformSupportTicket> {
    return this.support.ticketOf(schoolId, id);
  }

  @Post('schools/:schoolId/tickets/:id/assign')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({
    operationId: 'assignSupportTicket',
    summary: 'Assign a ticket to an operator (yourself when none is named)',
    description: 'Audited in the school’s trail under the operator’s name. An open ticket becomes in progress.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding W on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  @ApiUnprocessableEntityResponse({ description: 'The named person is not an active member of the support desk.' })
  assign(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.assign(schoolId, id, body);
  }

  @Post('schools/:schoolId/tickets/:id/replies')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({
    operationId: 'replyToSchoolSupportTicket',
    summary: 'Answer a school',
    description: 'Audited in the school’s trail. The ticket waits on the school.',
  })
  @ApiCreatedResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding W on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'The ticket is closed (code ticket_closed).' })
  reply(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplyToSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.replyAsOperator(schoolId, id, body);
  }

  // ------------------------------------------------- more desk actions (S4-PLT-35)

  @Post('schools/:schoolId/tickets/:id/notes')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'addSupportNote', summary: 'An internal note on a ticket: operators read it, the school never does. Audited.' })
  @ApiCreatedResponse({ type: PlatformSupportTicket })
  note(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddSupportNote,
  ): Promise<PlatformSupportTicket> {
    return this.support.note(schoolId, id, body);
  }

  @Put('schools/:schoolId/tickets/:id/priority')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'setSupportPriority', summary: 'Change a ticket’s priority. Audited.' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is closed.' })
  setPriority(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetSupportPriority,
  ): Promise<PlatformSupportTicket> {
    return this.support.setPriority(schoolId, id, body);
  }

  @Post('schools/:schoolId/tickets/:id/waiting')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'markSupportWaiting', summary: 'The ticket waits on the school, without a reply. Audited.' })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is closed.' })
  waiting(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Param('id', ParseUUIDPipe) id: string): Promise<PlatformSupportTicket> {
    return this.support.waitOnSchool(schoolId, id);
  }

  @Post('schools/:schoolId/tickets/:id/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'A' })
  @ApiOperation({
    operationId: 'reopenSupportTicket',
    summary: 'Open a closed ticket again, saying why',
    description: 'The reason is kept as an internal note; a rating given to the unfinished help is cleared. Audited.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiConflictResponse({ description: 'The ticket is not closed.' })
  reopen(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReopenSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.reopen(schoolId, id, body);
  }

  @Get('replies')
  @RequirePlatformPermission({ module: 'platform_support', level: 'R' })
  @ApiOperation({ operationId: 'listSavedReplies', summary: 'The desk’s saved replies' })
  @ApiOkResponse({ type: [SavedReply] })
  replies(): Promise<SavedReply[]> {
    return this.support.replies();
  }

  @Post('replies')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'createSavedReply', summary: 'Save a reply for the desk to reuse. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  createReply(@Body() body: SaveReply): Promise<SavedReply[]> {
    return this.support.saveReply(null, body);
  }

  @Put('replies/:replyId')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'updateSavedReply', summary: 'Change a saved reply. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  updateReply(@Param('replyId', ParseUUIDPipe) replyId: string, @Body() body: SaveReply): Promise<SavedReply[]> {
    return this.support.saveReply(replyId, body);
  }

  @Delete('replies/:replyId')
  @RequirePlatformPermission({ module: 'platform_support', level: 'W' })
  @ApiOperation({ operationId: 'deleteSavedReply', summary: 'Delete a saved reply. Audited.' })
  @ApiOkResponse({ type: [SavedReply] })
  deleteReply(@Param('replyId', ParseUUIDPipe) replyId: string): Promise<SavedReply[]> {
    return this.support.deleteReply(replyId);
  }

  @Post('schools/:schoolId/tickets/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_support', level: 'A' })
  @ApiOperation({
    operationId: 'closeSupportTicket',
    summary: 'Close a ticket, with an optional last message',
    description: 'Audited. Closing a closed ticket is refused: it would overwrite who closed it, and when.',
  })
  @ApiOkResponse({ type: PlatformSupportTicket })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_support.' })
  @ApiNotFoundResponse({ description: 'No such school or ticket.' })
  @ApiConflictResponse({ description: 'Already closed (code ticket_closed).' })
  close(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CloseSupportTicket,
  ): Promise<PlatformSupportTicket> {
    return this.support.close(schoolId, id, body);
  }
}

/**
 * Adoption health and the sandbox reset, on the schools the platform runs.
 * Health is a read behind platform_tenants R (the roster it extends); the
 * reset is its own cell, platform_sandbox A.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformHealthController {
  constructor(
    private readonly adoption: AdoptionService,
    private readonly sandbox: SandboxService,
  ) {}

  @Get('adoption')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({
    operationId: 'getAdoptionHealth',
    summary: 'Every school’s adoption health: one score, and the four components it is made of',
    description:
      'Counted from what each school already recorded in the last 30 days - sign-ins, attendance marked, ' +
      'fees collected online, homework set. A component with nothing to measure is left out, not zero.',
  })
  @ApiOkResponse({ type: AdoptionOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  overview(): Promise<AdoptionOverview> {
    return this.adoption.overview();
  }

  @Get('adoption/modules')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({
    operationId: 'getModuleUsage',
    summary: 'Per school and plug-in module: actions, people and active days over 30 days; unused and daily flagged',
    description:
      'Counted from each school’s own audit trail and sign-ins (S4-PLT-40). A module held with no action in 30 ' +
      'days is flagged unused; one active on 20 or more of the days, daily.',
  })
  @ApiOkResponse({ type: ModuleUsageOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  moduleUsage(): Promise<ModuleUsageOverview> {
    return this.adoption.moduleUsage();
  }

  @Get('tenants/:id/adoption')
  @RequirePlatformPermission({ module: 'platform_tenants', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolAdoptionHealth', summary: 'One school’s adoption health' })
  @ApiOkResponse({ type: SchoolAdoption })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  school(@Param('id', ParseUUIDPipe) id: string): Promise<SchoolAdoption> {
    return this.adoption.forSchool(id);
  }

  @Post('tenants/:id/sandbox-reset')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'platform_sandbox', level: 'A' })
  @ApiOperation({
    operationId: 'resetSandboxSchool',
    summary: 'Put a sandbox school back to its seed data',
    description:
      'Refused (403, code not_a_sandbox) for any school not flagged as a sandbox - a flag fixed at creation. ' +
      'The body must carry the school’s slug (422, confirmation_mismatch). All or nothing, in one ' +
      'transaction, and audited in the school’s own trail, which a reset never empties.',
  })
  @ApiOkResponse({ type: SandboxReset })
  @ApiForbiddenResponse({ description: 'No platform_sandbox A, or the school is not a sandbox (code not_a_sandbox).' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({ description: 'The sandbox holds records that cannot be deleted (code reset_blocked).' })
  @ApiUnprocessableEntityResponse({ description: 'The slug typed does not match.' })
  reset(@Param('id', ParseUUIDPipe) id: string, @Body() body: ResetSandbox): Promise<SandboxReset> {
    return this.sandbox.reset(id, body);
  }
}
