import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { CertificateRenderer } from './certificate-renderer';
import type { RenderedDocument } from './certificate-renderer';
import type {
  CancelCertificate,
  CertificateQuery,
  CertificateSeriesOption,
  CertificateSummary,
  CertificateTypeOption,
  IssueCertificate,
} from './certificates.dto';

/**
 * Issuing certificates, where the number is the hard part.
 *
 * S2-DAT-05 made the series gapless with a counter row taken FOR UPDATE, and
 * the whole point of that machinery is that the number is allocated inside
 * the same transaction that writes the certificate. So this service does the
 * allocation and the insert in one `mutate` - splitting them across two
 * would hand back a number and then possibly fail, which is the hole the
 * migration exists to prevent.
 */
@Injectable()
export class CertificatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly renderer: CertificateRenderer,
    private readonly scope: ScopeService,
  ) {}

  /**
   * The register, as far as this person reaches.
   *
   * A named student has already been checked by the guard; the filter is
   * what keeps the register without one from being every child's in the
   * school. studentFilter numbers its own placeholders from $1, so its
   * parameters go first.
   */
  async list(
    tenantId: string,
    userId: string,
    query: CertificateQuery,
  ): Promise<CertificateSummary[]> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    const clauses: string[] = [filter.sql];
    if (query.studentId) {
      params.push(query.studentId);
      clauses.push(`c.student_id = $${params.length}`);
    }
    if (query.typeId) {
      params.push(query.typeId);
      clauses.push(`c.type_id = $${params.length}`);
    }
    const where = `WHERE ${clauses.join(' AND ')}`;

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT c.id, c.number, c.serial, t.name AS type_name, c.student_id, s.full_name,
                c.issued_on::text, c.cancelled_reason
           FROM certificate c
           JOIN certificate_type t ON t.id = c.type_id
           JOIN student s ON s.id = c.student_id
           ${where}
          ORDER BY c.issued_on DESC, c.serial DESC`,
        params,
      );
      return rows.map(toSummary);
    });
  }

  /**
   * The types a school issues, and the years each has a series open for.
   *
   * Both halves are needed by the form. Without the types it cannot ask
   * for a typeId at all; without the periods it offers a year the school
   * never opened and finds out from a 422 after the clerk pressed issue.
   *
   * The preview is assembled with the same `format` as
   * `certificate_next_number`, which is a duplication and is deliberate -
   * calling the function would allocate the number and burn it. The
   * duplication is pinned by a test that issues one and compares it to
   * what this promised.
   */
  async types(tenantId: string): Promise<CertificateTypeOption[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        key: string;
        name: string;
        code: string;
        on_leaving: boolean;
        series: CertificateSeriesOption[] | null;
      }>(
        `SELECT t.id, t.key, t.name, t.code, t.on_leaving,
                (
                  SELECT json_agg(
                           json_build_object(
                             'branchId', s.branch_id,
                             'period',   s.period,
                             'prefix',   s.prefix,
                             'nextNumber', format(
                               '%s/%s/%s/%s',
                               s.prefix, t.code, s.period,
                               lpad(s.next_number::text, s.width, '0')
                             )
                           )
                           ORDER BY s.period DESC
                         )
                    FROM certificate_series s
                   WHERE s.type_id = t.id
                ) AS series
           FROM certificate_type t
          ORDER BY t.ordinal, t.name`,
      );

      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        code: r.code,
        onLeaving: r.on_leaving,
        // json_agg returns null rather than an empty array when nothing
        // matched, and a screen that maps over null is a blank panel.
        series: r.series ?? [],
      }));
    });
  }

  /**
   * Allocate and write, in one transaction.
   *
   * The series is found by branch, type and period; a school that has not
   * opened one for this year is told so rather than having one invented,
   * because the prefix and the width are decisions a school makes and not
   * defaults an API should guess.
   */
  async issue(body: IssueCertificate, actorLabel: string | undefined): Promise<CertificateSummary> {
    const id = await this.db.mutate(async (client, audit) => {
      const student = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM student WHERE id = $1',
        [body.studentId],
      );
      const branchId = student.rows[0]?.branch_id;
      if (!branchId) throw new NotFoundException('No such student.');

      /*
       * A replacement replaces the same child's certificate. The guard has
       * already found the replaced certificate in reach, so naming whose it
       * is tells the caller nothing new - which is why this is a 422 and not
       * the guard's 403. Checked before a number is allocated, and inside the
       * transaction, so a refusal writes nothing and audits nothing.
       */
      if (body.supersedesId) {
        const replaced = await client.query<{ student_id: string }>(
          'SELECT student_id FROM certificate WHERE id = $1',
          [body.supersedesId],
        );
        const owner = replaced.rows[0]?.student_id;
        if (!owner) throw new NotFoundException('No such certificate to replace.');
        // Compared as uuids: the body may spell one in capitals.
        if (owner.toLowerCase() !== body.studentId.toLowerCase()) {
          throw new UnprocessableEntityException(
            'A replacement certificate replaces one of the same student’s. ' +
              'The certificate in supersedesId was issued to another student.',
          );
        }
      }

      const series = await client.query<{ id: string }>(
        `SELECT id FROM certificate_series
          WHERE branch_id = $1 AND type_id = $2 AND period = $3`,
        [branchId, body.typeId, body.period],
      );
      const seriesId = series.rows[0]?.id;
      if (!seriesId) {
        throw new UnprocessableEntityException(
          `No certificate series for ${body.period} at this campus. ` +
            'A series carries the prefix and the width, which are the school’s to choose.',
        );
      }

      // Gapless: the counter is locked for the rest of this transaction, and
      // a failure below returns the number rather than burning it.
      const allocated = await client.query<{ serial: number; number: string }>(
        'SELECT * FROM certificate_next_number($1)',
        [seriesId],
      );
      const next = allocated.rows[0];
      if (!next) throw new ConflictException('The number could not be allocated.');

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO certificate
           (tenant_id, branch_id, type_id, series_id, student_id, serial, number,
            issued_by_label, particulars, supersedes_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          branchId,
          body.typeId,
          seriesId,
          body.studentId,
          next.serial,
          next.number,
          actorLabel ?? null,
          JSON.stringify(body.particulars ?? {}),
          body.supersedesId ?? null,
        ],
      );
      const created = rows[0];
      if (!created) throw new ConflictException('The certificate could not be issued.');

      audit({
        action: 'certificate.issued',
        entityType: 'certificate',
        entityId: created.id,
        after: { number: next.number, studentId: body.studentId },
      });

      return created.id;
    });

    return this.get(id);
  }

  /**
   * Cancelled, never deleted, and the number is never reused.
   *
   * The other half of gapless. The application has no DELETE on this table
   * at all, so this is the only way to undo an issue - and it leaves the
   * paper somebody is holding matchable to a row that says why.
   */
  async cancel(id: string, body: CancelCertificate): Promise<CertificateSummary> {
    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ number: string; cancelled_at: Date | null }>(
        'SELECT number, cancelled_at FROM certificate WHERE id = $1',
        [id],
      );
      const row = before.rows[0];
      if (!row) throw new NotFoundException('No such certificate.');
      if (row.cancelled_at) {
        throw new ConflictException('That certificate is already cancelled.');
      }

      await client.query(
        'UPDATE certificate SET cancelled_at = now(), cancelled_reason = $2 WHERE id = $1',
        [id, body.reason],
      );

      audit({
        action: 'certificate.cancelled',
        entityType: 'certificate',
        entityId: id,
        before: { number: row.number, cancelled: false },
        after: { cancelled: true, reason: body.reason },
      });
    });

    return this.get(id);
  }

  async get(id: string): Promise<CertificateSummary> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT c.id, c.number, c.serial, t.name AS type_name, c.student_id, s.full_name,
                c.issued_on::text, c.cancelled_reason
           FROM certificate c
           JOIN certificate_type t ON t.id = c.type_id
           JOIN student s ON s.id = c.student_id
          WHERE c.id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such certificate.');
      return toSummary(row);
    });
  }

  /** The document itself, as HTML or - where a browser exists - as a PDF. */
  async render(
    tenantId: string,
    id: string,
    format: 'html' | 'pdf',
  ): Promise<RenderedDocument> {
    const paper = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        number: string;
        type_name: string;
        school_name: string;
        branch_name: string;
        student_name: string;
        admission_no: string;
        issued_on: string;
        particulars: Record<string, unknown>;
        cancelled_at: Date | null;
      }>(
        `SELECT c.number, t.name AS type_name, ten.name AS school_name, b.name AS branch_name,
                s.full_name AS student_name, s.admission_no, c.issued_on::text,
                c.particulars, c.cancelled_at
           FROM certificate c
           JOIN certificate_type t ON t.id = c.type_id
           JOIN student s ON s.id = c.student_id
           JOIN branch b ON b.id = c.branch_id
           JOIN tenant ten ON ten.id = c.tenant_id
          WHERE c.id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such certificate.');

      return {
        number: row.number,
        typeName: row.type_name,
        schoolName: row.school_name,
        branchName: row.branch_name,
        studentName: row.student_name,
        admissionNo: row.admission_no,
        issuedOn: row.issued_on,
        particulars: row.particulars ?? {},
        cancelled: row.cancelled_at !== null,
      };
    });

    return format === 'pdf' ? this.renderer.pdf(paper) : this.renderer.html(paper);
  }
}

interface Row {
  id: string;
  number: string;
  serial: number;
  type_name: string;
  student_id: string;
  full_name: string;
  issued_on: string;
  cancelled_reason: string | null;
}

function toSummary(row: Row): CertificateSummary {
  return {
    id: row.id,
    number: row.number,
    serial: Number(row.serial),
    typeName: row.type_name,
    studentId: row.student_id,
    studentName: row.full_name,
    issuedOn: row.issued_on,
    cancelledReason: row.cancelled_reason,
    cancelled: row.cancelled_reason !== null,
  };
}
