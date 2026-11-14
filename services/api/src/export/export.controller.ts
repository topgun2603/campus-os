import { Controller, Get, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { DatabaseService } from '../database/database.service';
import { ExportService } from './export.service';

@ApiTags('export')
@Controller({ path: 'export', version: '1' })
export class ExportController {
  constructor(
    private readonly exports: ExportService,
    private readonly db: DatabaseService,
  ) {}

  @Get()
  /*
   * The strongest level on the module that governs the school's own
   * administration. Not a module of its own: an export is every module at
   * once, so a permission that could be granted separately would be a way to
   * hand somebody everything without granting them anything.
   */
  /*
   * `W`, not `A`.
   *
   * It was `A`, and no role in the shipped matrix holds `A` on
   * `roles_audit` - the principal holds `W` - so this route was
   * reachable by nobody at all. `A` means approve in this system, and
   * taking a copy of the school's own data is a write.
   */
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'exportTenant',
    summary: 'Everything this school has, as a download',
    description:
      'A non-negotiable: a school takes everything it holds, at any time, without asking. ' +
      'Newline-delimited JSON, streamed a page at a time - a school with two thousand ' +
      'students has hundreds of thousands of audit events, and building that into one ' +
      'array would fail on exactly the schools that most need to leave. The first line is ' +
      'a manifest naming what follows and what was deliberately left out: credentials, ' +
      'sessions and one-time codes are how we verify a person, not records the school ' +
      'holds, and a copy of them in a downloads folder is a breach of no use to anybody ' +
      'moving to another system.',
  })
  @ApiOkResponse({ description: 'application/x-ndjson, one JSON object per line.' })
  @ApiForbiddenResponse({ description: 'Requires approval-level access to roles and audit.' })
  async download(@Req() request: Request, @Res() response: Response): Promise<void> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    /*
     * Recorded before a byte is written, and in its own transaction.
     *
     * A school taking a full copy of itself is exactly the event somebody
     * asks about six months later, and an audit row written after the stream
     * finishes would be missing for the one case that matters most: the
     * export that was interrupted, or the one whose connection was cut on
     * purpose.
     */
    await this.db.mutate((_client, audit) => {
      audit({
        action: 'tenant.exported',
        entityType: 'tenant',
        entityId: context.tenantId,
        summary: `Full export started by ${context.actorLabel ?? claims.sub}`,
      });
      return Promise.resolve();
    });

    const at = new Date().toISOString().slice(0, 10);
    response.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    response.setHeader('content-disposition', `attachment; filename="campus-os-export-${at}.ndjson"`);
    // No content-length: the size is not known until the last row is written,
    // and guessing it would truncate the file at whatever we guessed.
    response.setHeader('cache-control', 'no-store');

    // The taker's own grants decide whether a pupil's whole Aadhaar is in it.
    await this.exports.stream(context.tenantId, response, context.actorLabel ?? claims.sub, context.userId);
    response.end();
  }
}
