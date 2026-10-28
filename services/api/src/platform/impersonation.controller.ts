import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UnauthorizedException,
  UseGuards,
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
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import {
  ActingAsEnded,
  ActingAsSession,
  EndActingAs,
  ImpersonationPolicy,
  SetImpersonationPolicy,
  StartActingAs,
} from './impersonation.dto';
import { ImpersonationService } from './impersonation.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';

const MODULE = 'platform_impersonate';

/**
 * Acting as one user of a school, from the platform console (S4-PLT-03).
 *
 * Behind the platform's own `platform_impersonate` cell, never the operator
 * role's name. The guard refuses a caller who is not signed into the
 * platform tenant and one who is inside a school already - so a session
 * cannot be started from inside another.
 */
@ApiTags('platform')
@Controller({ path: 'platform/tenants', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class ImpersonationController {
  constructor(private readonly impersonation: ImpersonationService) {}

  @Post(':id/impersonate')
  @RequirePlatformPermission({ module: MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'startActingAs',
    summary: 'Act as one user of a school: time-boxed, with a reason the school reads',
    description:
      'Thirty minutes by default and sixty at most. Writes the session and an audit event naming ' +
      'both people in that school’s own trail, then returns a token as that user. Everything done ' +
      'with it carries the operator too. Never while acting as somebody: money, consent, roles and ' +
      'permissions, AI confirm, or any platform action; a parent’s or pupil’s account is read-only.',
  })
  @ApiCreatedResponse({ type: ActingAsSession })
  @ApiForbiddenResponse({
    description: 'Not an operator holding platform_impersonate, inside a session already, a platform user, or the school has switched it off.',
  })
  @ApiNotFoundResponse({ description: 'No such school, or no such user at it.' })
  @ApiConflictResponse({ description: 'This operator already has a different session open in that school.' })
  @ApiUnprocessableEntityResponse({ description: 'The account is disabled or holds no role.' })
  start(@Param('id', ParseUUIDPipe) id: string, @Body() body: StartActingAs): Promise<ActingAsSession> {
    return this.impersonation.start(operator(), id, body);
  }

  @Post(':id/impersonate/end')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'endActingAs',
    summary: 'Stop acting as a user of that school now',
    description: 'The token stops working on its next request: the session is read on every one.',
  })
  @ApiOkResponse({ type: ActingAsEnded })
  end(@Param('id', ParseUUIDPipe) id: string, @Body() body: EndActingAs): Promise<ActingAsEnded> {
    return this.impersonation.end(operator(), id, body.note);
  }
}

/**
 * The school's own switch for it (owner question S4-PLT-03: default
 * allowed, always logged). Behind roles_audit, like the list of sessions.
 */
@ApiTags('platform')
@Controller({ path: 'support-sessions/policy', version: '1' })
export class ImpersonationPolicyController {
  constructor(private readonly impersonation: ImpersonationService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getImpersonationPolicy', summary: 'Whether the platform may act as this school’s users' })
  @ApiOkResponse({ type: ImpersonationPolicy })
  get(): Promise<ImpersonationPolicy> {
    return this.impersonation.policy();
  }

  @Put()
  // W, the highest level any preset holds on roles_audit: the principal's.
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setImpersonationPolicy',
    summary: 'Allow or refuse the platform acting as this school’s users',
    description: 'In the school’s own audit. It does not end a session already running.',
  })
  @ApiOkResponse({ type: ImpersonationPolicy })
  set(@Body() body: SetImpersonationPolicy): Promise<ImpersonationPolicy> {
    return this.impersonation.setPolicy(body.allowed);
  }
}

function operator(): { id: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { id: context.userId, label: `${context.actorLabel ?? 'Support'} (platform)` };
}
