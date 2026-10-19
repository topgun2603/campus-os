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
import { actorLabel } from './paper-context';
import { bandsProblem, normalise, PRESETS } from './grading';
import type { Band } from './grading';
import type {
  CreateGradingScale,
  GradingPresetView,
  GradingScaleQuery,
  GradingScaleView,
  ReviseGradingScale,
} from './grading.dto';
import type { Reason } from './exams.dto';

const NOT_WHOLE_SCHOOL =
  'A grading scale is the whole school’s. It is set by somebody whose grant covers the school - ' +
  'not one campus, and not one department.';
const NO_SUCH_SCALE = 'No such grading scale.';

interface ScaleRow {
  id: string;
  name: string;
  academic_year: string;
  min_class_ordinal: number | null;
  max_class_ordinal: number | null;
  bands: Band[];
  preset: string | null;
  revision: number;
  supersedes_id: string | null;
  status: string;
  created_by_label: string;
  created_at: Date;
  ended_by_label: string | null;
  ended_at: Date | null;
  end_reason: string | null;
  published_sheets: number;
}

const SELECT_SCALE = `
  SELECT g.*,
         (SELECT count(*)::int FROM exam_mark_sheet ms WHERE ms.grading_scale_id = g.id) AS published_sheets
    FROM grading_scale g`;

/**
 * The grading scales a school writes, and the revisions they go through.
 *
 * Read by anybody who reads exams, because a grade on a result is only
 * explainable beside its scale. Written at exams_grading A by a grant that
 * covers the whole school - the principal's - because a scale grades every
 * campus and every subject, and a department's HOD deciding what 72% is
 * called for the History department too is not the handoff's HOD.
 *
 * A revision is never edited. Revising writes the next one and supersedes
 * this; the results published under this one keep it (0039). Every write is
 * an audit_event in its own transaction, with the bands before and after.
 */
@Injectable()
export class GradingScalesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  presets(): GradingPresetView[] {
    return PRESETS.map((p) => ({ key: p.key, name: p.name, description: p.description, bands: [...p.bands] }));
  }

  async list(tenantId: string, query: GradingScaleQuery): Promise<GradingScaleView[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.academicYear) {
        params.push(query.academicYear);
        where.push(`g.academic_year = $${params.length}`);
      }
      if (!query.includeEnded) where.push("g.status = 'active'");
      const { rows } = await client.query<ScaleRow>(
        `${SELECT_SCALE}
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY g.academic_year DESC, g.min_class_ordinal NULLS FIRST, g.name, g.revision DESC`,
        params,
      );
      return rows.map(view);
    });
  }

  async get(tenantId: string, scaleId: string): Promise<GradingScaleView> {
    return this.db.withTenant(tenantId, async (client) => view(await this.row(client, scaleId)));
  }

  async create(tenantId: string, userId: string, body: CreateGradingScale): Promise<GradingScaleView> {
    await this.mustCoverSchool(tenantId, userId);
    if ((body.preset === undefined) === (body.bands === undefined)) {
      throw new UnprocessableEntityException('A new scale is a preset’s bands or the school’s own: one of them.');
    }
    if ((body.minClassOrdinal === undefined) !== (body.maxClassOrdinal === undefined)) {
      throw new UnprocessableEntityException(
        'A scale for some classes names the lowest and the highest; with neither it is the whole school’s.',
      );
    }
    if (
      body.minClassOrdinal !== undefined &&
      body.maxClassOrdinal !== undefined &&
      body.minClassOrdinal > body.maxClassOrdinal
    ) {
      throw new UnprocessableEntityException('The lowest class comes before the highest.');
    }
    const preset = body.preset ? PRESETS.find((p) => p.key === body.preset) : undefined;
    const bands = normalise(preset ? preset.bands : (body.bands ?? []));
    refuseBadBands(bands);

    return written(() =>
      this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO grading_scale
             (tenant_id, name, academic_year, min_class_ordinal, max_class_ordinal,
              bands, preset, created_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            body.name.trim(),
            body.academicYear,
            body.minClassOrdinal ?? null,
            body.maxClassOrdinal ?? null,
            JSON.stringify(bands),
            preset?.key ?? null,
            actorLabel(),
          ],
        );
        const created = await this.row(client, rows[0]!.id);
        audit({
          action: 'grading_scale.created',
          entityType: 'grading_scale',
          entityId: created.id,
          summary: `${created.name} for ${created.academic_year}, ${reachOf(created)}` +
            (preset ? `, cloned from ${preset.name}` : ''),
          after: snapshot(created),
        });
        return view(created);
      }),
    );
  }

  /**
   * The next revision. The current one is superseded, not changed: what was
   * published under it stays graded on it.
   */
  async revise(
    tenantId: string,
    userId: string,
    scaleId: string,
    body: ReviseGradingScale,
  ): Promise<GradingScaleView> {
    await this.mustCoverSchool(tenantId, userId);
    const bands = normalise(body.bands);
    refuseBadBands(bands);

    return written(() =>
      this.db.mutate(async (client, audit) => {
        const current = await this.row(client, scaleId, true);
        if (current.status !== 'active') {
          throw new ConflictException(
            `This revision is ${current.status}. Revise the scale’s current revision, not an old one.`,
          );
        }
        const name = body.name?.trim() ?? current.name;
        if (name === current.name && JSON.stringify(bands) === JSON.stringify(normalise(current.bands))) {
          throw new UnprocessableEntityException('These are the bands this revision already has.');
        }
        const label = actorLabel();
        await client.query(
          `UPDATE grading_scale
              SET status = 'superseded', ended_by_label = $2, ended_at = now(), end_reason = $3
            WHERE id = $1`,
          [current.id, label, body.reason],
        );
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO grading_scale
             (tenant_id, name, academic_year, min_class_ordinal, max_class_ordinal,
              bands, preset, revision, supersedes_id, created_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            name,
            current.academic_year,
            current.min_class_ordinal,
            current.max_class_ordinal,
            JSON.stringify(bands),
            current.preset,
            current.revision + 1,
            current.id,
            label,
          ],
        );
        const next = await this.row(client, rows[0]!.id);
        audit({
          action: 'grading_scale.revised',
          entityType: 'grading_scale',
          entityId: next.id,
          summary:
            `${next.name} (${next.academic_year}) revision ${current.revision} -> ${next.revision}. ` +
            `${current.published_sheets} published mark sheet(s) keep revision ${current.revision}.`,
          reason: body.reason,
          before: snapshot(current),
          after: snapshot(next),
        });
        return view(next);
      }),
    );
  }

  /** Out of force for good. Results published under it keep it. */
  async retire(tenantId: string, userId: string, scaleId: string, body: Reason): Promise<GradingScaleView> {
    await this.mustCoverSchool(tenantId, userId);
    return written(() =>
      this.db.mutate(async (client, audit) => {
        const current = await this.row(client, scaleId, true);
        if (current.status !== 'active') {
          throw new ConflictException(`This revision is already ${current.status}.`);
        }
        await client.query(
          `UPDATE grading_scale
              SET status = 'retired', ended_by_label = $2, ended_at = now(), end_reason = $3
            WHERE id = $1`,
          [current.id, actorLabel(), body.reason],
        );
        const retired = await this.row(client, current.id);
        audit({
          action: 'grading_scale.retired',
          entityType: 'grading_scale',
          entityId: retired.id,
          summary:
            `${retired.name} (${retired.academic_year}) retired. ` +
            `${retired.published_sheets} published mark sheet(s) keep it.`,
          reason: body.reason,
          before: { status: current.status },
          after: { status: retired.status },
        });
        return view(retired);
      }),
    );
  }

  // ------------------------------------------------------------- helpers

  /**
   * Whole-school reach: a live grant with no campus and no narrowing. The
   * guard has already asked for exams_grading A; this asks whose.
   */
  private async mustCoverSchool(tenantId: string, userId: string): Promise<void> {
    const reach = await this.scope.staffScope(tenantId, userId);
    if (!reach.everyone) throw new ForbiddenException(NOT_WHOLE_SCHOOL);
  }

  /** Another school's scale and none at all read the same. */
  private async row(client: PoolClient, scaleId: string, lock = false): Promise<ScaleRow> {
    const { rows } = await client.query<ScaleRow>(
      `${SELECT_SCALE} WHERE g.id = $1 ${lock ? 'FOR UPDATE OF g' : ''}`,
      [scaleId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(NO_SUCH_SCALE);
    return row;
  }
}

function refuseBadBands(bands: readonly Band[]): void {
  const problem = bandsProblem(bands);
  if (problem) throw new UnprocessableEntityException(problem);
}

function reachOf(row: ScaleRow): string {
  if (row.min_class_ordinal === null) return 'the whole school';
  return row.min_class_ordinal === row.max_class_ordinal
    ? `class ${row.min_class_ordinal}`
    : `classes ${row.min_class_ordinal} to ${row.max_class_ordinal}`;
}

function snapshot(row: ScaleRow): unknown {
  return { revision: row.revision, name: row.name, status: row.status, bands: row.bands };
}

function view(row: ScaleRow): GradingScaleView {
  return {
    id: row.id,
    name: row.name,
    academicYear: row.academic_year,
    minClassOrdinal: row.min_class_ordinal,
    maxClassOrdinal: row.max_class_ordinal,
    bands: row.bands,
    preset: row.preset,
    revision: row.revision,
    supersedesId: row.supersedes_id,
    status: row.status,
    createdBy: row.created_by_label,
    createdAt: row.created_at.toISOString(),
    endedBy: row.ended_by_label,
    endedAt: row.ended_at?.toISOString() ?? null,
    endReason: row.end_reason,
    publishedSheets: row.published_sheets,
  };
}

/** What the database refused, in words the person who caused it can act on. */
async function written<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const failure = error as { code?: string; constraint?: string; message?: string };
    if (failure.code === '23P01' && failure.constraint === 'grading_scale_ranges_disjoint') {
      throw new ConflictException(
        'Another active scale already grades some of these classes this year. Retire it first, ' +
          'or revise it.',
      );
    }
    if (failure.code === '23505' && failure.constraint === 'grading_scale_one_school_wide') {
      throw new ConflictException(
        'This school already has a school-wide scale for this year. Revise it, or retire it first.',
      );
    }
    if (failure.code === '23505' && failure.constraint === 'grading_scale_superseded_once') {
      throw new ConflictException('Somebody else revised this scale first.');
    }
    if (failure.code === '23514' && failure.constraint === 'grading_scale_bands_tile') {
      throw new UnprocessableEntityException('The bands do not run from 0 to 100 without a gap or an overlap.');
    }
    throw error;
  }
}
