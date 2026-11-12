import { Body, Controller, Get, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { MeService } from './me.service';
import { MeContext, MyChild, MyNotice, MyStudentRecord, ReadMyNotices } from './me.dto';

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
      tenant.actingAs && tenant.impersonatedBy
        ? {
            operator: tenant.impersonatedBy.label,
            readOnly: tenant.actingAs.readOnly,
            expiresAt: tenant.actingAs.expiresAt,
          }
        : null,
    );
  }

  // No @RequirePermission either: the guardian link is the authority. A parent
  // is entitled to know which children are theirs whatever their role says,
  // and this returns nothing about a child beyond what the switcher draws.
  @Get('children')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listMyChildren',
    summary: 'The children the caller is a guardian of',
    description:
      'For the parent app’s child switcher: one login per family, several children. ' +
      'Current pupils only - a withdrawn or graduated child is not offered. Empty for ' +
      'somebody who is nobody’s guardian.',
  })
  @ApiOkResponse({ type: [MyChild] })
  children(@Req() request: Request): Promise<MyChild[]> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.me.children(tenant.tenantId, claims.sub);
  }

  // No @RequirePermission, for the reason /children has none: being the child
  // is the authority, recorded on the student row (student.user_id), and this
  // says no more about them than the student app's header draws.
  @Get('student')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyStudentRecord',
    summary: 'The student record that is the caller’s own',
    description:
      'For the student app: which student this login is, so the phone can name the pupil ' +
      'in a progress packet and open their own course progress. A pupil’s login is linked to ' +
      'one student record; anybody else - a parent, a teacher - gets 404. Current pupils ' +
      'only, as for /v1/me/children.',
  })
  @ApiOkResponse({ type: MyStudentRecord })
  @ApiNotFoundResponse({ description: 'This login is not a pupil’s own.' })
  student(@Req() request: Request): Promise<MyStudentRecord> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.me.student(tenant.tenantId, claims.sub);
  }

  // No @RequirePermission: a notice is addressed to the caller, and the user
  // filter in the query is the authority.
  @Get('notices')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listMyNotices',
    summary: 'In-app notices addressed to the caller',
    description:
      'Newest first, at most 100. For example, a guardian is told here when their child is ' +
      'given an app login of their own. Nobody else’s notices are ever returned.',
  })
  @ApiOkResponse({ type: [MyNotice] })
  notices(@Req() request: Request): Promise<MyNotice[]> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.me.notices(tenant.tenantId, claims.sub);
  }

  @Post('notices/read')
  @HttpCode(200)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'readMyNotices',
    summary: 'Mark the caller’s own notices read',
    description:
      'The ids given, or every unread notice when none are given. Only the caller’s own ' +
      'notices are touched. Answers with the notices as they now stand.',
  })
  @ApiOkResponse({ type: [MyNotice] })
  readNotices(@Req() request: Request, @Body() body: ReadMyNotices): Promise<MyNotice[]> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();
    if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
    return this.me.readNotices(tenant.tenantId, claims.sub, body.ids);
  }
}
