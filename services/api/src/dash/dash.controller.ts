import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { DashService } from './dash.service';
import { DashQuery, DashSummary } from './dash.dto';

@ApiTags('dashboard')
@Controller({ path: 'dash', version: '1' })
export class DashController {
  constructor(private readonly dash: DashService) {}

  @Get('summary')
  /*
   * The dashboard spans modules, so no single one gates it. The floor is being
   * able to see students at all; every panel above that is decided by its own
   * module inside the service, which is why the response says what it is not
   * showing and why.
   *
   * A single dashboard permission would have been simpler and wrong: a school
   * would then have one setting that silently overrides the eight it actually
   * configured.
   */
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getDashSummary',
    summary: 'What this person may see on the dashboard, and what they may not',
    description:
      'Each panel is gated by its own module, so the answer differs by role rather than ' +
      'the screen hiding things after the fact. Panels that are missing are listed with ' +
      'the reason - not built yet, not permitted, or a module the school has not bought - ' +
      'because a dashboard that draws a zero where a number belongs is a dashboard that ' +
      'lies.',
  })
  @ApiOkResponse({ type: DashSummary })
  @ApiForbiddenResponse({ description: 'No read access to student records.' })
  summary(@Query() query: DashQuery, @Req() request: Request): Promise<DashSummary> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');

    return this.dash.summary(context.tenantId, claims.sub, query);
  }
}
