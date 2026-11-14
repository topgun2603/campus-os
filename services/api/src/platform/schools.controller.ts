import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { CreateSchool, CreatedSchool, PlatformAuditEntry, SchoolProfile, SchoolState, SetSchoolStatus } from './schools.dto';
import { SchoolsService } from './schools.service';
import { ExportService } from '../export/export.service';

/**
 * Opening, reading, suspending and reopening a school from the platform
 * console (S4-PLT-10, 11, 12). Behind platform_tenants in the platform tenant:
 * R reads, A opens and suspends.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/schools', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SchoolsController {
  constructor(
    private readonly schools: SchoolsService,
    private readonly exports: ExportService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'createSchool',
    summary: 'Open a school: its address, campus, standard roles, lists and its principal, on a package and a trial',
    description:
      'Audited in the platform’s trail and in the new school’s. With an email the principal gets a temporary ' +
      'password, shown once in this answer and never again; without one they sign in with a phone code.',
  })
  @ApiCreatedResponse({ type: CreatedSchool })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiConflictResponse({ description: 'The address (slug) is taken.' })
  @ApiBadRequestResponse({ description: 'No planId: every school opens on a package (ADR-0033).' })
  @ApiNotFoundResponse({ description: 'No such plan. Nothing is opened.' })
  @ApiUnprocessableEntityResponse({ description: 'A retired plan, or one holding no product. Nothing is opened.' })
  open(@Body() body: CreateSchool): Promise<CreatedSchool> {
    return this.schools.open(body);
  }

  @Get('audit')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'listPlatformAudit',
    summary: 'What the platform did: plans, openings, suspensions, Claude switches, act-as sessions, roles',
    description:
      'The platform’s own trail and, from each school’s, what an operator did there; newest first, at most 500. ' +
      'days is 1 to 365 (default 30), or from and to (YYYY-MM-DD, India time, inclusive, at most 366 days); ' +
      'signIns=true adds sign-ins.',
  })
  @ApiOkResponse({ type: [PlatformAuditEntry] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  audit(
    @Query('days') days?: string,
    @Query('signIns') signIns?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<PlatformAuditEntry[]> {
    if ((from === undefined) !== (to === undefined)) throw new BadRequestException('A custom span needs both from and to.');
    if (from !== undefined && to !== undefined) {
      const shape = /^\d{4}-\d{2}-\d{2}$/;
      if (!shape.test(from) || !shape.test(to)) throw new BadRequestException('from and to are YYYY-MM-DD.');
      // India time: a day starts at 18:30 UTC the evening before.
      const since = new Date(Date.parse(`${from}T00:00:00+05:30`));
      const until = new Date(Date.parse(`${to}T00:00:00+05:30`) + 86_400_000);
      const span = (until.getTime() - since.getTime()) / 86_400_000;
      if (!(span >= 1)) throw new BadRequestException('from is after to.');
      if (span > 366) throw new BadRequestException('A custom span is at most 366 days.');
      return this.schools.trail({ since, until }, signIns === 'true');
    }
    const n = Math.min(365, Math.max(1, Math.round(Number(days ?? 30)) || 30));
    return this.schools.trail({ since: new Date(Date.now() - n * 86_400_000), until: new Date(Date.now() + 60_000) }, signIns === 'true');
  }

  @Get('states')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listSchoolStates', summary: 'Every school’s status, when it joined and when its trial ends' })
  @ApiOkResponse({ type: [SchoolState] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  states(): Promise<SchoolState[]> {
    return this.schools.states();
  }

  @Get(':id/profile')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSchoolProfile',
    summary: 'One school: its profile, status, trial, counts, principals and last activity',
  })
  @ApiOkResponse({ type: SchoolProfile })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  profile(@Param('id', ParseUUIDPipe) id: string): Promise<SchoolProfile> {
    return this.schools.profile(id);
  }

  @Get(':id/export')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiProduces('application/x-ndjson')
  @ApiOperation({
    operationId: 'exportSchoolForPlatform',
    summary: 'Everything a school holds, as a download: when it leaves, or when it asks',
    description:
      'The same export a school takes of itself (newline-delimited JSON, a manifest first; credentials, ' +
      'sessions and one-time codes left out), audited in the platform’s trail and the school’s before a byte is sent.',
  })
  @ApiOkResponse({ description: 'application/x-ndjson, one JSON object per line.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  async export(@Param('id', ParseUUIDPipe) id: string, @Res() response: Response): Promise<void> {
    const { slug, label } = await this.schools.exportStarted(id);
    const at = new Date().toISOString().slice(0, 10);
    response.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    response.setHeader('content-disposition', `attachment; filename="${slug}-export-${at}.ndjson"`);
    response.setHeader('cache-control', 'no-store');
    // No reader in the school: a pupil's Aadhaar goes out as its last four only
    // (S4-API-100). The school takes the whole numbers in its own export.
    await this.exports.stream(id, response, label);
    response.end();
  }

  @Post(':id/status')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'setSchoolStatus',
    summary: 'Suspend a school (nobody can sign in) or reopen it, with a reason',
    description: 'Nothing in the school is changed or removed. Audited in the platform’s trail and the school’s.',
  })
  @ApiOkResponse({ type: SchoolProfile })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({ description: 'Already in that status.' })
  status(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetSchoolStatus): Promise<SchoolProfile> {
    return this.schools.setStatus(id, body);
  }
}
