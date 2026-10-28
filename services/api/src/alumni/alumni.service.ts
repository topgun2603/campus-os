import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { actorLabel, CAMPUS, CampusReach, clean, escapeLike, isUniqueViolation } from '../facilities/facilities.shared';
import { financialYearOf, todayInIndia } from './tax-80g';
import type {
  AlumniCampusQuery,
  AlumniListQuery,
  AlumniOverview,
  AlumniPage,
  AlumnusView,
  GiveBackSummary,
  GiveBackView,
  OptOut,
  RecordAlumnus,
  RecordGiveBack,
  SetContactConsent,
} from './alumni.dto';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9]{10,15}$/;

interface AlumnusRow {
  id: string;
  branch_id: string;
  student_id: string | null;
  full_name: string;
  batch_year: number;
  status: 'active' | 'opted_out';
  opt_in_source: AlumnusView['optInSource'];
  opted_in_at: Date;
  contact_consent: boolean;
  email: string | null;
  phone: string | null;
  city: string | null;
  occupation: string | null;
  give_back: string;
}

const ALUMNUS_SELECT = `
  SELECT a.id, a.branch_id, a.student_id, a.full_name, a.batch_year, a.status, a.opt_in_source,
         a.opted_in_at, a.contact_consent, a.email, a.phone, a.city, a.occupation,
         (SELECT count(*) FROM alumni_give_back g WHERE g.tenant_id = a.tenant_id AND g.alumnus_id = a.id) AS give_back
    FROM alumnus a`;

/** April 1st of the financial year today falls in. */
const yearStart = (): string => `${financialYearOf(todayInIndia()).slice(0, 4)}-04-01`;

/**
 * The alumni register (S4-API-10).
 *
 * **Nobody is on it who did not ask to be.** Recording an alumnus needs the
 * way they opted in; there is no import of every pupil who ever left.
 * Contacting them is a second consent: without it no email or phone is held,
 * and withdrawing it clears both (the table refuses otherwise). Opting out is
 * one-way and leaves only the name and batch, which donations already made
 * point at.
 *
 * Who reads and writes is the `alumni` cell and the campuses the caller's
 * grants reach. Every write is audited in the same transaction, and the
 * trail never holds an email or a phone number - only whether one is held.
 */
@Injectable()
export class AlumniService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reach: CampusReach,
  ) {}

  async overview(tenantId: string, userId: string, query: AlumniCampusQuery): Promise<AlumniOverview> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Record<string, string | null>>(
        `SELECT
           (SELECT count(*) FROM alumnus a WHERE ${CAMPUS('a')} AND a.status = 'active') AS on_record,
           (SELECT count(*) FROM alumnus a WHERE ${CAMPUS('a')} AND a.status = 'active'
               AND a.opted_in_at >= $4::date) AS new_this_year,
           (SELECT min(a.batch_year) FROM alumnus a WHERE ${CAMPUS('a')} AND a.status = 'active') AS earliest,
           (SELECT count(*) FROM alumnus a WHERE ${CAMPUS('a')} AND a.status = 'active'
               AND a.contact_consent) AS contactable,
           (SELECT count(DISTINCT g.alumnus_id) FROM alumni_give_back g WHERE ${CAMPUS('g')}
               AND g.kind = 'mentorship' AND g.happened_on >= $4::date) AS mentors`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, yearStart()],
      );
      const r = rows[0] as Record<string, string | null>;
      return {
        onRecord: Number(r.on_record),
        newThisYear: Number(r.new_this_year),
        earliestBatch: r.earliest === null ? null : Number(r.earliest),
        contactable: Number(r.contactable),
        mentors: Number(r.mentors),
      };
    });
  }

  async list(tenantId: string, userId: string, query: AlumniListQuery): Promise<AlumniPage> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const text = query.query?.trim() || null;
    return this.db.withTenant(tenantId, async (client) => {
      const where = `${CAMPUS('a')}
        AND ($4::text IS NULL OR a.full_name ILIKE $4)
        AND ($5::int IS NULL OR a.batch_year = $5)
        AND ($6::text = 'all' OR a.status = $6::text)`;
      const args = [
        reach.everyone,
        reach.branchIds,
        query.branchId ?? null,
        text ? `%${escapeLike(text)}%` : null,
        query.batchYear ?? null,
        query.status ?? 'active',
      ];
      const { rows: total } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM alumnus a WHERE ${where}`, args);
      const { rows } = await client.query<AlumnusRow>(
        `${ALUMNUS_SELECT} WHERE ${where} ORDER BY a.batch_year DESC, lower(a.full_name), a.id LIMIT $7`,
        [...args, query.pageSize ?? 50],
      );
      return { items: rows.map(alumnusOf), total: Number(total[0]?.n ?? 0) };
    });
  }

  async record(tenantId: string, userId: string, body: RecordAlumnus): Promise<AlumnusView> {
    const name = body.fullName.trim();
    if (!name) throw new BadRequestException('An alumnus needs a name.');
    const contact = contactOf(body.contactConsent === true, body.email, body.phone);
    await this.reach.mayWriteAt(tenantId, userId, body.branchId, 'campus');
    const label = actorLabel();
    try {
      return await this.db.mutate(async (client, audit) => {
        if (body.studentId) {
          const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM student WHERE id = $1', [
            body.studentId,
          ]);
          if (!rows[0]) throw new NotFoundException('No such pupil record.');
          if (rows[0].branch_id !== body.branchId) {
            throw new UnprocessableEntityException('That pupil record is at another campus.');
          }
        }
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO alumnus
             (tenant_id, branch_id, student_id, full_name, batch_year, opt_in_source,
              contact_consent, contact_consent_at, email, phone, city, occupation, recorded_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 THEN now() END, $8, $9, $10, $11, $12)
           RETURNING id`,
          [
            tenantId,
            body.branchId,
            body.studentId ?? null,
            name,
            body.batchYear,
            body.optInSource,
            contact.consent,
            contact.email,
            contact.phone,
            clean(body.city),
            clean(body.occupation),
            label,
          ],
        );
        const view = await this.byId(client, (rows[0] as { id: string }).id);
        audit({
          action: 'alumni.registered',
          entityType: 'alumnus',
          entityId: view.id,
          branchId: view.branchId,
          summary: `${view.fullName} (${view.batchYear}) joined the alumni register`,
          after: {
            batchYear: view.batchYear,
            optInSource: view.optInSource,
            contactConsent: view.contactConsent,
            holdsEmail: view.email !== null,
            holdsPhone: view.phone !== null,
          },
        });
        return view;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'alumnus_one_per_student')) {
        throw new ConflictException('That pupil record is already on the alumni register.');
      }
      throw error;
    }
  }

  async setContactConsent(
    tenantId: string,
    userId: string,
    alumnusId: string,
    body: SetContactConsent,
  ): Promise<AlumnusView> {
    const branchId = await this.branchOf(tenantId, alumnusId);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const contact = contactOf(body.given, body.email, body.phone);
    return this.db.mutate(async (client, audit) => {
      const before = await this.lock(client, alumnusId);
      if (before.status === 'opted_out') {
        throw new ConflictException('This alumnus opted out; nothing about them can be changed.');
      }
      await client.query(
        `UPDATE alumnus
            SET contact_consent = $2,
                contact_consent_at = CASE WHEN $2 THEN coalesce(contact_consent_at, now()) END,
                email = $3, phone = $4
          WHERE id = $1`,
        [alumnusId, contact.consent, contact.email, contact.phone],
      );
      const view = await this.byId(client, alumnusId);
      audit({
        action: contact.consent ? 'alumni.contact_consent_given' : 'alumni.contact_consent_withdrawn',
        entityType: 'alumnus',
        entityId: alumnusId,
        branchId: view.branchId,
        summary: contact.consent
          ? `${view.fullName} agreed to be contacted`
          : `${view.fullName} withdrew consent to be contacted; their email and phone were cleared`,
        before: { contactConsent: before.contact_consent, holdsEmail: before.email !== null, holdsPhone: before.phone !== null },
        after: { contactConsent: view.contactConsent, holdsEmail: view.email !== null, holdsPhone: view.phone !== null },
      });
      return view;
    });
  }

  async optOut(tenantId: string, userId: string, alumnusId: string, body: OptOut): Promise<AlumnusView> {
    const branchId = await this.branchOf(tenantId, alumnusId);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    return this.db.mutate(async (client, audit) => {
      const before = await this.lock(client, alumnusId);
      if (before.status === 'opted_out') throw new ConflictException('This alumnus already opted out.');
      await client.query(
        `UPDATE alumnus
            SET status = 'opted_out', opted_out_at = now(), contact_consent = false, contact_consent_at = NULL,
                email = NULL, phone = NULL, city = NULL, occupation = NULL
          WHERE id = $1`,
        [alumnusId],
      );
      const view = await this.byId(client, alumnusId);
      audit({
        action: 'alumni.opted_out',
        entityType: 'alumnus',
        entityId: alumnusId,
        branchId: view.branchId,
        summary: `${view.fullName} opted out of the alumni register; their contact details were cleared`,
        reason: clean(body.note) ?? undefined,
        before: { status: 'active' },
        after: { status: 'opted_out' },
      });
      return view;
    });
  }

  async recordGiveBack(tenantId: string, userId: string, alumnusId: string, body: RecordGiveBack): Promise<GiveBackView> {
    const note = body.note.trim();
    if (note.length < 3) throw new BadRequestException('Say what they did.');
    if (body.happenedOn > todayInIndia()) throw new BadRequestException('A give-back is recorded once it has happened.');
    const branchId = await this.branchOf(tenantId, alumnusId);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const alumnus = await this.lock(client, alumnusId);
      if (alumnus.status === 'opted_out') {
        throw new ConflictException('This alumnus opted out; nothing more is recorded about them.');
      }
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO alumni_give_back (tenant_id, branch_id, alumnus_id, kind, note, happened_on, recorded_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [tenantId, branchId, alumnusId, body.kind, note, body.happenedOn, label],
      );
      const id = (rows[0] as { id: string }).id;
      audit({
        action: 'alumni.give_back_recorded',
        entityType: 'alumni_give_back',
        entityId: id,
        branchId,
        summary: `${alumnus.full_name}: ${body.kind.replace('_', ' ')} on ${body.happenedOn}`,
        after: { alumnusId, kind: body.kind, happenedOn: body.happenedOn },
      });
      return {
        id,
        alumnusId,
        alumnusName: alumnus.full_name,
        batchYear: alumnus.batch_year,
        kind: body.kind,
        note,
        happenedOn: body.happenedOn,
      };
    });
  }

  async giveBack(tenantId: string, userId: string, query: AlumniCampusQuery): Promise<GiveBackSummary> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      const { rows: counts } = await client.query<{ kind: GiveBackView['kind']; entries: string; alumni: string }>(
        `SELECT g.kind, count(*) AS entries, count(DISTINCT g.alumnus_id) AS alumni
           FROM alumni_give_back g
          WHERE ${CAMPUS('g')} AND g.happened_on >= $4::date
          GROUP BY g.kind ORDER BY g.kind`,
        [...args, yearStart()],
      );
      const { rows } = await client.query<{
        id: string;
        alumnus_id: string;
        full_name: string;
        batch_year: number;
        kind: GiveBackView['kind'];
        note: string;
        happened_on: string;
      }>(
        `SELECT g.id, g.alumnus_id, a.full_name, a.batch_year, g.kind, g.note,
                to_char(g.happened_on, 'YYYY-MM-DD') AS happened_on
           FROM alumni_give_back g JOIN alumnus a ON a.tenant_id = g.tenant_id AND a.id = g.alumnus_id
          WHERE ${CAMPUS('g')}
          ORDER BY g.happened_on DESC, g.created_at DESC LIMIT 20`,
        args,
      );
      return {
        byKind: counts.map((c) => ({ kind: c.kind, entries: Number(c.entries), alumni: Number(c.alumni) })),
        recent: rows.map((r) => ({
          id: r.id,
          alumnusId: r.alumnus_id,
          alumnusName: r.full_name,
          batchYear: r.batch_year,
          kind: r.kind,
          note: r.note,
          happenedOn: r.happened_on,
        })),
      };
    });
  }

  // ---------------------------------------------------------------- inner

  private async branchOf(tenantId: string, alumnusId: string): Promise<string> {
    const branch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM alumnus WHERE id = $1', [alumnusId]);
      return rows[0]?.branch_id;
    });
    if (!branch) throw new NotFoundException('No such alumnus.');
    return branch;
  }

  private async lock(client: PoolClient, alumnusId: string): Promise<AlumnusRow> {
    const { rows } = await client.query<AlumnusRow>(
      `SELECT a.*, '0' AS give_back FROM alumnus a WHERE a.id = $1 FOR UPDATE`,
      [alumnusId],
    );
    if (!rows[0]) throw new NotFoundException('No such alumnus.');
    return rows[0];
  }

  private async byId(client: PoolClient, alumnusId: string): Promise<AlumnusView> {
    const { rows } = await client.query<AlumnusRow>(`${ALUMNUS_SELECT} WHERE a.id = $1`, [alumnusId]);
    if (!rows[0]) throw new NotFoundException('No such alumnus.');
    return alumnusOf(rows[0]);
  }
}

/** Contact details, held only with consent. Sending one without consent is refused, not dropped. */
function contactOf(
  consent: boolean,
  emailIn: string | undefined,
  phoneIn: string | undefined,
): { consent: boolean; email: string | null; phone: string | null } {
  const email = clean(emailIn)?.toLowerCase() ?? null;
  const phone = clean(phoneIn)?.replace(/[\s-]/g, '') ?? null;
  if (!consent) {
    if (email || phone) {
      throw new UnprocessableEntityException(
        'An email or phone is held only for an alumnus who agreed to be contacted. Record their consent, or leave them out.',
      );
    }
    return { consent, email: null, phone: null };
  }
  if (email && !EMAIL.test(email)) throw new BadRequestException('That email address does not look right.');
  if (phone && !PHONE.test(phone)) throw new BadRequestException('A phone number is 10 to 15 digits.');
  return { consent, email, phone };
}

function alumnusOf(r: AlumnusRow): AlumnusView {
  return {
    id: r.id,
    branchId: r.branch_id,
    studentId: r.student_id,
    fullName: r.full_name,
    batchYear: r.batch_year,
    status: r.status,
    optInSource: r.opt_in_source,
    optedInAt: r.opted_in_at.toISOString(),
    contactConsent: r.contact_consent,
    email: r.email,
    phone: r.phone,
    city: r.city,
    occupation: r.occupation,
    giveBackCount: Number(r.give_back),
  };
}
