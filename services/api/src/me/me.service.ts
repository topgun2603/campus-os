import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { ActingAsBanner, MeContext, MyChild, MyNotice, MyStudentRecord } from './me.dto';

/**
 * Everything the console needs before it can draw anything.
 *
 * /v1/auth/me answers who somebody is. This answers what to put on the screen:
 * the school's name for the rail, its campuses and terms for the header, and
 * the modules this person may actually reach for the nav.
 *
 * That last one is the reason this endpoint exists rather than four. A nav
 * rail offering Fees to somebody who will be refused when they click it is a
 * rail that lies, and the console cannot work that out for itself - it depends
 * on the school's plan and on the school's own permission matrix, neither of
 * which belongs in a browser.
 */
@Injectable()
export class MeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async context(
    tenantId: string,
    user: { id: string; name: string; roles: readonly string[] },
    impersonatedBy?: string | null,
    actingAs?: ActingAsBanner | null,
  ): Promise<MeContext> {
    // Campuses, not students: see ScopeService.branchReach.
    const reach = await this.scope.branchReach(tenantId, user.id);

    return this.db.withTenant(tenantId, async (client) => {
      // Row level security means this can only be the caller's own school; the
      // query needs no WHERE and could not find another one if it had.
      const school = await client.query<{ id: string; name: string; slug: string }>(
        'SELECT id, name, slug FROM tenant',
      );
      if (!school.rows[0]) throw new NotFoundException('That school is not available.');

      // Every campus when their grant names no branch, otherwise only the ones
      // it does. An empty list for somebody scoped to nothing is correct and
      // is what the header will show.
      const branches = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM branch
          WHERE ($1::boolean OR id = ANY($2::uuid[]))
            AND status = 'active'
          ORDER BY code`,
        [reach.everyone, [...reach.branchIds]],
      );

      // Academic years standing in for terms. There is no term table yet - it
      // arrives with the timetable schema - and inventing one here would mean
      // migrating away from it later.
      const terms = await client.query<{ academic_year: string }>(
        'SELECT DISTINCT academic_year FROM class ORDER BY academic_year DESC',
      );

      // What this person may reach, which is the school's plan and the
      // school's matrix and their grants, all at once. The same predicate the
      // permission check uses, so the rail cannot offer what a click would
      // refuse.
      const modules = await client.query<{ module: string; level: string }>(
        `SELECT p.module,
                CASE max(CASE p.level WHEN 'A' THEN 3 WHEN 'W' THEN 2 ELSE 1 END)
                  WHEN 3 THEN 'A' WHEN 2 THEN 'W' ELSE 'R' END AS level
           FROM role_grant g
           JOIN role_permission p
             ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1
            AND app_tenant_has_module(g.tenant_id, p.module)
            AND g.valid_from <= now()
            AND (g.valid_until IS NULL OR g.valid_until > now())
          GROUP BY p.module
          ORDER BY p.module`,
        [user.id],
      );

      // The add-on is the school's, so every signed-in user is told whether it
      // is on and whether the month's cap is spent (S4-API-11). Same sum as
      // AiAddonService.readAddon; the amounts stay there, behind claude_addon.
      const addon = await client.query<{ enabled: boolean; cap_reached: boolean }>(
        `SELECT app_tenant_claude_on(app_current_tenant_id()) AS enabled,
                coalesce(
                  (SELECT s.monthly_cap_usd IS NOT NULL
                          AND (SELECT coalesce(sum(p.cost_usd), 0)
                                 FROM ai_proposal p
                                WHERE p.tenant_id = app_current_tenant_id()
                                  AND p.cost_usd IS NOT NULL
                                  AND p.created_at >= app_billing_month_start()) >= s.monthly_cap_usd
                     FROM ai_addon_setting s
                    WHERE s.tenant_id = app_current_tenant_id()),
                  false) AS cap_reached`,
      );
      const on = addon.rows[0]?.enabled ?? false;

      return {
        school: school.rows[0],
        claudeAddon: { enabled: on, capReached: on && (addon.rows[0]?.cap_reached ?? false) },
        branches: branches.rows,
        allBranches: reach.everyone,
        terms: terms.rows.map((row) => ({
          id: row.academic_year,
          name: 'Academic year',
          academicYear: row.academic_year,
        })),
        modules: modules.rows.map((row) => ({ key: row.module, level: row.level })),
        user: { id: user.id, name: user.name, roles: [...user.roles] },
        impersonatedBy: impersonatedBy ?? null,
        actingAs: actingAs ?? null,
      };
    });
  }

  /**
   * The children the caller is a guardian of, for the parent app's switcher.
   *
   * Row level security keeps it to this school; the guardian link keeps it to
   * this family. Current pupils only: a suspended child is still the parent's
   * to follow, a withdrawn or graduated one has nothing left to show.
   */
  async children(tenantId: string, userId: string): Promise<MyChild[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MyChild>(
        `SELECT s.id,
                s.full_name    AS "fullName",
                s.admission_no AS "admissionNo",
                sg.relationship,
                sg.is_primary  AS "isPrimary",
                c.name         AS "className",
                sec.name       AS "sectionName",
                b.name         AS "branchName"
           FROM student_guardian sg
           JOIN student s ON s.id = sg.student_id AND s.tenant_id = sg.tenant_id
           JOIN branch b  ON b.id = s.branch_id AND b.tenant_id = s.tenant_id
           LEFT JOIN section sec ON sec.id = s.section_id AND sec.tenant_id = s.tenant_id
           LEFT JOIN class c     ON c.id = sec.class_id AND c.tenant_id = sec.tenant_id
          WHERE sg.user_id = $1
            AND s.status IN ('enrolled', 'suspended')
          ORDER BY s.full_name, s.id`,
        [userId],
      );
      return rows;
    });
  }

  /**
   * The student whose own login this is, for the student app.
   *
   * student.user_id (0044) is the link, and it is unique, so there is one or
   * none. None is a 404 rather than an empty body: a parent or a teacher
   * opening the student app is somebody this endpoint has nothing to say
   * about, and the app shows that rather than a learner with no name. A
   * withdrawn or graduated pupil is not offered, as /children does not offer
   * one.
   */
  async student(tenantId: string, userId: string): Promise<MyStudentRecord> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MyStudentRecord>(
        `SELECT s.id,
                s.full_name    AS "fullName",
                s.admission_no AS "admissionNo",
                c.name         AS "className",
                sec.name       AS "sectionName",
                b.name         AS "branchName"
           FROM student s
           JOIN branch b  ON b.id = s.branch_id AND b.tenant_id = s.tenant_id
           LEFT JOIN section sec ON sec.id = s.section_id AND sec.tenant_id = s.tenant_id
           LEFT JOIN class c     ON c.id = sec.class_id AND c.tenant_id = sec.tenant_id
          WHERE s.user_id = $1
            AND s.status IN ('enrolled', 'suspended')`,
        [userId],
      );
      return rows[0] ?? null;
    });
    if (!found) throw new NotFoundException('This login is not a pupil’s own.');
    return found;
  }

  /**
   * The caller's own notices, newest first. The user filter is the whole
   * authority: a notice is addressed to one person and nobody else reads it.
   */
  async notices(tenantId: string, userId: string): Promise<MyNotice[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MyNotice>(
        `SELECT id, kind, title, body,
                about_type AS "aboutType", about_id AS "aboutId",
                created_at AS "createdAt", read_at AS "readAt"
           FROM user_notice
          WHERE user_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT 100`,
        [userId],
      );
      return rows;
    });
  }

  /**
   * Marks the caller's own notices read, the given ones or every unread one.
   * Another person's notice id matches nothing: the user filter is in the
   * UPDATE, not only in the read. Already-read ones keep their first read_at.
   */
  async readNotices(tenantId: string, userId: string, ids: readonly string[] | undefined): Promise<MyNotice[]> {
    await this.db.mutate(async (client, audit) => {
      const { rowCount } = await client.query(
        `UPDATE user_notice SET read_at = now()
          WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
        [userId, ids ? [...ids] : null],
      );
      audit({
        action: 'notice.read',
        entityType: 'user_notice',
        summary: ids ? `Read ${rowCount ?? 0} notice(s)` : `Marked all notices read (${rowCount ?? 0})`,
        after: { read: rowCount ?? 0, all: !ids },
      });
    });
    return this.notices(tenantId, userId);
  }
}
