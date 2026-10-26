import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { readAppIdentity } from './app-build';
import { ReleasesService } from './releases.service';

/** 426 Upgrade Required. Not in Nest's HttpStatus enum, so named here. */
export const UPGRADE_REQUIRED = 426;

/**
 * Turns a phone running a build too old to be safe away, with the store link.
 *
 * DEC-04: the apps update through the Play Store and nowhere else, so for
 * months some phones run a build that speaks a contract the API no longer
 * does. Below the floor such a build gets a 426 it knows how to show - an
 * update screen - instead of a 400 or a half-parsed body it does not.
 *
 * A global guard registered ahead of authentication, so an old build is told
 * to update even on sign-in and even with an expired token: "update the app"
 * is the right answer there, and "sign in again" is a loop the old build can
 * never get out of. The tenant, when the request has a token, comes from the
 * context the token middleware already set, so a school's stricter floor
 * applies to its own phones and nobody else's.
 *
 * A request with no X-App-Build is never gated. That is the console, the
 * public sites, the load balancer's health check, and every integration.
 */
@Injectable()
export class AppBuildGuard implements CanActivate {
  constructor(private readonly releases: ReleasesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();

    const identity = readAppIdentity(request.headers);
    if (identity.kind === 'none') return true;
    if (identity.kind === 'invalid') throw new BadRequestException(identity.reason);

    const tenantId = currentContext()?.tenantId ?? null;
    const floor = await this.releases.floorFor(identity.flavor, tenantId);
    if (floor.minimumBuild === null || identity.build >= floor.minimumBuild) return true;

    // An answer about this build, not about the resource - nothing in between
    // may keep it and hand it to a phone that has since updated.
    context.switchToHttp().getResponse<Response>().setHeader('Cache-Control', 'no-store');

    throw new HttpException(
      {
        statusCode: UPGRADE_REQUIRED,
        error: 'Upgrade Required',
        message:
          `This version of the app (build ${identity.build}) is no longer supported. ` +
          'Update it from the store to carry on.',
        flavor: identity.flavor,
        currentBuild: identity.build,
        minimumBuild: floor.minimumBuild,
        storeUrl: floor.storeUrl,
      },
      UPGRADE_REQUIRED,
    );
  }
}
