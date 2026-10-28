import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { AlumniService } from './alumni.service';
import {
  AlumniCampusQuery,
  AlumniListQuery,
  AlumniOverview,
  AlumniPage,
  AlumnusParams,
  AlumnusView,
  GiveBackSummary,
  GiveBackView,
  OptOut,
  RecordAlumnus,
  RecordGiveBack,
  SetContactConsent,
} from './alumni.dto';

/**
 * The alumni register and what alumni give back (S4-API-10). See
 * AlumniService for the rules. Reads need `alumni` R; every write needs W.
 * Nothing here is money: donations are their own module.
 */
@ApiTags('alumni')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'alumni', version: '1' })
export class AlumniController {
  constructor(private readonly alumni: AlumniService) {}

  @Get('overview')
  @RequirePermission({ module: 'alumni', level: 'R' })
  @ApiOperation({ operationId: 'getAlumniOverview', summary: 'Alumni on record, new this year, contactable, mentors' })
  @ApiOkResponse({ type: AlumniOverview })
  @ApiForbiddenResponse({ description: 'No read access to alumni.' })
  overview(@Query() query: AlumniCampusQuery, @Req() request: Request): Promise<AlumniOverview> {
    const { tenantId, userId } = caller(request);
    return this.alumni.overview(tenantId, userId, query);
  }

  @Get()
  @RequirePermission({ module: 'alumni', level: 'R' })
  @ApiOperation({
    operationId: 'listAlumni',
    summary: 'The opt-in alumni register',
    description: 'Newest batch first. Email and phone appear only for an alumnus who agreed to be contacted.',
  })
  @ApiOkResponse({ type: AlumniPage })
  @ApiForbiddenResponse({ description: 'No read access to alumni.' })
  list(@Query() query: AlumniListQuery, @Req() request: Request): Promise<AlumniPage> {
    const { tenantId, userId } = caller(request);
    return this.alumni.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({ module: 'alumni', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'recordAlumnus',
    summary: 'Put an alumnus who asked to be on the register',
    description:
      'Needs how they opted in. Email and phone only with contact consent: sending either without it is refused, ' +
      'not dropped. Audited, without the contact details themselves.',
  })
  @ApiCreatedResponse({ type: AlumnusView })
  @ApiBadRequestResponse({ description: 'No name, or an email or phone that does not look right.' })
  @ApiUnprocessableEntityResponse({ description: 'Contact details without contact consent, or a pupil record at another campus.' })
  @ApiConflictResponse({ description: 'That pupil record is already on the register.' })
  @ApiForbiddenResponse({ description: 'No write access to alumni, or a campus the caller does not reach.' })
  record(@Body() body: RecordAlumnus, @Req() request: Request): Promise<AlumnusView> {
    const { tenantId, userId } = caller(request);
    return this.alumni.record(tenantId, userId, body);
  }

  @Post(':alumnusId/contact-consent')
  @RequirePermission({ module: 'alumni', level: 'W' })
  @ApiOperation({
    operationId: 'setAlumnusContactConsent',
    summary: 'Record that an alumnus agreed to be contacted, or withdrew it',
    description: 'Withdrawing clears the email and phone held. Audited.',
  })
  @ApiCreatedResponse({ type: AlumnusView })
  @ApiConflictResponse({ description: 'The alumnus opted out.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such alumnus at this school.' })
  consent(@Param() params: AlumnusParams, @Body() body: SetContactConsent, @Req() request: Request): Promise<AlumnusView> {
    const { tenantId, userId } = caller(request);
    return this.alumni.setContactConsent(tenantId, userId, params.alumnusId, body);
  }

  @Post(':alumnusId/opt-out')
  @RequirePermission({ module: 'alumni', level: 'W' })
  @ApiOperation({
    operationId: 'optOutAlumnus',
    summary: 'An alumnus leaves the register',
    description: 'One-way. Everything but their name and batch is cleared. Audited. Not repeatable.',
  })
  @ApiCreatedResponse({ type: AlumnusView })
  @ApiConflictResponse({ description: 'Already opted out.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such alumnus at this school.' })
  optOut(@Param() params: AlumnusParams, @Body() body: OptOut, @Req() request: Request): Promise<AlumnusView> {
    const { tenantId, userId } = caller(request);
    return this.alumni.optOut(tenantId, userId, params.alumnusId, body);
  }

  @Get('give-back')
  @RequirePermission({ module: 'alumni', level: 'R' })
  @ApiOperation({ operationId: 'getAlumniGiveBack', summary: 'Give-back this financial year by kind, and the latest entries' })
  @ApiOkResponse({ type: GiveBackSummary })
  @ApiForbiddenResponse({ description: 'No read access to alumni.' })
  giveBack(@Query() query: AlumniCampusQuery, @Req() request: Request): Promise<GiveBackSummary> {
    const { tenantId, userId } = caller(request);
    return this.alumni.giveBack(tenantId, userId, query);
  }

  @Post(':alumnusId/give-back')
  @RequirePermission({ module: 'alumni', level: 'W' })
  @ApiOperation({
    operationId: 'recordAlumniGiveBack',
    summary: 'Record a career talk, mentoring, an internship or content an alumnus gave',
    description: 'Once it has happened. Audited.',
  })
  @ApiCreatedResponse({ type: GiveBackView })
  @ApiBadRequestResponse({ description: 'No note, or a day still to come.' })
  @ApiConflictResponse({ description: 'The alumnus opted out.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such alumnus at this school.' })
  recordGiveBack(
    @Param() params: AlumnusParams,
    @Body() body: RecordGiveBack,
    @Req() request: Request,
  ): Promise<GiveBackView> {
    const { tenantId, userId } = caller(request);
    return this.alumni.recordGiveBack(tenantId, userId, params.alumnusId, body);
  }
}

export function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
