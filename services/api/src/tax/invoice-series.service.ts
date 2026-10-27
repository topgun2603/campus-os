import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ScopeService } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { InvoiceSeries, InvoiceSeriesCreate, InvoiceSeriesList } from './invoice-series.dto';

interface Row {
  id: string;
  branch_id: string;
  branch_code: string;
  supply: string;
  financial_year: string;
  prefix: string;
  width: number;
  next_number: number;
}

/**
 * A school's invoice series (S2-API-22, 0016).
 *
 * A tax invoice's number is consecutive, at most sixteen characters, and
 * unique for a financial year (CGST Rule 46(b)). The allocator that hands the
 * numbers out is in the database; this is how a school says which series
 * exist: one per campus, per supply type, per financial year.
 *
 * Created and never edited or deleted. A series is the register of a year;
 * changing its prefix after invoices were numbered from it, or removing it,
 * would break the sequence it exists to keep.
 */
@Injectable()
export class InvoiceSeriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async list(): Promise<InvoiceSeriesList> {
    const { tenantId, userId } = this.who();
    const reach = await this.scope.branchReach(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT s.id, s.branch_id, b.code AS branch_code, s.supply, s.financial_year,
                s.prefix, s.width, s.next_number
           FROM invoice_series s JOIN branch b ON b.id = s.branch_id
          WHERE $1::boolean OR s.branch_id = ANY($2::uuid[])
          ORDER BY b.code, s.financial_year DESC, s.supply`,
        [reach.everyone, reach.branchIds],
      );
      return { items: rows.map(present) };
    });
  }

  async create(body: InvoiceSeriesCreate): Promise<InvoiceSeries> {
    const { tenantId, userId } = this.who();
    const reach = await this.scope.branchReach(tenantId, userId);

    const prefix = body.prefix.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{0,4}$/.test(prefix)) {
      throw new UnprocessableEntityException(
        'A prefix is one to five capital letters, digits or hyphens, and starts with a letter or digit.',
      );
    }
    const year = body.financialYear.trim();
    const match = /^(\d{4})-(\d{2})$/.exec(year);
    if (!match || (Number(match[1]) + 1) % 100 !== Number(match[2])) {
      throw new UnprocessableEntityException(
        'A financial year is written 2026-27: the year it starts in, and the last two digits of the next.',
      );
    }
    // prefix + '/' + four-digit year token + '/' + padded counter (0016).
    const length = prefix.length + 1 + 4 + 1 + body.width;
    if (length > 16) {
      throw new UnprocessableEntityException(
        `A number from this series would be ${length} characters; a tax invoice number may not ` +
          'exceed 16. Shorten the prefix or reduce the width.',
      );
    }

    const created = await this.db.mutate(async (client, audit) => {
      const { rows: branches } = await client.query<{ code: string }>(
        'SELECT code FROM branch WHERE id = $1',
        [body.branchId],
      );
      // Another school's campus and one that does not exist are the same
      // answer under row level security, and the same answer here.
      if (!branches[0]) throw new NotFoundException('No such campus.');
      if (!reach.everyone && !reach.branchIds.includes(body.branchId)) {
        throw new ForbiddenException('That campus is outside the campuses you act for.');
      }
      const code = branches[0].code;

      // ON CONFLICT rather than a caught 23505: a duplicate must not abort
      // the transaction, and two concurrent creates must produce exactly one.
      const { rows } = await client.query<Row>(
        `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING
         RETURNING id, branch_id, $6::text AS branch_code, supply, financial_year, prefix, width, next_number`,
        [body.branchId, body.supply, year, prefix, body.width, code],
      );
      if (!rows[0]) {
        throw new ConflictException(
          `${body.supply} invoices at campus ${code} already have a series for ${year}. A ` +
            'series is not edited once it exists; its numbering is a register.',
        );
      }

      audit({
        action: 'invoice_series.created',
        entityType: 'invoice_series',
        entityId: rows[0].id,
        branchId: body.branchId,
        summary: `Created the ${body.supply} invoice series ${prefix} for ${year} at campus ${code}`,
        after: { supply: body.supply, financialYear: year, prefix, width: body.width },
      });
      return rows[0];
    });

    return present(created);
  }

  private who(): { tenantId: string; userId: string } {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: context.userId };
  }
}

function present(r: Row): InvoiceSeries {
  const token = `${r.financial_year.slice(2, 4)}${r.financial_year.slice(5, 7)}`;
  return {
    id: r.id,
    branchId: r.branch_id,
    branchCode: r.branch_code,
    supply: r.supply,
    financialYear: r.financial_year,
    prefix: r.prefix,
    width: r.width,
    nextNumber: r.next_number,
    nextInvoiceNumber: `${r.prefix}/${token}/${String(r.next_number).padStart(r.width, '0')}`,
  };
}
