import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { lockAdmissionNumbers, nextAdmissionNo } from './admission-number';
import type {
  Applicant,
  ApplicantDetail,
  EnquiryAccepted,
  CreateApplication,
  EnquiryIntake,
  EnrolApplicant,
  Pipeline,
  PipelinePage,
  PipelineQuery,
  StageMove,
} from './admissions.dto';

/**
 * The admissions pipeline.
 *
 * The stage machine is in the database - S2-DAT-03 put the allowed moves in
 * a table and a trigger refuses the rest - so this service does not
 * re-implement it. What it does is turn the database's refusals into HTTP
 * answers a screen can act on: an illegal move is a 409 and a missing
 * reason is a 422, rather than both arriving as a 500 with a Postgres
 * message in it.
 *
 * That split matters. If this service carried its own copy of the
 * transition table, the two would disagree the first time somebody changed
 * one, and the version that actually decides is the one in Postgres.
 */

const DEFAULT_PAGE_SIZE = 25;

/** The reference a family quotes. Short, sayable, and unique per school. */
function reference(year: number, serial: number): string {
  return `ADM-${year}-${String(serial).padStart(4, '0')}`;
}

interface ApplicantRow {
  id: string;
  reference: string;
  full_name: string;
  date_of_birth: string | null;
  class_name: string | null;
  guardian_name: string;
  guardian_phone: string;
  stage: string;
  source: string | null;
  created_at: Date;
}

/**
 * The guard's words for a place out of reach, word for word: enrolling into
 * a section out of reach is refused there, and enrolling at a campus out of
 * reach is refused here, and a caller should not be able to tell which of
 * the two turned them away.
 */
const PLACEMENT_REFUSED = 'Not permitted to place a student there.';

@Injectable()
export class AdmissionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** The board: how many applications sit in each stage. */
  async pipeline(tenantId: string, userId: string, branchId?: string): Promise<Pipeline> {
    const reach = await this.scope.branchReach(tenantId, userId);
    const params: unknown[] = [];
    const where = this.branchWhere(reach, branchId, params);

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        stage: string;
        label: string;
        ordinal: number;
        count: string;
      }>(
        /*
         * A LEFT JOIN from the stage table, not a GROUP BY over applications.
         *
         * A stage with nobody in it is a column the screen still has to
         * draw - an empty Waitlisted tells a registrar something, and a
         * pipeline that silently loses its empty columns changes shape as
         * people move through it.
         */
        `SELECT s.key AS stage, s.label, s.ordinal,
                count(a.id)::text AS count
           FROM admission_stage s
           LEFT JOIN admission_application a
             ON a.stage = s.key ${where ? `AND ${where}` : ''}
          GROUP BY s.key, s.label, s.ordinal
          ORDER BY s.ordinal`,
        params,
      );

      return {
        stages: rows.map((r) => ({
          stage: r.stage,
          label: r.label,
          ordinal: Number(r.ordinal),
          count: Number(r.count),
        })),
        total: rows.reduce((sum, r) => sum + Number(r.count), 0),
      };
    });
  }

  async list(tenantId: string, userId: string, query: PipelineQuery): Promise<PipelinePage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const reach = await this.scope.branchReach(tenantId, userId);

    const params: unknown[] = [];
    const clauses: string[] = [];
    const branch = this.branchWhere(reach, query.branchId, params);
    if (branch) clauses.push(branch);

    if (query.stage) {
      params.push(query.stage);
      clauses.push(`a.stage = $${params.length}`);
    }
    if (query.q) {
      /*
       * Name, reference or phone, in one box.
       *
       * A registrar at a counter has one of the three and does not know
       * which field it belongs to. ILIKE with a leading wildcard cannot use
       * an index, which is fine at the scale of an intake - a few thousand
       * applications - and is worth revisiting when it is not.
       */
      params.push(`%${query.q}%`);
      clauses.push(
        `(a.full_name ILIKE $${params.length} OR a.reference ILIKE $${params.length}` +
          ` OR a.guardian_phone ILIKE $${params.length})`,
      );
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ApplicantRow & { total: string }>(
        `SELECT a.id, a.reference, a.full_name, a.date_of_birth::text, c.name AS class_name,
                a.guardian_name, a.guardian_phone, a.stage, a.source, a.created_at,
                count(*) OVER () AS total
           FROM admission_application a
           LEFT JOIN class c ON c.id = a.seeking_class_id
           ${where}
          ORDER BY a.created_at DESC, a.id
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        params,
      );

      return {
        items: rows.map(toApplicant),
        page,
        pageSize,
        total: rows.length ? Number(rows[0]?.total ?? 0) : 0,
      };
    });
  }

  async get(tenantId: string, id: string): Promise<ApplicantDetail> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<
        ApplicantRow & {
          branch_id: string;
          student_id: string | null;
          admission_no: string | null;
          student_name: string | null;
        }
      >(
        `SELECT a.id, a.reference, a.full_name, a.date_of_birth::text, c.name AS class_name,
                a.guardian_name, a.guardian_phone, a.stage, a.source, a.created_at,
                a.branch_id,
                -- The student this became, so the screen can link to them rather
                -- than leaving somebody to find the name in the roster.
                a.student_id,
                -- And what to call the link. A uuid is not something anybody
                -- reads out; the admission number is what the school writes
                -- on everything, and it was typed on this screen.
                st.admission_no, st.full_name AS student_name
           FROM admission_application a
           LEFT JOIN class c ON c.id = a.seeking_class_id
           LEFT JOIN student st ON st.id = a.student_id
          WHERE a.id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such application.');

      const timeline = await client.query<{
        from_stage: string | null;
        to_stage: string;
        actor_label: string | null;
        reason: string | null;
        occurred_at: Date;
      }>(
        `SELECT from_stage, to_stage, actor_label, reason, occurred_at
           FROM admission_stage_event
          WHERE application_id = $1
          ORDER BY occurred_at, id`,
        [id],
      );

      /*
       * Where it may go next, read from the same table the trigger reads.
       *
       * The screen greys everything else rather than offering a move the
       * database is going to refuse. Two copies of this list - one here and
       * one in the console - is how a screen ends up offering a button that
       * always errors.
       *
       * needs_reason travels with each move for exactly the same reason,
       * and it used not to. Without it a screen offering these buttons
       * cannot tell that rejecting a child needs a sentence and moving one
       * to assessment does not, so it either hardcodes the pair - a copy of
       * this table, in TypeScript, stale the day a school edits the graph -
       * or finds out from a 422 after somebody has pressed the button.
       *
       * The label comes along because the console would otherwise map stage
       * keys to words in a second place, and the pipeline endpoint already
       * returns one per stage. Two places would eventually disagree, and
       * the one that was wrong would be the one nobody was looking at.
       */
      const next = await client.query<{
        to_stage: string;
        label: string;
        needs_reason: boolean;
        ordinal: number;
      }>(
        `SELECT t.to_stage, s.label, t.needs_reason, s.ordinal
           FROM admission_transition t
           JOIN admission_stage s ON s.key = t.to_stage
          WHERE t.from_stage = $1
          -- The pipeline's own order, so the buttons read left to right the
          -- way the strip above them does. Alphabetical put "rejected"
          -- between "offered" and "withdrawn", which is not a pipeline.
          ORDER BY s.ordinal`,
        [row.stage],
      );

      return {
        ...toApplicant(row),
        branchId: row.branch_id,
        studentId: row.student_id,
        admissionNo: row.admission_no,
        studentName: row.student_name,
        timeline: timeline.rows.map((t) => ({
          fromStage: t.from_stage,
          toStage: t.to_stage,
          actor: t.actor_label,
          reason: t.reason,
          occurredAt: t.occurred_at.toISOString(),
        })),
        allowedNext: next.rows.map((r) => ({
          stage: r.to_stage,
          label: r.label,
          needsReason: r.needs_reason,
          ordinal: r.ordinal,
        })),
      };
    });
  }

  /**
   * Enrolling: the application becomes a student, in one transaction.
   *
   * This is the join between admissions and the roster, and it has been
   * missing - the pipeline could reach `accepted` and then refuse to go
   * further, because 0013 says in a CHECK constraint that
   * `(stage = 'enrolled') = (student_id IS NOT NULL)`. Nothing could satisfy
   * both halves of that through the ordinary stage endpoint, so the last step
   * of admissions, the step the whole pipeline exists for, simply did not
   * work.
   *
   * It is a separate endpoint rather than a flag on the stage move because it
   * needs something no other move needs: the admission number the school will
   * write on everything. There is no sensible way to invent one - schools
   * number their own way, and a number we made up would be wrong on the first
   * certificate printed. Everything else is carried across, because it was
   * taken at the counter weeks ago.
   *
   * The constraint is the reason this is one transaction rather than two
   * calls, and it is a good constraint: a student created without their
   * application moving is a child on the roll who is still "accepted" in the
   * pipeline, and an application moved without a student is the reverse. Both
   * are states somebody has to reconcile by hand later, and neither is
   * visible until somebody goes looking.
   */
  /**
   * What an enrolment that names no number would be given now (S4-API-141).
   * Shown in the enrol dialog so the registrar sees it, and can type the
   * school's own instead.
   */
  async nextAdmissionNumber(tenantId: string): Promise<{ admissionNo: string }> {
    return this.db.withTenant(tenantId, async (client) => ({
      admissionNo: await nextAdmissionNo(client),
    }));
  }

  async enrol(
    tenantId: string,
    userId: string,
    id: string,
    actorLabel: string | undefined,
    body: EnrolApplicant,
  ): Promise<ApplicantDetail> {
    // Omitted means "the next one"; given, it has to say something.
    const given = body.admissionNo?.trim();
    if (body.admissionNo !== undefined && !given) {
      throw new UnprocessableEntityException('An admission number cannot be blank.');
    }

    // Read before the transaction: it is the caller's live grants, not
    // anything this transaction locks or writes.
    const reach = await this.scope.branchReach(tenantId, userId);

    await this.db.mutate(async (client, audit) => {
      /*
       * Locked for the length of the transaction, so two registrars pressing
       * Enrol on the same application cannot both read `accepted` and both
       * create a child. The second waits and then finds student_id set.
       *
       * Row level security is what makes this the tenant's own application:
       * another school's id reads as no rows at all.
       */
      const { rows } = await client.query<{
        stage: string;
        branch_id: string;
        full_name: string;
        date_of_birth: string | null;
        gender: string | null;
        student_id: string | null;
      }>(
        `SELECT stage, branch_id, full_name, date_of_birth, gender, student_id
           FROM admission_application WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const application = rows[0];

      /*
       * Reach, before anything that would describe the application.
       *
       * The application has to be at a campus the caller works at - the rule
       * the pipeline and the list already apply, so a registrar cannot enrol
       * a child they could never have found. An id that names nothing and
       * another school's id get the same answer, in the guard's own words
       * for a place out of reach: one answer for all three, so it cannot be
       * used to ask whether an application exists. And it comes before the
       * 409s and the 422 below, which would each say something about it.
       */
      if (
        !application ||
        !(reach.everyone || reach.branchIds.includes(application.branch_id))
      ) {
        throw new ForbiddenException(PLACEMENT_REFUSED);
      }

      /*
       * No section, so the place is the campus - and a campus has to be
       * reached whole, the same rule POST /v1/students applies through the
       * guard. A child enrolled into no section is outside every
       * section-scoped grant, including the one that enrolled them. A named
       * section was checked by the guard before this method ran.
       */
      if (
        !body.sectionId &&
        !(await this.scope.canPlace(tenantId, userId, { branchId: application.branch_id }))
      ) {
        throw new ForbiddenException(PLACEMENT_REFUSED);
      }

      if (application.student_id) {
        throw new ConflictException('That application has already been enrolled.');
      }

      /*
       * The pipeline decides whether this move is allowed, not this method.
       * Enrolling straight from `enquiry` would skip the decision the school
       * is supposed to have taken, and the transition table is where that
       * rule lives for every other move.
       */
      const allowed = await client.query(
        'SELECT 1 FROM admission_transition WHERE from_stage = $1 AND to_stage = $2',
        [application.stage, 'enrolled'],
      );
      if (allowed.rowCount === 0) {
        throw new ConflictException(
          `An application cannot go from ${application.stage} to enrolled.`,
        );
      }

      /*
       * The section, checked against the campus this application belongs to.
       * A student row with a section from another campus is something the
       * composite foreign key would catch - but as a 500 rather than as a
       * sentence a registrar at a counter can act on.
       */
      if (body.sectionId) {
        const section = await client.query(
          `SELECT 1 FROM section sec JOIN class c ON c.id = sec.class_id
            WHERE sec.id = $1 AND c.branch_id = $2`,
          [body.sectionId, application.branch_id],
        );
        if (section.rowCount === 0) {
          throw new UnprocessableEntityException(
            'That section is not at the campus this application belongs to.',
          );
        }
      }

      /*
       * The next number, taken under a per-school lock held to the end of the
       * transaction, so the student insert below is the one that uses it
       * before anybody else can be told it is free.
       */
      let admissionNo = given;
      if (!admissionNo) {
        await lockAdmissionNumbers(client);
        admissionNo = await nextAdmissionNo(client);
      }

      let created: { id: string } | undefined;
      try {
        const insert = await client.query<{ id: string }>(
          // Admitted today, on the school's calendar (S4-API-101): this is the
          // day the application became a child on the roll.
          `INSERT INTO student
             (tenant_id, branch_id, admission_no, full_name, date_of_birth, gender, section_id, admitted_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, (now() AT TIME ZONE 'Asia/Kolkata')::date)
           RETURNING id`,
          [
            application.branch_id,
            admissionNo,
            application.full_name,
            application.date_of_birth,
            application.gender,
            body.sectionId ?? null,
          ],
        );
        created = insert.rows[0];
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            `Admission number ${admissionNo} is already in use at this school.`,
          );
        }
        throw error;
      }
      if (!created) throw new ConflictException('The student record could not be created.');
      const studentId = created.id;

      if (actorLabel) {
        await client.query('SELECT set_config($1, $2, true)', ['app.actor_label', actorLabel]);
      }
      // No reason needed: accepted -> enrolled is not a move the pipeline asks
      // anybody to justify. Set anyway so the trigger sees an empty one rather
      // than whatever the last statement in this transaction left behind.
      await client.query('SELECT set_config($1, $2, true)', ['app.stage_reason', '']);

      try {
        await client.query(
          "UPDATE admission_application SET stage = 'enrolled', student_id = $2 WHERE id = $1",
          [id, studentId],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          /*
           * The unique partial index from 0031, which the CHECK in 0013 could
           * not express: it constrains each row on its own and cannot see the
           * other one. Two applications pointing at the same child would mean
           * a child admitted twice - two fee structures, two parent logins,
           * two rows in every report that counts heads.
           */
          throw new ConflictException('That student is already enrolled from another application.');
        }
        throw translate(error, application.stage, 'enrolled');
      }

      /*
       * Two events, because two things happened and they are asked about
       * separately. "Who put this child on the roll" is a question about the
       * student; "what happened to this application" is a question about the
       * pipeline, and a single row filed under one of them cannot answer the
       * other.
       */
      audit({
        action: 'student.created',
        entityType: 'student',
        entityId: studentId,
        after: {
          admissionNo,
          fullName: application.full_name,
          sectionId: body.sectionId ?? null,
          via: 'admission',
        },
      });
      audit({
        action: 'admission.enrolled',
        entityType: 'admission_application',
        entityId: id,
        before: { stage: application.stage },
        after: { stage: 'enrolled', studentId, admissionNo },
      });
    });

    return this.get(tenantId, id);
  }

  /**
   * Moves an application, and lets the database decide whether it may.
   *
   * The reason travels as a transaction-local setting because that is what
   * the trigger reads and what the history row records. Setting it here
   * rather than passing it as a column is the schema's design: it belongs
   * to the move, and a column would keep only the most recent one.
   */
  async advance(
    tenantId: string,
    id: string,
    actorLabel: string | undefined,
    move: StageMove,
  ): Promise<ApplicantDetail> {
    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ stage: string }>(
        'SELECT stage FROM admission_application WHERE id = $1 FOR UPDATE',
        [id],
      );
      const from = before.rows[0]?.stage;
      if (!from) throw new NotFoundException('No such application.');

      await client.query('SELECT set_config($1, $2, true)', [
        'app.stage_reason',
        move.reason ?? '',
      ]);
      if (actorLabel) {
        await client.query('SELECT set_config($1, $2, true)', ['app.actor_label', actorLabel]);
      }

      try {
        await client.query('UPDATE admission_application SET stage = $2 WHERE id = $1', [
          id,
          move.stage,
        ]);
      } catch (error) {
        throw translate(error, from, move.stage);
      }

      audit({
        action: 'admission.stage_changed',
        entityType: 'admission_application',
        entityId: id,
        before: { stage: from },
        after: { stage: move.stage, reason: move.reason ?? null },
      });
    });

    return this.get(tenantId, id);
  }

  /**
   * An application entered by the office.
   *
   * The public form beside this one exists for a parent filling it in from the
   * school's website. It cannot serve a registrar: it is rate limited to five
   * an hour by address, which is correct against the open internet and stops
   * the office on its fifth entry of the morning. It is also unauthenticated,
   * so nothing it writes can name who wrote it.
   *
   * So: same table, same reference series, different door. This one is signed
   * in, permission-gated, records the actual person in the audit trail, and
   * has no rate limit.
   *
   * `stage` is limited to the first two. A registrar typing up a form that
   * arrived in the post has genuinely received an application, so 'applied' is
   * honest; anything beyond that is a decision the school has not made yet,
   * and the stage machine in `advance` is where decisions get made and
   * recorded. Creating an applicant at 'offered' would be an offer nobody can
   * point at.
   */
  async create(
    tenantId: string,
    userId: string,
    actorLabel: string | undefined,
    body: CreateApplication,
  ): Promise<ApplicantDetail> {
    const year = new Date().getUTCFullYear();

    const id = await this.db.mutate(async (client, audit) => {
      const { rows: counted } = await client.query<{ next: string }>(
        // The same counting the public form does, so both doors draw from one
        // series and a school sees ADM-2026-0001..n however it arrived.
        `SELECT coalesce(max(substring(reference from '[0-9]+$')::int), 0) + 1 AS next
           FROM admission_application
          WHERE reference LIKE $1`,
        [`ADM-${year}-%`],
      );

      const ref = reference(year, Number(counted[0]?.next ?? 1));
      const stage = body.stage ?? 'enquiry';

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO admission_application
           (tenant_id, branch_id, reference, full_name, date_of_birth, gender,
            seeking_class_id, guardian_name, guardian_phone, guardian_email,
            source, stage, notes)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          body.branchId,
          ref,
          body.fullName,
          body.dateOfBirth ?? null,
          body.gender ?? null,
          body.seekingClassId ?? null,
          body.guardianName,
          body.guardianPhone,
          body.guardianEmail ?? null,
          // Where it came from, and 'walk_in' is the honest default for
          // something typed at a counter.
          body.source ?? 'walk_in',
          stage,
          body.notes ?? null,
        ],
      ).catch((error: unknown) => {
        if ((error as { code?: string }).code === '23503') {
          throw new UnprocessableEntityException(
            'That campus or class does not exist at this school.',
          );
        }
        throw error;
      });

      const created = rows[0];
      if (!created) throw new ConflictException('The application could not be created.');

      audit({
        action: 'admission.created',
        entityType: 'admission_application',
        entityId: created.id,
        after: { reference: ref, stage, fullName: body.fullName, source: body.source ?? 'walk_in' },
        summary: `${body.fullName} entered at ${stage} by ${actorLabel ?? 'the office'}`,
      });

      return created.id;
    });

    return this.get(tenantId, id);
  }

  /**
   * An enquiry from a school's public website.
   *
   * No token and no session, so there is no tenant context to inherit -
   * mutateAsTenant is how work with no request behind it gets one, and the
   * slug resolves through the same SECURITY DEFINER function sign-in uses.
   *
   * It can only ever create an application at the first stage. There is no
   * field on the intake that chooses one, because a public form that could
   * write 'offered' would be a public form that admits children.
   */
  async enquiry(intake: EnquiryIntake, ip: string | undefined): Promise<EnquiryAccepted> {
    const tenantId = await this.db.resolveTenantBySlug(intake.tenantSlug);
    /*
     * The same answer for an unknown school as for a known one.
     *
     * A 404 here would turn this endpoint into a way to enumerate which
     * schools are on the platform, from the open internet, at no cost. The
     * form says thank you either way and nothing is written.
     */
    if (!tenantId) {
      return { reference: 'ADM-0000-0000', stage: 'enquiry' };
    }

    const year = new Date().getUTCFullYear();

    return this.db.mutateAsTenant(
      {
        tenantId,
        // No user: nobody signed in. The label is what the audit trail will
        // show, and "a public enquiry form" is the honest actor.
        actorLabel: 'Public enquiry form',
        ...(ip ? { ip } : {}),
      },
      async (client, audit) => {
        const branchId = await defaultBranch(client, intake.seekingClassId);
        if (!branchId) {
          // A school with no campus cannot receive an application, and that
          // is a configuration problem rather than the parent's.
          throw new UnprocessableEntityException('This school is not accepting enquiries yet.');
        }

        /*
         * The reference is allocated by counting, inside the transaction.
         *
         * Not the gapless machinery of certificates or invoices: an
         * admission reference has no legal weight and a gap in it costs
         * nobody anything. What it does need is uniqueness, and the unique
         * constraint on (tenant_id, reference) is what actually guarantees
         * that - this is just a readable starting point.
         */
        const { rows: counted } = await client.query<{ next: string }>(
          `SELECT coalesce(max(substring(reference from '[0-9]+$')::int), 0) + 1 AS next
             FROM admission_application
            WHERE reference LIKE $1`,
          [`ADM-${year}-%`],
        );

        const ref = reference(year, Number(counted[0]?.next ?? 1));

        const { rows } = await client.query<{ id: string; reference: string; stage: string }>(
          `INSERT INTO admission_application
             (tenant_id, branch_id, reference, full_name, date_of_birth, seeking_class_id,
              guardian_name, guardian_phone, guardian_email, source, stage)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'enquiry')
           RETURNING id, reference, stage`,
          [
            tenantId,
            branchId,
            ref,
            intake.fullName,
            intake.dateOfBirth ?? null,
            intake.seekingClassId ?? null,
            intake.guardianName,
            intake.guardianPhone,
            intake.guardianEmail ?? null,
            intake.source ?? 'website',
          ],
        );

        const created = rows[0];
        if (!created) throw new ConflictException('The enquiry could not be recorded.');

        audit({
          action: 'admission.enquiry_received',
          entityType: 'admission_application',
          entityId: created.id,
          after: { reference: created.reference, source: intake.source ?? 'website' },
        });

        return { reference: created.reference, stage: created.stage };
      },
    );
  }

  /**
   * Which campuses this person reaches, as SQL.
   *
   * A grant with no branch reaches the school; a branch grant reaches that
   * branch. Nobody in reach is FALSE rather than an absent clause, because
   * an absent clause is TRUE and hands over every applicant in the school.
   */
  private branchWhere(
    reach: { everyone: boolean; branchIds: string[] },
    branchId: string | undefined,
    params: unknown[],
  ): string {
    const clauses: string[] = [];

    if (!reach.everyone) {
      if (!reach.branchIds.length) return 'FALSE';
      params.push(reach.branchIds);
      clauses.push(`a.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (branchId) {
      params.push(branchId);
      clauses.push(`a.branch_id = $${params.length}`);
    }

    return clauses.join(' AND ');
  }
}

async function defaultBranch(client: PoolClient, classId?: string): Promise<string | null> {
  if (classId) {
    const { rows } = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM class WHERE id = $1',
      [classId],
    );
    if (rows[0]) return rows[0].branch_id;
  }
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch ORDER BY created_at LIMIT 1',
  );
  return rows[0]?.id ?? null;
}

function toApplicant(row: ApplicantRow): Applicant {
  return {
    id: row.id,
    reference: row.reference,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    seekingClass: row.class_name,
    guardianName: row.guardian_name,
    guardianPhone: row.guardian_phone,
    stage: row.stage,
    source: row.source,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Turns the trigger's refusals into answers a screen can act on.
 *
 * Both arrive as check_violation with a message written for a person, and
 * they mean different things to a caller: one is "that move is not in the
 * pipeline" and the other is "you have to say why". A 500 for either would
 * tell the screen only that something broke.
 */
function translate(error: unknown, from: string, to: string): unknown {
  const message = (error as { message?: string }).message ?? '';

  if (message.includes('needs a reason')) {
    return new UnprocessableEntityException(
      `Moving an application from ${from} to ${to} needs a reason.`,
    );
  }
  if (message.includes('cannot go from')) {
    return new ConflictException(`An application cannot go from ${from} to ${to}.`);
  }
  if (message.includes('enrolled_has_student')) {
    return new UnprocessableEntityException(
      'An application can only be enrolled together with the student record it creates.',
    );
  }
  return error;
}
