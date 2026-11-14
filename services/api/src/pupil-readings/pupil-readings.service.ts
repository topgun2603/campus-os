import {
  BadGatewayException,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AiGatewayClient, ReadingRefused } from '../ai/ai-gateway.client';
import type { GatewayProposal, ReadingPupil } from '../ai/ai-gateway.client';
import { ScopeService } from '../authz/scope.service';
import { PupilConsentService } from '../consent/consent.service';
import { DatabaseService } from '../database/database.service';
import { changedPupils, gatherFacts } from './pupil-facts';
import type { Figure } from './pupil-facts';
import type { PupilReadingView, PupilReadings, ReadingStatus } from './pupil-readings.dto';

/** Pupils read in one school's night when the school has set no cap of its own (0297). */
export const DEFAULT_NIGHTLY_CAP = 200;

const PURPOSE = 'ai_performance_analysis';
const ACTOR = 'System: AI readings overnight';

const STAFF_ONLY =
  'AI readings are for the school’s staff until a teacher approves them. A family sees a reading ' +
  'once it has been approved, in the parent app.';

interface ReadingRow {
  id: string;
  entity_id: string;
  status: string;
  payload: Record<string, unknown>;
  model: string;
  created_at: Date;
  confirmed_by_label: string | null;
  confirmed_at: Date | null;
  rejected_by_label: string | null;
  rejected_at: Date | null;
  decision_reason: string | null;
}

/** One pupil of a night's batch, as pupil_reading_batch.items holds them until the batch ends. */
interface BatchItem extends ReadingPupil {
  outcome?: 'filed' | 'failed';
  proposalId?: string | null;
  error?: string | null;
}

export interface NightSubmitted {
  /** pupil_reading_batch.id, or null when nothing was sent. */
  batchRowId: string | null;
  pupils: number;
  /** Why nothing was sent: addon_off, cap_zero, nothing_new, or the gateway's code. */
  skipped: string | null;
}

/**
 * The AI reading of a pupil (S4-AI-11): reading it, asking for one now, and
 * the nightly run that reads only the pupils with something new.
 *
 * It writes nothing a model said. The gateway files each reading as an
 * ai_proposal of kind 'reading' (its role can write nothing else), the
 * database audits that insert as the AI and refuses it without the pupil's
 * consent (0297), and this service only reads proposals back and keeps the
 * night's batch (pupil_reading_batch), audited in the same transaction.
 *
 * **Who may read and ask.** Whoever may read the pupil's marks - exams_grading
 * R, with the pupil in their reach (the route's `row`) - and reaches the pupil
 * as staff: through a grant's school, campus or sections, not only as the
 * pupil's guardian or the pupil themself. A draft is never a family's to read;
 * approved readings reach families through S4-MOB-30's own route.
 */
@Injectable()
export class PupilReadingsService {
  private readonly logger = new Logger(PupilReadingsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly consent: PupilConsentService,
    private readonly gateway: AiGatewayClient,
  ) {}

  // ------------------------------------------------------------ staff reads

  async list(tenantId: string, userId: string, studentId: string, limit = 5): Promise<PupilReadings> {
    await this.reachesAsStaff(tenantId, userId, studentId);
    return this.db.withTenant(tenantId, async (client) => {
      const consent = await this.consent.stateOf(client, studentId, PURPOSE);
      const addon = await addonState(client);
      const { rows } = await client.query<ReadingRow>(
        `SELECT id, entity_id, status, payload, model, created_at, confirmed_by_label, confirmed_at,
                rejected_by_label, rejected_at, decision_reason
           FROM ai_proposal
          WHERE kind = 'reading' AND entity_type = 'student' AND entity_id = $1
            AND status <> 'superseded'
          ORDER BY created_at DESC, id DESC
          LIMIT $2`,
        [studentId, limit],
      );
      return {
        studentId,
        consent,
        addon,
        canRead: consent === 'granted' && addon.enabled && !addon.capReached,
        items: rows.map(toView),
      };
    });
  }

  /**
   * Read again: one pupil, now, at full price (a teacher is waiting). The new
   * reading replaces the pupil's undecided draft; a decided one stays.
   */
  async readNow(tenantId: string, userId: string, studentId: string): Promise<PupilReadingView> {
    await this.reachesAsStaff(tenantId, userId, studentId);
    const asOf = new Date();
    const pupil = await this.db.withTenant(tenantId, async (client) => {
      await this.consent.require(client, studentId, PURPOSE);
      const addon = await addonState(client);
      if (!addon.enabled) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'addon_disabled',
          message: 'The Claude add-on is not switched on for this school, so pupils are not read by a model.',
        });
      }
      return this.pupilToRead(client, studentId, asOf, await openReading(client, studentId));
    });
    if (!pupil) {
      throw new UnprocessableEntityException(
        'Nothing is recorded for this pupil yet - no attendance, results, homework, practice or awards ' +
          'to read. Nothing was sent.',
      );
    }
    // To the second: a double click is one reading, Read again a moment later is another.
    const key = `reading:${studentId}:now:${asOf.toISOString().slice(0, 19).replace(/[-:T]/g, '')}`;
    try {
      const { proposal } = await this.gateway.readPupil({
        ...pupil,
        idempotencyKey: key,
        tenantId,
        requestedBy: userId,
      });
      return toView(fromGateway(proposal));
    } catch (error) {
      throw asHttp(error);
    }
  }

  /** The pupil's figures as the gateway takes them, or null when there are none. */
  private async pupilToRead(
    client: PoolClient,
    studentId: string,
    asOf: Date,
    supersedes: string | null,
  ): Promise<ReadingPupil | null> {
    const facts = await gatherFacts(client, studentId);
    if (!facts || facts.figures.length === 0) return null;
    const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM student WHERE id = $1', [
      studentId,
    ]);
    return {
      studentId,
      branchId: rows[0]?.branch_id ?? null,
      asOf: asOf.toISOString(),
      facts: { ...facts, figures: facts.figures.map((f: Figure) => ({ ...f })) },
      ...(supersedes ? { supersedes } : {}),
    };
  }

  /**
   * The pupil is in the caller's reach as staff, not only as family.
   *
   * The route's guard has already found the pupil in the caller's reach for
   * exams_grading R; this asks which part of that reach it was. A parent's
   * grant reaches their own child and a pupil's their own record - facts on
   * the student row, not a grant's school, campus or sections - and a draft
   * reading is not theirs to read. Grants, not role names.
   */
  private async reachesAsStaff(tenantId: string, userId: string, studentId: string): Promise<void> {
    const scope = await this.scope.studentScope(tenantId, userId);
    if (scope.everyone) return;
    const { rows } = await this.db.withTenant(tenantId, (client) =>
      client.query<{ branch_id: string; section_id: string | null }>(
        'SELECT branch_id, section_id FROM student WHERE id = $1',
        [studentId],
      ),
    );
    const pupil = rows[0];
    if (
      pupil &&
      (scope.branchIds.includes(pupil.branch_id) ||
        (pupil.section_id !== null && scope.sectionIds.includes(pupil.section_id)))
    ) {
      return;
    }
    throw new ForbiddenException(STAFF_ONLY);
  }

  // -------------------------------------------------------------- overnight

  /** Every school with the Claude add-on switched on now. */
  async schoolsToRead(): Promise<string[]> {
    const on: string[] = [];
    for (const school of await this.db.listSchools()) {
      const enabled = await this.db.withTenant(school.id, async (client) => (await addonState(client)).enabled);
      if (enabled) on.push(school.id);
    }
    return on;
  }

  /** A school's batches still with the model: from tonight, or a night the worker did not finish. */
  async openBatches(tenantId: string): Promise<string[]> {
    const { rows } = await this.db.withTenant(tenantId, (client) =>
      client.query<{ id: string }>(
        "SELECT id FROM pupil_reading_batch WHERE state = 'submitted' ORDER BY submitted_at",
      ),
    );
    return rows.map((r) => r.id);
  }

  /**
   * One school's night: the pupils with something new since their last
   * reading, consent in force, up to the school's cap - sent in one Message
   * Batches request. A pupil with nothing new is not sent and costs nothing.
   */
  async submitNight(tenantId: string, asOf = new Date()): Promise<NightSubmitted> {
    const planned = await this.db.withTenant<{ skipped: string } | { pupils: ReadingPupil[] }>(tenantId, async (client) => {
      const addon = await addonState(client);
      if (!addon.enabled) return { skipped: 'addon_off' };
      if (addon.capReached) return { skipped: 'addon_cap_reached' };
      const { rows } = await client.query<{ cap: number | null }>(
        'SELECT reading_nightly_cap AS cap FROM ai_addon_setting WHERE tenant_id = app_current_tenant_id()',
      );
      const cap = rows[0]?.cap ?? DEFAULT_NIGHTLY_CAP;
      if (cap <= 0) return { skipped: 'cap_zero' };

      const pupils: ReadingPupil[] = [];
      for (const chosen of await changedPupils(client, cap)) {
        const pupil = await this.pupilToRead(client, chosen.studentId, asOf, null);
        if (!pupil) continue;
        pupils.push({ ...pupil, idempotencyKey: `reading:${chosen.studentId}:${Math.floor(asOf.getTime() / 1000)}` });
      }
      return { pupils };
    });
    if ('skipped' in planned) return { batchRowId: null, pupils: 0, skipped: planned.skipped };
    if (planned.pupils.length === 0) return { batchRowId: null, pupils: 0, skipped: 'nothing_new' };

    let submitted: { batchId: string; model: string; pupils: number };
    try {
      submitted = await this.gateway.submitReadings(tenantId, planned.pupils);
    } catch (error) {
      // Off, or over the cap, between our look and the gateway's: tonight is skipped.
      if (error instanceof ReadingRefused && error.status === 403) {
        return { batchRowId: null, pupils: 0, skipped: error.code };
      }
      throw error;
    }

    const batchRowId = await this.db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO pupil_reading_batch (tenant_id, provider_batch_id, model, items, pupils, submitted_at)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         RETURNING id`,
        [submitted.batchId, submitted.model, JSON.stringify(planned.pupils), planned.pupils.length, asOf],
      );
      const id = rows[0]!.id;
      audit({
        action: 'pupil_reading_batch.submitted',
        entityType: 'pupil_reading_batch',
        entityId: id,
        summary: `${planned.pupils.length} pupil${planned.pupils.length === 1 ? '' : 's'} with something new sent to ${submitted.model} for an AI reading`,
        after: {
          providerBatchId: submitted.batchId,
          model: submitted.model,
          pupils: planned.pupils.map((p) => p.studentId),
          asOf: asOf.toISOString(),
        },
      });
      return id;
    });
    return { batchRowId, pupils: planned.pupils.length, skipped: null };
  }

  /**
   * Ask after one batch. Still with the model: nothing changes. Ended: the
   * gateway has filed a reading per pupil it read, and the batch row keeps who
   * was sent and what became of each - the figures it held are dropped.
   */
  async collect(tenantId: string, batchRowId: string): Promise<'in_progress' | 'ended' | 'failed'> {
    const batch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ provider_batch_id: string; items: BatchItem[]; state: string }>(
        'SELECT provider_batch_id, items, state FROM pupil_reading_batch WHERE id = $1',
        [batchRowId],
      );
      const row = rows[0];
      if (!row || row.state !== 'submitted') return null;
      // Each pupil's undecided draft now, not when the batch was sent: it may have been decided since.
      const pupils: ReadingPupil[] = [];
      for (const item of row.items) {
        const open = await openReading(client, item.studentId);
        const { supersedes: _was, ...rest } = item;
        pupils.push({ ...rest, ...(open ? { supersedes: open } : {}) });
      }
      return { providerBatchId: row.provider_batch_id, pupils };
    });
    if (!batch) return 'ended';

    const answer = await this.gateway.collectReadings(tenantId, batch.providerBatchId, batch.pupils);
    if (answer.state === 'in_progress') return 'in_progress';

    const byPupil = new Map(answer.outcomes.map((o) => [o.studentId, o]));
    const items: BatchItem[] = batch.pupils.map((p) => {
      const o = byPupil.get(p.studentId);
      return {
        studentId: p.studentId,
        branchId: p.branchId,
        asOf: p.asOf,
        facts: { className: null, academicYear: null, figures: [] },
        outcome: o?.proposalId ? 'filed' : 'failed',
        proposalId: o?.proposalId ?? null,
        error: o?.proposalId ? null : (o?.error ?? (answer.state === 'failed' ? 'batch_failed' : 'model_failed')),
      };
    });
    // The figures sent are children's data with no further use: not kept.
    const kept = items.map(({ facts: _facts, ...rest }) => rest);
    const filed = items.filter((i) => i.outcome === 'filed').length;
    await this.db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, async (client, audit) => {
      await client.query(
        `UPDATE pupil_reading_batch
            SET state = $2, items = $3, filed = $4, failed = $5, ended_at = now(), note = $6
          WHERE id = $1 AND state = 'submitted'`,
        [batchRowId, answer.state, JSON.stringify(kept), filed, items.length - filed, answer.message?.slice(0, 500) ?? null],
      );
      audit({
        action: answer.state === 'ended' ? 'pupil_reading_batch.collected' : 'pupil_reading_batch.failed',
        entityType: 'pupil_reading_batch',
        entityId: batchRowId,
        summary:
          answer.state === 'ended'
            ? `${filed} of ${items.length} AI readings filed as drafts for a teacher to approve`
            : `The night's AI readings could not be collected: ${answer.message ?? 'the batch is gone'}`,
        after: { filed, failed: items.length - filed },
      });
    });
    if (filed < items.length) {
      this.logger.warn(`AI readings: ${items.length - filed} of ${items.length} pupils were not read in one school.`);
    }
    return answer.state;
  }
}

// ------------------------------------------------------------------- helpers

/** Whether the add-on is on now and the month's cap spent - the sum AiAddonService and MeService use. */
async function addonState(client: PoolClient): Promise<{ enabled: boolean; capReached: boolean }> {
  const { rows } = await client.query<{ enabled: boolean; cap_reached: boolean }>(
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
  const enabled = rows[0]?.enabled ?? false;
  return { enabled, capReached: enabled && (rows[0]?.cap_reached ?? false) };
}

/** The pupil's newest undecided reading: the one a new reading replaces. */
async function openReading(client: PoolClient, studentId: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM ai_proposal
      WHERE kind = 'reading' AND entity_type = 'student' AND entity_id = $1 AND status = 'proposed'
      ORDER BY created_at DESC LIMIT 1`,
    [studentId],
  );
  return rows[0]?.id ?? null;
}

const STATUS: Record<string, ReadingStatus> = {
  proposed: 'draft',
  accepted: 'approved',
  rejected: 'dropped',
};

function toView(row: ReadingRow): PupilReadingView {
  const p = row.payload as {
    asOf?: string;
    mode?: 'nightly' | 'on_demand';
    summary?: string;
    strengths?: PupilReadingView['strengths'];
    concerns?: PupilReadingView['concerns'];
    nextSteps?: PupilReadingView['nextSteps'];
    facts?: { figures?: PupilReadingView['figures'] };
  };
  return {
    id: row.id,
    studentId: row.entity_id,
    // edited_and_approved is S4-WEB-96's: the teacher's words will be a row of theirs beside this one.
    status: STATUS[row.status] ?? 'draft',
    writtenWithAi: true,
    asOf: p.asOf ? new Date(p.asOf).toISOString() : row.created_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    mode: p.mode === 'nightly' ? 'nightly' : 'on_demand',
    summary: p.summary ?? '',
    strengths: p.strengths ?? [],
    concerns: p.concerns ?? [],
    nextSteps: p.nextSteps ?? [],
    figures: p.facts?.figures ?? [],
    model: row.model,
    decidedBy: row.confirmed_by_label ?? row.rejected_by_label,
    decidedAt: (row.confirmed_at ?? row.rejected_at)?.toISOString() ?? null,
    decisionReason: row.decision_reason,
  };
}

function fromGateway(p: GatewayProposal): ReadingRow {
  return {
    id: p.id,
    entity_id: p.entityId,
    status: p.status,
    payload: p.payload,
    model: p.model,
    created_at: new Date(p.createdAt),
    confirmed_by_label: null,
    confirmed_at: null,
    rejected_by_label: null,
    rejected_at: null,
    decision_reason: null,
  };
}

/** The gateway's refusal, under the status that means the same here. */
function asHttp(error: unknown): unknown {
  if (!(error instanceof ReadingRefused)) return error;
  switch (error.status) {
    case 403:
      return new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: error.code, message: error.message });
    case 409:
    case 422:
      // 'refused' here is the database's consent check, in its words.
      return new UnprocessableEntityException(error.message);
    case 502:
      return new BadGatewayException(error.message);
    case 504:
      return new GatewayTimeoutException(error.message);
    default:
      return error.status >= 400 && error.status < 500
        ? new HttpException(error.message, error.status)
        : new ServiceUnavailableException('The AI service is not answering. Nothing was read; try again shortly.');
  }
}
