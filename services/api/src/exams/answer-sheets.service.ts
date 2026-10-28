import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AiGatewayClient, SheetReadRefused } from '../ai/ai-gateway.client';
import type { GatewayProposal, SheetReadRequest } from '../ai/ai-gateway.client';
import { PupilConsentService } from '../consent/consent.service';
import { DatabaseService } from '../database/database.service';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import { cleanImage, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import { paperReach, reachesPaper, reachesSection } from './exam-reach';
import type { PaperReach } from './exam-reach';
import { loadPaper, NOT_PERMITTED_EXAM } from './paper-context';
import type { PaperRow } from './paper-context';
import type {
  AnswerSheetQueue,
  AnswerSheetRead,
  AnswerSheetReadResult,
  AnswerSheetScan,
  AnswerSheetSkipped,
  ReadAnswerSheets,
} from './answer-sheets.dto';

/** What multer hands over for one file held in memory. */
export interface UploadedSheet {
  buffer: Buffer;
  originalname: string;
  size: number;
}

/** At most this many sheets go to the model per request; the rest wait for the next. */
export const READ_BATCH = 40;

const NOT_PERMITTED_STUDENT = 'Not permitted for this student.';
const NO_SCAN = 'No such scan.';

interface ScanRow {
  id: string;
  paper_id: string;
  student_id: string;
  kind: 'photo' | 'pdf';
  content_type: string;
  byte_size: string;
  width: number | null;
  height: number | null;
  object_key: string;
  created_at: Date;
}

const SCAN_COLUMNS =
  's.id, s.paper_id, s.student_id, s.kind, s.content_type, s.byte_size, s.width, s.height, s.object_key, s.created_at';

function scanView(row: ScanRow): AnswerSheetScan {
  return {
    id: row.id,
    paperId: row.paper_id,
    studentId: row.student_id,
    kind: row.kind,
    contentType: row.content_type,
    sizeBytes: Number(row.byte_size),
    width: row.width,
    height: row.height,
    uploadedAt: row.created_at.toISOString(),
    imageUrl: `/v1/exams/scans/${row.id}/image`,
  };
}

/**
 * Scanned answer sheets, read by Claude, reviewed by the teacher. S4-AI-05.
 *
 *   upload  a teacher scans a pupil's marked sheet for a paper they mark
 *   read    the API checks consent and sends each scan's bytes to the AI
 *           service, which files one ai_proposal of kind 'ocr' per sheet
 *   queue   the undecided reads, flagged ones first - the review queue
 *   image   the scan itself, for the queue to show beside the read, with the
 *           region each mark was read from
 *
 * Confirming a read is not here: it is PATCH /v1/ai/proposals/:id/confirm,
 * the only path from a model to a mark, where the teacher's corrections go
 * (OcrMarksApplier). Nothing in this service writes a mark.
 *
 * Who: exams_grading W at the door, then the mark sheet's own reach - a
 * teacher their own sections in their subject, an HOD or principal the class.
 * A scan of a child out of reach reads like a scan that does not exist.
 *
 * Consent (ADR-0018): a pupil whose guardian has not consented to AI reading
 * of answer sheets, or has withdrawn it, is skipped with that reason before a
 * byte leaves the API; the database refuses the read being filed anyway
 * (0133's trigger), and the confirm route refuses it becoming a mark.
 */
@Injectable()
export class AnswerSheetsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
    private readonly gateway: AiGatewayClient,
    private readonly consent: PupilConsentService,
  ) {}

  async upload(
    tenantId: string,
    userId: string,
    paperId: string,
    studentId: string,
    file: UploadedSheet | undefined,
  ): Promise<AnswerSheetScan> {
    if (!file || !file.size) throw new BadRequestException('No file was sent.');
    const sniffed = sniffUpload(file.buffer);
    if (!sniffed) {
      throw new UnsupportedMediaTypeException('An answer sheet is a photo (JPEG, PNG or WebP) or a PDF.');
    }
    if (file.size > MAX_UPLOAD_BYTES[sniffed.kind]) {
      throw new PayloadTooLargeException(
        `A scanned ${sniffed.kind === 'photo' ? 'photo' : 'PDF'} is at most ` +
          `${MAX_UPLOAD_BYTES[sniffed.kind] / (1024 * 1024)} MB.`,
      );
    }
    let bytes = file.buffer;
    let width: number | null = null;
    let height: number | null = null;
    if (sniffed.kind === 'photo') {
      try {
        // Re-encoded without EXIF (and the location of wherever it was scanned).
        const clean = await cleanImage(file.buffer, sniffed.contentType);
        bytes = clean.bytes;
        width = clean.width;
        height = clean.height;
      } catch {
        throw new UnsupportedMediaTypeException('That file could not be read as a picture.');
      }
    }

    const key = objectKey(tenantId, 'answer_sheet', paperId);
    let stored = false;
    try {
      return await this.db.mutate(async (client, audit) => {
        const paper = await loadPaper(client, paperId);
        const reach = await paperReach(client, userId, paper);
        if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
        if (paper.status !== 'signed_off') {
          throw new ConflictException(
            `This paper is ${paper.status}. Sheets are scanned for a signed-off paper that has been sat.`,
          );
        }
        await this.pupilOnPaper(client, paper, reach, studentId);

        const { rows } = await client.query<ScanRow>(
          `INSERT INTO answer_sheet_scan AS s
             (tenant_id, branch_id, paper_id, student_id, uploaded_by_user_id, kind, content_type,
              byte_size, object_key, width, height)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING ${SCAN_COLUMNS}`,
          [
            tenantId,
            paper.branchId,
            paper.id,
            studentId,
            userId,
            sniffed.kind,
            sniffed.contentType,
            bytes.byteLength,
            key,
            width,
            height,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('answer_sheet_scan insert returned no row');
        // Inside the transaction: a failed put rolls the row back.
        await this.files.put(key, bytes, sniffed.contentType);
        stored = true;
        audit({
          action: 'answer_sheet_scan.uploaded',
          entityType: 'answer_sheet_scan',
          entityId: row.id,
          branchId: paper.branchId,
          // The paper, never the pupil's name: the trail is read by other people.
          summary: `An answer sheet was scanned for ${paper.subjectName} (${paper.examName})`,
          after: {
            paperId: paper.id,
            studentId,
            kind: sniffed.kind,
            contentType: sniffed.contentType,
            bytes: bytes.byteLength,
          },
        });
        return scanView(row);
      });
    } catch (error) {
      if (stored) await this.files.remove(key).catch(() => undefined);
      throw error;
    }
  }

  /** The scan's bytes, for whoever reaches the pupil on that paper. Every refusal is a 404. */
  async image(tenantId: string, userId: string, scanId: string): Promise<{ row: AnswerSheetScan; object: ObjectStream }> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ScanRow & { section_id: string | null }>(
        `SELECT ${SCAN_COLUMNS}, st.section_id
           FROM answer_sheet_scan s JOIN student st ON st.id = s.student_id
          WHERE s.id = $1`,
        [scanId],
      );
      const found = rows[0];
      if (!found) return null;
      let paper: PaperRow;
      try {
        paper = await loadPaper(client, found.paper_id);
      } catch {
        return null;
      }
      const reach = await paperReach(client, userId, paper);
      return reachesSection(reach, found.section_id) ? found : null;
    });
    if (!row || tenantOf(row.object_key) !== tenantId) throw new NotFoundException(NO_SCAN);
    const object = await this.files.open(row.object_key);
    if (!object) throw new NotFoundException(NO_SCAN);
    return { row: scanView(row), object };
  }

  /** The review queue: undecided reads of this paper in the caller's reach. */
  async queue(tenantId: string, userId: string, paperId: string): Promise<AnswerSheetQueue> {
    return this.db.withTenant(tenantId, async (client) => {
      const paper = await loadPaper(client, paperId);
      const reach = await paperReach(client, userId, paper);
      if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);

      const { rows } = await client.query<ProposalRow>(
        `SELECT p.id, p.payload, p.model, p.confidence, p.created_at, p.cost_usd,
                st.id AS student_id, st.full_name, st.admission_no, st.section_id
           FROM ai_proposal p
           JOIN student st ON st.id = (p.payload ->> 'studentId')::uuid
          WHERE p.kind = 'ocr' AND p.entity_type = 'exam_paper' AND p.entity_id = $1
            AND p.status = 'proposed'
            -- A read purged with its scan (S4-API-20) has nothing left to review.
            AND NOT (p.payload ? 'purged')
            AND p.payload ->> 'studentId' ~* '^[0-9a-f-]{36}$'
          ORDER BY p.created_at`,
        [paper.id],
      );
      const items = rows
        .filter((r) => reachesSection(reach, r.section_id))
        .map((r) => readView(r, false))
        .sort((a, b) =>
          a.needsReview !== b.needsReview
            ? a.needsReview
              ? -1
              : 1
            : a.needsReview
              ? (a.confidence ?? 0) - (b.confidence ?? 0)
              : 0,
        );
      const unread = (await this.pending(client, paper, reach, undefined)).filter((s) => !s.open).length;
      return {
        paperId: paper.id,
        open: items.length,
        needsReview: items.filter((i) => i.needsReview).length,
        unread,
        items,
      };
    });
  }

  /**
   * Read scans of one paper with Claude, one proposal per sheet.
   *
   * Sequential, and at most READ_BATCH per request. A refusal that is the
   * school's - the add-on off, the month's cap reached - ends the batch: no
   * later sheet would fare differently. A refusal about one sheet - consent,
   * a read the model could not make - skips that pupil, with its reason, and
   * the batch goes on.
   */
  async read(
    tenantId: string,
    userId: string,
    paperId: string,
    body: ReadAnswerSheets,
  ): Promise<AnswerSheetReadResult> {
    const skipped: AnswerSheetSkipped[] = [];
    const plan = await this.db.withTenant(tenantId, async (client) => {
      const paper = await loadPaper(client, paperId);
      const reach = await paperReach(client, userId, paper);
      if (!reachesPaper(reach)) throw new ForbiddenException(NOT_PERMITTED_EXAM);
      if (paper.status !== 'signed_off') {
        throw new ConflictException(`This paper is ${paper.status}. Only a sat, signed-off paper has sheets to read.`);
      }
      const { rows: sheet } = await client.query<{ status: string }>(
        'SELECT status FROM exam_mark_sheet WHERE paper_id = $1',
        [paper.id],
      );
      if (sheet[0] && sheet[0].status !== 'entering') {
        throw new ConflictException(
          `The mark sheet is ${sheet[0].status}; marks are no longer entered on it, so its sheets are not read.`,
        );
      }
      const { rows: questions } = await client.query<{ ordinal: number; marks: string }>(
        'SELECT ordinal, marks FROM exam_paper_item WHERE paper_id = $1 ORDER BY ordinal',
        [paper.id],
      );
      if (!questions.length) {
        throw new UnprocessableEntityException('This paper has no questions to read marks for.');
      }

      const candidates = await this.pending(client, paper, reach, body.scanIds);
      if (body.scanIds) {
        const found = new Set(candidates.map((c) => c.id));
        const missing = body.scanIds.filter((id) => !found.has(id));
        if (missing.length) throw new NotFoundException(NO_SCAN);
      }
      const chosen: Pending[] = [];
      for (const c of candidates) {
        if (!c.inReach) {
          skipped.push(skip(c, 'not_permitted', NOT_PERMITTED_STUDENT));
          continue;
        }
        if (c.confirmed) {
          skipped.push(skip(c, 'already_confirmed', 'This pupil’s read has been confirmed; the mark is on the sheet.'));
          continue;
        }
        if (!body.scanIds && c.open) continue;
        const state = await this.consent.stateOf(client, c.student_id, 'ai_answer_sheet_reading');
        if (state !== 'granted') {
          skipped.push(
            skip(
              c,
              state === 'withdrawn' ? 'consent_withdrawn' : 'consent_missing',
              state === 'withdrawn'
                ? 'The guardian has withdrawn consent to AI reading of answer sheets. Mark this sheet by hand.'
                : 'No consent to AI reading of answer sheets is on record. Mark this sheet by hand.',
            ),
          );
          continue;
        }
        chosen.push(c);
      }
      return {
        paper,
        questions: questions.map((q) => ({ number: String(q.ordinal), maxMarks: Number(q.marks) })),
        batch: chosen.slice(0, READ_BATCH),
        remaining: Math.max(0, chosen.length - READ_BATCH),
      };
    });

    const read: AnswerSheetRead[] = [];
    let stop: SheetReadRefused | null = null;
    for (const scan of plan.batch) {
      if (stop) {
        skipped.push(skip(scan, stop.code, stop.message));
        continue;
      }
      const data = await this.bytesOf(tenantId, scan);
      if (!data) {
        skipped.push(skip(scan, 'scan_missing', 'The scan’s file is missing. Scan the sheet again.'));
        continue;
      }
      const request: SheetReadRequest = {
        tenantId,
        branchId: plan.paper.branchId,
        paperId: plan.paper.id,
        studentId: scan.student_id,
        scanId: scan.id,
        subjectName: plan.paper.subjectName,
        totalMarks: plan.paper.totalMarks,
        questions: plan.questions,
        image: { mediaType: scan.content_type, data },
        requestedBy: userId,
        // One key per scan and per read it replaces: a retried batch replays, a re-read files anew.
        idempotencyKey: `ocr.${scan.id}.${scan.prior ?? 'first'}`,
        ...(scan.openId ? { supersedes: scan.openId } : {}),
      };
      try {
        const { proposal, replayed } = await this.gateway.readSheet(request);
        read.push(readView(gatewayRow(proposal, scan), replayed));
      } catch (error) {
        if (!(error instanceof SheetReadRefused)) throw error;
        if (error.status === 403 || error.status === 503) {
          // Nothing read yet: the school's refusal is the answer to the whole request.
          if (!read.length) throw asHttp(error);
          stop = error;
        }
        skipped.push(skip(scan, error.code, error.message));
      }
    }
    return { read, skipped, remaining: plan.remaining };
  }

  /** The pupil sits this paper's class and is in the caller's reach on it. */
  private async pupilOnPaper(client: PoolClient, paper: PaperRow, reach: PaperReach, studentId: string): Promise<void> {
    const { rows } = await client.query<{ section_id: string | null; class_id: string | null }>(
      `SELECT st.section_id, sec.class_id
         FROM student st LEFT JOIN section sec ON sec.id = st.section_id
        WHERE st.id = $1`,
      [studentId],
    );
    const pupil = rows[0];
    if (!pupil || !reachesSection(reach, pupil.section_id)) throw new ForbiddenException(NOT_PERMITTED_STUDENT);
    if (pupil.class_id !== paper.classId) {
      throw new UnprocessableEntityException('This pupil is not in the class that sat this paper.');
    }
  }

  /** The newest scan per pupil (or the scans asked for), with their reads' state. */
  private async pending(
    client: PoolClient,
    paper: PaperRow,
    reach: PaperReach,
    scanIds: string[] | undefined,
  ): Promise<Pending[]> {
    const { rows } = await client.query<Omit<Pending, 'inReach'> & { section_id: string | null }>(
      `WITH scans AS (
         SELECT ${scanIds ? '' : 'DISTINCT ON (s.student_id)'} ${SCAN_COLUMNS}, st.section_id
           FROM answer_sheet_scan s JOIN student st ON st.id = s.student_id
          WHERE s.paper_id = $1 ${scanIds ? 'AND s.id = ANY($2::uuid[])' : ''}
          ORDER BY s.student_id, s.created_at DESC
       )
       SELECT scans.*,
              (SELECT p.id FROM ai_proposal p
                WHERE p.kind = 'ocr' AND p.entity_type = 'exam_paper' AND p.entity_id = $1
                  AND p.status = 'proposed' AND p.payload ->> 'studentId' = scans.student_id::text
                ORDER BY p.created_at DESC LIMIT 1) AS "openId",
              EXISTS (SELECT 1 FROM ai_proposal p
                WHERE p.kind = 'ocr' AND p.entity_type = 'exam_paper' AND p.entity_id = $1
                  AND p.status = 'proposed' AND p.payload ->> 'scanId' = scans.id::text) AS open,
              EXISTS (SELECT 1 FROM ai_proposal p
                WHERE p.kind = 'ocr' AND p.entity_type = 'exam_paper' AND p.entity_id = $1
                  AND p.status = 'accepted' AND p.payload ->> 'studentId' = scans.student_id::text) AS confirmed,
              (SELECT p.id FROM ai_proposal p
                WHERE p.kind = 'ocr' AND p.entity_type = 'exam_paper' AND p.entity_id = $1
                  AND p.payload ->> 'scanId' = scans.id::text
                ORDER BY p.created_at DESC LIMIT 1) AS prior
         FROM scans
        ORDER BY scans.created_at`,
      scanIds ? [paper.id, scanIds] : [paper.id],
    );
    return rows.map((r) => ({ ...r, inReach: reachesSection(reach, r.section_id) }));
  }

  /** The scan's bytes as base64, or null when the store no longer has them. */
  private async bytesOf(tenantId: string, scan: Pending): Promise<string | null> {
    if (tenantOf(scan.object_key) !== tenantId) return null;
    const object = await this.files.open(scan.object_key);
    if (!object) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of object.body) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('base64');
  }
}

interface Pending extends ScanRow {
  section_id: string | null;
  inReach: boolean;
  openId: string | null;
  open: boolean;
  confirmed: boolean;
  prior: string | null;
}

interface ProposalRow {
  id: string;
  payload: Record<string, unknown>;
  model: string;
  confidence: string | number | null;
  created_at: Date;
  cost_usd: string | number | null;
  student_id: string;
  full_name: string;
  admission_no: string;
  section_id: string | null;
}

function skip(scan: { id: string; student_id: string }, code: string, reason: string): AnswerSheetSkipped {
  return { scanId: scan.id, studentId: scan.student_id, code, reason };
}

function asHttp(error: SheetReadRefused): HttpException {
  const status = error.status === 403 || error.status === 503 ? error.status : 502;
  return new HttpException({ statusCode: status, code: error.code, message: error.message }, status);
}

/** A proposal the gateway returned, shaped like a queue row (it names no pupil's name). */
function gatewayRow(p: GatewayProposal, scan: Pending): ProposalRow {
  return {
    id: p.id,
    payload: p.payload,
    model: p.model,
    confidence: p.confidence,
    created_at: new Date(p.createdAt),
    cost_usd: p.costUsd ?? null,
    student_id: scan.student_id,
    full_name: '',
    admission_no: '',
    section_id: scan.section_id,
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function readView(r: ProposalRow, replayed: boolean): AnswerSheetRead {
  const payload = r.payload;
  const review = (payload['review'] ?? {}) as { needed?: unknown; reasons?: unknown };
  const questions = Array.isArray(payload['questions']) ? (payload['questions'] as Record<string, unknown>[]) : [];
  const scanId = typeof payload['scanId'] === 'string' ? payload['scanId'] : null;
  return {
    proposalId: r.id,
    studentId: r.student_id,
    studentName: r.full_name,
    admissionNo: r.admission_no,
    scanId,
    imageUrl: scanId ? `/v1/exams/scans/${scanId}/image` : null,
    model: r.model,
    createdAt: r.created_at.toISOString(),
    confidence: r.confidence === null ? null : Number(r.confidence),
    needsReview: review.needed === true,
    reasons: Array.isArray(review.reasons) ? review.reasons.filter((x): x is string => typeof x === 'string') : [],
    questions: questions.map((q) => {
      const region = q['region'] as Record<string, unknown> | null | undefined;
      return {
        number: String(q['number']),
        maxMarks: num(q['maxMarks']) ?? 0,
        marks: num(q['marks']),
        confidence: num(q['confidence']) ?? 0,
        region:
          region && typeof region === 'object'
            ? {
                page: num(region['page']) ?? 1,
                x: num(region['x']) ?? 0,
                y: num(region['y']) ?? 0,
                width: num(region['width']) ?? 0,
                height: num(region['height']) ?? 0,
              }
            : null,
        needsReview: q['needsReview'] === true,
      };
    }),
    readTotal: num(payload['readTotal']),
    writtenTotal: num(payload['writtenTotal']),
    totalMismatch: payload['totalMismatch'] === true,
    costUsd: r.cost_usd === null ? null : Number(r.cost_usd),
    replayed,
  };
}
