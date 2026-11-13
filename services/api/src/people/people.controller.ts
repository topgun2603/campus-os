import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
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
import { RequirePermission } from '../authz/permission.decorator';
import { schoolCaller } from '../authz/giver';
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

export const EXPORT_PEOPLE =
  'Everybody the same filters list - `q`, `from`, `to`, `status`, no paging - as a CSV: name, email, phone, login ' +
  '(active or disabled), the roles in force with their reach (joined by semicolons), the date of their latest ' +
  'grant (or of the login, when they were never given one) and their last sign-in. A cell starting = + - @ is ' +
  'quoted as text. At most 50,000 people: more is a 422 before any bytes. Every download is audited as ' +
  '`people.exported` with its filters and row count.';
export const EXPORT_422 = '`too_many_rows`: more than 50,000 match; narrow the dates or the search.';

export const NO_ACCESS = 'No access to roles and audit at this level.';
export const REACH_422 =
  'A campus, class or subject not at this school (`unknown_campus`, `unknown_class`, ' +
  '`unknown_subject`), an unknown role (`unknown_role`), a parent, pupil or platform role ' +
  '(`not_grantable_here`), or an end date in the past (`past_end`).';

export const TEMPORARY_ON_ADD =
  'A login with an email is given a temporary password, returned once as `temporaryPassword` and kept only ' +
  'as its hash; a login by phone alone signs in by code, and `temporaryPassword` is null.';
export const RESET_PASSWORD =
  'A new temporary password, returned once; it replaces any password they had, lifts a lock from failed ' +
  'sign-ins, and ends every session of theirs. Audited without the password.';
export const RESET_422 =
  '`no_email`: the login signs in by phone with a one-time code and has no password. `not_editable_here`: a ' +
  'parent’s or pupil’s login, which the student record manages.';
export const DISABLE_PERSON =
  'They can no longer sign in by any means, every session of theirs ends, and a token already issued reaches ' +
  'nothing. Their roles are kept, so enabling them gives back what they had. Audited. Already disabled: ' +
  'answered as they are, nothing written.';
export const ENABLE_PERSON =
  'A disabled login may sign in again, holding the roles it kept. Audited. Not disabled: answered as they ' +
  'are, nothing written.';

export const UPDATE_PERSON =
  'Only the fields sent change; `null` clears a phone or an email, and one of the two must remain. ' +
  'A changed phone or email ends every session of that login. The staff record’s own phone and ' +
  'email are the register’s and are left alone. Audited with the values before and after.';
export const UPDATE_409 =
  '`phone_taken` / `email_taken`: another login at this school signs in with it (email ignoring case).';
export const UPDATE_422 =
  '`needs_phone_or_email`: the change would leave neither. `not_editable_here`: a parent’s or ' +
  'pupil’s login, which the student record manages.';

/**
 * People and access (S4-API-63): everybody at the school with a login who is
 * not there through app access, the roles they hold, and the giving and
 * ending of those roles.
 */
@ApiTags('People')
@Controller({ path: 'people', version: '1' })
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPeople',
    summary: 'Everybody with a login here, and the roles they hold',
    description:
      'Ordered by name, by cursor. Leaves out logins that are only app access - parents and ' +
      'pupils, who are managed from the student record. `q` matches name, phone or email. ' +
      'Each person carries the grants in force: not ended, or ending in the future. `from` (inclusive) and ' +
      '`to` (exclusive) keep people whose most recent grant - given when, ended or not - falls in the range, ' +
      'or, for a login never given a role, whose login was made in it. `status` is active or disabled.',
  })
  @ApiOkResponse({ type: PeoplePage })
  @ApiBadRequestResponse({ description: 'A malformed cursor or limit.' })
  @ApiForbiddenResponse({ description: NO_ACCESS })
  list(@Query() query: PeopleQuery): Promise<PeoplePage> {
    return this.people.list(schoolCaller(), query);
  }

  @Get('export')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'exportPeople',
    summary: 'The people list, with its filters, as a CSV',
    description: EXPORT_PEOPLE,
  })
  @ApiOkResponse({ description: 'text/csv; charset=utf-8, with a byte order mark.' })
  @ApiBadRequestResponse({ description: 'A malformed date or status.' })
  @ApiForbiddenResponse({ description: NO_ACCESS })
  @ApiUnprocessableEntityResponse({ description: EXPORT_422 })
  async export(@Query() query: PeopleExportQuery, @Res() response: Response): Promise<void> {
    const { csv, filename } = await this.people.exportCsv(schoolCaller(), query);
    sendCsv(response, filename, csv);
  }

  @Get('grantable-roles')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listGrantableRoles',
    summary: 'The roles this person may give',
    description:
      'Every role of the school except parent, pupil and the platform’s. `grantable` is false, ' +
      'with `why`, when the role gives more on some module than the caller holds - nobody ' +
      'gives a role above their own.',
  })
  @ApiOkResponse({ type: GrantableRoleList })
  @ApiForbiddenResponse({ description: NO_ACCESS })
  grantable(): Promise<GrantableRoleList> {
    return this.people.grantableRoles(schoolCaller());
  }

  @Post()
  // A staff record named is reached as the staff register reaches it: a
  // campus head links a login only to their own campus's staff.
  @RequirePermission({ module: 'roles_audit', level: 'W', row: { kind: 'staff', from: 'body', key: 'staffId' } })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addPerson',
    summary: 'Add a login, by phone or email',
    description:
      'Optionally the login of a staff record that has none, and optionally holding a role ' +
      'from the start, under the same rules as granting one. One transaction: refused, ' +
      `nothing is made. No welcome message is sent. ${TEMPORARY_ON_ADD}`,
  })
  @ApiCreatedResponse({ type: AddedPerson })
  @ApiBadRequestResponse({ description: 'Neither a phone nor an email, or a phone that is not a number.' })
  @ApiForbiddenResponse({
    description:
      `${NO_ACCESS} Or \`above_your_own\`: the role gives more than you hold. Or a staff record ` +
      'out of reach - which includes another school’s and an id that names nobody.',
  })
  @ApiConflictResponse({
    description:
      '`person_exists` (with `userId`): that phone or email is already a login here. ' +
      '`staff_has_login`: the staff record already has one.',
  })
  @ApiUnprocessableEntityResponse({ description: `${REACH_422} Or \`unknown_staff\`.` })
  add(@Body() body: AddPerson): Promise<AddedPerson> {
    return this.people.add(schoolCaller(), body);
  }

  @Patch(':userId')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updatePerson',
    summary: 'Change a person’s name, phone or email',
    description: UPDATE_PERSON,
  })
  @ApiOkResponse({ type: Person })
  @ApiBadRequestResponse({ description: 'Nothing to change, a name too short, or a phone or email that is not one.' })
  @ApiForbiddenResponse({
    description: `${NO_ACCESS} Or \`above_your_own\`: they hold a role you could not give.`,
  })
  @ApiNotFoundResponse({ description: 'No such person at this school.' })
  @ApiConflictResponse({ description: UPDATE_409 })
  @ApiUnprocessableEntityResponse({ description: UPDATE_422 })
  update(@Param('userId', ParseUUIDPipe) userId: string, @Body() body: UpdatePerson): Promise<Person> {
    return this.people.update(schoolCaller(), userId, body);
  }

  @Post(':userId/password-reset')
  @HttpCode(200)
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'resetPassword',
    summary: 'Give a person a new temporary password',
    description: `${RESET_PASSWORD} Not your own: change that with POST /v1/me/password.`,
  })
  @ApiOkResponse({ type: PasswordReset })
  @ApiForbiddenResponse({
    description: `${NO_ACCESS} Or \`above_your_own\`: they hold a role you could not give.`,
  })
  @ApiNotFoundResponse({ description: 'No such person at this school.' })
  @ApiUnprocessableEntityResponse({
    description: `${RESET_422} \`use_change_password\`: your own login.`,
  })
  resetPassword(@Param('userId', ParseUUIDPipe) userId: string): Promise<PasswordReset> {
    return this.people.resetPassword(schoolCaller(), userId);
  }

  @Post(':userId/disable')
  @HttpCode(200)
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'disablePerson', summary: 'Stop a person signing in', description: DISABLE_PERSON })
  @ApiOkResponse({ type: Person })
  @ApiForbiddenResponse({
    description:
      `${NO_ACCESS} Or \`not_yourself\`: your own login. Or \`above_your_own\`: they hold a role you could not give.`,
  })
  @ApiNotFoundResponse({ description: 'No such person at this school.' })
  @ApiConflictResponse({ description: '`last_admin`: the school’s last active principal or school admin.' })
  @ApiUnprocessableEntityResponse({ description: '`not_editable_here`: a parent’s or pupil’s login.' })
  disable(@Param('userId', ParseUUIDPipe) userId: string): Promise<Person> {
    return this.people.disable(schoolCaller(), userId);
  }

  @Post(':userId/enable')
  @HttpCode(200)
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'enablePerson', summary: 'Let a disabled person sign in again', description: ENABLE_PERSON })
  @ApiOkResponse({ type: Person })
  @ApiForbiddenResponse({
    description:
      `${NO_ACCESS} Or \`not_yourself\`: your own login. Or \`above_your_own\`: they hold a role you could not give.`,
  })
  @ApiNotFoundResponse({ description: 'No such person at this school.' })
  @ApiUnprocessableEntityResponse({ description: '`not_editable_here`: a parent’s or pupil’s login.' })
  enable(@Param('userId', ParseUUIDPipe) userId: string): Promise<Person> {
    return this.people.enable(schoolCaller(), userId);
  }

  @Post(':userId/grants')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'grantRole',
    summary: 'Give a person a role, with its reach',
    description:
      'At a campus or the whole school, optionally narrowed to classes, subjects or their own ' +
      'sections, optionally until a date. Only a role whose every module level is at most the ' +
      'caller’s own at that campus. The same role at the same campus already in force is a ' +
      '409 rather than a change of reach: end it and give it again, so the record says both.',
  })
  @ApiCreatedResponse({ type: Grant })
  @ApiForbiddenResponse({ description: `${NO_ACCESS} Or \`above_your_own\`.` })
  @ApiNotFoundResponse({ description: 'No such person at this school.' })
  @ApiConflictResponse({
    description:
      '`already_granted` (with `grantId`): that role at that campus is in force. ' +
      '`pupil_login`: the login is a pupil’s own.',
  })
  @ApiUnprocessableEntityResponse({ description: REACH_422 })
  grant(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: GrantRole,
  ): Promise<Grant> {
    return this.people.grant(schoolCaller(), userId, body);
  }

  @Delete(':userId/grants/:grantId')
  @HttpCode(204)
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'endGrant',
    summary: 'End a role now',
    description:
      'Sets its end to now; the row stays, as the record of what they held. Somebody left ' +
      'holding no role is signed out everywhere. Never the school’s last admin grant, and ' +
      'never one’s own admin grant.',
  })
  @ApiNoContentResponse({ description: 'Ended.' })
  @ApiForbiddenResponse({
    description: `${NO_ACCESS} Or \`own_admin\`: your own admin role. Or \`above_your_own\`.`,
  })
  @ApiNotFoundResponse({ description: 'That person holds no such grant in force.' })
  @ApiConflictResponse({ description: '`last_admin`: the school’s last admin grant.' })
  @ApiUnprocessableEntityResponse({ description: '`not_grantable_here`: a parent or pupil role.' })
  async end(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('grantId', ParseUUIDPipe) grantId: string,
  ): Promise<void> {
    await this.people.end(schoolCaller(), userId, grantId);
  }
}

/** A CSV download: never cached, never sniffed, named for the file it saves as. */
export function sendCsv(response: Response, filename: string, csv: string): void {
  response
    .status(200)
    .type('text/csv; charset=utf-8')
    .setHeader('content-disposition', `attachment; filename="${filename}"`)
    .setHeader('cache-control', 'no-store')
    .send(csv);
}
