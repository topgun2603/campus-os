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
import { CLAUDE_ADDON_MODULE, PermissionService } from './permission.service';
import { ScopeService, isCampusRowKind, reachThrough } from './scope.service';
import type { GrantAccess } from './scope.service';
import { PERMISSION } from './permission.decorator';
import { ACTING_AS_REFUSED, ALLOW_WHILE_ACTING_AS, actingAsRefusal } from './acting-as.policy';
import type {
  PermissionRequirement,
  RefusalReason,
  RowCheck,
  RowKind,
} from './permission.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The refusal for a row out of reach, one sentence per kind.
 *
 * Per kind rather than per cause: another campus, another school and an id
 * that names nothing all get the kind's one sentence.
 */
const REFUSED_FOR: Record<RowKind, string> = {
  student: 'Not permitted for this student.',
  // A certificate is reached through its student, and refused in the same
  // words: the answer for a certificate out of reach and for one that names
  // nobody cannot differ from the student's own.
  certificate: 'Not permitted for this student.',
  // Likewise a mandate and a debit under one: both are the child's family's,
  // and the answer cannot be a way to ask which families pay by AutoPay.
  mandate: 'Not permitted for this student.',
  debit: 'Not permitted for this student.',
  // And an invoice: the answer for another family's bill, another school's
  // and an id that names no bill is the child's one sentence, so the route
  // cannot be used to ask which bills exist.
  invoice: 'Not permitted for this student.',
  // And a payment, which is a bill's, a mandate's or a course order's: the
  // answer cannot be a way to ask which payments exist (S2-PAY-10).
  payment: 'Not permitted for this student.',
  staff: 'Not permitted for this member of staff.',
  leave_request: 'Not permitted for this member of staff.',
  payroll_run: 'Not permitted for this payroll run.',
  application: 'Not permitted for this application.',
  // A campus and a class are refused in one sentence, so a new application
  // cannot be used to ask which of the two named somewhere real.
  branch: 'Not permitted at this campus.',
  class: 'Not permitted at this campus.',
  // An exam and its papers are refused alike, so a paper id cannot be used
  // to ask which exams exist at another campus.
  exam: 'Not permitted for this exam.',
  exam_paper: 'Not permitted for this exam.',
  // The timetable's rows, likewise: one sentence for all of them, so a
  // lesson's id cannot be used to ask whether a cover or a section exists.
  section: 'Not permitted at this campus.',
  period: 'Not permitted at this campus.',
  timetable_entry: 'Not permitted at this campus.',
  substitution: 'Not permitted at this campus.',
  timetable_proposal: 'Not permitted at this campus.',
  // A posting and an application alike, so an id cannot be used to ask which
  // of the two exists at another campus.
  careers_posting: 'Not permitted at this campus.',
  careers_application: 'Not permitted at this campus.',
};

const isRowList = (row: RowCheck | readonly RowCheck[]): row is readonly RowCheck[] =>
  Array.isArray(row);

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
 *   own children, a payroll clerk's own campus.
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

    const request = context.switchToHttp().getRequest<Request>();

    /*
     * Acting as one of the school's users (S4-PLT-03): what such a session
     * may never do, asked here - before the route's own requirement, and on
     * routes that declare none - so it is one rule and not one per
     * controller. See acting-as.policy.ts for the list and why it fails
     * closed.
     */
    const acting = currentContext()?.actingAs;
    if (acting) {
      const refused = actingAsRefusal({
        method: request.method,
        requirement,
        readOnly: acting.readOnly,
        allowed:
          this.reflector.getAllAndOverride<boolean>(ALLOW_WHILE_ACTING_AS, [
            context.getHandler(),
            context.getClass(),
          ]) === true,
      });
      if (refused) {
        this.logger.warn(`Acting-as session ${acting.grantId} refused (${refused}) on ${request.method} ${request.path}`);
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'not_while_acting_as',
          reason: refused,
          message: ACTING_AS_REFUSED[refused],
        });
      }
    }

    // No declaration means no module requirement. AuthGuard has already decided
    // whether a token was needed at all.
    if (!requirement) return true;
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
    // Not when acting as a named user (S4-PLT-03): that session is checked
    // below exactly as the user is, with the user's own grants.
    if (tenant.impersonatedBy && !tenant.actingAs) {
      // The one thing even a support session does not get past: a module the
      // school's plan has closed. Support sees the school as the school sees
      // it, so "it is not there" is reproducible rather than a surprise.
      if (await this.permissions.closedByPlan(tenant.tenantId, requirement.module)) {
        throw this.planRefusal(requirement.module);
      }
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
      // A route about no one child: only a grant with no scope carries it.
      unscoped: requirement.unscoped === true,
    });

    /*
     * Every reach this request asks from here on - the row checks and the
     * placement below, and the lists the service narrows - is asked through
     * the grants that carry this route's module at this level, not the union
     * of every grant the caller holds (S3-API-47). Recorded before any of
     * them, so none can ask through the union by being early.
     *
     * Only when the call is allowed. A caller holding no grant that carries
     * the cell is refused for permission below whatever their reach; asking
     * that reach through no grants at all would turn "you may not do this"
     * into "not for them", which is the wrong answer and the wrong audit row.
     */
    if (allowed) reachThrough({ module: requirement.module, level: requirement.level });

    const rows = this.rowsFrom(request, requirement);
    /*
     * Shape first. Guards run before pipes, so the route's own validation has
     * not seen this yet - and an id that is not a uuid reaches the reach query
     * as a cast error, which is a 500 for what is a malformed request. It names
     * nobody, so saying so gives nothing away.
     */
    for (const { check, id } of rows) {
      // A workflow id is not a uuid, and a malformed one names no run: it is
      // refused below in the same words as one at another campus.
      if (check.via) continue;
      if (!UUID.test(id)) throw new BadRequestException(`${check.key} must be a UUID`);
    }
    for (const { check, id } of rows) {
      if (
        await this.reaches(
          tenant.tenantId,
          claims.sub,
          check,
          id,
          allowed ? requirement : undefined,
        )
      )
        continue;
      // Deliberately the same wording whether the row is out of reach or
      // does not exist. Distinguishing them turns this into a way to ask
      // whether a given child attends the school, or who is on the payroll.
      // The audit row, where the route asks for one, is the same for both
      // for the same reason.
      await this.recordRefusal(requirement, request, 'reach');
      throw new ForbiddenException(REFUSED_FOR[check.kind]);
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
      // Why, when the reason is the plan rather than the person. The school's
      // plan is the school's own business, so naming it maps nothing about the
      // permission matrix; the same words go to everyone at the school.
      if (await this.permissions.closedByPlan(tenant.tenantId, requirement.module)) {
        throw this.planRefusal(requirement.module);
      }
      throw new ForbiddenException('Not permitted.');
    }

    return true;
  }

  /**
   * 403 with a code the clients can read: this module is not on the school's
   * plan, or (claude_addon) the add-on has not been bought.
   */
  private planRefusal(module: string): ForbiddenException {
    if (module === CLAUDE_ADDON_MODULE) {
      return new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'addon_disabled',
        module,
        message:
          'The Claude add-on is not switched on for your school. Ask your school administrator to contact us to buy it.',
      });
    }
    return new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: 'module_not_in_plan',
      module,
      message: 'This module is not part of your school’s plan. Ask your school administrator to contact us.',
    });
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

  /**
   * The rows a call names, each with the id it was sent.
   *
   * A declared row whose key is absent from this request names nobody and is
   * left out - the leave list's `staffId` filter is optional, and a list
   * without one is narrowed by the service instead.
   */
  private rowsFrom(
    request: Request,
    requirement: PermissionRequirement,
  ): { check: RowCheck; id: string }[] {
    const declared = requirement.row;
    if (!declared) return [];
    const checks: readonly RowCheck[] = isRowList(declared) ? declared : [declared];
    const found: { check: RowCheck; id: string }[] = [];
    for (const check of checks) {
      const source = request[check.from] as Record<string, unknown> | undefined;
      const value = source?.[check.key];
      if (typeof value === 'string') found.push({ check, id: value });
    }
    return found;
  }

  /**
   * Reach, asked the way this kind of row is reached - after walking an id
   * that is not the row's own, such as a payroll workflow's, to the row.
   *
   * The row is asked through the grants that carry the route's cell, not
   * through every grant the person holds (S3-API-43 for money, S3-API-47 for
   * every module). A
   * teacher who is also a parent holds R on invoicing_payments through the
   * parent grant, narrowed to own_children, and a staff grant at the same
   * campus with no scope and no cell on payments; asked through the union,
   * the staff grant's campus answered for the parent grant's permission and
   * every family's payment there was theirs to read. Which grant carries the
   * cell is role_permission's rows, never a role's name.
   */
  private async reaches(
    tenantId: string,
    userId: string,
    check: RowCheck,
    sent: string,
    requirement: PermissionRequirement | undefined,
  ): Promise<boolean> {
    // Every module, not only money (S3-API-47): the same mistake let a
    // teacher-parent write their own child's attendance and marks in another
    // section through the parent grant, which carries R and no W. With no
    // requirement - the call is refused for permission anyway - reach is
    // asked as it always was, so the refusal keeps its reason.
    const access: GrantAccess | undefined = requirement
      ? { module: requirement.module, level: requirement.level }
      : undefined;
    let id = sent;
    if (check.via === 'payroll_workflow') {
      const runId = await this.scope.payrollRunOfWorkflow(tenantId, sent);
      if (!runId) return false;
      id = runId;
    }
    const kind = check.kind;
    if (kind === 'payment') return this.scope.canReachPayment(tenantId, userId, id, access);
    if (
      kind === 'student' ||
      kind === 'certificate' ||
      kind === 'mandate' ||
      kind === 'debit' ||
      kind === 'invoice'
    ) {
      return this.scope.canReachStudentRow(kind, tenantId, userId, id, access);
    }
    if (isCampusRowKind(kind)) {
      return this.scope.canReachCampusRow(tenantId, userId, kind, id, access);
    }
    return this.scope.canReachStaff(tenantId, userId, kind, id, access);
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
