import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { RefusalAudit } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AttendanceService } from './attendance.service';
import { ClassComparisonService } from '../class-comparison/class-comparison.service';
import {
  AttendanceComparison,
  AttendanceComparisonQuery,
} from '../class-comparison/class-comparison.dto';
import {
  AttendanceBatchResult,
  AttendanceRemark,
  AttendanceRemarkPeriod,
  AttendanceRemarkTarget,
  DayRegister,
  DayRegisterQuery,
  SetAttendanceRemark,
  SubmitAttendanceBatch,
} from './attendance.dto';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What a refused remark write records: `attendance.refused`, as the batch does.
 *
 * The guard refuses these routes before the service runs, so without this a
 * teacher turned away from one child's remark left no trace, while the same
 * teacher turned away from a register naming that child did.
 *
 * The same shape as the batch's refusal - the date, and the student ids asked
 * about in `after.studentIds` - and the same care about what it holds. Only
 * what the caller sent and why the guard said no: no branch, no name, nothing
 * read from the student, so a refusal for another school's child and one for
 * an id that names nobody are the same row with a different id in it. Never the
 * remark either; the batch keeps remarks out of the trail and so does this.
 *
 * Read before validation, so a date or a period that is not shaped like one is
 * recorded as null rather than copied into the trail.
 */
const remarkRefusal =
  (operation: 'set' | 'clear'): RefusalAudit =>
  (request, reason) => {
    const params = request.params as Record<string, unknown>;
    const query = request.query as Record<string, unknown>;
    const date = typeof params['date'] === 'string' && DAY.test(params['date']) ? params['date'] : null;
    const periodId =
      typeof query['periodId'] === 'string' && UUID.test(query['periodId']) ? query['periodId'] : null;
    const studentId = params['studentId'];
    const studentIds = typeof studentId === 'string' && UUID.test(studentId) ? [studentId] : [];

    const why =
      reason === 'permission'
        ? 'this person may not write attendance'
        : reason === 'reach'
          ? 'the student is outside this person’s reach'
          : 'the branch is outside this person’s grants';
    return {
      action: 'attendance.refused',
      entityType: 'attendance_remark',
      summary:
        `${operation === 'set' ? 'Setting' : 'Clearing'} a remark on the attendance for ` +
        `${date ?? 'a day'} was refused: ${why}; nothing was written`,
      after: { date, periodId, operation, reason, studentIds },
    };
  };

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly comparison: ClassComparisonService,
  ) {}

  @Get()
  /*
   * No `row` here for the same reason the batch has none: this answers about a
   * section, not about a student. Reach is applied inside the query, which is
   * also what makes an out-of-reach section return an empty register rather
   * than a 403 that confirms the section exists.
   */
  @RequirePermission({ module: 'attendance', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getDayRegister',
    summary: 'The register as it stands, for one day',
    description:
      'What is actually recorded, so a screen can open onto it instead of assuming. Only ' +
      'students who have a mark appear: a student missing from the list has not been ' +
      'marked, which is a different fact from being marked present, and drawing them as ' +
      'present is what this endpoint exists to stop. Narrowed to the students this person ' +
      'reaches, like every other list.',
  })
  @ApiOkResponse({ type: DayRegister })
  @ApiBadRequestResponse({ description: 'The date is not a YYYY-MM-DD day.' })
  @ApiForbiddenResponse({ description: 'No read access to attendance.' })
  register(@Query() query: DayRegisterQuery, @Req() request: Request): Promise<DayRegister> {
    const { tenantId, userId } = this.caller(request);
    return this.attendance.forDay(tenantId, userId, query);
  }

  @Get('class-comparison')
  /*
   * With `row`: this is about one child, and the guard's reach check is what
   * makes it a parent's own child, a pupil's own record or a teacher's own
   * section - and refuses another family's in the same words as another
   * school's. attendance R, because a class's attendance rate is attendance.
   */
  @RequirePermission({
    module: 'attendance',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getAttendanceClassComparison',
    summary: 'A child’s attendance this month against their class’s, never a classmate’s row',
    description:
      'For the parent and student apps’ insight cards. The child’s own days, and one number ' +
      'for the class - every section of it, which is a group a mid-year move between ' +
      'sections does not change. The class figure covers only days on which at least ' +
      'minimumOthers children the caller cannot read were marked, is rounded to a whole ' +
      'percent, and is withheld (with the reason) when no day qualifies. Children the ' +
      'caller already reaches - their own, a teacher’s own section - do not count towards ' +
      'that minimum, so a caller who reaches the whole class gets no class figure: it would ' +
      'hide nobody from them. Whole calendar months only.',
  })
  @ApiOkResponse({ type: AttendanceComparison })
  @ApiBadRequestResponse({ description: 'The student id or the month is malformed, or the month has not begun.' })
  @ApiForbiddenResponse({
    description:
      'No read access to attendance, or the child is not one the caller reaches - the same ' +
      'answer for another family’s child, another school’s and an id that names nobody.',
  })
  classComparison(
    @Query() query: AttendanceComparisonQuery,
    @Req() request: Request,
  ): Promise<AttendanceComparison> {
    const { tenantId, userId } = this.caller(request);
    return this.comparison.attendance(tenantId, userId, query);
  }

  @Post('batch')
  /*
   * No `row` on the requirement, and that is deliberate rather than an
   * omission: the guard checks one student, and a register is forty. Reach is
   * checked for every one of them inside the query that writes them, which is
   * the only place it cannot drift out of date between the check and the write.
   */
  @RequirePermission({ module: 'attendance', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'submitAttendanceBatch',
    summary: 'A register, from a device that may have been offline',
    description:
      'Idempotent. One student, one day, one period is one mark, so a device that retries ' +
      'because it never saw our reply produces no duplicates - and is told, per mark, ' +
      'whether it created, changed, replayed or was outranked, so it can clear exactly ' +
      'what was accepted. teacher beats rfid beats bus: a gate reader does not overrule ' +
      'the person who looked at the room. A batch naming a student outside this ' +
      "person's classes is refused whole, and the attempt is recorded.",
  })
  @ApiOkResponse({ type: AttendanceBatchResult })
  @ApiBadRequestResponse({ description: 'The same student appears twice, or a field is malformed.' })
  @ApiForbiddenResponse({
    description: 'No write access to attendance, or a student outside this person’s classes.',
  })
  submit(
    @Body() body: SubmitAttendanceBatch,
    @Req() request: Request,
  ): Promise<AttendanceBatchResult> {
    const { tenantId, userId } = this.caller(request);
    return this.attendance.submit(tenantId, userId, body);
  }

  @Put(':date/students/:studentId/remark')
  /*
   * With `row`, unlike the batch: this is one student, which is exactly the
   * case the guard's reach check exists for. A teacher may write attendance
   * and this says whose - their own sections, and a student of another school
   * is nobody under row level security, so it is refused the same way.
   *
   * A refusal is recorded as `attendance.refused`, like the batch's.
   */
  @RequirePermission({
    module: 'attendance',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'studentId' },
    auditRefusal: remarkRefusal('set'),
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setAttendanceRemark',
    summary: 'Set the remark beside a mark, without touching the mark',
    description:
      'The remark alone. The mark - present, absent, late, and who said so - is not ' +
      'written, so saving a note never counts a child as marked. A remark is written ' +
      'beside a mark, so a day this student has no mark for yet is refused with 409 and ' +
      'nothing is recorded: the register carries the remark when it is sent. Setting the ' +
      'text already on file is answered unchanged, writes nothing and adds nothing to ' +
      'the audit trail; any other change is audited against the student, without the text.',
  })
  @ApiOkResponse({ type: AttendanceRemark })
  @ApiBadRequestResponse({ description: 'The date, the student id or the remark is malformed.' })
  @ApiForbiddenResponse({
    description:
      'No write access to attendance, or a student outside this person’s reach - which ' +
      'includes a student who is not in this school. The attempt is recorded in the audit ' +
      'trail as attendance.refused, as a refused register is.',
  })
  @ApiConflictResponse({ description: 'No mark for this student on this day yet.' })
  setRemark(
    @Param() target: AttendanceRemarkTarget,
    @Query() period: AttendanceRemarkPeriod,
    @Body() body: SetAttendanceRemark,
    @Req() request: Request,
  ): Promise<AttendanceRemark> {
    const { tenantId } = this.caller(request);
    return this.attendance.setRemark(tenantId, target, period, body);
  }

  @Delete(':date/students/:studentId/remark')
  @HttpCode(204)
  @RequirePermission({
    module: 'attendance',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'studentId' },
    auditRefusal: remarkRefusal('clear'),
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'clearAttendanceRemark',
    summary: 'Remove the remark beside a mark. The mark stays',
    description:
      'The only way to remove a remark: the batch reads a blank remark as "leave it ' +
      'alone", so that a register queued on a phone cannot erase one typed since. ' +
      'Idempotent - 204 whether there was a remark, no remark, or no mark at all, because ' +
      'what was asked for is now true, and a retry whose first reply was lost must not ' +
      'read as a failure. Only an actual removal is written and audited.',
  })
  @ApiNoContentResponse({ description: 'There is no remark beside this mark now.' })
  @ApiBadRequestResponse({ description: 'The date or the student id is malformed.' })
  @ApiForbiddenResponse({
    description:
      'No write access to attendance, or a student outside this person’s reach - which ' +
      'includes a student who is not in this school. The attempt is recorded in the audit ' +
      'trail as attendance.refused, as a refused register is.',
  })
  async clearRemark(
    @Param() target: AttendanceRemarkTarget,
    @Query() period: AttendanceRemarkPeriod,
    @Req() request: Request,
  ): Promise<void> {
    const { tenantId } = this.caller(request);
    await this.attendance.clearRemark(tenantId, target, period);
  }

  /** The two things every handler needs, refused in one place rather than three. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
