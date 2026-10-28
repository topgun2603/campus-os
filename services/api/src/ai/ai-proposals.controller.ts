import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { AiProposalsService } from './ai-proposals.service';
import { AiProposalDecision, ConfirmAiProposal, RejectAiProposal } from './ai-proposals.dto';

/**
 * The handoff's "PATCH /api/v1/ai/proposals/:id/confirm - the only path that
 * commits AI output", and its counterpart, reject.
 *
 * No @RequirePermission, for the approvals controller's reason: the module
 * that decides a proposal is the one its kind commits into, which lives in
 * the row, and the guard runs before the row is read. A decorator could only
 * name a fixed module, and naming one would let somebody holding write on
 * smart_lms confirm a mark. The check is in the service, against the module
 * the kind names, then the owning module's reach. The global AuthGuard still
 * applies, so none of this is reachable without a token.
 */
@ApiTags('ai')
@Controller({ path: 'ai/proposals', version: '1' })
export class AiProposalsController {
  constructor(private readonly proposals: AiProposalsService) {}

  @Patch(':id/confirm')
  @HttpCode(200)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'confirmAiProposal',
    summary: 'Confirm a model’s proposal, committing it - the only path that does',
    description:
      'Needs write on the module the proposal’s kind commits into (exams_grading for an ' +
      'answer-sheet read, smart_lms for a practice set) and the owning module’s reach over what ' +
      'it is about. The payload is applied through that module’s own service, with its own ' +
      'validation and audit, in one transaction with the decision. Accepted as the model proposed ' +
      'it or not at all. The person who asked the model may confirm its answer on the same terms ' +
      'as anyone else; a support session never can. A retried ' +
      'confirm by the same person answers with what was committed and writes nothing.',
  })
  @ApiOkResponse({ type: AiProposalDecision })
  @ApiForbiddenResponse({
    description: 'No write access to the area this proposal commits into, or a support session.',
  })
  @ApiNotFoundResponse({ description: 'No such proposal, or not about anybody the caller reaches.' })
  @ApiConflictResponse({
    description: 'Already decided or superseded, or its target has changed since the model looked.',
  })
  @ApiGoneResponse({ description: 'Older than its kind allows; it can only be rejected.' })
  @ApiUnprocessableEntityResponse({
    description: 'A kind nothing commits yet, or a payload the owning module refuses.',
  })
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConfirmAiProposal,
    @Req() request: Request,
  ): Promise<AiProposalDecision> {
    const { tenantId, userId } = who(request);
    return this.proposals.confirm(tenantId, userId, id, body);
  }

  @Patch(':id/reject')
  @HttpCode(200)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'rejectAiProposal',
    summary: 'Reject a model’s proposal, saying why',
    description:
      'The same permission and reach as confirming. Nothing is written but the decision and its ' +
      'audit event. An expired proposal may still be rejected.',
  })
  @ApiOkResponse({ type: AiProposalDecision })
  @ApiForbiddenResponse({ description: 'No write access to the area this proposal commits into.' })
  @ApiNotFoundResponse({ description: 'No such proposal, or not about anybody the caller reaches.' })
  @ApiConflictResponse({ description: 'Already decided or superseded.' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectAiProposal,
    @Req() request: Request,
  ): Promise<AiProposalDecision> {
    const { tenantId, userId } = who(request);
    return this.proposals.reject(tenantId, userId, id, body);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
