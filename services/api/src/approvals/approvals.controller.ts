import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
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
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ApprovalsService } from './approvals.service';
import {
  ApprovalDecision,
  ApprovalQuery,
  ApprovalRequest,
  RaiseApproval,
  WithdrawApproval,
} from './approvals.dto';

/**
 * The queue of decisions waiting on a person.
 *
 * Every other controller here declares its permission in a decorator, and
 * this one deliberately does not. The module an approval is about lives in
 * the row, and the guard runs before the row is read - so a decorator could
 * only name a fixed module, and naming one would let somebody holding A on
 * invoicing_payments decide a payroll request. The check is in the service,
 * against the module the row names. The global AuthGuard still applies, so
 * none of this is reachable without a token.
 */
@ApiTags('approvals')
@Controller({ path: 'approvals', version: '1' })
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listApprovals',
    summary: 'The approval queue',
    description:
      'Narrowed to the modules the caller may read and the campuses they act in. ' +
      'waitingOnMe narrows further, to pending requests in modules they hold A on - ' +
      'the dashboard question, which is not the same as the queue. Each row carries ' +
      'canDecide, so a screen can show what somebody may only watch without offering ' +
      'them a button that would 403.',
  })
  @ApiOkResponse({ type: [ApprovalRequest] })
  list(@Query() query: ApprovalQuery, @Req() request: Request): Promise<ApprovalRequest[]> {
    const { tenantId, userId } = who(request);
    return this.approvals.list(tenantId, userId, query);
  }

  @Get(':id')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getApproval', summary: 'One request' })
  @ApiOkResponse({ type: ApprovalRequest })
  @ApiNotFoundResponse({ description: 'No such request - including another school’s.' })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ApprovalRequest> {
    const { tenantId, userId } = who(request);
    return this.approvals.get(tenantId, userId, id);
  }

  @Post()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'raiseApproval',
    summary: 'Ask for a decision',
    description:
      'Needs write on the module the request is about - the same permission the ' +
      'unapproved action would have needed. Asking for a waiver is a clerk’s job; ' +
      'granting it is not, and somebody who cannot touch invoices has no business ' +
      'filling the finance queue.',
  })
  @ApiCreatedResponse({ type: ApprovalRequest })
  @ApiForbiddenResponse({ description: 'No write access to that module.' })
  raise(@Body() body: RaiseApproval, @Req() request: Request): Promise<ApprovalRequest> {
    const { tenantId, userId, name } = who(request);
    return this.approvals.raise(tenantId, userId, name, body);
  }

  @Post(':id/decide')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'decideApproval',
    summary: 'Approve or reject, with a reason',
    description:
      'Needs A on the module the row names, and A on nothing else will do. The ' +
      'reason is required: a decision is taken once, so it is the only record of ' +
      'why it went the way it did. Two people deciding at the same moment do not ' +
      'both win - the write goes straight at the row, and the loser gets a 409 ' +
      'rather than silently overwriting the first decision.',
  })
  @ApiCreatedResponse({ type: ApprovalRequest })
  @ApiConflictResponse({ description: 'Already decided, or withdrawn.' })
  @ApiForbiddenResponse({ description: 'No approve access to that module.' })
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: ApprovalDecision,
    @Req() request: Request,
  ): Promise<ApprovalRequest> {
    const { tenantId, userId, name } = who(request);
    return this.approvals.decide(tenantId, userId, name, id, decision);
  }

  @Post(':id/withdraw')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawApproval',
    summary: 'Take a request back',
    description:
      'A status, never a delete: the row stays, saying somebody asked and then ' +
      'thought better of it. The application holds no DELETE on this table at all.',
  })
  @ApiCreatedResponse({ type: ApprovalRequest })
  @ApiConflictResponse({ description: 'That request is no longer pending.' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WithdrawApproval,
    @Req() request: Request,
  ): Promise<ApprovalRequest> {
    const { tenantId, userId } = who(request);
    return this.approvals.withdraw(tenantId, userId, id, body);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}
