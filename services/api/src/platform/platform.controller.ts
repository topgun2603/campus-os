import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';
import { CloseSession, OpenSchool, School, SessionRecord, SupportSession } from './platform.dto';

/**
 * The ops console: a door into a school, not a second copy of it.
 *
 * `PlatformGuard` rather than `RequirePermission`, because the
 * permission matrix is a school's own and these endpoints are not a
 * school's. The caller must be signed into the platform tenant and
 * hold the operator role there.
 */
@ApiTags('platform')
@Controller({ path: 'platform', version: '1' })
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('schools')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSchools',
    summary: 'Every school on this deployment',
    description:
      'A name, a slug, a date, and whether this operator already has a session open in ' +
      'it. Nothing about anybody inside them: choosing a school to help is not the same ' +
      'act as opening it, and only the second one writes a row the school can see.',
  })
  @ApiOkResponse({ type: [School] })
  @ApiForbiddenResponse({ description: 'Not a platform operator.' })
  schools(): Promise<School[]> {
    return this.platform.schools(who().id);
  }

  @Post('schools/:id/open')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'openSchool',
    summary: 'Open a school, with a reason the school will read',
    description:
      'Writes a time-boxed grant in that school, records it in that school’s own audit ' +
      'trail, and returns an access token for it. The token expires long before the ' +
      'session does - asking again while the session is live mints another rather than ' +
      'starting a second one, so a school sees one session and not one per quarter hour.',
  })
  @ApiCreatedResponse({ type: SupportSession })
  @ApiNotFoundResponse({ description: 'No such school.' })
  open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: OpenSchool,
  ): Promise<SupportSession> {
    const operator = who();
    return this.platform.open(operator, id, body);
  }

  @Post('schools/:id/close')
  @HttpCode(204)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'closeSchool',
    summary: 'End a session now rather than waiting for it to expire',
    description:
      'The token stops working on the next request, because the grant is read on every ' +
      'impersonated call rather than trusted from the token.',
  })
  close(@Param('id', ParseUUIDPipe) id: string, @Body() body: CloseSession): Promise<void> {
    return this.platform.close(who(), id, body);
  }
}

/**
 * What a school can see about support being in its data.
 *
 * A separate controller because it is a different audience and a
 * different rule: this one is read by the school, with the school's
 * own permission, and `PlatformGuard` would refuse them. It sits
 * behind `roles_audit` for the same reason the trail is - whoever may
 * read who did what may read who from the platform did what.
 *
 * It said `governance_audit` when this shipped, which is not a module
 * this product has: the matrix names ten and that is not one of them.
 * The permission check therefore matched nothing and the endpoint was
 * unreachable for every real school - the one endpoint whose entire
 * purpose is letting a school see when support was in their data. The
 * test passed because it granted the fictional module directly, which
 * is the lesson: a test that authors its own permission row proves the
 * guard works and not that the module exists.
 */
@ApiTags('platform')
@Controller({ path: 'support-sessions', version: '1' })
export class SupportSessionsController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSupportSessions',
    summary: 'Every time the platform has been in this school’s data',
    description:
      'Who, why, when, and whether they are inside right now. A support session a ' +
      'school cannot see is indistinguishable from a breach, so this is not optional ' +
      'and not summarised.',
  })
  @ApiOkResponse({ type: [SessionRecord] })
  sessions(): Promise<SessionRecord[]> {
    return this.platform.sessions();
  }
}

/** The operator, or a 401 rather than a session belonging to nobody. */
function who(): { id: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { id: context.userId, label: `${context.actorLabel ?? 'Support'} (platform)` };
}
