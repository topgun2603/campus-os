import { Body, Controller, Get, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { FeeRiskList, FeeRiskRun, RunFeeRisk } from './fee-risk.dto';
import { FeeRiskService } from './fee-risk.service';

/**
 * The finance screen's "default risk", as a model's proposals a person decides
 * (S4-AI-06). Both routes need invoicing_payments W: the office's cell, which
 * no family holds. Confirming or rejecting a nudge is the general
 * PATCH /v1/ai/proposals/{id}/confirm | reject.
 */
@ApiTags('finance')
@Controller({ path: 'finance/fee-risk', version: '1' })
export class FeeRiskController {
  constructor(private readonly risk: FeeRiskService) {}

  @Get()
  @RequirePermission({ module: 'invoicing_payments', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listFeeRisk',
    summary: 'Open fee reminders a model recommends, highest default risk first',
    description:
      'One undecided, unexpired nudge proposal per overdue bill the caller reaches, with its ' +
      'score out of 100, the reasons that make it up (each with its points), and for each ' +
      'guardian the channel and time the model recommends. The score reads only the school’s ' +
      'own payment history - days late, part payments, reminders - and never a protected ' +
      'attribute. Nothing has been sent: a person confirms each reminder.',
  })
  @ApiOkResponse({ type: FeeRiskList })
  @ApiForbiddenResponse({ description: 'No write access to invoicing and payments, or a support session.' })
  list(@Req() request: Request): Promise<FeeRiskList> {
    const { tenantId, userId } = who(request);
    return this.risk.list(tenantId, userId);
  }

  @Post('run')
  @HttpCode(200)
  @RequirePermission({ module: 'invoicing_payments', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'runFeeRisk',
    summary: 'Ask the fee-default model about the overdue bills in reach',
    description:
      'The AI service scores each overdue bill and files a nudge proposal; it sends nothing. ' +
      'Asking twice on one day keeps the proposals already on file, and a new day’s proposal ' +
      'replaces an undecided one from an earlier day.',
  })
  @ApiOkResponse({ type: FeeRiskRun })
  @ApiForbiddenResponse({ description: 'No write access to invoicing and payments, or a support session.' })
  @ApiUnprocessableEntityResponse({ description: 'The AI service refused the inputs.' })
  @ApiServiceUnavailableResponse({ description: 'The AI service is not configured or not reachable.' })
  run(@Body() body: RunFeeRisk, @Req() request: Request): Promise<FeeRiskRun> {
    const { tenantId, userId } = who(request);
    return this.risk.run(tenantId, userId, body);
  }
}

function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
