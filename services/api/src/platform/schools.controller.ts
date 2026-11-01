import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { CreateSchool, CreatedSchool, PlatformAuditEntry, SchoolProfile, SchoolState, SetSchoolStatus } from './schools.dto';
import { SchoolsService } from './schools.service';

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
  constructor(private readonly schools: SchoolsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'createSchool',
    summary: 'Open a school: its address, campus, standard roles, lists and its principal, on a plan and a trial',
    description:
      'Audited in the platform’s trail and in the new school’s. With an email the principal gets a temporary ' +
      'password, shown once in this answer and never again; without one they sign in with a phone code.',
  })
  @ApiCreatedResponse({ type: CreatedSchool })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiConflictResponse({ description: 'The address (slug) is taken.' })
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
      'days is 1 to 365 (default 30); signIns=true adds sign-ins.',
  })
  @ApiOkResponse({ type: [PlatformAuditEntry] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  audit(@Query('days') days?: string, @Query('signIns') signIns?: string): Promise<PlatformAuditEntry[]> {
    const n = Math.min(365, Math.max(1, Math.round(Number(days ?? 30)) || 30));
    return this.schools.trail(n, signIns === 'true');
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
