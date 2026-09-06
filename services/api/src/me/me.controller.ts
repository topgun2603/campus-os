import { Controller, Get, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { MeService } from './me.service';
import { MeContext } from './me.dto';

@ApiTags('me')
@Controller({ path: 'me', version: '1' })
export class MeController {
  constructor(private readonly me: MeService) {}

  // No @RequirePermission: this is about the caller themselves, and gating it
  // on a module would mean somebody with no modules could not be told they
  // have none.
  @Get('context')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyContext',
    summary: 'Everything the console needs before it can draw anything',
    description:
      'The school, the campuses this person may act in, the terms, and the modules they ' +
      'may reach. The modules list is the point: it is the school’s plan, the school’s ' +
      'permission matrix and this person’s grants resolved together, so the nav rail ' +
      'cannot offer what a click would refuse.',
  })
  @ApiOkResponse({ type: MeContext })
  context(@Req() request: Request): Promise<MeContext> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');

    return this.me.context(
      tenant.tenantId,
      { id: claims.sub, name: claims.name, roles: claims.roles ?? [] },
      tenant.impersonatedBy?.label ?? null,
    );
  }
}
