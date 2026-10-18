import { Body, Controller, Get, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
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
import { AttendanceService } from './attendance.service';
import {
  AttendanceBatchResult,
  DayRegister,
  DayRegisterQuery,
  SubmitAttendanceBatch,
} from './attendance.dto';

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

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

  /** The two things both handlers need, refused in one place rather than two. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
