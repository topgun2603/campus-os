import { Body, Controller, Get, Param, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { TripsService } from './trips.service';
import {
  EndTrip,
  FixesReceived,
  LiveRoute,
  PostFixes,
  RouteParams,
  StartTrip,
  StartedTrip,
  StudentParams,
  TripParams,
} from './transport.dto';

const STREAM_NOTE =
  'Server-sent events: a `live` event with the whole live view at once and on every change, a `ping` ' +
  'every 25 s, and the stream closes after 30 minutes for the client to reconnect. Refusals are ordinary ' +
  'HTTP answers before the stream opens.';

/**
 * Trips and where the bus is (S4-TRA-02). See TripsService for the rules.
 *
 * The crew's phone starts a trip, posts fixes while it runs, and ends it. The
 * office and the crew read a route's live view; a guardian reads their own
 * child's.
 */
@ApiTags('transport')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'transport', version: '1' })
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Post('trips')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'startTransportTrip',
    summary: 'Start a trip: the crew’s phone begins sharing where the bus is',
    description:
      'The idempotency key makes a replay safe: the same key answers the first trip with replayed true. ' +
      'One trip runs on a route at a time. Audited.',
  })
  @ApiCreatedResponse({ type: StartedTrip })
  @ApiBadRequestResponse({ description: 'A start in the future.' })
  @ApiConflictResponse({ description: 'A trip is already running, the route is retired, or the key started another trip.' })
  @ApiForbiddenResponse({ description: 'Not a route the caller reaches: another campus’s, another crew’s, or none.' })
  start(@Body() body: StartTrip, @Req() request: Request): Promise<StartedTrip> {
    const { tenantId, userId } = caller(request);
    return this.trips.start(tenantId, userId, body);
  }

  @Post('trips/:tripId/end')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'endTransportTrip',
    summary: 'End a trip: the bus leaves the live map',
    description: 'Ending an ended trip answers it with replayed true. Audited, with the count of positions shared.',
  })
  @ApiCreatedResponse({ type: StartedTrip })
  @ApiBadRequestResponse({ description: 'An end before the start.' })
  @ApiForbiddenResponse({ description: 'Not a trip the caller reaches.' })
  end(@Param() params: TripParams, @Body() body: EndTrip, @Req() request: Request): Promise<StartedTrip> {
    const { tenantId, userId } = caller(request);
    return this.trips.end(tenantId, userId, params.tripId, body);
  }

  @Post('trips/:tripId/positions')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'postTransportPositions',
    summary: 'Fixes from the crew’s phone during a trip, possibly a queue sent after a dead zone',
    description:
      'Idempotent: a fix already held for this trip at that moment is a duplicate. Fixes from before Start or ' +
      'after End are dropped and counted. Not audited one by one (ADR-0028); each keeps whose session sent it.',
  })
  @ApiCreatedResponse({ type: FixesReceived })
  @ApiBadRequestResponse({ description: 'No fixes, too many, or one with a time in the future.' })
  @ApiForbiddenResponse({ description: 'Not a trip the caller reaches.' })
  post(@Param() params: TripParams, @Body() body: PostFixes, @Req() request: Request): Promise<FixesReceived> {
    const { tenantId, userId } = caller(request);
    return this.trips.post(tenantId, userId, params.tripId, body);
  }

  @Get('routes/:routeId/live')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiOperation({
    operationId: 'getTransportRouteLive',
    summary: 'Where a route’s bus is now',
    description: 'For a grant that reaches the route’s campus whole, or the route’s own crew. No position with no trip running.',
  })
  @ApiOkResponse({ type: LiveRoute })
  @ApiForbiddenResponse({ description: 'Not a route the caller reaches.' })
  live(@Param() params: RouteParams, @Req() request: Request): Promise<LiveRoute> {
    const { tenantId, userId } = caller(request);
    return this.trips.live(tenantId, userId, params.routeId);
  }

  @Get('routes/:routeId/live/stream')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiOperation({ operationId: 'streamTransportRouteLive', summary: 'Where a route’s bus is, as it moves', description: STREAM_NOTE })
  @ApiProduces('text/event-stream')
  @ApiOkResponse({ type: LiveRoute, description: 'Each `live` event’s data.' })
  @ApiForbiddenResponse({ description: 'Not a route the caller reaches.' })
  async stream(@Param() params: RouteParams, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId, userId } = caller(request);
    pipe(await this.trips.stream(tenantId, userId, params.routeId), request, response);
  }

  @Get('students/:studentId/live')
  @RequirePermission({ module: 'transport', level: 'R', row: { kind: 'student', from: 'params', key: 'studentId' } })
  @ApiOperation({
    operationId: 'getPupilTransportLive',
    summary: 'Where a pupil’s bus is now',
    description: 'Reached as the pupil is: a guardian their own child’s. routeId is null when the pupil rides no route today.',
  })
  @ApiOkResponse({ type: LiveRoute })
  @ApiForbiddenResponse({ description: 'No read access, or a pupil the caller does not reach.' })
  pupilLive(@Param() params: StudentParams, @Req() request: Request): Promise<LiveRoute> {
    const { tenantId } = caller(request);
    return this.trips.pupilLive(tenantId, params.studentId);
  }

  @Get('students/:studentId/live/stream')
  @RequirePermission({ module: 'transport', level: 'R', row: { kind: 'student', from: 'params', key: 'studentId' } })
  @ApiOperation({ operationId: 'streamPupilTransportLive', summary: 'Where a pupil’s bus is, as it moves', description: STREAM_NOTE })
  @ApiProduces('text/event-stream')
  @ApiOkResponse({ type: LiveRoute, description: 'Each `live` event’s data.' })
  @ApiForbiddenResponse({ description: 'No read access, or a pupil the caller does not reach.' })
  async pupilStream(@Param() params: StudentParams, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId } = caller(request);
    pipe(await this.trips.pupilStream(tenantId, params.studentId), request, response);
  }
}

/**
 * Server-sent events by hand rather than @Sse: an @Sse handler has already
 * answered 200 by the time an async check refuses, so a 403 would arrive as an
 * event inside a stream. Here every check has run before the first byte.
 */
function pipe(events: Observable<MessageEvent>, request: Request, response: Response): void {
  response.status(200);
  response.setHeader('content-type', 'text/event-stream; charset=utf-8');
  response.setHeader('cache-control', 'no-cache, no-transform');
  response.setHeader('connection', 'keep-alive');
  // Behind nginx or a load balancer, a buffered stream is a stream that says nothing.
  response.setHeader('x-accel-buffering', 'no');
  response.flushHeaders();

  const subscription = events.subscribe({
    next: (event) => {
      if (event.type === 'ping') response.write(': ping\n\n');
      else response.write(`event: ${event.type ?? 'message'}\ndata: ${JSON.stringify(event.data)}\n\n`);
    },
    error: () => {
      response.write('event: error\ndata: {"message":"The live view stopped; reconnect."}\n\n');
      response.end();
    },
    complete: () => response.end(),
  });
  request.on('close', () => subscription.unsubscribe());
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
