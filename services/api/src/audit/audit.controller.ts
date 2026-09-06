import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AuditService } from './audit.service';
import { AuditPage, SearchAuditQuery } from './audit.dto';

@ApiTags('audit')
@Controller({ path: 'audit', version: '1' })
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  // roles_audit is the module the handoff's matrix gives to the principal and
  // nobody else. A school may widen it; until it does, the trail is read by
  // the person answerable for it.
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'searchAudit',
    summary: 'The searchable trail behind the governance screen',
    description:
      'Newest first, paged by cursor rather than page number: the trail only grows, and ' +
      'a page number shifts under a reader while the school works. ' +
      'The before and after values are deliberately not returned — a recorded row can ' +
      'contain fields the reader is masked from, and this table must not become a way ' +
      'around that (S1-API-10).',
  })
  @ApiOkResponse({ type: AuditPage })
  @ApiForbiddenResponse({ description: 'No read access to roles and audit.' })
  search(@Query() query: SearchAuditQuery, @Req() request: Request): Promise<AuditPage> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.audit.search(context.tenantId, claims.sub, query);
  }
}
