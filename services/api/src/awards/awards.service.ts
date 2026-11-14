import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import { schoolDay } from '../dash/dash.service';
import type { AwardList, AwardRemoval, AwardView, CreateAward, UpdateAward } from './awards.dto';

interface AwardRow {
  id: string;
  student_id: string;
  branch_id: string;
  title: string;
  category: AwardView['category'];
  level: AwardView['level'];
  awarded_on: string;
  note: string | null;
  certificate_key: string | null;
  certificate_content_type: string | null;
  certificate_name: string | null;
  certificate_bytes: number | null;
  created_by_label: string;
  created_at: Date;
  updated_at: Date;
}

const AWARD_COLUMNS = `id, student_id, branch_id, title, category, level, awarded_on::text AS awarded_on, note,
  certificate_key, certificate_content_type, certificate_name, certificate_bytes,
  created_by_label, created_at, updated_at`;

/** April to March, as '2026-27', read from the day itself. */
export function academicYearOfDay(day: string): string {
  const year = Number(day.slice(0, 4));
  const start = Number(day.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function present(row: AwardRow): AwardView {
  return {
    id: row.id,
    studentId: row.student_id,
    branchId: row.branch_id,
    title: row.title,
    category: row.category,
    level: row.level,
    awardedOn: row.awarded_on,
    academicYear: academicYearOfDay(row.awarded_on),
    note: row.note,
    certificate:
      row.certificate_key && row.certificate_content_type && row.certificate_name && row.certificate_bytes
        ? { name: row.certificate_name, contentType: row.certificate_content_type, bytes: row.certificate_bytes }
        : null,
    recordedBy: row.created_by_label,
    recordedAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** What the audit trail keeps of an award: everything but the store's key. */
function snapshot(row: AwardRow): Record<string, unknown> {
  return {
    studentId: row.student_id,
    title: row.title,
    category: row.category,
    level: row.level,
    awardedOn: row.awarded_on,
    note: row.note,
    certificate: row.certificate_name,
  };
}

function actor(): { userId: string | null; label: string } {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!context || !label) throw new ForbiddenException('Not permitted.');
  return { userId: context.userId ?? null, label };
}

/**
 * Awards and achievements per pupil (S4-API-98).
 *
 * Whose pupil is the routes' business: every route declares `row` on the
 * student in the path, so the guard has refused a child outside the caller's
 * reach - another section, another school, an id naming nobody - before
 * anything here runs. What this adds is that the award named in the path
 * belongs to that pupil: an award of another child is not found, even one the
 * caller could reach by its own pupil's path.
 */
@Injectable()
export class AwardsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  async list(tenantId: string, studentId: string): Promise<AwardList> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<AwardRow>(
        `SELECT ${AWARD_COLUMNS} FROM student_award
          WHERE student_id = $1
          ORDER BY awarded_on DESC, created_at DESC`,
        [studentId],
      );
      return { items: rows.map(present) };
    });
  }

  async create(studentId: string, body: CreateAward): Promise<AwardView> {
    const title = this.title(body.title);
    this.notInFuture(body.awardedOn);
    const who = actor();

    return this.db.mutate(async (client, audit) => {
      const pupil = await this.pupil(client, studentId);
      const { rows } = await client.query<AwardRow>(
        `INSERT INTO student_award
           (tenant_id, branch_id, student_id, title, category, level, awarded_on, note,
            created_by, created_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING ${AWARD_COLUMNS}`,
        [
          pupil.tenant_id,
          pupil.branch_id,
          studentId,
          title,
          body.category,
          body.level,
          body.awardedOn,
          this.note(body.note),
          who.userId,
          who.label,
        ],
      );
      const row = rows[0] as AwardRow;
      audit({
        action: 'student.award_added',
        entityType: 'student_award',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `"${row.title}" (${row.level}, ${row.category}) was recorded for ${pupil.full_name}`,
        after: snapshot(row),
      });
      return present(row);
    }).catch(translate);
  }

  async update(studentId: string, awardId: string, body: UpdateAward): Promise<AwardView> {
    const title = body.title === undefined ? undefined : this.title(body.title);
    if (body.awardedOn !== undefined) this.notInFuture(body.awardedOn);

    return this.db.mutate(async (client, audit) => {
      const before = await this.award(client, studentId, awardId, true);
      const note = 'note' in body ? this.note(body.note) : before.note;
      const { rows } = await client.query<AwardRow>(
        `UPDATE student_award
            SET title = $3, category = $4, level = $5, awarded_on = $6, note = $7
          WHERE id = $1 AND student_id = $2
          RETURNING ${AWARD_COLUMNS}`,
        [
          awardId,
          studentId,
          title ?? before.title,
          body.category ?? before.category,
          body.level ?? before.level,
          body.awardedOn ?? before.awarded_on,
          note,
        ],
      );
      const after = rows[0] as AwardRow;
      audit({
        action: 'student.award_changed',
        entityType: 'student_award',
        entityId: awardId,
        branchId: after.branch_id,
        summary: `The award "${after.title}" was changed`,
        before: snapshot(before),
        after: snapshot(after),
      });
      return present(after);
    }).catch(translate);
  }

  /**
   * Removes an award entered by mistake. The certificate object, if any, is
   * removed after the row is gone, never before - a row naming a missing file
   * is worse than a file nothing names, which a sweep can find.
   */
  async remove(studentId: string, awardId: string): Promise<AwardRemoval> {
    const key = await this.db.mutate(async (client, audit) => {
      const gone = await this.award(client, studentId, awardId, true);
      await client.query('DELETE FROM student_award WHERE id = $1 AND student_id = $2', [awardId, studentId]);
      audit({
        action: 'student.award_removed',
        entityType: 'student_award',
        entityId: awardId,
        branchId: gone.branch_id,
        summary: `The award "${gone.title}" was removed`,
        before: snapshot(gone),
      });
      return gone.certificate_key;
    });
    if (key) await this.files.remove(key).catch(() => undefined);
    return { id: awardId, removed: true };
  }

  /**
   * Attaches or replaces the certificate. The pattern of the student
   * photograph (0026): the object is written first, the row pointed at it, and
   * the old object removed only after the row has moved on.
   */
  async setCertificate(
    tenantId: string,
    studentId: string,
    awardId: string,
    file: { buffer: Buffer; mimetype: string; originalname?: string },
  ): Promise<AwardView> {
    const key = objectKey(tenantId, 'student-award', awardId);
    const name = (file.originalname ?? '').trim().slice(0, 200) || 'certificate';

    // The award must be this pupil's before anything is stored.
    await this.db.withTenant(tenantId, (client) => this.award(client, studentId, awardId, false));
    await this.files.put(key, file.buffer, file.mimetype);

    let previous: string | null = null;
    const view = await this.db
      .mutate(async (client, audit) => {
        const before = await this.award(client, studentId, awardId, true);
        previous = before.certificate_key;
        const { rows } = await client.query<AwardRow>(
          `UPDATE student_award
              SET certificate_key = $3, certificate_content_type = $4, certificate_name = $5,
                  certificate_bytes = $6
            WHERE id = $1 AND student_id = $2
            RETURNING ${AWARD_COLUMNS}`,
          [awardId, studentId, key, file.mimetype, name, file.buffer.byteLength],
        );
        const after = rows[0] as AwardRow;
        audit({
          action: previous ? 'student.award_certificate_replaced' : 'student.award_certificate_added',
          entityType: 'student_award',
          entityId: awardId,
          branchId: after.branch_id,
          summary: `A certificate was attached to the award "${after.title}"`,
          after: { name, contentType: file.mimetype, bytes: file.buffer.byteLength },
        });
        return present(after);
      })
      .catch(async (error: unknown) => {
        // The row did not take it, so the object has no owner.
        await this.files.remove(key).catch(() => undefined);
        translate(error);
      });

    if (previous) await this.files.remove(previous).catch(() => undefined);
    return view;
  }

  /** The certificate itself, served through the API so every read is checked again. */
  async certificate(
    tenantId: string,
    studentId: string,
    awardId: string,
  ): Promise<{ object: ObjectStream; name: string }> {
    const row = await this.db.withTenant(tenantId, (client) => this.award(client, studentId, awardId, false));
    if (!row.certificate_key || !row.certificate_name) throw new NotFoundException('No certificate.');
    // The row came from this tenant's view; a key naming another tenant means
    // something upstream is wrong, and the answer is nothing at all.
    if (tenantOf(row.certificate_key) !== tenantId) throw new NotFoundException('No certificate.');
    const object = await this.files.open(row.certificate_key);
    if (!object) throw new NotFoundException('No certificate.');
    return { object, name: row.certificate_name };
  }

  // ------------------------------------------------------------- helpers

  private async pupil(
    client: PoolClient,
    studentId: string,
  ): Promise<{ tenant_id: string; branch_id: string; full_name: string }> {
    const { rows } = await client.query<{ tenant_id: string; branch_id: string; full_name: string }>(
      'SELECT tenant_id, branch_id, full_name FROM student WHERE id = $1',
      [studentId],
    );
    // Row level security answers the same for another school's child as for
    // nobody, and so does this.
    if (!rows[0]) throw new NotFoundException('No such student.');
    return rows[0];
  }

  private async award(client: PoolClient, studentId: string, awardId: string, lock: boolean): Promise<AwardRow> {
    const { rows } = await client.query<AwardRow>(
      `SELECT ${AWARD_COLUMNS} FROM student_award
        WHERE id = $1 AND student_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [awardId, studentId],
    );
    if (!rows[0]) throw new NotFoundException('No such award for this student.');
    return rows[0];
  }

  private title(raw: string): string {
    const title = raw.trim();
    if (!title) throw new UnprocessableEntityException('An award needs a title.');
    return title;
  }

  private note(raw: string | null | undefined): string | null {
    const note = raw?.trim();
    return note ? note : null;
  }

  private notInFuture(day: string): void {
    const parsed = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
      throw new UnprocessableEntityException('awardedOn is not a real day.');
    }
    if (day > schoolDay(new Date())) {
      throw new UnprocessableEntityException('An award cannot be dated in the future.');
    }
    if (day < '1950-01-01') throw new UnprocessableEntityException('awardedOn is too long ago.');
  }
}

/** A refusal from the database, in words; anything else is rethrown. */
function translate(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === '23514') throw new UnprocessableEntityException('That is not an award this school can record.');
  throw error;
}
