import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { DatabaseService } from '../database/database.service';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { PermissionService } from './permission.service';
import { ScopeService } from './scope.service';
import { PERMISSION } from './permission.decorator';
import type { PermissionRequirement, RefusalReason } from './permission.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Two questions, in order.
 *
 *   May this role touch this module at all? role_permission answers that,
 *   from rows the school authored.
 *
 *   Is this call about a branch the person may act in? The token answers that,
 *   from role_grant at sign-in.
 *
 *   Is the row it names within their reach? ScopeService answers that, from
 *   live grants and guardianship - a class teacher's own sections, a parent's
 *   own children.
 *
 * They are separate because they fail for different reasons and a caller
 * deserves to know which: "you may not do this" is not the same answer as
 * "not for them".
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride<PermissionRequirement>(PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);

    // No declaration means no module requirement. AuthGuard has already decided
    // whether a token was needed at all.
    if (!requirement) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const tenant = currentContext();

    if (!claims || !tenant) throw new ForbiddenException('Not permitted.');

    // The context is derived from the token, so these agree by construction.
    // Asserted anyway: the tenant is what every contextual tuple and every
    // object name is built from, so if they ever diverged the check would be
    // asking about one school using another's roles.
    if (claims.tid !== tenant.tenantId) {
      this.logger.error(`Token tenant ${claims.tid} does not match context ${tenant.tenantId}`);
      throw new ForbiddenException('Not permitted.');
    }

    /*
     * A support session, and the only place in this system where the
     * permission matrix is not the answer.
     *
     * A platform operator has no `role_grant` in the school they are
     * helping - they are not a member of it - so every check below
     * would deny them, and support would be a screen that can see
     * nothing. This is the deliberate exception, and it is written
     * here, in the guard, rather than hidden in a role the school did
     * not author.
     *
     * What bounds it is not this file:
     *
     *   the grant is time-boxed and re-read on every request, so it
     *   can be ended and stops working at once;
     *
     *   every mutation writes `impersonated_by`, so the school's own
     *   audit trail shows what was done and by whom;
     *
     *   and the school was told why, in a sentence somebody typed,
     *   before the door opened.
     *
     * A reviewer should be unhappy about this early return and then
     * satisfied by those three. If any of them is ever removed, this
     * becomes the worst line in the repository.
     */
    if (tenant.impersonatedBy) {
      this.logger.log(
        `Support: ${tenant.actorLabel ?? claims.sub} using ${requirement.level} on ` +
          `${requirement.module} in ${tenant.tenantId}`,
      );
      return true;
    }

    const branchId = this.branchFrom(request, requirement);
    if (branchId && !this.mayActInBranch(claims, branchId)) {
      await this.recordRefusal(requirement, request, 'branch');
      throw new ForbiddenException('Not permitted in this branch.');
    }

    const allowed = await this.permissions.isAllowed({
      tenantId: tenant.tenantId,
      userId: claims.sub,
      module: requirement.module,
      level: requirement.level,
    });

    const rowId = this.rowFrom(request, requirement);
    /*
     * Shape first. Guards run before pipes, so the route's own validation has
     * not seen this yet - and an id that is not a uuid reaches the reach query
     * as a cast error, which is a 500 for what is a malformed request. It names
     * nobody, so saying so gives nothing away.
     */
    if (rowId !== undefined && !UUID.test(rowId)) {
      throw new BadRequestException(`${requirement.row?.key ?? 'id'} must be a UUID`);
    }
    const kind = requirement.row?.kind ?? 'student';
    if (rowId && !(await this.scope.canReach(kind, tenant.tenantId, claims.sub, rowId))) {
      // Deliberately the same wording whether the student is out of reach or
      // does not exist. Distinguishing them turns this into a way to ask
      // whether a given child attends the school. The audit row, where the
      // route asks for one, is the same for both for the same reason.
      await this.recordRefusal(requirement, request, 'reach');
      throw new ForbiddenException('Not permitted for this student.');
    }

    /*
     * Where the call puts a student, checked as the student is: shape first,
     * then reach, and one answer for a section that is somebody else's, one
     * at another school, and one that was never issued.
     */
    const place = this.placementFrom(request, requirement);
    if (place) {
      for (const [key, value] of [
        [requirement.placement?.sectionKey, place.sectionId],
        [requirement.placement?.branchKey, place.branchId],
      ] as const) {
        if (value !== undefined && !UUID.test(value)) {
          throw new BadRequestException(`${key ?? 'id'} must be a UUID`);
        }
      }
      if (!(await this.scope.canPlace(tenant.tenantId, claims.sub, place))) {
        await this.recordRefusal(requirement, request, 'reach');
        throw new ForbiddenException('Not permitted to place a student there.');
      }
    }

    if (!allowed) {
      // Logged, not returned. Telling a caller which module and level they
      // lacked maps the permission matrix for them.
      this.logger.debug(
        `Denied ${claims.sub}: ${requirement.level} on ${requirement.module} in ${tenant.tenantId}`,
      );
      await this.recordRefusal(requirement, request, 'permission');
      throw new ForbiddenException('Not permitted.');
    }

    return true;
  }

  /**
   * The audit row a route asked for when it is refused, if it asked for one.
   *
   * Its own transaction, under the request's context - the caller's tenant and
   * the caller as actor - because there is no other: nothing was written. A
   * failure to record is logged and swallowed. The refusal is the answer either
   * way, and turning it into a 500 would tell the caller less than a 403 does
   * while still writing nothing.
   */
  private async recordRefusal(
    requirement: PermissionRequirement,
    request: Request,
    reason: RefusalReason,
  ): Promise<void> {
    const describe = requirement.auditRefusal;
    if (!describe) return;
    try {
      const event = describe(request, reason);
      await this.db.mutate((_client, audit) => {
        audit(event);
        return Promise.resolve();
      });
    } catch (error) {
      this.logger.error(
        `A refusal on ${requirement.module} could not be recorded: ${(error as Error).message}`,
      );
    }
  }

  private rowFrom(request: Request, requirement: PermissionRequirement): string | undefined {
    const row = requirement.row;
    if (!row) return undefined;
    const source = request[row.from] as Record<string, unknown> | undefined;
    const value = source?.[row.key];
    return typeof value === 'string' ? value : undefined;
  }

  /**
   * The section and campus a call places a student in, as sent.
   *
   * Only what is present is returned, and nothing at all when neither is: a
   * PATCH that leaves the section alone moves nobody. With a section, the
   * campus is not asked about separately - the section's own campus is the
   * one a branch grant is checked against.
   */
  private placementFrom(
    request: Request,
    requirement: PermissionRequirement,
  ): { sectionId?: string; branchId?: string } | undefined {
    const placement = requirement.placement;
    if (!placement) return undefined;
    const source = request[placement.from] as Record<string, unknown> | undefined;
    const section = source?.[placement.sectionKey];
    if (typeof section === 'string') return { sectionId: section };
    const branch = placement.branchKey ? source?.[placement.branchKey] : undefined;
    if (typeof branch === 'string') return { branchId: branch };
    return undefined;
  }

  private branchFrom(request: Request, requirement: PermissionRequirement): string | undefined {
    if (!requirement.branchFrom || !requirement.branchKey) return undefined;
    const source = request[requirement.branchFrom] as Record<string, unknown> | undefined;
    const value = source?.[requirement.branchKey];
    return typeof value === 'string' ? value : undefined;
  }

  /** '*' is a grant with no branch on it, which means the whole school. */
  private mayActInBranch(claims: AccessTokenClaims, branchId: string): boolean {
    if (claims.branches === '*') return true;
    return Array.isArray(claims.branches) && claims.branches.includes(branchId);
  }
}
