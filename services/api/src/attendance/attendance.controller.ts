import { Body, Controller, Post, Req, UnauthorizedException } from '@nestjs/common';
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
import { AttendanceBatchResult, SubmitAttendanceBatch } from './attendance.dto';

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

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
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.attendance.submit(context.tenantId, claims.sub, body);
  }
}
