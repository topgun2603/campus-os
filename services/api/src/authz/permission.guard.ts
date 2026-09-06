import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { PermissionService } from './permission.service';
import { PERMISSION } from './permission.decorator';
import type { PermissionRequirement } from './permission.decorator';

/**
 * Two questions, in order.
 *
 *   May this role touch this module at all? role_permission answers that,
 *   from rows the school authored.
 *
 *   Is this call about a branch the person may act in? The token answers that,
 *   from role_grant at sign-in.
 *
 * They are separate because they fail for different reasons and a caller
 * deserves to know which. Row-level scope - this class, this child - is neither
 * of these; it needs the tables that hold those rows and is tracked as
 * S1-API-06.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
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

    const branchId = this.branchFrom(request, requirement);
    if (branchId && !this.mayActInBranch(claims, branchId)) {
      throw new ForbiddenException('Not permitted in this branch.');
    }

    const allowed = await this.permissions.isAllowed({
      tenantId: tenant.tenantId,
      userId: claims.sub,
      module: requirement.module,
      level: requirement.level,
    });

    if (!allowed) {
      // Logged, not returned. Telling a caller which module and level they
      // lacked maps the permission matrix for them.
      this.logger.debug(
        `Denied ${claims.sub}: ${requirement.level} on ${requirement.module} in ${tenant.tenantId}`,
      );
      throw new ForbiddenException('Not permitted.');
    }

    return true;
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
