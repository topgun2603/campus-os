import { Controller, Get, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AuditService } from './audit.service';
import { AuditPage, ExportAuditQuery, SearchAuditQuery } from './audit.dto';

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

  @Get('export')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'exportAudit',
    summary: 'The trail as a CSV, filtered the way the screen is',
    description:
      'The same filters as the list (entity, entityId, actor, from inclusive, to exclusive), ' +
      'newest first, with the summary columns of the list and never the before or after values. ' +
      'With neither from nor to it covers the last 90 days. At most 50,000 rows: more is ' +
      'refused with 422 before any byte is written. The download is itself recorded as audit.exported.',
  })
  @ApiOkResponse({ description: 'text/csv, UTF-8 with a byte order mark.' })
  @ApiForbiddenResponse({ description: 'No read access to roles and audit.' })
  @ApiUnprocessableEntityResponse({ description: 'More than 50,000 events match: narrow the dates.' })
  async export(@Query() query: ExportAuditQuery, @Req() request: Request, @Res() response: Response): Promise<void> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    const { csv, filename } = await this.audit.exportCsv(context.tenantId, claims.sub, query);
    response
      .setHeader('content-type', 'text/csv; charset=utf-8')
      .setHeader('cache-control', 'private, no-store')
      .setHeader('x-content-type-options', 'nosniff')
      .setHeader('content-disposition', `attachment; filename="${filename}"`)
      .send(csv);
  }
}
