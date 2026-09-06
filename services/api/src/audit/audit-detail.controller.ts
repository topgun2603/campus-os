import { Controller, Get, Param, ParseUUIDPipe, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AuditDetailService } from './audit-detail.service';
import { AuditDetail } from './audit-detail.dto';

@ApiTags('audit')
@Controller({ path: 'audit', version: '1' })
export class AuditDetailController {
  constructor(private readonly detail: AuditDetailService) {}

  @Get(':id')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getAuditEvent',
    summary: 'One recorded change, with the reader’s field mask applied to it',
    description:
      'audit_event.before and after hold whole rows, so a student’s medical notes are in ' +
      'the after of every student.updated event. Returning the blob would route around ' +
      'the field mask through the one table nobody thinks of as a way to read student ' +
      'records. Both sides are masked with the reader’s own mask - the same one the ' +
      'student list applies - and a withheld field is reported as withheld, never as ' +
      'changed: saying "the medical notes changed, but not what to" publishes that a ' +
      'particular child had a note edited on a particular afternoon, which is most of ' +
      'what the mask was hiding. An entity type with no registered module has its values ' +
      'withheld rather than shown, so a table added next month cannot leak here before ' +
      'anybody has decided what of it may be read.',
  })
  @ApiOkResponse({ type: AuditDetail })
  @ApiForbiddenResponse({ description: 'No read access to the audit trail.' })
  @ApiNotFoundResponse({ description: 'No such event, or it belongs to another school.' })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<AuditDetail> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.detail.detail(context.tenantId, claims.sub, id);
  }
}
