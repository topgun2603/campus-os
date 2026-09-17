import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { runInTenantContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { AuthService } from './auth.service';

/**
 * Turns a verified bearer token into the request's tenant context.
 *
 * Middleware rather than an interceptor, because AsyncLocalStorage has to wrap
 * everything downstream: an interceptor returns an Observable that Nest
 * subscribes to outside the store, so the context would be missing by the time
 * a handler actually ran. Calling next() inside the store keeps guards, pipes
 * and the handler itself within it.
 *
 * An invalid token is treated as no token. The guard decides what that means
 * for a given route, so a bad token on a public route behaves like none at all
 * rather than failing with an error the caller did not ask about.
 */
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(TenantContextMiddleware.name);

  constructor(private readonly auth: AuthService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
      next();
      return;
    }

    this.auth
      .verifyAccessToken(token)
      .then((claims) => {
        runInTenantContext(
          {
            tenantId: claims.tid,
            userId: claims.sub,
            actorLabel: claims.name,
            // From the token, so the trail records what was true when the
            // token was issued rather than what a later query would find.
            actorRole: claims.roles?.length ? claims.roles.join(',') : undefined,
            ip: request.ip ?? undefined,
            /*
             * From the request-id middleware, not from the header.
             *
             * It used to read x-request-id directly, which meant the column
             * was populated only when a caller happened to send one - so in
             * practice never, and audit_event.request_id sat null while its
             * comment promised it correlated with logs and traces. The
             * middleware always has an id: the trace id, the caller's if they
             * sent an acceptable one, or a fresh uuid.
             */
            requestId: currentRequestId(),
          },
          () => {
            // Stashed so handlers can read session and branch scope without
            // verifying the token a second time.
            (request as Request & { claims?: unknown }).claims = claims;
            next();
          },
        );
      })
      .catch((error: unknown) => {
        // Expiry is ordinary and expected; anything else is worth a line.
        const message = (error as Error).message;
        if (!message.includes('exp')) this.logger.debug(`Rejected token: ${message}`);
        next();
      });
  }
}
