import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { EventsService } from './events.service';
import {
  CancelEvent,
  CreateEvent,
  EventList,
  EventParams,
  EventsQuery,
  SchoolEvent,
  UpdateEvent,
} from './events.dto';

/**
 * School events (S4-API-04). See EventsService for who reads, who writes and
 * what publishing does.
 *
 * The handoff's screen map has "Events & calendar - month grid, publish to
 * apps" and no module for it in the permission matrix; `events` is a cell of
 * its own (authz/default-matrix.json, $events_note). Holidays and closures
 * remain the school calendar's, under /v1/calendar.
 */
@ApiTags('events')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'events', version: '1' })
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @RequirePermission({ module: 'events', level: 'R' })
  @ApiOperation({
    operationId: 'listSchoolEvents',
    summary: 'Events in a window, for the audiences the caller reaches',
    description:
      'Needs events R. A reader sees the published events of the campuses, classes and sections ' +
      'their grants and guardianships reach; a holder of W or A also sees drafts and cancelled ' +
      'events in that reach. Holidays and closures are on GET /v1/calendar.',
  })
  @ApiOkResponse({ type: EventList })
  @ApiBadRequestResponse({ description: 'A day that does not exist, to before from, or more than two years.' })
  @ApiForbiddenResponse({ description: 'No read access to events.' })
  list(@Query() query: EventsQuery, @Req() request: Request): Promise<EventList> {
    const { tenantId, userId } = caller(request);
    return this.events.list(tenantId, userId, query);
  }

  @Get(':eventId')
  @RequirePermission({ module: 'events', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolEvent', summary: 'One event' })
  @ApiOkResponse({ type: SchoolEvent })
  @ApiForbiddenResponse({ description: 'No read access to events.' })
  @ApiNotFoundResponse({ description: 'No such event in the caller’s reach.' })
  get(@Param() params: EventParams, @Req() request: Request): Promise<SchoolEvent> {
    const { tenantId, userId } = caller(request);
    return this.events.get(tenantId, userId, params.eventId);
  }

  @Post()
  @RequirePermission({ module: 'events', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'createSchoolEvent',
    summary: 'Draft an event for a campus, a class or a section',
    description:
      'Needs events W and a grant that reaches the audience. A draft is seen by writers only ' +
      'and tells nobody: POST /v1/events/{eventId}/publish does. Audited.',
  })
  @ApiCreatedResponse({ type: SchoolEvent })
  @ApiBadRequestResponse({
    description:
      'A day that does not exist, an end before the start, one time without the other, or a class or section not at this campus.',
  })
  @ApiForbiddenResponse({ description: 'No write access to events, or an audience the caller’s grants do not reach.' })
  create(@Body() body: CreateEvent, @Req() request: Request): Promise<SchoolEvent> {
    const { tenantId, userId } = caller(request);
    return this.events.create(tenantId, userId, body);
  }

  @Patch(':eventId')
  @RequirePermission({ module: 'events', level: 'W' })
  @ApiOperation({
    operationId: 'changeSchoolEvent',
    summary: 'Change a draft or published event',
    description:
      'Only the fields sent. A published event that changes is sent to the apps again; one that ' +
      'moves to an audience a phone does not reach is removed from it. Saving what is already ' +
      'there writes nothing. The campus does not change. Audited with what it said before.',
  })
  @ApiOkResponse({ type: SchoolEvent })
  @ApiBadRequestResponse({
    description: 'A day that does not exist, an end before the start, or an audience not at this campus.',
  })
  @ApiForbiddenResponse({ description: 'The audience, now or as changed, is not one the caller’s grants reach.' })
  @ApiNotFoundResponse({ description: 'No such event at this school.' })
  @ApiConflictResponse({ description: 'The event has been cancelled.' })
  update(@Param() params: EventParams, @Body() body: UpdateEvent, @Req() request: Request): Promise<SchoolEvent> {
    const { tenantId, userId } = caller(request);
    return this.events.update(tenantId, userId, params.eventId, body);
  }

  @Post(':eventId/publish')
  @HttpCode(200)
  @RequirePermission({ module: 'events', level: 'W' })
  @ApiOperation({
    operationId: 'publishSchoolEvent',
    summary: 'Publish an event to the parent and student apps',
    description:
      'Moves a draft to published: the event enters the sync feed of everyone its audience ' +
      'reaches, and their guardians and pupils are notified through their notification ' +
      'preferences. Idempotent - publishing a published event is a 200 that changes nothing, ' +
      'audits nothing and notifies nobody a second time. Audited.',
  })
  @ApiOkResponse({ type: SchoolEvent })
  @ApiForbiddenResponse({ description: 'No write access to events, or an audience the caller’s grants do not reach.' })
  @ApiNotFoundResponse({ description: 'No such event at this school.' })
  @ApiConflictResponse({ description: 'The event has been cancelled.' })
  publish(@Param() params: EventParams, @Req() request: Request): Promise<SchoolEvent> {
    const { tenantId, userId } = caller(request);
    return this.events.publish(tenantId, userId, params.eventId);
  }

  @Post(':eventId/cancel')
  @HttpCode(200)
  @RequirePermission({ module: 'events', level: 'W' })
  @ApiOperation({
    operationId: 'cancelSchoolEvent',
    summary: 'Call an event off',
    description:
      'A published event is removed from every phone’s feed and its audience is notified once; ' +
      'a draft just stops being one. Terminal and idempotent - cancelling a cancelled event is ' +
      'a 200 that changes nothing. Audited with the reason.',
  })
  @ApiOkResponse({ type: SchoolEvent })
  @ApiForbiddenResponse({ description: 'No write access to events, or an audience the caller’s grants do not reach.' })
  @ApiNotFoundResponse({ description: 'No such event at this school.' })
  cancel(@Param() params: EventParams, @Body() body: CancelEvent, @Req() request: Request): Promise<SchoolEvent> {
    const { tenantId, userId } = caller(request);
    return this.events.cancel(tenantId, userId, params.eventId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
