import { Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { ApiVitals, DatabaseFacts, HealthAlert, HealthAlerts, HealthCheck, HealthHistory, HealthService, JobStatus, WorkQueue } from './health';
import { IntegrationStatus } from './integrations-env';
import { IntegrationsService } from './integrations';
import { TENANTS_MODULE } from './plans.service';

export { integrations, masked } from './integrations-env';
export type { IntegrationStatus } from './integrations-env';

/**
 * What the deployment is connected to, and how it is doing (owner,
 * 2026-11-01: "integrations status" S4-PLT-16, "system health" S4-PLT-18;
 * 2026-11-02: health that tells the truth, S4-PLT-24, in ./health).
 *
 * Never a secret: a key is "set" or "not set", a Razorpay key says only
 * whether it is a test or a live one.
 */
export { HealthCheck } from './health';
export class SystemStatus {
  @ApiProperty({ format: 'date-time' }) checkedAt!: string;
  @ApiProperty() environment!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ type: [IntegrationStatus] }) integrations!: IntegrationStatus[];
  @ApiProperty({ type: [HealthCheck] }) health!: HealthCheck[];
  @ApiProperty({ type: [JobStatus], description: 'Each background job in this process: when it last ran, and how.' }) jobs!: JobStatus[];
  @ApiProperty({ type: [WorkQueue], description: 'Work stuck or failing, per queue, with the schools it is at.' }) work!: WorkQueue[];
  @ApiProperty({ type: ApiVitals }) vitals!: ApiVitals;
  @ApiProperty({ type: DatabaseFacts, nullable: true }) database!: DatabaseFacts | null;
  @ApiProperty({ type: [HealthAlert], description: 'Checks down for five minutes or more.' }) alerts!: HealthAlert[];
}

@Injectable()
export class SystemService {
  constructor(
    private readonly health: HealthService,
    private readonly settings: IntegrationsService,
  ) {}

  async status(): Promise<SystemStatus> {
    const [snapshot, integrations, alerts] = await Promise.all([this.health.snapshot(), this.settings.list(), this.health.alerts()]);
    return {
      checkedAt: new Date().toISOString(),
      environment: process.env['NODE_ENV'] ?? 'development',
      version: process.env['APP_VERSION'] ?? 'local',
      integrations,
      ...snapshot,
      alerts: alerts.items,
    };
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/system', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class SystemController {
  constructor(
    private readonly system: SystemService,
    private readonly health: HealthService,
  ) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSystemStatus',
    summary: 'What this deployment is connected to, and live health: database, Claude service, API, jobs, backups',
    description: 'No secret is ever returned: a key is set or not; a Razorpay key says only test or live.',
  })
  @ApiOkResponse({ type: SystemStatus })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  status(): Promise<SystemStatus> {
    return this.system.status();
  }

  @Get('history')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSystemHistory',
    summary: 'Each check over a range: when it changed state, its uptime, and how often it went down',
    description: 'from and to are days (2026-11-02, in India) or timestamps; the last 24 hours when left out; at most 92 days.',
  })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: HealthHistory })
  @ApiBadRequestResponse({ description: 'A date that is not one, a range the wrong way round, or one over 92 days.' })
  history(@Query('from') from?: string, @Query('to') to?: string): Promise<HealthHistory> {
    return this.health.history(from, to);
  }

  @Get('alerts')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({
    operationId: 'getSystemAlerts',
    summary: 'Checks down for five minutes or more - the number on the platform bell',
    description: 'Read from what the sampler last recorded, so it is cheap: no check is run.',
  })
  @ApiOkResponse({ type: HealthAlerts })
  alerts(): Promise<HealthAlerts> {
    return this.health.alerts();
  }
}
