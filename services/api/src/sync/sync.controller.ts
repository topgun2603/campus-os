import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { SyncService } from './sync.service';
import {
  AttendanceMarkSyncPage,
  ClassSyncPage,
  SectionSyncPage,
  StudentSyncPage,
  SyncQuery,
} from './sync.dto';

const FEED =
  'One page of the change feed the mobile apps sync through (ADR 0011). Changes since ' +
  '`since`, oldest first, at most `limit` of them; `next` is where the following page ' +
  'starts. Narrowed exactly as the console is - to this school by row level security, to ' +
  'what this person reaches by their grants and guardianships - and a row that leaves ' +
  'their reach is sent as a removal rather than going quiet. A change committed by a ' +
  'transaction still running elsewhere waits for it, so a cursor never passes a row that ' +
  'has yet to commit.';

/**
 * One route per table rather than one multiplexed `/sync?table=`, so that
 * each declares its own module on @RequirePermission where the guard and the
 * route-table test can read it. A multiplexed route would have to choose the
 * module inside the handler, and a permission check written in the body of a
 * method is invisible from the route table.
 *
 * None declares `row:`. No route here names a row; every page is narrowed by
 * the caller's reach inside the query, with the same studentFilter the
 * console's lists use.
 */
@ApiTags('sync')
@Controller({ path: 'sync', version: '1' })
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Get('students')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncStudents',
    summary: 'Students changed since a cursor',
    description: `${FEED} Field masks apply as on the roster: a withheld note is absent.`,
  })
  @ApiOkResponse({ type: StudentSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  students(@Query() query: SyncQuery, @Req() request: Request): Promise<StudentSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.students(tenantId, userId, query);
  }

  @Get('sections')
  // The module GET /v1/classes reads under, for the same rows.
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncSections',
    summary: 'Sections changed since a cursor',
    description: `${FEED} A section is held when an enrolled child this person reaches sits in it.`,
  })
  @ApiOkResponse({ type: SectionSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  sections(@Query() query: SyncQuery, @Req() request: Request): Promise<SectionSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.sections(tenantId, userId, query);
  }

  @Get('classes')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncClasses',
    summary: 'Classes changed since a cursor',
    description: `${FEED} A class is held when one of its sections is.`,
  })
  @ApiOkResponse({ type: ClassSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to student records. Drop the table.' })
  classes(@Query() query: SyncQuery, @Req() request: Request): Promise<ClassSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.classes(tenantId, userId, query);
  }

  @Get('attendance-marks')
  @RequirePermission({ module: 'attendance', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'syncAttendanceMarks',
    summary: 'Attendance marks changed since a cursor',
    description:
      `${FEED} A child who moves out of reach is sent as one \`evict\` for all their marks; ` +
      'one who moves in brings theirs.',
  })
  @ApiOkResponse({ type: AttendanceMarkSyncPage })
  @ApiBadRequestResponse({ description: '`since` is not a cursor this feed issued.' })
  @ApiForbiddenResponse({ description: 'No read access to attendance. Drop the table.' })
  attendanceMarks(
    @Query() query: SyncQuery,
    @Req() request: Request,
  ): Promise<AttendanceMarkSyncPage> {
    const { tenantId, userId } = this.caller(request);
    return this.sync.attendanceMarks(tenantId, userId, query);
  }

  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
