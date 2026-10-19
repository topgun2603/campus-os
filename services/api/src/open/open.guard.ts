import { CanActivate, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { currentContext } from '../database/tenant-context';
import { OpenTenant } from './open-tenant';

/**
 * A family's own endpoints, for a family signed into the open tenant.
 *
 * Not RequirePermission: the permission matrix is a school's, the open tenant
 * has no ERP module at all (migration 0042 sets modules_enabled to '[]'), and
 * what these routes touch is the caller's own household. Who may act is
 * decided by ownership, which the service checks on every row it reads.
 *
 * A school user is refused, whatever their roles at the school - a token for
 * Greenwood is not a token for anybody's family. So is a support session: an
 * operator opens a school with a stated reason, and a family is not a school.
 */
@Injectable()
export class OpenLearningGuard implements CanActivate {
  constructor(private readonly open: OpenTenant) {}

  async canActivate(): Promise<boolean> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    if (context.impersonatedBy) throw new ForbiddenException('Not permitted.');
    if (!(await this.open.is(context.tenantId))) throw new ForbiddenException('Not permitted.');
    return true;
  }
}
