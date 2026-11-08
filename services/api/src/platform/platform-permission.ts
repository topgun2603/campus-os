import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionService } from '../authz/permission.service';
import type { Level } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';

/**
 * What the platform's own people may do, as cells on role_permission in the
 * platform tenant - not as a role name.
 *
 * The school matrix (authz/default-matrix.json) is a school's, and these are
 * not a school's modules: no school holds them, so they are not in it, and
 * the test that every school route names a matrix module does not apply.
 * They are listed here instead, and the platform's roles hold them as rows
 * like any other cell - which is how "who may decide a refund dispute" is
 * something the platform authors and audits rather than a string compared in
 * code. `PlatformGuard`'s operator role remains the door into a school for
 * support; it is not what decides money.
 */
export const PLATFORM_MODULES = {
  network_review:
    'Courses offered to the network: R reads the queue and previews one under review, read-only and time-boxed (S3-API-53); A approves and rejects (S4-PLT-06)',
  network_disputes:
    'Refund disputes on network purchases: R reads the queue, A decides - refunds or declines (S3-API-51)',
  network_commission:
    'The network commission rate: R reads the rates and proposals, A proposes, approves (never one’s own) and withdraws (S2-PAY-16, migration 0114)',
  platform_tenants:
    'Schools, plans and MRR: R reads, A creates and edits plans and puts a school on one from a date (S4-API-07, migration 0129)',
  platform_ai_addon:
    'The Claude add-on: R reads every school’s add-on, A switches it on or off for a school from a date (S4-API-03, migration 0136)',
  marketplace_vendors:
    'Marketplace vendors: R reads vendors and their KYC history, W creates and edits one in draft, submits, withdraws and reopens, A reviews, approves (never details one entered oneself), rejects, suspends, reinstates and approves a vendor for a school (S4-MKT-01, migration 0155)',
  vendor_portal:
    'A vendor’s own people: R reads the vendor’s own orders (the buyer’s delivery minimum only), SKUs, payouts and KYC; W enters its own KYC in draft and submits it, keeps its SKUs, accepts, dispatches and delivers its orders, and proposes a bank change; reach is the vendor_user link (S4-MKT-01, S4-MKT-02, migrations 0155 and 0185)',
  platform_impersonate:
    'Acting as one user of a school: A starts and ends a time-boxed, reasoned session the school’s own audit shows (S4-PLT-03, migration 0153)',
  platform_support:
    'The support desk: R reads the queue and a thread, W assigns and replies, A closes a ticket (S4-API-22, migration 0177)',
  platform_sandbox:
    'Sandbox schools: A resets a school flagged as a sandbox to its seed data, with a typed confirmation (S4-API-22, migration 0177)',
  creator_kyc:
    'Independent creators’ KYC: R reads the queue and a creator’s masked KYC and Route state, A approves, asks for information and rejects (reason required) and suspends (S4-PAY-01, migration 0160)',
  market_moderation:
    'Flagged marketplace content: R reads reports and opens one with the course’s review history, A dismisses, delists a course and suspends a creator (S4-API-19, migration 0171)',
  careers_moderation:
    'The careers network’s oversight: R reads postings across schools and candidates’ reports, A takes a posting down and closes a report (S4-PLT-04; its own cell since S4-API-54, migration 0270)',
  marketplace_analytics:
    'Marketplace analytics: R reads sales, commission, refunds, signups, top courses, completion and creators\' sales, from copies in the open tenant (S4-API-18, migration 0204)',
  creator_payouts:
    'Creators’ payouts: R reads every creator’s payout lines, copied into the open tenant; A flags a line for follow-up (S4-PAY-03, migration 0172)',
  white_label:
    'White-label LMS brands: R reads them, A creates and changes one and checks its domain (S4-PUB-24, migration 0210)',
} as const;

export type PlatformModule = keyof typeof PLATFORM_MODULES;

export const PLATFORM_PERMISSION = 'platform:permission';

export interface PlatformPermissionRequirement {
  module: PlatformModule;
  level: Level;
}

export const RequirePlatformPermission = (requirement: PlatformPermissionRequirement) =>
  SetMetadata(PLATFORM_PERMISSION, requirement);

/**
 * Three conditions, all required: signed into the platform tenant (read
 * from the database, never from the token), not inside a support session,
 * and holding the route's cell there through a live grant that names no
 * scope.
 */
@Injectable()
export class PlatformPermissionGuard implements CanActivate {
  private readonly logger = new Logger(PlatformPermissionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride<PlatformPermissionRequirement>(
      PLATFORM_PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    // A route behind this guard that forgot to say what it needs is refused,
    // not waved through.
    if (!requirement) throw new ForbiddenException('Not permitted.');

    const who = currentContext();
    if (!who?.userId) throw new ForbiddenException('Not permitted.');
    if (who.impersonatedBy) {
      this.logger.warn(`Support session in ${who.tenantId} tried to reach ${requirement.module}.`);
      throw new ForbiddenException('Not permitted from inside a support session.');
    }
    if (!(await this.db.isPlatformTenant(who.tenantId))) throw new ForbiddenException('Not permitted.');

    const allowed = await this.permissions.isAllowed({
      tenantId: who.tenantId,
      userId: who.userId,
      module: requirement.module,
      level: requirement.level,
      unscoped: true,
    });
    if (!allowed) {
      this.logger.debug(`${who.userId} lacks ${requirement.module} ${requirement.level} on the platform.`);
      throw new ForbiddenException('Not permitted.');
    }
    return true;
  }
}
