import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { GroupBenchmarkService } from './group-benchmark.service';
import { GroupBenchmark, GroupBenchmarkQuery } from './group-benchmark.dto';
import { MIN_PUPILS } from './disclosure';

/**
 * The group console's benchmarking screen (S4-API-12, handoff route
 * /group/benchmark). One read, by permission row - group_benchmarking R -
 * never by a role's name. Which campuses is the grant's branch scope.
 */
@ApiTags('group')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'group', version: '1' })
export class GroupBenchmarkController {
  constructor(private readonly benchmarks: GroupBenchmarkService) {}

  @Get('benchmark')
  @RequirePermission({ module: 'group_benchmarking', level: 'R' })
  @ApiOperation({
    operationId: 'getGroupBenchmark',
    summary: 'Campuses side by side: attendance, fee collection and marks average',
    description:
      'For each campus the caller’s grant reaches whole, within this school only, over whole ' +
      'calendar months. Aggregates only: no pupil row is read out, and a figure built from fewer ' +
      `than ${MIN_PUPILS} pupils is withheld, as is any group figure that would reveal one.`,
  })
  @ApiOkResponse({ type: GroupBenchmark })
  @ApiBadRequestResponse({ description: 'A malformed month, from after to, more than twelve months, or a period not yet begun.' })
  @ApiForbiddenResponse({ description: 'No group_benchmarking R.' })
  benchmark(@Query() query: GroupBenchmarkQuery, @Req() request: Request): Promise<GroupBenchmark> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.benchmarks.benchmark(context.tenantId, claims.sub, query);
  }
}
