import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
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
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { AssignPlan, CreatePlan, Plan, PlanChange, PlanList, TenantOverview, UpdatePlan } from './plans.dto';
import { PlansService, TENANTS_MODULE } from './plans.service';

/**
 * Schools, plans and MRR for the platform console (S4-API-07).
 *
 * Behind a permission row on `platform_tenants` in the platform tenant, never
 * the operator role's name: R reads, A writes. A school - whatever cells it
 * authors for itself - is refused, because the guard refuses every tenant that
 * is not the platform. What a plan then does to a school is not decided here:
 * it is the gate every permission check already asks (migration 0128).
 */
@ApiTags('platform')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get('tenants')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPlatformTenants',
    summary: 'Every school with its plan, its modules, any scheduled change, and the MRR',
    description:
      'The MRR is the sum of plan list prices and says so. Nothing about anybody inside a school.',
  })
  @ApiOkResponse({ type: TenantOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  tenants(): Promise<TenantOverview> {
    return this.plans.overview();
  }

  @Get('plans')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listPlans', summary: 'Every plan, and the modules a plan may include' })
  @ApiOkResponse({ type: PlanList })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(): Promise<PlanList> {
    return this.plans.listPlans();
  }

  @Post('plans')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'createPlan', summary: 'Create a plan' })
  @ApiCreatedResponse({ type: Plan })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiConflictResponse({ description: 'A plan with that key exists.' })
  @ApiUnprocessableEntityResponse({ description: 'A module that is not a school module.' })
  create(@Body() body: CreatePlan): Promise<Plan> {
    return this.plans.createPlan(body);
  }

  @Patch('plans/:id')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updatePlan',
    summary: 'Edit a plan; removing a module takes it from every school on the plan',
    description:
      'Refused (409, code closes_modules_with_data) when it would close a module a school on ' +
      'the plan holds data in, unless acknowledgeClosedModules names it. Data is never deleted.',
  })
  @ApiOkResponse({ type: Plan })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such plan.' })
  @ApiConflictResponse({ description: 'Closes a module a school holds data in, unacknowledged.' })
  @ApiUnprocessableEntityResponse({ description: 'A module that is not a school module.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePlan): Promise<Plan> {
    return this.plans.updatePlan(id, body);
  }

  @Post('tenants/:id/plan')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'assignPlan',
    summary: 'Put a school on a plan, from now or from a date',
    description:
      'Audited in the platform trail. A future date is a scheduled change: the gate starts to ' +
      'read it when the moment arrives. Insert-only; correcting one is a later change.',
  })
  @ApiCreatedResponse({ type: PlanChange })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such school or plan.' })
  @ApiConflictResponse({
    description:
      'Already on that plan at that moment, the moment is taken, or the change closes a module ' +
      'the school holds data in (code closes_modules_with_data) and was not acknowledged.',
  })
  @ApiUnprocessableEntityResponse({ description: 'A retired plan, or a time in the past or beyond a year.' })
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() body: AssignPlan): Promise<PlanChange> {
    return this.plans.assign(id, body);
  }
}
