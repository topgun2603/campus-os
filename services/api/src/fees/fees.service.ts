import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import type {
  CreateFeeHead,
  CreateFeeStructure,
  FeeHead,
  FeeStructure,
  FeeStructureDecision,
  FeeStructureDetail,
  FeeStructureQuery,
  SetLines,
} from './fees.dto';

/**
 * What a school decided to charge.
 *
 * One rule runs through all of it and it is not enforced here: a
 * structure that has raised an invoice cannot be edited. Changing the
 * plan under a bill already sent is how a family receives two different
 * demands for one term, and the service reads the invoice count rather
 * than trusting a status somebody could have set by hand.
 */
@Injectable()
export class FeesService {
  constructor(private readonly db: DatabaseService) {}

  // ----------------------------------------------------------- the heads

  /**
   * The heads a fee slip may be made of.
   *
   * `inUse` travels with each one because renaming a head that nothing
   * charges is free, and renaming one that half the school is billed
   * under is a decision. The screen needs to tell them apart before it
   * offers the button.
   */
  async heads(): Promise<FeeHead[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        key: string;
        name: string;
        concessionable: boolean;
        ordinal: number;
        in_use: boolean;
      }>(
        `SELECT h.id, h.key, h.name, h.concessionable, h.ordinal,
                EXISTS (SELECT 1 FROM fee_structure_line l WHERE l.fee_head_id = h.id) AS in_use
           FROM fee_head h
          ORDER BY h.ordinal, h.name`,
      );
      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        concessionable: r.concessionable,
        ordinal: r.ordinal,
        inUse: r.in_use,
      }));
    });
  }

  async addHead(body: CreateFeeHead): Promise<FeeHead[]> {
    await this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO fee_head (tenant_id, key, name, concessionable, ordinal)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4)
           RETURNING id`,
          [body.key, body.name, body.concessionable ?? true, body.ordinal ?? 0],
        );
        audit({
          action: 'fee.head_added',
          entityType: 'fee_head',
          entityId: rows[0]?.id,
          summary: `${body.name} (${body.key})`,
          after: { key: body.key, name: body.name },
        });
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_head_key_unique') {
          throw new ConflictException(
            `There is already a head called ${body.key}. A key is the thing reports join ` +
              'on across years, so it is not reused.',
          );
        }
        throw error;
      }
    });
    return this.heads();
  }

  // ------------------------------------------------------ the structures

  async list(query: FeeStructureQuery): Promise<FeeStructure[]> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (query.branchId) {
      params.push(query.branchId);
      clauses.push(`s.branch_id = $${params.length}`);
    }
    if (query.academicYear) {
      params.push(query.academicYear);
      clauses.push(`s.academic_year = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`s.status = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<StructureRow>(
        `${STRUCTURE_SELECT} ${where}
          GROUP BY s.id, c.name
          ORDER BY s.academic_year DESC, c.name NULLS FIRST, s.name`,
        params,
      );
      return rows.map(toStructure);
    });
  }

  async get(id: string): Promise<FeeStructureDetail> {
    const structure = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<StructureRow>(
        `${STRUCTURE_SELECT} WHERE s.id = $1 GROUP BY s.id, c.name`,
        [id],
      );
      return rows[0];
    });
    if (!structure) throw new NotFoundException('No such fee structure.');

    const lines = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<LineRow>(
        `SELECT l.id, l.fee_head_id, h.key, h.name, l.instalment_no, l.amount_paise,
                l.due_on::text
           FROM fee_structure_line l
           JOIN fee_head h ON h.id = l.fee_head_id
          WHERE l.structure_id = $1
          ORDER BY l.instalment_no, h.ordinal, h.name`,
        [id],
      );
      return rows;
    });

    return { ...toStructure(structure), lines: lines.map(toLine) };
  }

  async create(body: CreateFeeStructure): Promise<FeeStructureDetail> {
    const id = await this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO fee_structure
             (tenant_id, branch_id, academic_year, name, class_id, instalments, status)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, 'draft')
           RETURNING id`,
          [
            body.branchId,
            body.academicYear,
            body.name,
            body.classId ?? null,
            body.instalments ?? 1,
          ],
        );
        const created = rows[0];
        if (!created) throw new ConflictException('The structure could not be created.');

        audit({
          action: 'fee.structure_created',
          entityType: 'fee_structure',
          entityId: created.id,
          branchId: body.branchId,
          summary: `${body.name}, ${body.academicYear}`,
          after: { name: body.name, academicYear: body.academicYear, classId: body.classId ?? null },
        });
        return created.id;
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_structure_unique_per_class') {
          throw new ConflictException(
            'That campus already has a structure of this name for that class and year.',
          );
        }
        throw error;
      }
    });

    return this.get(id);
  }

  /**
   * Replaces the lines of a structure.
   *
   * All of them, rather than one at a time. A fee structure is edited
   * as a table on a screen - three instalments down, five heads across -
   * and sending the whole grid is what makes "I removed a row"
   * expressible at all. One line at a time would need a delete endpoint
   * and a client that remembers which rows it has already sent.
   */
  async setLines(id: string, body: SetLines): Promise<FeeStructureDetail> {
    const structure = await this.get(id);
    if (!structure.editable) {
      throw new ConflictException(
        `This structure is ${structure.status} and schools are billed from it, so its ` +
          'amounts are closed. Put it back to draft if nothing has been billed yet, or ' +
          'archive it and create the next one - editing the plan under a bill that has ' +
          'gone out is how a family receives two different demands for one term.',
      );
    }

    for (const line of body.lines) {
      if (line.instalmentNo > structure.instalments) {
        throw new UnprocessableEntityException(
          `This structure has ${structure.instalments} instalments, so there is no ` +
            `instalment ${line.instalmentNo} to charge in.`,
        );
      }
    }

    await this.db.mutate(async (client, audit) => {
      const { rows: before } = await client.query<{ total: string }>(
        `SELECT coalesce(sum(amount_paise), 0)::text AS total
           FROM fee_structure_line WHERE structure_id = $1`,
        [id],
      );

      await client.query('DELETE FROM fee_structure_line WHERE structure_id = $1', [id]);

      for (const line of body.lines) {
        await client.query(
          `INSERT INTO fee_structure_line
             (tenant_id, structure_id, fee_head_id, instalment_no, amount_paise, due_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)`,
          [id, line.feeHeadId, line.instalmentNo, line.amountPaise, line.dueOn ?? null],
        );
      }

      const after = body.lines.reduce((sum, line) => sum + line.amountPaise, 0);
      audit({
        action: 'fee.structure_priced',
        entityType: 'fee_structure',
        entityId: id,
        summary: `${rupees(Number(before[0]?.total ?? 0))} → ${rupees(after)} a year`,
        before: { totalPaise: Number(before[0]?.total ?? 0) },
        after: { totalPaise: after, lines: body.lines.length },
      });
    });

    return this.get(id);
  }

  /**
   * Activates, archives, or puts a structure back into draft.
   *
   * Activating is what makes it billable, so it refuses an empty one:
   * a structure with no lines charges nothing, and an invoice run that
   * reads it would raise a bill for zero rupees and mark the family
   * paid.
   */
  async decide(id: string, decision: FeeStructureDecision): Promise<FeeStructureDetail> {
    const structure = await this.get(id);

    if (decision.status === 'active' && structure.lines.length === 0) {
      throw new UnprocessableEntityException(
        'This structure has no amounts on it yet, so activating it would bill nothing.',
      );
    }
    if (decision.status === 'archived' && structure.status === 'draft') {
      throw new UnprocessableEntityException(
        'A draft has never been billed from, so there is nothing to archive. Delete it, ' +
          'or leave it as a draft.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      await client.query('UPDATE fee_structure SET status = $2 WHERE id = $1', [
        id,
        decision.status,
      ]);
      audit({
        action: `fee.structure_${decision.status}`,
        entityType: 'fee_structure',
        entityId: id,
        summary: `${structure.name}: ${structure.status} → ${decision.status}`,
        before: { status: structure.status },
        after: { status: decision.status },
      });
    });

    return this.get(id);
  }
}

/*
 * Editable means draft, and that is a compromise worth naming.
 *
 * 0011 says a structure is frozen "once it has raised an invoice", and
 * an invoice cannot say which structure raised it - there is no column
 * for it, because nothing builds the invoice run yet. Counting the
 * campus's invoices for the year instead would freeze every structure
 * the moment one family was billed for anything, which is worse than
 * blunt: it would be wrong in a way a school would notice immediately
 * and could not work around.
 *
 * So the status carries it. A school activates a structure when it is
 * ready to bill from it, and activating is the decision that closes it
 * to editing. When the invoice run is built it should write the
 * structure onto each invoice, and then this becomes the fact it was
 * meant to be.
 */
const STRUCTURE_SELECT = `
  SELECT s.id, s.branch_id, s.academic_year, s.name, s.class_id, c.name AS class_name,
         s.instalments, s.status,
         coalesce(sum(l.amount_paise), 0)::text AS total_paise
    FROM fee_structure s
    LEFT JOIN fee_structure_line l ON l.structure_id = s.id
    LEFT JOIN class c ON c.id = s.class_id`;

interface StructureRow {
  id: string;
  branch_id: string;
  academic_year: string;
  name: string;
  class_id: string | null;
  class_name: string | null;
  instalments: number;
  status: string;
  total_paise: string;
}

function toStructure(row: StructureRow): FeeStructure {
  const total = Number(row.total_paise);
  return {
    id: row.id,
    branchId: row.branch_id,
    academicYear: row.academic_year,
    name: row.name,
    classId: row.class_id,
    className: row.class_name,
    instalments: row.instalments,
    status: row.status,
    totalPaise: total,
    total: rupees(total),
    editable: row.status === 'draft',
  };
}

interface LineRow {
  id: string;
  fee_head_id: string;
  key: string;
  name: string;
  instalment_no: number;
  amount_paise: string;
  due_on: string | null;
}

function toLine(row: LineRow) {
  const paise = Number(row.amount_paise);
  return {
    id: row.id,
    feeHeadId: row.fee_head_id,
    head: row.key,
    label: row.name,
    instalmentNo: row.instalment_no,
    amountPaise: paise,
    amount: rupees(paise),
    dueOn: row.due_on,
  };
}
