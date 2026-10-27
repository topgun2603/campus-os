import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AppAccessService } from './app-access.service';
import {
  BulkGuardianAccess,
  BulkGuardianResult,
  GrantGuardianAccess,
  GuardianAccessList,
  GuardianGrantResult,
  GuardianRemoval,
  PupilLogin,
  PupilLoginRemoval,
  SetPupilLogin,
  SetStaffLoginPhone,
  StaffLogin,
  WelcomeOutcome,
} from './app-access.dto';

const STUDENT_IN_PATH = { kind: 'student', from: 'params', key: 'id' } as const;
const STAFF_IN_PATH = { kind: 'staff', from: 'params', key: 'id' } as const;

const OUT_OF_REACH =
  'No access to student records at this level, or a student outside this person’s reach - ' +
  'which includes a student at another school and an id that names nobody.';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * A guardian's app login, made from the student's record.
 *
 * Reached the way the record is: a class teacher who may write records gives
 * access for their own sections' children, a principal for the school's.
 */
@ApiTags('students')
@Controller({ path: 'students', version: '1' })
export class GuardianAccessController {
  constructor(private readonly access: AppAccessService) {}

  @Post('guardians/bulk')
  @HttpCode(200)
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'grantGuardianAccessInBulk',
    summary: 'Give app access to every guardian on the roster who has a phone',
    description:
      'For a class, a section, or - with neither - every current pupil this person reaches. ' +
      'The guardian is the one on the child’s admission. Idempotent: a second run changes ' +
      'nothing and welcomes nobody, and the counts say so.',
  })
  @ApiOkResponse({ type: BulkGuardianResult })
  @ApiForbiddenResponse({ description: 'No write access to student records.' })
  @ApiUnprocessableEntityResponse({ description: 'The school has no Parent role.' })
  bulk(@Body() body: BulkGuardianAccess, @Req() request: Request): Promise<BulkGuardianResult> {
    const { tenantId, userId } = caller(request);
    return this.access.bulk(tenantId, userId, body);
  }

  @Get(':id/guardians')
  @RequirePermission({ module: 'student_records', level: 'R', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listGuardianAccess',
    summary: 'A student’s guardians and the state of their app logins',
    description:
      'Each guardian’s login: invited, signed in, or disabled. `suggested` is the guardian ' +
      'on the child’s admission when their number has no login here yet.',
  })
  @ApiOkResponse({ type: GuardianAccessList })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  list(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<GuardianAccessList> {
    return this.access.list(caller(request).tenantId, id);
  }

  @Post(':id/guardians')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'grantGuardianAccess',
    summary: 'Give a guardian app access to this student',
    description:
      'Finds the login with this phone at this school, or makes one - never another ' +
      'school’s. Links it to the child, and grants the Parent role at the child’s campus ' +
      'narrowed to their own children. Then sends the welcome SMS with the school code. ' +
      'Repeating it is safe: an existing link is brought up to date.',
  })
  @ApiCreatedResponse({ type: GuardianGrantResult })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiConflictResponse({ description: 'The number belongs to a disabled login.' })
  @ApiUnprocessableEntityResponse({ description: 'The school has no Parent role.' })
  grant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: GrantGuardianAccess,
    @Req() request: Request,
  ): Promise<GuardianGrantResult> {
    const { tenantId, userId } = caller(request);
    return this.access.grant(tenantId, userId, id, body);
  }

  @Delete(':id/guardians/:userId')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeGuardianAccess',
    summary: 'Remove a guardian’s access to this student',
    description:
      'Unlinks them. With no child left at the school, the Parent role goes too, and - if ' +
      'they hold no other role here - every session they have is ended.',
  })
  @ApiOkResponse({ type: GuardianRemoval })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'That person is not a guardian of this student.' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) guardianId: string,
    @Req() request: Request,
  ): Promise<GuardianRemoval> {
    caller(request);
    return this.access.remove(id, guardianId);
  }

  @Post(':id/guardians/:userId/welcome')
  @HttpCode(200)
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'resendGuardianWelcome',
    summary: 'Send the welcome SMS again',
    description: 'For the parent who deleted it, or a school whose sender was approved since.',
  })
  @ApiOkResponse({ type: WelcomeOutcome })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'That person is not a guardian of this student.' })
  welcome(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) guardianId: string,
    @Req() request: Request,
  ): Promise<WelcomeOutcome> {
    return this.access.resendWelcome(caller(request).tenantId, id, guardianId);
  }
}

/**
 * A pupil's own app login, made from their student record (S3-API-23).
 *
 * Reached the way the record is, like a guardian's access. The login holds the
 * pupil role narrowed to their own record and nothing else.
 */
@ApiTags('students')
@Controller({ path: 'students', version: '1' })
export class PupilLoginController {
  constructor(private readonly access: AppAccessService) {}

  @Get(':id/login')
  @RequirePermission({ module: 'student_records', level: 'R', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPupilLogin',
    summary: 'A pupil’s own app login',
    description:
      'Their login phone, whether they have signed in, and whether the login holds the ' +
      'pupil role narrowed to their own record.',
  })
  @ApiOkResponse({ type: PupilLogin })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PupilLogin> {
    return this.access.pupilLogin(caller(request).tenantId, id);
  }

  @Put(':id/login')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setPupilLogin',
    summary: 'Give a pupil a login of their own, or change its phone',
    description:
      'Links a login to the record - a new one, never a parent’s, a teacher’s or another ' +
      'pupil’s - and grants the Pupil role at the child’s campus narrowed to their own ' +
      `record. Only for an enrolled pupil whose date of birth is on record and who is at ` +
      'least 13. Changing the number ends the sign-ins made with the old one. Then sends ' +
      'the welcome SMS with the school code. Repeating it is safe.',
  })
  @ApiOkResponse({ type: PupilLogin })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiConflictResponse({
    description: 'The number is somebody else’s login here, or the login is disabled.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Not enrolled, no date of birth on record, younger than 13, or the school has no Pupil role.',
  })
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetPupilLogin,
    @Req() request: Request,
  ): Promise<PupilLogin> {
    const { tenantId, userId } = caller(request);
    return this.access.setPupilLogin(tenantId, userId, id, body);
  }

  @Delete(':id/login')
  @RequirePermission({ module: 'student_records', level: 'W', row: STUDENT_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removePupilLogin',
    summary: 'Take a pupil’s login away',
    description:
      'The record stops naming the login, the Pupil role is revoked, and - when the login ' +
      'holds no other role here - every session it has is ended.',
  })
  @ApiOkResponse({ type: PupilLoginRemoval })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  @ApiNotFoundResponse({ description: 'The pupil has no login of their own.' })
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PupilLoginRemoval> {
    caller(request);
    return this.access.removePupilLogin(id);
  }
}

/**
 * The phone a member of staff signs in to the teacher app with.
 *
 * Staff reach as the register has it (S2-API-15): a campus, for somebody
 * whose grant covers it.
 */
@ApiTags('staff')
@Controller({ path: 'staff', version: '1' })
export class StaffLoginController {
  constructor(private readonly access: AppAccessService) {}

  @Get(':id/login')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getStaffLogin',
    summary: 'A member of staff’s app login',
    description: 'Their login phone, and whether they have ever signed in with it.',
  })
  @ApiOkResponse({ type: StaffLogin })
  @ApiForbiddenResponse({ description: 'Not permitted, or a member of staff out of reach.' })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<StaffLogin> {
    return this.access.staffLogin(caller(request).tenantId, id);
  }

  @Put(':id/login-phone')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'W', row: STAFF_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setStaffLoginPhone',
    summary: 'Set or confirm the phone a member of staff signs in with',
    description:
      'Sets their login’s phone, or - for somebody with no login - links the login that ' +
      'already has this number or makes one. Changing a number ends the sign-ins made with ' +
      'the old one. Roles are granted separately, on the roles screen.',
  })
  @ApiOkResponse({ type: StaffLogin })
  @ApiForbiddenResponse({ description: 'Not permitted, or a member of staff out of reach.' })
  @ApiConflictResponse({ description: 'The number is somebody else’s login here.' })
  setPhone(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetStaffLoginPhone,
    @Req() request: Request,
  ): Promise<StaffLogin> {
    return this.access.setStaffPhone(caller(request).tenantId, id, body);
  }
}
