import { SetMetadata } from '@nestjs/common';
import type { Level } from './permission.service';

export const PERMISSION = 'authz:permission';

export interface PermissionRequirement {
  /** A module key from authz/default-matrix.json. */
  readonly module: string;
  /** R, W or A. N is the absence of a requirement, which is what @Public means. */
  readonly level: Level;
  /**
   * Where in the request to find the branch this call acts on, if it acts on
   * one. The guard then checks it against the branches the token claims.
   *
   * Omitted means the call is not branch-specific - a school-wide setting, a
   * cross-branch report.
   */
  readonly branchFrom?: 'params' | 'query' | 'body';
  /** The property name to read, when branchFrom is set. */
  readonly branchKey?: string;

  /**
   * The row this call acts on, when it acts on one.
   *
   * Declaring it means the guard checks reach as well as permission - a class
   * teacher may write attendance, and this says whose. Omitted for calls that
   * are not about a particular student: a roster, a school-wide report.
   *
   *     @RequirePermission({ module: 'attendance', level: 'W',
   *                          row: { kind: 'student', from: 'params', key: 'studentId' } })
   */
  readonly row?: {
    readonly kind: 'student';
    readonly from: 'params' | 'query' | 'body';
    readonly key: string;
  };
}

/**
 * Declares what a route needs. Read by PermissionGuard.
 *
 * Deliberately a declaration rather than a call inside the handler: a
 * permission check written in the body of a method is invisible from the route
 * table, and the one that is missing looks exactly like the ones that are there.
 */
export const RequirePermission = (requirement: PermissionRequirement): MethodDecorator =>
  SetMetadata(PERMISSION, requirement);
