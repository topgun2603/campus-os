import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { ChildTimetable, MyTimetable, MyTimetableQuery } from './my-day.dto';
import { MyDayService } from './my-day.service';

/**
 * GET /v1/me/timetable: the caller's own day, for the student and teacher
 * apps (S3-API-30).
 *
 * Under /v1/me with the rest of "about the caller themselves", and tagged so,
 * which puts it on the generated clients' MeApi beside getMyStudentRecord. It
 * lives in the timetable module because it reads the timetable's tables.
 *
 * Shaped for the two apps' waiting interfaces, so each is a mapping rather
 * than a second query:
 *
 *   student app (S3-MOB-07) StudentGateway.week: `periods` are its
 *   SchoolPeriod list (breaks included, bell order), and each lesson of
 *   `days[]` is a TimetableLesson with `weekday` = the day's `dayOfWeek`.
 *   Ask for a Monday-to-Sunday range to fill a week. Unlike a weekly grid it
 *   is dated, so this week's covers show on the day they happen.
 *
 *   teacher app (S3-MOB-08) TeacherTimetable.periodsOn(date): `?date=` and
 *   `days[0].lessons`, one TeacherPeriod each - periodId, name =
 *   periodName, startsAt, endsAt, sectionId, sectionLabel, subjectName,
 *   room, and cover = `covering`. A lesson whose teacherStaffId is not the
 *   response's staffId is their own, being covered while they are away.
 */
@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class MyDayController {
  constructor(private readonly myDay: MyDayService) {}

  // No @RequirePermission, as /v1/me/student has none: being the pupil
  // (student.user_id) or the teacher (staff.user_id) is the authority, and
  // nothing in the request can name anybody else's day. See MyDayService.
  @Get('timetable')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyTimetable',
    summary: 'My day: the caller’s own lessons, covers included, for a day or up to a week',
    description:
      'A pupil gets their own section’s lessons; a teacher gets the lessons they teach and the ' +
      'covers a person has assigned them. Each lesson carries its period’s times, subject, room ' +
      'and who teaches it that day - the substitute when its teacher is away and a cover is ' +
      'assigned, nobody while the cover is still open. Every day in the range is returned, and ' +
      'a day with nothing timetabled has no lessons rather than being an error. Whose day it is ' +
      'comes from the login alone: the student record or staff record that is the caller’s own. ' +
      'Anybody else - a parent, an account with neither - gets 404.',
  })
  @ApiOkResponse({ type: MyTimetable })
  @ApiBadRequestResponse({ description: 'No day given, a day that does not exist, or more than a week.' })
  @ApiNotFoundResponse({ description: 'This login is neither a pupil’s nor a member of staff’s own.' })
  timetable(@Req() request: Request, @Query() query: MyTimetableQuery): Promise<MyTimetable> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.myDay.myTimetable(tenant.tenantId, claims.sub, query);
  }

  // student_records R with the child named in the path: the parent preset holds
  // the cell narrowed to own_children, and the guard refuses any child the
  // caller is not a guardian of - another family's, another school's, unknown -
  // in one and the same answer.
  @Get('children/:studentId/timetable')
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyChildTimetable',
    summary: 'My child’s day: their section’s lessons, covers and the campus holidays, for a day or up to a week',
    description:
      'For a guardian: what GET /v1/me/timetable gives the child on their own phone, plus the ' +
      'campus calendar entries that touch the range. Current pupils only, as /v1/me/children. ' +
      'student_records R, which the preset parent holds narrowed to own_children.',
  })
  @ApiOkResponse({ type: ChildTimetable })
  @ApiBadRequestResponse({ description: 'No day given, a day that does not exist, or more than a week.' })
  @ApiForbiddenResponse({
    description:
      'No permission, or a child the caller is not a guardian of - the same answer for another ' +
      'family’s child, another school’s and an id that names nobody.',
  })
  @ApiNotFoundResponse({ description: 'The child has left the school.' })
  childTimetable(
    @Req() request: Request,
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @Query() query: MyTimetableQuery,
  ): Promise<ChildTimetable> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.myDay.childTimetable(tenant.tenantId, claims.sub, studentId, query);
  }
}
