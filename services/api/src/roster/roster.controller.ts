import { Body, Controller, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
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
import { RosterService } from './roster.service';
import {
  ImportRoster,
  ImportRosterStaff,
  RosterImportResult,
  RosterStaffImportResult,
} from './roster.dto';

/**
 * The roster, filled from another system's export (S4-API-38, ADR-0026).
 *
 * Two routes rather than one file, because they are two permissions: students
 * and their guardians are student records, and the staff register is HR. A
 * school's office may hold one and not the other, and the guard - not a
 * branch in the service - is what decides that.
 */
@ApiTags('roster')
@Controller('roster')
export class RosterController {
  constructor(private readonly roster: RosterService) {}

  @Post('import')
  // 200, not 201: a re-import usually creates nobody, and a dry run never does.
  @HttpCode(200)
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importRoster',
    summary: 'Students and their guardians from another system, added or updated',
    description:
      "Each row may carry the other system's id. A re-import matches on it - then on the " +
      'admission number, or for a guardian the phone - and updates the person instead of adding ' +
      'them, reporting what it added, changed and left unchanged. Nobody is removed because ' +
      'they are missing from the file: a leaver is marked by the status column.\n\n' +
      'A guardian row names its children by external id or admission number, on this file or ' +
      'already on the roster, and becomes an app login linked to them with the parent role ' +
      'narrowed to their own children - as the guardian screen does. No welcome message is ' +
      'sent by an import.\n\n' +
      'All or nothing, as the student import is: any problem anywhere rolls back the whole ' +
      'file and every problem is returned at once, by sheet and line. A row outside the ' +
      "caller's reach is one of those problems. With dryRun the same work runs and is rolled back.",
  })
  @ApiOkResponse({ type: RosterImportResult })
  @ApiForbiddenResponse({ description: 'No write access to student records.' })
  importRoster(@Body() body: ImportRoster, @Req() request: Request): Promise<RosterImportResult> {
    const { tenantId, userId } = caller(request);
    return this.roster.importRoster(tenantId, userId, body);
  }

  @Post('staff/import')
  @HttpCode(200)
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importRosterStaff',
    summary: 'The staff register from another system, added or updated',
    description:
      "Matched on the other system's id, then the employee number; updated rather than added " +
      'again, with what was added, changed and unchanged reported. A phone becomes, or ' +
      'corrects, their login to the teacher app, as the staff screen does. The role column is ' +
      'their designation and grants no app role. Nobody is removed by absence: a leaver is ' +
      'marked with a status of left. All or nothing, with dryRun; a row at a campus whose ' +
      'register the caller may not write is a problem on its line.',
  })
  @ApiOkResponse({ type: RosterStaffImportResult })
  @ApiForbiddenResponse({ description: 'No write access to the staff register.' })
  importStaff(
    @Body() body: ImportRosterStaff,
    @Req() request: Request,
  ): Promise<RosterStaffImportResult> {
    const { tenantId, userId } = caller(request);
    return this.roster.importStaff(tenantId, userId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
