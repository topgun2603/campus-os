import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ScopeService } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { GstCampusRegistration, GstRegistration, SetGstRegistration } from './gst-registration.dto';
import { gstStateName, gstinProblem, normaliseGstin } from './gstin';

interface Recorded {
  gstin: string | null;
  stateCode: string | null;
}

/**
 * Who a school is in GST's terms: its GSTIN and its state, and each campus's
 * where that differs (S3-API-19, ADR-0012).
 *
 * A registration is a state's - a GSTIN's first two digits are the state it
 * was issued in - so a school records one, a campus in another state records
 * its own, and a campus registered separately in the same state may too. What
 * covers a campus is worked out by `app_campus_gst()` in the database, which
 * the invoice trigger also asks, so the two cannot disagree.
 *
 * Changing these is A on invoicing_payments: it decides what every tax
 * invoice the school issues from now on says about who issued it. It does not
 * touch an invoice already issued; those keep the GSTIN they were issued
 * under.
 */
@Injectable()
export class GstRegistrationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async read(): Promise<GstRegistration> {
    const { tenantId, userId } = this.who();
    const reach = await this.scope.branchReach(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      const school = await this.schoolRow(client);
      const { rows } = await client.query<{
        id: string;
        code: string;
        name: string;
        gstin: string | null;
        state_code: string | null;
        effective_gstin: string | null;
        effective_state_code: string | null;
      }>(
        `SELECT b.id, b.code, b.name, b.gstin, b.state_code,
                g.gstin AS effective_gstin, g.state_code AS effective_state_code
           FROM branch b
           CROSS JOIN LATERAL app_campus_gst(b.id) g
          WHERE $1::boolean OR b.id = ANY($2::uuid[])
          ORDER BY b.code`,
        [reach.everyone, reach.branchIds],
      );

      const campuses: GstCampusRegistration[] = rows.map((r) => ({
        branchId: r.id,
        code: r.code,
        name: r.name,
        gstin: r.gstin,
        stateCode: r.state_code,
        effectiveGstin: r.effective_gstin,
        effectiveStateCode: r.effective_state_code,
        effectiveStateName: gstStateName(r.effective_state_code),
        canInvoiceTaxable: r.effective_gstin !== null,
      }));

      return {
        school: { ...school, stateName: gstStateName(school.stateCode) },
        campuses,
      };
    });
  }

  /**
   * The school's own registration.
   *
   * Refused to somebody whose reach is a campus rather than the school: the
   * school's GSTIN covers every campus in its state, which is more than they
   * act for.
   */
  async setSchool(body: SetGstRegistration): Promise<GstRegistration> {
    const { tenantId, userId } = this.who();
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone) {
      throw new ForbiddenException(
        'The school’s registration covers every campus in its state; setting it needs a ' +
          'grant across the school, not one campus.',
      );
    }
    const next = this.validated(body);

    await this.db.mutate(async (client, audit) => {
      const before = await this.schoolRow(client);
      await client.query('UPDATE tenant SET gstin = $1, state_code = $2', [
        next.gstin,
        next.stateCode,
      ]);
      audit({
        action: 'tax.school_registration_set',
        entityType: 'tenant',
        entityId: tenantId,
        summary: describe('The school', next),
        before,
        after: next,
      });
    });

    return this.read();
  }

  /** One campus's own registration, or its own state, or neither. */
  async setCampus(branchId: string, body: SetGstRegistration): Promise<GstRegistration> {
    const { tenantId, userId } = this.who();
    const reach = await this.scope.branchReach(tenantId, userId);
    const next = this.validated(body);

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ code: string; gstin: string | null; state_code: string | null }>(
        'SELECT code, gstin, state_code FROM branch WHERE id = $1 FOR UPDATE',
        [branchId],
      );
      const campus = rows[0];
      // Another school's campus and one that does not exist are the same
      // answer under row level security, and the same answer here.
      if (!campus) throw new NotFoundException('No such campus.');
      if (!reach.everyone && !reach.branchIds.includes(branchId)) {
        throw new ForbiddenException('That campus is outside the campuses you act for.');
      }

      await client.query('UPDATE branch SET gstin = $2, state_code = $3 WHERE id = $1', [
        branchId,
        next.gstin,
        next.stateCode,
      ]);
      audit({
        action: 'tax.campus_registration_set',
        entityType: 'branch',
        entityId: branchId,
        branchId,
        summary: describe(`Campus ${campus.code}`, next),
        before: { gstin: campus.gstin, stateCode: campus.state_code },
        after: next,
      });
    });

    return this.read();
  }

  // ---------------------------------------------------------------- helpers

  /**
   * The registration to record, or a 422 saying what is wrong with it.
   *
   * The database checks all of this again (0054); this is so that the person
   * typing it is told which of four mistakes they made, rather than the name
   * of a constraint.
   */
  private validated(body: SetGstRegistration): Recorded {
    const typed = body.gstin?.trim() ? normaliseGstin(body.gstin) : null;
    if (typed) {
      const problem = gstinProblem(typed);
      if (problem) throw new UnprocessableEntityException(problem);
    }

    const own = typed?.slice(0, 2) ?? null;
    if (typed && body.stateCode && body.stateCode !== own) {
      throw new UnprocessableEntityException(
        `That GSTIN is registered in ${gstStateName(own)} (${own}), not ` +
          `${gstStateName(body.stateCode)} (${body.stateCode}). A registration is one state’s; ` +
          'a campus in another state needs its own.',
      );
    }

    return { gstin: typed, stateCode: own ?? body.stateCode ?? null };
  }

  private async schoolRow(client: PoolClient): Promise<Recorded> {
    const { rows } = await client.query<{ gstin: string | null; state_code: string | null }>(
      'SELECT gstin, state_code FROM tenant',
    );
    return { gstin: rows[0]?.gstin ?? null, stateCode: rows[0]?.state_code ?? null };
  }

  private who(): { tenantId: string; userId: string } {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: context.userId };
  }
}

function describe(whose: string, next: Recorded): string {
  if (next.gstin) return `${whose} is registered for GST as ${next.gstin} in ${gstStateName(next.stateCode)}`;
  if (next.stateCode) return `${whose} is in ${gstStateName(next.stateCode)}, with no GST registration`;
  return `${whose} has no GST registration or state recorded`;
}
