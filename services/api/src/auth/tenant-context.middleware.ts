import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { runInTenantContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { DatabaseService } from '../database/database.service';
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

  constructor(
    private readonly auth: AuthService,
    private readonly db: DatabaseService,
  ) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
      next();
      return;
    }

    this.auth
      .verifyAccessToken(token)
      .then(async (claims) => {
        /*
         * A support session is checked, not believed.
         *
         * The token says an operator may act in this school; the grant
         * row says whether they still may. Read on every impersonated
         * request - and only those, so nothing else pays for it -
         * because that is the entire reason the grant is a row. A
         * session ended at 14:31 stops working at 14:31 rather than
         * whenever the token happens to expire.
         *
         * A dead grant is treated as no token at all, which is this
         * middleware's existing convention: the guard turns that into
         * a 401 and the console asks for another.
         */
        let actingAs: { grantId: string; readOnly: boolean; expiresAt: string } | undefined;
        if (claims.imp) {
          const live = await this.db.liveImpersonation(
            claims.tid,
            claims.imp.grant,
            claims.imp.by,
          );
          if (!live) {
            this.logger.warn(`Support session ${claims.imp.grant} is over; token refused.`);
            next();
            return;
          }
          /*
           * The row and the token must agree on what kind of session this
           * is (S4-PLT-03). An acting-as token names the user the grant
           * names, and a whole-school token names a grant with nobody in
           * it; anything else is a token for a session that is not this
           * row, and is no token at all.
           */
          const asUser = claims.imp.mode === 'user';
          if (asUser ? live.targetUserId !== claims.sub : live.targetUserId !== null) {
            this.logger.warn(`Support session ${claims.imp.grant} does not match its token; refused.`);
            next();
            return;
          }
          if (asUser) {
            actingAs = {
              grantId: claims.imp.grant,
              readOnly: live.readOnly,
              expiresAt: live.expiresAt.toISOString(),
            };
          }
        }

        runInTenantContext(
          {
            tenantId: claims.tid,
            userId: claims.sub,
            actorLabel: claims.name,
            /*
             * The operator, on every event this request writes.
             *
             * `audit_event` has carried these two columns since 0003
             * for exactly this, and a school filtering on
             * `impersonated_by IS NOT NULL` is asking "what has
             * support done in our data" - which it deserves a straight
             * answer to.
             */
            ...(claims.imp
              ? { impersonatedBy: { userId: claims.imp.by, label: claims.imp.label } }
              : {}),
            ...(actingAs ? { actingAs } : {}),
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
