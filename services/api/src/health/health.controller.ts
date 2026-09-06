import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { HealthResponse } from './health.dto';

/**
 * Liveness. Version-neutral on purpose: a load balancer's health check must not
 * have to be reconfigured because the API moved from v1 to v2.
 *
 * This says only that the process is up and serving. Readiness - can it reach
 * Postgres, Redis and OpenFGA - is a separate endpoint that arrives with the
 * dependencies it would check, in S1-DAT-01.
 */
@ApiTags('health')
@Controller({ path: 'healthz', version: VERSION_NEUTRAL })
export class HealthController {
  private readonly startedAt = Date.now();

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness probe', operationId: 'getHealth' })
  @ApiOkResponse({ type: HealthResponse })
  get(): HealthResponse {
    return {
      status: 'ok',
      version: process.env['npm_package_version'] ?? '0.0.0',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }
}
