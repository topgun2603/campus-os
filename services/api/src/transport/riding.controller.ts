import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import {
  ApproveStopChange,
  AskStopChange,
  DeskMarkNotRiding,
  DeskNotRidingParams,
  DeskStopChangeView,
  MarkNotRiding,
  NotRidingList,
  NotRidingParams,
  NotRidingQuery,
  NotRidingView,
  RejectStopChange,
  RidingRequests,
  RidingStudentParams,
  StopChangeList,
  StopChangeParams,
  StopChangeQuery,
  StopChangeView,
  StudentStopChangeParams,
} from './riding.dto';
import { RidingService } from './riding.service';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

const OWN_CHILD = { kind: 'student', from: 'params', key: 'studentId' } as const;

/**
 * Not riding and stop changes (S4-TRA-07). A guardian holds transport_requests W, a
 * cell for this and nothing else, and whose child is the grant's row scope. Deciding
 * is transport W at a grant that reaches the campus whole, so a crew member's
 * own_route grant decides nothing.
 */
@ApiTags('transport')
@Controller({ path: 'transport', version: '1' })
export class RidingController {
  constructor(private readonly riding: RidingService) {}

  @Get('students/:studentId/riding')
  @RequirePermission({ module: 'transport', level: 'R', row: OWN_CHILD })
  @ApiOperation({
    operationId: 'getPupilRiding',
    summary: 'A child’s days off the bus, their stop changes, and the routes they could move to',
  })
  @ApiOkResponse({ type: RidingRequests })
  @ApiForbiddenResponse({ description: 'A child the caller does not reach.' })
  requests(@Param() params: RidingStudentParams, @Req() request: Request): Promise<RidingRequests> {
    return this.riding.requests(caller(request).tenantId, params.studentId);
  }

  @Post('students/:studentId/not-riding')
  @RequirePermission({ module: 'transport_requests', level: 'W', row: OWN_CHILD })
  @ApiOperation({
    operationId: 'markNotRiding',
    summary: 'Say a child will not ride, for a date range',
    description: 'At once, with no approval: the crew’s list says so from now. The same key marks nothing new. Audited.',
  })
  @ApiCreatedResponse({ type: NotRidingView })
  @ApiBadRequestResponse({ description: 'A date that has passed, or too far ahead.' })
  @ApiConflictResponse({ description: 'Not on a bus on those days, or those days are already marked.' })
  @ApiForbiddenResponse({ description: 'Not the caller’s child.' })
  mark(@Param() params: RidingStudentParams, @Req() request: Request, @Body() body: MarkNotRiding): Promise<NotRidingView> {
    const me = caller(request);
    return this.riding.markNotRiding(me.tenantId, me.userId, params.studentId, body);
  }

  @Post('students/:studentId/not-riding/:notRidingId/cancel')
  @RequirePermission({ module: 'transport_requests', level: 'W', row: OWN_CHILD })
  @ApiOperation({ operationId: 'cancelNotRiding', summary: 'The child is riding after all', description: 'Audited.' })
  @ApiCreatedResponse({ type: NotRidingView })
  @ApiConflictResponse({ description: 'Those days have passed.' })
  @ApiNotFoundResponse({ description: 'No such mark for this child.' })
  cancel(@Param() params: NotRidingParams): Promise<NotRidingView> {
    return this.riding.cancelNotRiding(params.studentId, params.notRidingId);
  }

  @Post('students/:studentId/stop-changes')
  @RequirePermission({ module: 'transport_requests', level: 'W', row: OWN_CHILD })
  @ApiOperation({
    operationId: 'askStopChange',
    summary: 'Ask to move a child to another stop, from a date or on certain days of the week',
    description: 'The transport desk decides. The same key asks nothing new. Audited.',
  })
  @ApiCreatedResponse({ type: StopChangeView })
  @ApiBadRequestResponse({ description: 'A date that has passed, no days for a weekly change, or the stop they already use.' })
  @ApiConflictResponse({ description: 'Not on a bus yet, or a change is already waiting.' })
  @ApiNotFoundResponse({ description: 'No such stop on a route at the child’s campus.' })
  ask(@Param() params: RidingStudentParams, @Req() request: Request, @Body() body: AskStopChange): Promise<StopChangeView> {
    const me = caller(request);
    return this.riding.askStopChange(me.tenantId, me.userId, params.studentId, body);
  }

  @Post('students/:studentId/stop-changes/:stopChangeId/withdraw')
  @RequirePermission({ module: 'transport_requests', level: 'W', row: OWN_CHILD })
  @ApiOperation({ operationId: 'withdrawStopChange', summary: 'Take back a request, or stop a weekly stop', description: 'Audited.' })
  @ApiCreatedResponse({ type: StopChangeView })
  @ApiConflictResponse({ description: 'That change is not open any more.' })
  @ApiNotFoundResponse({ description: 'No such change for this child.' })
  withdraw(@Param() params: StudentStopChangeParams): Promise<StopChangeView> {
    return this.riding.withdrawStopChange(params.studentId, params.stopChangeId);
  }

  @Get('not-riding')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listNotRiding', summary: 'The desk: who is not riding, over a date range' })
  @ApiOkResponse({ type: NotRidingList })
  notRiding(@Req() request: Request, @Query() query: NotRidingQuery): Promise<NotRidingList> {
    const me = caller(request);
    return this.riding.notRiding(me.tenantId, me.userId, query);
  }

  @Post('not-riding')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({
    operationId: 'deskMarkNotRiding',
    summary: 'A parent phoned: say a child will not ride, for a date range',
    description: 'The same mark as the parent’s own, at once. The same key marks nothing new. Audited, with who took the call.',
  })
  @ApiCreatedResponse({ type: NotRidingView })
  @ApiBadRequestResponse({ description: 'A date that has passed, or too far ahead.' })
  @ApiConflictResponse({ description: 'Not on a bus on those days, or those days are already marked.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route marks nothing.' })
  @ApiNotFoundResponse({ description: 'No such pupil at a campus the caller reaches.' })
  deskMark(@Req() request: Request, @Body() body: DeskMarkNotRiding): Promise<NotRidingView> {
    const me = caller(request);
    return this.riding.deskMark(me.tenantId, me.userId, body);
  }

  @Post('not-riding/:notRidingId/cancel')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'deskCancelNotRiding', summary: 'The child is riding after all', description: 'Whoever marked it. Audited.' })
  @ApiCreatedResponse({ type: NotRidingView })
  @ApiConflictResponse({ description: 'Those days have passed.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route changes nothing.' })
  @ApiNotFoundResponse({ description: 'No such mark at a campus the caller reaches.' })
  deskCancel(@Param() params: DeskNotRidingParams, @Req() request: Request): Promise<NotRidingView> {
    const me = caller(request);
    return this.riding.deskCancel(me.tenantId, me.userId, params.notRidingId);
  }

  @Get('stop-changes')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listStopChanges', summary: 'The desk: stop changes, with the seats left on the route asked for' })
  @ApiOkResponse({ type: StopChangeList })
  stopChanges(@Req() request: Request, @Query() query: StopChangeQuery): Promise<StopChangeList> {
    const me = caller(request);
    return this.riding.stopChanges(me.tenantId, me.userId, query);
  }

  @Post('stop-changes/:stopChangeId/approve')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({
    operationId: 'approveStopChange',
    summary: 'Approve a stop change',
    description: 'A dated change moves the assignment from that date. A weekly one rides the other stop on its days. The parent is told. Audited.',
  })
  @ApiCreatedResponse({ type: DeskStopChangeView })
  @ApiConflictResponse({ description: 'Already decided, the bus is full, or the child is no longer on a bus.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route decides nothing.' })
  @ApiNotFoundResponse({ description: 'No such change at a campus the caller reaches.' })
  approve(@Param() params: StopChangeParams, @Req() request: Request, @Body() body: ApproveStopChange): Promise<DeskStopChangeView> {
    const me = caller(request);
    return this.riding.approve(me.tenantId, me.userId, params.stopChangeId, body.reason);
  }

  @Post('stop-changes/:stopChangeId/reject')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'rejectStopChange', summary: 'Decline a stop change, saying why', description: 'The parent is told. Audited.' })
  @ApiCreatedResponse({ type: DeskStopChangeView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'Already decided.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route decides nothing.' })
  @ApiNotFoundResponse({ description: 'No such change at a campus the caller reaches.' })
  reject(@Param() params: StopChangeParams, @Req() request: Request, @Body() body: RejectStopChange): Promise<DeskStopChangeView> {
    const me = caller(request);
    return this.riding.reject(me.tenantId, me.userId, params.stopChangeId, body.reason);
  }

  @Post('stop-changes/:stopChangeId/end')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'endStopChange', summary: 'Stop a weekly stop', description: 'Audited.' })
  @ApiCreatedResponse({ type: DeskStopChangeView })
  @ApiConflictResponse({ description: 'Not a weekly stop that is running.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route decides nothing.' })
  @ApiNotFoundResponse({ description: 'No such change at a campus the caller reaches.' })
  end(@Param() params: StopChangeParams, @Req() request: Request): Promise<DeskStopChangeView> {
    const me = caller(request);
    return this.riding.endStopChange(me.tenantId, me.userId, params.stopChangeId);
  }
}
