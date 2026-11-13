import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { platformCaller } from '../authz/giver';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { TENANTS_MODULE } from '../platform/plans.service';
import { RolesService } from '../roles/roles.service';
import { RoleDto, RoleList, RolesExportQuery, RolesQuery, UpdateRoleDto } from '../roles/roles.dto';
import {
  DISABLE_PERSON,
  ENABLE_PERSON,
  EXPORT_422,
  EXPORT_PEOPLE,
  sendCsv,
  REACH_422,
  RESET_422,
  RESET_PASSWORD,
  TEMPORARY_ON_ADD,
  UPDATE_409,
  UPDATE_422,
  UPDATE_PERSON,
} from './people.controller';
import { PeopleService } from './people.service';
import {
  AddPerson,
  AddedPerson,
  Grant,
  GrantRole,
  GrantableRoleList,
  PasswordReset,
  PeopleExportQuery,
  PeoplePage,
  PeopleQuery,
  Person,
  UpdatePerson,
} from './people.dto';

const NOT_PERMITTED = 'Not a platform operator holding platform_tenants (R to read, W to change).';
const NO_SCHOOL = 'No such school: an unknown id, or a tenant that is not a school.';

/**
 * The platform sets up a school's people and roles (S4-API-64): before the
 * school is handed to its principal, the platform adds its logins, gives them
 * roles, and tightens what each role may do.
 *
 * The same contract as People and access and the role matrix (S4-API-63,
 * GET/PUT /v1/roles), under the school's id, and the same service code with a
 * platform operator as the giver (authz/giver.ts): "never above your own"
 * does not apply - the operator holds nothing in the school - while the last
 * admin guard does. Every write is audited in the school's trail and the
 * platform's, in one transaction.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/schools/:schoolId', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformSchoolPeopleController {
  constructor(
    private readonly people: PeopleService,
    private readonly roles: RolesService,
  ) {}

  @Get('people')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'platformSchoolPeople',
    summary: 'Everybody with a login at a school, and the roles they hold',
    description:
      'As GET /v1/people, for the school named: parents and pupils left out, by cursor, `q` on name, phone or email, ' +
      '`from` / `to` on the latest grant and `status`.',
  })
  @ApiOkResponse({ type: PeoplePage })
  @ApiBadRequestResponse({ description: 'A malformed cursor or limit.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  list(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Query() query: PeopleQuery): Promise<PeoplePage> {
    return this.people.list(platformCaller(schoolId), query);
  }

  @Get('people/export')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'platformSchoolExportPeople',
    summary: 'A school’s people list, with its filters, as a CSV',
    description: `As GET /v1/people/export, for the school named. ${EXPORT_PEOPLE}`,
  })
  @ApiOkResponse({ description: 'text/csv; charset=utf-8, with a byte order mark.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  @ApiUnprocessableEntityResponse({ description: EXPORT_422 })
  async exportPeople(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Query() query: PeopleExportQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { csv, filename } = await this.people.exportCsv(platformCaller(schoolId), query);
    sendCsv(response, filename, csv);
  }

  @Get('people/grantable-roles')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'platformSchoolGrantableRoles',
    summary: 'The roles the platform may give at a school',
    description:
      'Every role of the school except parent, pupil and the platform’s. `grantable` is always true and `why` ' +
      'null: a platform operator is not held to "never above your own".',
  })
  @ApiOkResponse({ type: GrantableRoleList })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  grantable(@Param('schoolId', ParseUUIDPipe) schoolId: string): Promise<GrantableRoleList> {
    return this.people.grantableRoles(platformCaller(schoolId));
  }

  @Post('people')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolAddPerson',
    summary: 'Add a login at a school, by phone or email',
    description:
      'As POST /v1/people: optionally a staff record’s login, optionally holding a role from the start. One ' +
      `transaction, audited in the school’s trail as the platform and in the platform’s. ${TEMPORARY_ON_ADD}`,
  })
  @ApiCreatedResponse({ type: AddedPerson })
  @ApiBadRequestResponse({ description: 'Neither a phone nor an email, or a phone that is not a number.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  @ApiConflictResponse({
    description:
      '`person_exists` (with `userId`): that phone or email is already a login there. ' +
      '`staff_has_login`: the staff record already has one.',
  })
  @ApiUnprocessableEntityResponse({ description: `${REACH_422} Or \`unknown_staff\`.` })
  add(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: AddPerson): Promise<AddedPerson> {
    return this.people.add(platformCaller(schoolId), body);
  }

  @Patch('people/:userId')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolUpdatePerson',
    summary: 'Change the name, phone or email of a person at a school',
    description:
      `As PATCH /v1/people/{userId}, without "never above your own": the operator may edit anyone there, ` +
      `the principal included. ${UPDATE_PERSON} In the school’s trail as the platform and in the platform’s.`,
  })
  @ApiOkResponse({ type: Person })
  @ApiBadRequestResponse({ description: 'Nothing to change, a name too short, or a phone or email that is not one.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such person at that school.` })
  @ApiConflictResponse({ description: UPDATE_409 })
  @ApiUnprocessableEntityResponse({ description: UPDATE_422 })
  update(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UpdatePerson,
  ): Promise<Person> {
    return this.people.update(platformCaller(schoolId), userId, body);
  }

  @Post('people/:userId/password-reset')
  @HttpCode(200)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolResetPassword',
    summary: 'Give a person at a school a new temporary password',
    description:
      `As POST /v1/people/{userId}/password-reset, without "never above your own": the principal included, which ` +
      `is how a school whose only administrator is locked out gets back in. ${RESET_PASSWORD} In both trails.`,
  })
  @ApiOkResponse({ type: PasswordReset })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such person at that school.` })
  @ApiUnprocessableEntityResponse({ description: RESET_422 })
  resetPassword(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<PasswordReset> {
    return this.people.resetPassword(platformCaller(schoolId), userId);
  }

  @Post('people/:userId/disable')
  @HttpCode(200)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolDisablePerson',
    summary: 'Stop a person at a school signing in',
    description: `As POST /v1/people/{userId}/disable, without "never above your own". ${DISABLE_PERSON} In both trails.`,
  })
  @ApiOkResponse({ type: Person })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such person at that school.` })
  @ApiConflictResponse({ description: '`last_admin`: the school’s last active principal or school admin.' })
  @ApiUnprocessableEntityResponse({ description: '`not_editable_here`: a parent’s or pupil’s login.' })
  disable(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<Person> {
    return this.people.disable(platformCaller(schoolId), userId);
  }

  @Post('people/:userId/enable')
  @HttpCode(200)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolEnablePerson',
    summary: 'Let a disabled person at a school sign in again',
    description: `As POST /v1/people/{userId}/enable. ${ENABLE_PERSON} In both trails.`,
  })
  @ApiOkResponse({ type: Person })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such person at that school.` })
  @ApiUnprocessableEntityResponse({ description: '`not_editable_here`: a parent’s or pupil’s login.' })
  enable(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<Person> {
    return this.people.enable(platformCaller(schoolId), userId);
  }

  @Post('people/:userId/grants')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolGrantRole',
    summary: 'Give a person at a school a role, with its reach',
    description:
      'As POST /v1/people/{userId}/grants, without "never above your own": any role but parent, pupil and the ' +
      'platform’s, at a campus or the whole school, optionally narrowed.',
  })
  @ApiCreatedResponse({ type: Grant })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such person at that school.` })
  @ApiConflictResponse({
    description:
      '`already_granted` (with `grantId`): that role at that campus is in force. ' +
      '`pupil_login`: the login is a pupil’s own.',
  })
  @ApiUnprocessableEntityResponse({ description: REACH_422 })
  grant(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: GrantRole,
  ): Promise<Grant> {
    return this.people.grant(platformCaller(schoolId), userId, body);
  }

  @Delete('people/:userId/grants/:grantId')
  @HttpCode(204)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolEndGrant',
    summary: 'End a role at a school now',
    description:
      'As DELETE /v1/people/{userId}/grants/{grantId}. Never the school’s last admin grant; "your own admin ' +
      'role" does not arise, the operator holding none there.',
  })
  @ApiNoContentResponse({ description: 'Ended.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or that person holds no such grant in force.` })
  @ApiConflictResponse({ description: '`last_admin`: the school’s last admin grant.' })
  @ApiUnprocessableEntityResponse({ description: '`not_grantable_here`: a parent or pupil role.' })
  async end(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('grantId', ParseUUIDPipe) grantId: string,
  ): Promise<void> {
    await this.people.end(platformCaller(schoolId), userId, grantId);
  }

  @Get('roles')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'platformSchoolRoles',
    summary: 'A school’s permission matrix',
    description: 'As GET /v1/roles, for the school named: every role with its row, and the modules it has switched on.',
  })
  @ApiOkResponse({ type: RoleList })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  roleList(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Query() query: RolesQuery): Promise<RoleList> {
    return this.roles.list(platformCaller(schoolId), query);
  }

  @Get('roles/export')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'platformSchoolExportRoles',
    summary: 'A school’s roles, with the list’s filters, as a CSV',
    description: 'As GET /v1/roles/export, for the school named.',
  })
  @ApiOkResponse({ description: 'text/csv; charset=utf-8, with a byte order mark.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: NO_SCHOOL })
  @ApiUnprocessableEntityResponse({ description: EXPORT_422 })
  async exportRoles(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Query() query: RolesExportQuery,
    @Res() response: Response,
  ): Promise<void> {
    const { csv, filename } = await this.roles.exportCsv(platformCaller(schoolId), query);
    sendCsv(response, filename, csv);
  }

  @Put('roles/:roleId')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'platformSchoolSaveRole',
    summary: 'Replace a school role’s permissions',
    description:
      'As PUT /v1/roles/{id}: the whole row, not a patch; only modules the school has. Audited, with the row ' +
      'before and after and the reason, in the school’s trail as the platform and in the platform’s.',
  })
  @ApiOkResponse({ type: RoleDto })
  @ApiBadRequestResponse({ description: 'A module twice, or one the school does not have.' })
  @ApiForbiddenResponse({ description: NOT_PERMITTED })
  @ApiNotFoundResponse({ description: `${NO_SCHOOL} Or no such role there.` })
  saveRole(
    @Param('schoolId', ParseUUIDPipe) schoolId: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Body() body: UpdateRoleDto,
  ): Promise<RoleDto> {
    return this.roles.update(platformCaller(schoolId), roleId, body);
  }
}
