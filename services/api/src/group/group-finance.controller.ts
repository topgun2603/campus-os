import { Controller, Get, Header, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { GroupFinanceService } from './group-finance.service';
import { GroupFinance, GroupFinanceQuery } from './group-finance.dto';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * The group console's consolidated finance (S4-GRP-02, handoff route
 * /group/finance). Read-only, by permission row - group_finance R, a money
 * module, so only through a grant with no section or class scope - never by a
 * role's name. Which campuses is the grant's branch scope.
 */
@ApiTags('group')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'group/finance', version: '1' })
export class GroupFinanceController {
  constructor(private readonly finance: GroupFinanceService) {}

  @Get()
  @RequirePermission({ module: 'group_finance', level: 'R', unscoped: true })
  @ApiOperation({
    operationId: 'getGroupFinance',
    summary: 'Income, expenses, net and receivables per campus and for the group, by month',
    description:
      'For each campus the caller’s grant reaches, within this school only, over whole calendar months: fees ' +
      'collected, course sales, payroll and the platform’s commission from the records the school keeps; donations ' +
      'apart as restricted funds; receivables by age at the period’s end. A category the school keeps no record of ' +
      'is null ("not recorded"), never zero. The consolidated figures are the campuses added up, less eliminations.',
  })
  @ApiOkResponse({ type: GroupFinance })
  @ApiBadRequestResponse({ description: 'A malformed month, from after to, more than twelve months, or a period not yet begun.' })
  @ApiForbiddenResponse({ description: 'No group_finance R through a grant with no scope.' })
  read(@Query() query: GroupFinanceQuery, @Req() request: Request): Promise<GroupFinance> {
    const { tenantId, userId } = caller(request);
    return this.finance.finance(tenantId, userId, query);
  }

  @Get('csv')
  @RequirePermission({ module: 'group_finance', level: 'R', unscoped: true })
  @Header('cache-control', 'no-store')
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'downloadGroupFinanceCsv',
    summary: 'The same figures as CSV',
    description:
      'One row per campus or the group, month (and the period total) and line, then receivables by age. Amounts ' +
      'in paise and in rupees with Indian digit grouping; "not recorded" where the JSON has null.',
  })
  @ApiOkResponse({ description: 'text/csv' })
  @ApiBadRequestResponse({ description: 'As the JSON.' })
  @ApiForbiddenResponse({ description: 'No group_finance R through a grant with no scope.' })
  async csv(@Query() query: GroupFinanceQuery, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId, userId } = caller(request);
    const body = await this.finance.csv(tenantId, userId, query);
    const name = `group-finance-${query.from ?? 'from'}-${query.to ?? 'to'}.csv`.replace(/[^A-Za-z0-9._-]/g, '');
    response
      .status(200)
      .type('text/csv; charset=utf-8')
      .setHeader('content-disposition', `attachment; filename="${name}"`)
      .send(body);
  }
}
