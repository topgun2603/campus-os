import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { currentContext } from '../database/tenant-context';
import { IS_PUBLIC } from './public.decorator';

/**
 * Deny by default.
 *
 * The token has already been verified by TenantContextMiddleware, which is what
 * establishes the request context - so all this decides is whether a route is
 * allowed to proceed without one. Keeping verification in the middleware and
 * the decision here means the context is set for the whole request, including
 * anything that runs before guards.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    if (!currentContext()) throw new UnauthorizedException('Sign-in required.');
    return true;
  }
}
