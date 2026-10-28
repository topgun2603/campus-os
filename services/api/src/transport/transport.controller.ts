import { Body, Controller, Get, Param, Patch, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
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
import { TransportService } from './transport.service';
import {
  AssignmentParams,
  AssignmentView,
  AssignPupil,
  CreateCrew,
  CreateRoute,
  CreateStop,
  CreateVehicle,
  CrewList,
  CrewSearchQuery,
  CrewView,
  Manifest,
  PupilTransport,
  RecordBoarding,
  RecordedBoarding,
  RouteList,
  RouteParams,
  RouteView,
  StopView,
  StudentParams,
  TransportCampusQuery,
  UpdateRoute,
  VehicleList,
  VehicleView,
} from './transport.dto';

/**
 * Transport (S4-TRA-01). See TransportService for the rules.
 *
 * Every route needs the `transport` module. Where a pupil boards, and when, is
 * child-safety data: structure and assignments are a campus's, a manifest is
 * its campus's or its own crew's for today, and one pupil's is reached as the
 * pupil is.
 */
@ApiTags('transport')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'transport', version: '1' })
export class TransportController {
  constructor(private readonly transport: TransportService) {}

  @Get('vehicles')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiOperation({
    operationId: 'listTransportVehicles',
    summary: 'The fleet, with each vehicle’s fitness, permit and insurance dates checked',
    description: 'A paper past its date is flagged `<paper>_expired`, one within 30 days `<paper>_due_soon`.',
  })
  @ApiOkResponse({ type: VehicleList })
  @ApiForbiddenResponse({ description: 'No read access to transport.' })
  vehicles(@Query() query: TransportCampusQuery, @Req() request: Request): Promise<VehicleList> {
    const { tenantId, userId } = caller(request);
    return this.transport.vehicles(tenantId, userId, query);
  }

  @Post('vehicles')
  @RequirePermission({ module: 'transport', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addTransportVehicle', summary: 'Add a vehicle', description: 'Audited.' })
  @ApiCreatedResponse({ type: VehicleView })
  @ApiConflictResponse({ description: 'The school already has a vehicle with that registration.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  addVehicle(@Body() body: CreateVehicle, @Req() request: Request): Promise<VehicleView> {
    const { tenantId, userId } = caller(request);
    return this.transport.createVehicle(tenantId, userId, body);
  }

  @Post('crew')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'addTransportCrew',
    summary: 'Put a member of staff on transport as a driver or an attendant',
    description: 'A driver needs a licence number and its expiry. Audited.',
  })
  @ApiCreatedResponse({ type: CrewView })
  @ApiBadRequestResponse({ description: 'A driver with no licence.' })
  @ApiConflictResponse({ description: 'Already on transport with that duty.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  @ApiNotFoundResponse({ description: 'No such member of staff at this school.' })
  addCrew(@Body() body: CreateCrew, @Req() request: Request): Promise<CrewView> {
    const { tenantId, userId } = caller(request);
    return this.transport.createCrew(tenantId, userId, body);
  }

  @Get('crew')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'searchTransportCrew',
    summary: 'Find a driver or an attendant to put on a route',
    description:
      'For the route form: id, name, duty, licence expiry (drivers) and campus of active crew, by name, ' +
      'at the campuses the caller’s transport grants reach whole. Needs transport W, not HR access, and ' +
      'carries nothing from the HR or payroll register.',
  })
  @ApiOkResponse({ type: CrewList })
  @ApiForbiddenResponse({ description: 'No write access to transport.' })
  searchCrew(@Query() query: CrewSearchQuery, @Req() request: Request): Promise<CrewList> {
    const { tenantId, userId } = caller(request);
    return this.transport.searchCrew(tenantId, userId, query);
  }

  @Get('routes')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiOperation({
    operationId: 'listTransportRoutes',
    summary: 'Routes, with their stops, vehicle, crew and how many ride',
    description:
      'The routes at the campuses the caller reaches whole, and for a driver or attendant the routes they crew. ' +
      'No pupil is named here: names are in the manifest.',
  })
  @ApiOkResponse({ type: RouteList })
  @ApiForbiddenResponse({ description: 'No read access to transport.' })
  routes(@Query() query: TransportCampusQuery, @Req() request: Request): Promise<RouteList> {
    const { tenantId, userId } = caller(request);
    return this.transport.routes(tenantId, userId, query);
  }

  @Post('routes')
  @RequirePermission({ module: 'transport', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addTransportRoute', summary: 'Add a route', description: 'Audited.' })
  @ApiCreatedResponse({ type: RouteView })
  @ApiBadRequestResponse({ description: 'The vehicle or crew is at another campus, or has the wrong duty.' })
  @ApiConflictResponse({ description: 'The campus already has a route with that code.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  addRoute(@Body() body: CreateRoute, @Req() request: Request): Promise<RouteView> {
    const { tenantId, userId } = caller(request);
    return this.transport.createRoute(tenantId, userId, body);
  }

  @Patch('routes/:routeId')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'updateTransportRoute',
    summary: 'Change a route’s vehicle, driver or attendant',
    description: 'A vehicle with fewer seats than the route has riders is refused. Audited.',
  })
  @ApiOkResponse({ type: RouteView })
  @ApiBadRequestResponse({ description: 'Nothing to change, or crew or vehicle at another campus.' })
  @ApiConflictResponse({ description: 'The vehicle has fewer seats than the route has riders.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  @ApiNotFoundResponse({ description: 'No such route at this school.' })
  updateRoute(@Param() params: RouteParams, @Body() body: UpdateRoute, @Req() request: Request): Promise<RouteView> {
    const { tenantId, userId } = caller(request);
    return this.transport.updateRoute(tenantId, userId, params.routeId, body);
  }

  @Post('routes/:routeId/stops')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'addTransportStop',
    summary: 'Add a stop to a route: a point and a geofence radius',
    description: 'Audited.',
  })
  @ApiCreatedResponse({ type: StopView })
  @ApiConflictResponse({ description: 'The route already has a stop at that place in its order.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  @ApiNotFoundResponse({ description: 'No such route at this school.' })
  addStop(@Param() params: RouteParams, @Body() body: CreateStop, @Req() request: Request): Promise<StopView> {
    const { tenantId, userId } = caller(request);
    return this.transport.addStop(tenantId, userId, params.routeId, body);
  }

  @Get('routes/:routeId/manifest')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiOperation({
    operationId: 'getTransportManifest',
    summary: 'Today’s manifest for one route: who boards at each stop, and today’s boardings',
    description:
      'For a grant that reaches the route’s campus whole, or for the route’s own driver or attendant through a ' +
      'grant scoped own_route. Only ever today’s.',
  })
  @ApiOkResponse({ type: Manifest })
  @ApiForbiddenResponse({ description: 'Not a route the caller reaches: another campus’s, another crew’s, or none.' })
  manifest(@Param() params: RouteParams, @Req() request: Request): Promise<Manifest> {
    const { tenantId, userId } = caller(request);
    return this.transport.manifest(tenantId, userId, params.routeId);
  }

  @Post('assignments')
  @RequirePermission({
    module: 'transport',
    level: 'W',
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'assignTransportPupil',
    summary: 'Put a pupil on a route, boarding at a stop',
    description: 'The pupil must be enrolled at the route’s campus. Refused when the vehicle is full. Audited.',
  })
  @ApiCreatedResponse({ type: AssignmentView })
  @ApiConflictResponse({ description: 'The vehicle is full, the pupil is already on a route, or is not enrolled.' })
  @ApiForbiddenResponse({ description: 'No write access, or a pupil or campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such stop, or no such pupil at its campus.' })
  assign(@Body() body: AssignPupil, @Req() request: Request): Promise<AssignmentView> {
    const { tenantId, userId } = caller(request);
    return this.transport.assign(tenantId, userId, body);
  }

  @Post('assignments/:assignmentId/end')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({ operationId: 'endTransportAssignment', summary: 'Take a pupil off their route', description: 'Audited. Not repeatable.' })
  @ApiCreatedResponse({ type: AssignmentView })
  @ApiConflictResponse({ description: 'Already ended.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach whole.' })
  @ApiNotFoundResponse({ description: 'No such assignment at this school.' })
  end(@Param() params: AssignmentParams, @Req() request: Request): Promise<AssignmentView> {
    const { tenantId, userId } = caller(request);
    return this.transport.endAssignment(tenantId, userId, params.assignmentId);
  }

  @Post('boardings')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiOperation({
    operationId: 'recordTransportBoarding',
    summary: 'Record a pupil boarding or alighting at a stop',
    description:
      'From the attendant’s device, possibly long after the fact. The idempotency key makes a replay safe: the ' +
      'same key answers the first event with replayed true and records nothing. The geofence answer is worked ' +
      'out by the database from the position sent. Audited.',
  })
  @ApiCreatedResponse({ type: RecordedBoarding })
  @ApiBadRequestResponse({ description: 'Half a position, or a time in the future.' })
  @ApiConflictResponse({ description: 'The pupil is not on this route, or the key was used for another tap.' })
  @ApiForbiddenResponse({ description: 'Not a route the caller reaches: another campus’s, another crew’s, or none.' })
  @ApiNotFoundResponse({ description: 'No such stop on this route.' })
  board(@Body() body: RecordBoarding, @Req() request: Request): Promise<RecordedBoarding> {
    const { tenantId, userId } = caller(request);
    return this.transport.recordBoarding(tenantId, userId, body);
  }

  @Get('students/:studentId')
  @RequirePermission({
    module: 'transport',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'getPupilTransport',
    summary: 'One pupil’s route, stop and today’s boardings',
    description: 'Reached as the pupil is: a guardian their own child’s, the office its campus’s.',
  })
  @ApiOkResponse({ type: PupilTransport })
  @ApiForbiddenResponse({ description: 'No read access, or a pupil the caller does not reach.' })
  pupil(@Param() params: StudentParams, @Req() request: Request): Promise<PupilTransport> {
    const { tenantId } = caller(request);
    return this.transport.pupil(tenantId, params.studentId);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
