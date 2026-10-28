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
import { HostelService } from './hostel.service';
import {
  AddBeds,
  AllotBed,
  AllotmentParams,
  AllotmentView,
  BedParams,
  BlockParams,
  BlockView,
  CreateBlock,
  CreateRoom,
  HostelCampusQuery,
  HostelGrid,
  HostelPupilList,
  HostelPupilQuery,
  RoomParams,
  RoomView,
  VacateBed,
} from './hostel.dto';

/**
 * Hostel (S4-API-05). See HostelService for the rules.
 *
 * Every route needs the `hostel` module and reaches only the campuses the
 * caller’s grants cover: who sleeps in which bed is child-safety data, and no
 * parent or teacher preset holds the cell.
 */
@ApiTags('hostel')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'hostel', version: '1' })
export class HostelController {
  constructor(private readonly hostel: HostelService) {}

  @Get('grid')
  @RequirePermission({ module: 'hostel', level: 'R' })
  @ApiOperation({
    operationId: 'getHostelGrid',
    summary: 'The bed grid: blocks, rooms, beds and who is in each',
    description:
      'Beds are free, occupied, in maintenance (the room has an open job that closes it) or retired. ' +
      'Occupants are named only for callers holding the hostel permission at that campus.',
  })
  @ApiOkResponse({ type: HostelGrid })
  @ApiForbiddenResponse({ description: 'No read access to the hostel.' })
  grid(@Query() query: HostelCampusQuery, @Req() request: Request): Promise<HostelGrid> {
    const { tenantId, userId } = caller(request);
    return this.hostel.grid(tenantId, userId, query);
  }

  @Get('pupils')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({
    operationId: 'searchHostelPupils',
    summary: 'Find a pupil to allot a bed to',
    description:
      'Enrolled pupils at the campuses the caller’s hostel grants reach, by name or admission number: id, name, ' +
      'class, recorded gender and whether they hold a bed. Needs hostel W, not student-record access.',
  })
  @ApiOkResponse({ type: HostelPupilList })
  @ApiForbiddenResponse({ description: 'No write access to the hostel.' })
  pupils(@Query() query: HostelPupilQuery, @Req() request: Request): Promise<HostelPupilList> {
    const { tenantId, userId } = caller(request);
    return this.hostel.searchPupils(tenantId, userId, query);
  }

  @Post('blocks')
  @RequirePermission({ module: 'hostel', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addHostelBlock', summary: 'Add a hostel block', description: 'Audited.' })
  @ApiCreatedResponse({ type: BlockView })
  @ApiConflictResponse({ description: 'The campus already has a block with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  addBlock(@Body() body: CreateBlock, @Req() request: Request): Promise<BlockView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.createBlock(tenantId, userId, body);
  }

  @Post('blocks/:blockId/rooms')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({ operationId: 'addHostelRoom', summary: 'Add a room to a block, with its beds', description: 'Audited.' })
  @ApiCreatedResponse({ type: RoomView })
  @ApiBadRequestResponse({ description: 'A bed label listed twice or empty.' })
  @ApiConflictResponse({ description: 'The block already has a room with that label.' })
  @ApiForbiddenResponse({ description: 'No write access, or the block is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such block at this school.' })
  addRoom(@Param() params: BlockParams, @Body() body: CreateRoom, @Req() request: Request): Promise<RoomView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.createRoom(tenantId, userId, params.blockId, body);
  }

  @Post('rooms/:roomId/beds')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({ operationId: 'addHostelBeds', summary: 'Add beds to a room', description: 'Audited.' })
  @ApiCreatedResponse({ type: RoomView })
  @ApiConflictResponse({ description: 'The room already has a bed with one of those labels.' })
  @ApiForbiddenResponse({ description: 'No write access, or the room is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such room at this school.' })
  addBeds(@Param() params: RoomParams, @Body() body: AddBeds, @Req() request: Request): Promise<RoomView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.addBeds(tenantId, userId, params.roomId, body);
  }

  @Post('beds/:bedId/retire')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({ operationId: 'retireHostelBed', summary: 'Take a bed out of use', description: 'Audited. Not repeatable.' })
  @ApiCreatedResponse({ type: RoomView })
  @ApiConflictResponse({ description: 'The bed is already retired, or still holds a pupil.' })
  @ApiForbiddenResponse({ description: 'No write access, or the bed is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such bed at this school.' })
  retireBed(@Param() params: BedParams, @Req() request: Request): Promise<RoomView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.retireBed(tenantId, userId, params.bedId);
  }

  @Post('allotments')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({
    operationId: 'allotHostelBed',
    summary: 'Give a pupil a bed',
    description:
      'The pupil must be enrolled at the bed’s campus. A boys’ block takes only a pupil recorded as male and a ' +
      'girls’ block only female; a mixed block takes anyone. Audited in the same transaction.',
  })
  @ApiCreatedResponse({ type: AllotmentView })
  @ApiConflictResponse({
    description:
      'The bed is taken, retired or in a room under maintenance; the pupil already holds a bed, is not enrolled, ' +
      'or does not fit the block.',
  })
  @ApiForbiddenResponse({ description: 'No write access to the hostel, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such bed, or no such pupil at the bed’s campus.' })
  allot(@Body() body: AllotBed, @Req() request: Request): Promise<AllotmentView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.allot(tenantId, userId, body);
  }

  @Post('allotments/:allotmentId/vacate')
  @RequirePermission({ module: 'hostel', level: 'W' })
  @ApiOperation({
    operationId: 'vacateHostelBed',
    summary: 'End a pupil’s stay in a bed',
    description: 'Frees the bed from today. Audited with the note. Not repeatable.',
  })
  @ApiCreatedResponse({ type: AllotmentView })
  @ApiConflictResponse({ description: 'The allotment was already vacated.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such allotment at this school.' })
  vacate(@Param() params: AllotmentParams, @Body() body: VacateBed, @Req() request: Request): Promise<AllotmentView> {
    const { tenantId, userId } = caller(request);
    return this.hostel.vacate(tenantId, userId, params.allotmentId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
