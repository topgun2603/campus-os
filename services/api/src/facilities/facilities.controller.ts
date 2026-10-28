import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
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
import { FacilitiesService } from './facilities.service';
import {
  AssignTicket,
  BookingList,
  BookingListQuery,
  BookingParams,
  BookingView,
  BookSpace,
  CloseTicket,
  CreateSpace,
  FacilitiesCampusQuery,
  FacilitiesOverview,
  MaintenanceStaffList,
  RaiseTicket,
  RoomOptionList,
  SpaceList,
  SpaceView,
  StaffQuery,
  TicketListQuery,
  TicketPage,
  TicketParams,
  TicketView,
} from './facilities.dto';

/**
 * Facilities (S4-API-05). See FacilitiesService for the rules.
 *
 * Reads need `facilities` R; raising a job and booking a space need W;
 * assigning and closing jobs and adding spaces need A. Nothing here names a
 * child, which is why this is not the hostel module.
 */
@ApiTags('facilities')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'facilities', version: '1' })
export class FacilitiesController {
  constructor(private readonly facilities: FacilitiesService) {}

  @Get('overview')
  @RequirePermission({ module: 'facilities', level: 'R' })
  @ApiOperation({ operationId: 'getFacilitiesOverview', summary: 'Open jobs, rooms closed for repair, spaces and bookings' })
  @ApiOkResponse({ type: FacilitiesOverview })
  @ApiForbiddenResponse({ description: 'No read access to facilities.' })
  overview(@Query() query: FacilitiesCampusQuery, @Req() request: Request): Promise<FacilitiesOverview> {
    const { tenantId, userId } = caller(request);
    return this.facilities.overview(tenantId, userId, query);
  }

  @Get('tickets')
  @RequirePermission({ module: 'facilities', level: 'R' })
  @ApiOperation({
    operationId: 'listMaintenanceTickets',
    summary: 'Maintenance jobs on hostel rooms and spaces',
    description: 'Urgent first, newest first; closed jobs last. A job names its room or space, never a pupil.',
  })
  @ApiOkResponse({ type: TicketPage })
  @ApiForbiddenResponse({ description: 'No read access to facilities.' })
  tickets(@Query() query: TicketListQuery, @Req() request: Request): Promise<TicketPage> {
    const { tenantId, userId } = caller(request);
    return this.facilities.listTickets(tenantId, userId, query);
  }

  @Get('rooms')
  @RequirePermission({ module: 'facilities', level: 'R' })
  @ApiOperation({
    operationId: 'listMaintenanceRooms',
    summary: 'The hostel’s rooms by name, to raise a job on',
    description: 'Block and room label only: no beds and no occupants.',
  })
  @ApiOkResponse({ type: RoomOptionList })
  @ApiForbiddenResponse({ description: 'No read access to facilities.' })
  rooms(@Query() query: FacilitiesCampusQuery, @Req() request: Request): Promise<RoomOptionList> {
    const { tenantId, userId } = caller(request);
    return this.facilities.listRooms(tenantId, userId, query);
  }

  @Get('staff')
  @RequirePermission({ module: 'facilities', level: 'A' })
  @ApiOperation({
    operationId: 'searchMaintenanceStaff',
    summary: 'Find a member of staff to give a job to',
    description: 'Id, name, employee number and campus of active staff only; nothing from the HR or payroll register.',
  })
  @ApiOkResponse({ type: MaintenanceStaffList })
  @ApiForbiddenResponse({ description: 'Not facilities A.' })
  staff(@Query() query: StaffQuery, @Req() request: Request): Promise<MaintenanceStaffList> {
    const { tenantId, userId } = caller(request);
    return this.facilities.searchStaff(tenantId, userId, query);
  }

  @Post('tickets')
  @RequirePermission({ module: 'facilities', level: 'W' })
  @ApiOperation({
    operationId: 'raiseMaintenanceTicket',
    summary: 'Raise a job on a hostel room or a space',
    description:
      'Name the place by roomId or spaceId. With closesRoom the room is in maintenance until the job is ' +
      'closed and no bed in it is allotted. Audited.',
  })
  @ApiCreatedResponse({ type: TicketView })
  @ApiBadRequestResponse({ description: 'Neither or both of room and space named, or closesRoom on a space.' })
  @ApiForbiddenResponse({ description: 'No write access to facilities, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such room or space at this school.' })
  raise(@Body() body: RaiseTicket, @Req() request: Request): Promise<TicketView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.raiseTicket(tenantId, userId, body);
  }

  @Post('tickets/:ticketId/assign')
  @RequirePermission({ module: 'facilities', level: 'A' })
  @ApiOperation({
    operationId: 'assignMaintenanceTicket',
    summary: 'Give a job to a member of staff',
    description: 'The person must work at the job’s campus. A job can be reassigned until it is closed. Audited.',
  })
  @ApiCreatedResponse({ type: TicketView })
  @ApiConflictResponse({ description: 'The job is closed.' })
  @ApiForbiddenResponse({ description: 'Not facilities A, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such job, or no such member of staff at the job’s campus.' })
  assign(@Param() params: TicketParams, @Body() body: AssignTicket, @Req() request: Request): Promise<TicketView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.assignTicket(tenantId, userId, params.ticketId, body);
  }

  @Post('tickets/:ticketId/close')
  @RequirePermission({ module: 'facilities', level: 'A' })
  @ApiOperation({
    operationId: 'closeMaintenanceTicket',
    summary: 'Close a job, with what was done',
    description: 'Releases a room the job had closed. Audited with the note. Not repeatable.',
  })
  @ApiCreatedResponse({ type: TicketView })
  @ApiBadRequestResponse({ description: 'No note of what was done.' })
  @ApiConflictResponse({ description: 'The job was already closed.' })
  @ApiForbiddenResponse({ description: 'Not facilities A, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such job at this school.' })
  close(@Param() params: TicketParams, @Body() body: CloseTicket, @Req() request: Request): Promise<TicketView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.closeTicket(tenantId, userId, params.ticketId, body);
  }

  @Get('spaces')
  @RequirePermission({ module: 'facilities', level: 'R' })
  @ApiOperation({ operationId: 'listFacilitySpaces', summary: 'Bookable spaces and how many bookings each holds' })
  @ApiOkResponse({ type: SpaceList })
  @ApiForbiddenResponse({ description: 'No read access to facilities.' })
  spaces(@Query() query: FacilitiesCampusQuery, @Req() request: Request): Promise<SpaceList> {
    const { tenantId, userId } = caller(request);
    return this.facilities.listSpaces(tenantId, userId, query);
  }

  @Post('spaces')
  @RequirePermission({ module: 'facilities', level: 'A', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addFacilitySpace', summary: 'Add a space', description: 'Audited.' })
  @ApiCreatedResponse({ type: SpaceView })
  @ApiConflictResponse({ description: 'The campus already has a space with that name.' })
  @ApiForbiddenResponse({ description: 'Not facilities A, or a campus the caller does not reach.' })
  addSpace(@Body() body: CreateSpace, @Req() request: Request): Promise<SpaceView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.createSpace(tenantId, userId, body);
  }

  @Get('bookings')
  @RequirePermission({ module: 'facilities', level: 'R' })
  @ApiOperation({
    operationId: 'listFacilityBookings',
    summary: 'Bookings that still hold a space, soonest first',
    description: 'From now (or `from`). Cancelled bookings are not listed.',
  })
  @ApiOkResponse({ type: BookingList })
  @ApiForbiddenResponse({ description: 'No read access to facilities.' })
  bookings(@Query() query: BookingListQuery, @Req() request: Request): Promise<BookingList> {
    const { tenantId, userId } = caller(request);
    return this.facilities.listBookings(tenantId, userId, query);
  }

  @Post('bookings')
  @RequirePermission({ module: 'facilities', level: 'W' })
  @ApiOperation({
    operationId: 'bookFacilitySpace',
    summary: 'Book a space for a stretch of time',
    description:
      'Half open: a booking may start the instant another ends. At most 24 hours. A space cannot be booked twice ' +
      'at once. Audited.',
  })
  @ApiCreatedResponse({ type: BookingView })
  @ApiBadRequestResponse({ description: 'Ends before it starts, is too long, or is wholly in the past.' })
  @ApiConflictResponse({ description: 'The space is already booked then, or is not open for booking.' })
  @ApiForbiddenResponse({ description: 'No write access to facilities, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such space at this school.' })
  book(@Body() body: BookSpace, @Req() request: Request): Promise<BookingView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.book(tenantId, userId, body);
  }

  @Post('bookings/:bookingId/cancel')
  @RequirePermission({ module: 'facilities', level: 'W' })
  @ApiOperation({ operationId: 'cancelFacilityBooking', summary: 'Release a booking', description: 'Audited. Not repeatable.' })
  @ApiCreatedResponse({ type: BookingView })
  @ApiConflictResponse({ description: 'The booking was already cancelled.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such booking at this school.' })
  cancel(@Param() params: BookingParams, @Req() request: Request): Promise<BookingView> {
    const { tenantId, userId } = caller(request);
    return this.facilities.cancelBooking(tenantId, userId, params.bookingId);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
