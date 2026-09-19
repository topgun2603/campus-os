import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { currentContext } from '../database/tenant-context';
import { DatabaseService } from '../database/database.service';

/** The role a platform tenant grants to somebody who may open a school. */
export const SUPPORT_ROLE = 'platform_operator';

/**
 * Who may open somebody else's school.
 *
 * Two conditions, and both are required. The caller must be signed
 * into the platform tenant - not a school - and must hold the
 * operator role there. Membership alone is not enough: a billing
 * person or a salesperson has an account on the platform and has no
 * business inside a school's data.
 *
 * The tenant kind is read from the database rather than taken from
 * the token. A claim saying "I am the platform" would be a claim
 * worth forging, and this is the check that decides who can reach
 * every school on the deployment.
 *
 * It refuses an impersonated caller outright. An operator already
 * inside a school must not be able to open a second one from within
 * the first: that is how one reason on one ticket becomes a tour of
 * the deployment, with the audit trail pointing at the wrong school.
 */
@Injectable()
export class PlatformGuard implements CanActivate {
  private readonly logger = new Logger(PlatformGuard.name);

  constructor(private readonly db: DatabaseService) {}

  async canActivate(_context: ExecutionContext): Promise<boolean> {
    const context = currentContext();
    if (!context?.userId) throw new ForbiddenException('Not permitted.');

    if (context.impersonatedBy) {
      this.logger.warn(
        `Support session in ${context.tenantId} tried to reach the platform endpoints.`,
      );
      throw new ForbiddenException('Not permitted from inside a support session.');
    }

    const platform = await this.db.isPlatformTenant(context.tenantId);
    if (!platform) throw new ForbiddenException('Not permitted.');

    const roles = context.actorRole?.split(',') ?? [];
    if (!roles.includes(SUPPORT_ROLE)) {
      this.logger.debug(`${context.userId} is on the platform but is not an operator.`);
      throw new ForbiddenException('Not permitted.');
    }

    return true;
  }
}
