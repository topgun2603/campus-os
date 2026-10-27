import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { CalendarService } from './calendar.service';
import {
  CalendarEntry,
  CalendarEntryParams,
  CalendarQuery,
  CampusWeek,
  CreateCalendarEntry,
  SchoolCalendar,
  SetWeeklyOff,
  UpdateCalendarEntry,
} from './calendar.dto';

/**
 * The school calendar (S3-API-34). See CalendarService for who reads and who
 * writes, and why reading takes no permission cell.
 *
 * The handoff's screen map has "Events & calendar - month grid, publish to
 * apps" and no module for it in the permission matrix. Writing is placed on
 * attendance W with whole-campus reach, because the calendar's one effect on
 * anything else is whether a day's register is owed; a module of its own would
 * be a thirteenth cell for the principal alone to hold.
 */
@ApiTags('calendar')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'calendar', version: '1' })
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  // No @RequirePermission: membership is the authority, as on /v1/me. See
  // CalendarService.
  @Get()
  @ApiOperation({
    operationId: 'getSchoolCalendar',
    summary: 'Holidays, closures, exam days and events at the campuses the caller belongs to',
    description:
      'Readable by everybody who belongs to a campus: staff at the campuses their grants name ' +
      '(every campus for a grant with none), a guardian at their children’s, a pupil at their ' +
      'own. Built for a phone to keep: the answer carries an ETag and is private to the ' +
      'caller for five minutes, and a request sending that ETag back in If-None-Match is ' +
      'answered 304 with no body when nothing has changed - an entry added, edited or taken ' +
      'off changes it. A day an entry with schoolClosed covers is a day off: an attendance ' +
      'view draws it as one, never as a register nobody took.',
  })
  @ApiHeader({
    name: 'If-None-Match',
    required: false,
    description: 'The ETag of the copy the caller holds.',
  })
  @ApiOkResponse({ type: SchoolCalendar })
  @ApiResponse({ status: 304, description: 'The copy the caller holds is current.' })
  @ApiBadRequestResponse({ description: 'A day that does not exist, to before from, or more than two years.' })
  async read(
    @Query() query: CalendarQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { tenantId, userId } = caller(request);
    const body = await this.calendar.read(tenantId, userId, query);
    const json = JSON.stringify(body);

    // Private: it is this caller's campuses. Five minutes and a validator
    // rather than a day, because a closure declared at seven in the morning
    // for rain has to reach a parent before they leave for the bus - and the
    // validator makes asking again cost a 304.
    response.setHeader('cache-control', 'private, max-age=300');
    const etag = `"${createHash('sha256').update(json).digest('base64url').slice(0, 32)}"`;
    response.setHeader('etag', etag);
    // Compared here rather than through Express's request.fresh, which calls
    // any request carrying Cache-Control: no-cache stale - and a conditional
    // request is exactly the one a client marks no-cache, because it is
    // asking the origin to revalidate. The origin revalidating is this.
    if (matches(request.headers['if-none-match'], etag)) {
      response.status(304).end();
      return;
    }
    response.status(200).type('application/json').send(json);
  }

  @Post()
  @RequirePermission({ module: 'attendance', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'addCalendarEntry',
    summary: 'Put a holiday, a closure, an exam day or an event on a campus’s calendar',
    description:
      'Needs attendance W and a grant that reaches the whole campus - a class teacher, whose ' +
      'grant narrows to their sections, cannot close the school. One campus per entry; a ' +
      'school-wide holiday is one entry per campus. Audited. An entry never refuses a ' +
      'register: a class held on a holiday is marked like any other.',
  })
  @ApiCreatedResponse({ type: CalendarEntry })
  @ApiBadRequestResponse({ description: 'A day that does not exist, an end before the start, or a span of a year or more.' })
  @ApiForbiddenResponse({
    description: 'No write access to attendance, or a grant that does not reach the whole campus.',
  })
  create(@Body() body: CreateCalendarEntry, @Req() request: Request): Promise<CalendarEntry> {
    const { tenantId, userId } = caller(request);
    return this.calendar.create(tenantId, userId, body);
  }

  @Put('weekly-off')
  @RequirePermission({ module: 'attendance', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'setCampusWeeklyOff',
    summary: 'Say which weekdays a campus never opens',
    description:
      'Replaces the campus’s weekly off days (ISO weekdays, Monday 1 to Sunday 7). Needs ' +
      'attendance W and a grant that reaches the whole campus, like the calendar’s entries. ' +
      'Read it back in GET /v1/calendar (weeks). Streaks, the timetable and attendance views ' +
      'follow it. Saving what is already recorded writes nothing and records nothing; any ' +
      'other change is audited with what it said before. A campus nobody has set is Sunday off.',
  })
  @ApiOkResponse({ type: CampusWeek })
  @ApiBadRequestResponse({ description: 'A weekday that does not exist, a repeat, or more than six.' })
  @ApiForbiddenResponse({
    description: 'No write access to attendance, or a grant that does not reach the whole campus.',
  })
  setWeeklyOff(@Body() body: SetWeeklyOff, @Req() request: Request): Promise<CampusWeek> {
    const { tenantId, userId } = caller(request);
    return this.calendar.setWeeklyOff(tenantId, userId, body);
  }

  @Patch(':entryId')
  @RequirePermission({ module: 'attendance', level: 'W' })
  @ApiOperation({
    operationId: 'changeCalendarEntry',
    summary: 'Change a calendar entry',
    description:
      'Only the fields sent. A new start with no new end moves the entry and keeps its ' +
      'length. Saving what is already there writes nothing and records nothing; any other ' +
      'change is audited with what it said before. The campus does not change: take the ' +
      'entry off and add it to the other campus.',
  })
  @ApiOkResponse({ type: CalendarEntry })
  @ApiBadRequestResponse({ description: 'A day that does not exist, an end before the start, or a span of a year or more.' })
  @ApiForbiddenResponse({ description: 'The entry is at a campus the caller’s grants do not reach whole.' })
  @ApiNotFoundResponse({ description: 'No such calendar entry at this school.' })
  update(
    @Param() params: CalendarEntryParams,
    @Body() body: UpdateCalendarEntry,
    @Req() request: Request,
  ): Promise<CalendarEntry> {
    const { tenantId, userId } = caller(request);
    return this.calendar.update(tenantId, userId, params.entryId, body);
  }

  @Delete(':entryId')
  @HttpCode(204)
  @RequirePermission({ module: 'attendance', level: 'W' })
  @ApiOperation({
    operationId: 'removeCalendarEntry',
    summary: 'Take an entry off the calendar',
    description:
      'Idempotent: 204 whether the entry was there or not, because what was asked for is now ' +
      'true. Only an actual removal is written, and it is audited with what the entry said.',
  })
  @ApiNoContentResponse({ description: 'The entry is not on the calendar now.' })
  @ApiForbiddenResponse({ description: 'The entry is at a campus the caller’s grants do not reach whole.' })
  async remove(@Param() params: CalendarEntryParams, @Req() request: Request): Promise<void> {
    const { tenantId, userId } = caller(request);
    await this.calendar.remove(tenantId, userId, params.entryId);
  }
}

/** If-None-Match against our ETag: a list, possibly weak, possibly `*`. */
function matches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === etag);
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
