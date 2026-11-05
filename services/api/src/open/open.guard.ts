import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionService } from '../authz/permission.service';
import type { Level } from '../authz/permission.service';
import { currentContext } from '../database/tenant-context';
import { OpenTenant } from './open-tenant';

/**
 * What a person in the open learning tenant may do, as cells (migration 0165).
 *
 * Not the school matrix: no school holds these, the open tenant holds nothing
 * else, and the preset that reaches them - open_adult, the only one since
 * migration 0180 - is a row on role_grant in the open tenant. Only adults
 * sign up (ADR-0020 section 4, as amended); a child learns under a parent's
 * account, so there is no age to compare in a handler.
 */
export const OPEN_MODULES = {
  open_catalogue: 'Browse the network catalogue (R)',
  open_purchases: 'This account’s purchases and refunds: R reads, W buys and asks for a refund',
  open_progress: 'Lessons of a course held, and the progress kept on them (W)',
  open_discussion: 'Course discussions (W)',
  open_reports: 'Report a course in the marketplace (W)',
  open_likes: 'Like a short on the feed (W)',
  open_family: 'The family, its children and its school links: R reads, W changes',
  open_careers: 'This account’s careers profile, resume and applications: R reads, W changes and applies',
} as const;

export type OpenModule = keyof typeof OPEN_MODULES;

export const OPEN_CELL = 'open:cell';

export interface OpenCellRequirement {
  module: OpenModule;
  level: Level;
}

/** The cell a route behind OpenLearningGuard needs. A route without one is refused. */
export const RequireOpenCell = (requirement: OpenCellRequirement) =>
  SetMetadata(OPEN_CELL, requirement);

/**
 * A person's own endpoints, for somebody signed into the open tenant.
 *
 * Not RequirePermission: the permission matrix is a school's. Two questions,
 * both required. What may this person do at all - the route's open cell, held
 * through a live grant in the open tenant. And whose rows - ownership, which
 * the services check on every row they read.
 *
 * A school user is refused, whatever their roles at the school - a token for
 * Greenwood is not a token for anybody's family. So is a support session: an
 * operator opens a school with a stated reason, and a family is not a school.
 * And so is a route that forgot to name its cell: refused, not waved through.
 */
@Injectable()
export class OpenLearningGuard implements CanActivate {
  private readonly logger = new Logger(OpenLearningGuard.name);

  constructor(
    private readonly open: OpenTenant,
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const who = currentContext();
    if (!who?.userId) throw new UnauthorizedException('Sign-in required.');
    if (who.impersonatedBy) throw new ForbiddenException('Not permitted.');
    if (!(await this.open.is(who.tenantId))) throw new ForbiddenException('Not permitted.');

    const requirement = this.reflector.getAllAndOverride<OpenCellRequirement | undefined>(
      OPEN_CELL,
      [context.getHandler(), context.getClass()],
    );
    if (!requirement) {
      this.logger.error(`An open learning route names no cell: ${context.getHandler().name}.`);
      throw new ForbiddenException('Not permitted.');
    }

    const allowed = await this.permissions.isAllowed({
      tenantId: who.tenantId,
      userId: who.userId,
      module: requirement.module,
      level: requirement.level,
    });
    if (!allowed) throw new ForbiddenException('Not permitted.');
    return true;
  }
}
