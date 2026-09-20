import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import type { ConcessionScheme, UpsertScheme } from './fees.dto';

/**
 * The parts of fee structure that arrived with the screen rather than
 * with the schema: duplicating a structure, deleting one, and the
 * discounts a school offers.
 *
 * A second service beside `FeesService` rather than three hundred more
 * lines inside it. They share a table and nothing else - duplication
 * is about copying a grid, and a concession scheme is a different
 * noun that happens to live on the same screen.
 */
@Injectable()
export class FeeSchemesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * What a school offers.
   *
   * `granted` comes back with each one because it is the difference
   * between a scheme that can be deleted and one that can only be
   * retired, and a screen that offers a delete button which then
   * fails is worse than one that does not offer it.
   */
  async schemes(includeRetired = true): Promise<ConcessionScheme[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SchemeRow>(
        `SELECT s.id, s.name, s.kind, s.description, s.percent, s.amount_paise,
                s.fee_head_id, h.name AS head, s.active,
                (SELECT count(*) FROM invoice_concession c WHERE c.scheme_id = s.id)::int AS granted
           FROM fee_concession_scheme s
           LEFT JOIN fee_head h ON h.id = s.fee_head_id
          ${includeRetired ? '' : 'WHERE s.active'}
          ORDER BY s.active DESC, s.name`,
      );
      return rows.map(toScheme);
    });
  }

  async addScheme(body: UpsertScheme): Promise<ConcessionScheme[]> {
    this.measureOf(body);

    await this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO fee_concession_scheme
             (tenant_id, name, kind, description, percent, amount_paise, fee_head_id, active)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            body.name,
            body.kind,
            body.description ?? null,
            body.percent ?? null,
            body.amountPaise ?? null,
            body.feeHeadId ?? null,
            body.active ?? true,
          ],
        );
        audit({
          action: 'fee.scheme_added',
          entityType: 'fee_concession_scheme',
          entityId: rows[0]?.id,
          summary: `${body.name} (${describe(body)})`,
          after: { name: body.name, kind: body.kind, percent: body.percent ?? null },
        });
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_concession_scheme_name_unique') {
          throw new ConflictException(
            `There is already a scheme called ${body.name}. Two of one name are two answers ` +
              'to one question.',
          );
        }
        throw error;
      }
    });

    return this.schemes();
  }

  async updateScheme(id: string, body: UpsertScheme): Promise<ConcessionScheme[]> {
    this.measureOf(body);

    await this.db.mutate(async (client, audit) => {
      const { rows: before } = await client.query<{ name: string; active: boolean }>(
        'SELECT name, active FROM fee_concession_scheme WHERE id = $1',
        [id],
      );
      if (!before[0]) throw new NotFoundException('No such scheme.');

      await client.query(
        `UPDATE fee_concession_scheme
            SET name = $2, kind = $3, description = $4, percent = $5,
                amount_paise = $6, fee_head_id = $7, active = $8
          WHERE id = $1`,
        [
          id,
          body.name,
          body.kind,
          body.description ?? null,
          body.percent ?? null,
          body.amountPaise ?? null,
          body.feeHeadId ?? null,
          body.active ?? true,
        ],
      );

      audit({
        action: 'fee.scheme_changed',
        entityType: 'fee_concession_scheme',
        entityId: id,
        summary: `${before[0].name} → ${body.name} (${describe(body)})`,
        before: { name: before[0].name, active: before[0].active },
        after: { name: body.name, active: body.active ?? true },
      });
    });

    return this.schemes();
  }

  /**
   * Deletes a scheme nobody has been given.
   *
   * The database refuses one that has, because `invoice_concession`
   * points back at it and "why was this child given four thousand
   * rupees" has to keep having an answer. Said here so the refusal is
   * a sentence rather than a constraint name.
   */
  async removeScheme(id: string): Promise<ConcessionScheme[]> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ name: string; granted: number }>(
        `SELECT s.name,
                (SELECT count(*) FROM invoice_concession c WHERE c.scheme_id = s.id)::int AS granted
           FROM fee_concession_scheme s WHERE s.id = $1`,
        [id],
      );
      const scheme = rows[0];
      if (!scheme) throw new NotFoundException('No such scheme.');

      if (scheme.granted > 0) {
        throw new ConflictException(
          `${scheme.granted} ${scheme.granted === 1 ? 'family has' : 'families have'} been ` +
            `given ${scheme.name}, and those records point at it. Retire it instead: it ` +
            'stops being offered and keeps explaining what was already granted.',
        );
      }

      await client.query('DELETE FROM fee_concession_scheme WHERE id = $1', [id]);
      audit({
        action: 'fee.scheme_removed',
        entityType: 'fee_concession_scheme',
        entityId: id,
        // The name is the only thing left of it.
        before: { name: scheme.name },
      });
    });

    return this.schemes();
  }

  /** A percentage or an amount, and the database says so too. */
  private measureOf(body: UpsertScheme): void {
    const hasPercent = body.percent !== undefined && body.percent !== null;
    const hasAmount = body.amountPaise !== undefined && body.amountPaise !== null;
    if (hasPercent === hasAmount) {
      throw new ConflictException(
        hasPercent
          ? 'A scheme takes off a percentage or an amount, not both.'
          : 'A scheme has to take something off: give a percentage or an amount.',
      );
    }
  }
}

interface SchemeRow {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  percent: string | null;
  amount_paise: string | null;
  fee_head_id: string | null;
  head: string | null;
  active: boolean;
  granted: number;
}

function toScheme(row: SchemeRow): ConcessionScheme {
  const percent = row.percent === null ? null : Number(row.percent);
  const amountPaise = row.amount_paise === null ? null : Number(row.amount_paise);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    description: row.description,
    percent,
    amountPaise,
    // One string the screen can print without deciding which of the
    // two columns is the real one.
    value: percent === null ? rupees(amountPaise ?? 0) : `${percent}%`,
    feeHeadId: row.fee_head_id,
    head: row.head,
    active: row.active,
    granted: row.granted,
  };
}

const describe = (body: UpsertScheme): string =>
  body.percent === undefined || body.percent === null
    ? rupees(body.amountPaise ?? 0)
    : `${body.percent}%`;
