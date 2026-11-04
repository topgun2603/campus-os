import { BadRequestException, ConflictException, Injectable, NotFoundException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { cleanImage, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import {
  CREW_PAPERS,
  VEHICLE_PAPERS,
  type AddLogEntry,
  type LogEntry,
  type LogKind,
  type LogQuery,
  type LogSummary,
  type PaperKind,
  type RegisterList,
  type RegisterQuery,
  type RegisterRow,
  type RegisterState,
  type SetPaper,
  type SubjectKind,
  type VehicleLog,
} from './compliance.dto';
import { TransportService } from './transport.service';

/**
 * The compliance register and the service and fuel log (S4-TRA-08). A paper nobody
 * has recorded yet is on the register too, as missing: an absent row is the one that
 * needs looking at. Nothing here blocks a bus. It is flagged, and the school decides.
 */

const label = (): string => currentContext()?.actorLabel ?? 'The school';

/** Every paper each bus and crew member should have, and what is recorded for it. */
const REGISTER = `
  WITH expected AS (
    SELECT 'vehicle'::text AS subject, v.id AS subject_id, v.branch_id, v.registration_no AS subject_name, p.paper
      FROM transport_vehicle v CROSS JOIN unnest($1::text[]) AS p (paper)
     WHERE v.status = 'active'
    UNION ALL
    SELECT 'crew', c.id, c.branch_id, sf.full_name, p.paper
      FROM transport_crew c
      JOIN staff sf ON sf.tenant_id = c.tenant_id AND sf.id = c.staff_id
     CROSS JOIN unnest($2::text[]) AS p (paper)
     WHERE c.status = 'active' AND (p.paper <> 'licence' OR c.duty = 'driver')
  )
  SELECT e.subject, e.subject_id, e.subject_name, e.branch_id, e.paper,
         tp.id AS paper_id, tp.number, to_char(tp.expires_on, 'YYYY-MM-DD') AS expires_on, tp.scan_key IS NOT NULL AS has_scan,
         CASE WHEN tp.id IS NULL THEN 'missing'
              WHEN tp.expires_on < $3::date THEN 'expired'
              WHEN tp.expires_on <= $3::date + 30 THEN 'due_soon'
              ELSE 'ok' END AS state
    FROM expected e
    LEFT JOIN transport_paper tp
           ON (e.subject = 'vehicle' AND tp.vehicle_id = e.subject_id AND tp.paper = e.paper)
           OR (e.subject = 'crew' AND tp.crew_id = e.subject_id AND tp.paper = e.paper)`;

interface RegisterSqlRow {
  subject: SubjectKind;
  subject_id: string;
  subject_name: string;
  paper: PaperKind;
  paper_id: string | null;
  number: string | null;
  expires_on: string | null;
  has_scan: boolean | null;
  state: RegisterState;
}

interface LogRow {
  id: string;
  kind: LogKind;
  on_date: string;
  odometer_km: number;
  litres: string | null;
  cost_paise: string | null;
  note: string | null;
  next_service_on: string | null;
  next_service_km: number | null;
  recorded_by_label: string;
}

const LOG_COLUMNS = `id, kind, to_char(on_date, 'YYYY-MM-DD') AS on_date, odometer_km, litres, cost_paise, note,
                     to_char(next_service_on, 'YYYY-MM-DD') AS next_service_on, next_service_km, recorded_by_label`;

function logEntry(r: LogRow): LogEntry {
  return {
    id: r.id,
    kind: r.kind,
    onDate: r.on_date,
    odometerKm: r.odometer_km,
    litres: r.litres === null ? null : Number(r.litres),
    costPaise: r.cost_paise === null ? null : Number(r.cost_paise),
    note: r.note,
    nextServiceOn: r.next_service_on,
    nextServiceKm: r.next_service_km,
    recordedBy: r.recorded_by_label,
  };
}

@Injectable()
export class ComplianceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly transport: TransportService,
    private readonly files: FileStore,
  ) {}

  // ------------------------------------------------------------- the register

  async register(tenantId: string, userId: string, query: RegisterQuery): Promise<RegisterList> {
    const reach = await this.transport.campuses(tenantId, userId);
    const campuses = reach.everyone ? null : reach.branchIds;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const today = this.transport.today();
    const search = query.q?.trim() ? `%${query.q.trim().replace(/[%_\\]/g, '\\$&')}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const base = [[...VEHICLE_PAPERS], [...CREW_PAPERS], today, campuses];
      const { rows } = await client.query<RegisterSqlRow & { total: string }>(
        `SELECT r.*, count(*) OVER () AS total FROM (${REGISTER}) r
          WHERE ($4::uuid[] IS NULL OR r.branch_id = ANY ($4::uuid[]))
            AND ($5::text IS NULL OR r.subject = $5)
            AND ($6::text IS NULL OR r.state = $6)
            AND ($7::text IS NULL OR r.subject_name ILIKE $7)
          ORDER BY CASE r.state WHEN 'expired' THEN 0 WHEN 'due_soon' THEN 1 WHEN 'missing' THEN 2 ELSE 3 END,
                   r.expires_on NULLS LAST, r.subject_name, r.paper
          LIMIT $8 OFFSET $9`,
        [...base, query.subject ?? null, query.state ?? null, search, pageSize, (page - 1) * pageSize],
      );
      const { rows: counts } = await client.query<{ expired: number; due_soon: number; missing: number }>(
        `SELECT count(*) FILTER (WHERE r.state = 'expired')::int AS expired,
                count(*) FILTER (WHERE r.state = 'due_soon')::int AS due_soon,
                count(*) FILTER (WHERE r.state = 'missing')::int AS missing
           FROM (${REGISTER}) r
          WHERE $4::uuid[] IS NULL OR r.branch_id = ANY ($4::uuid[])`,
        base,
      );
      return {
        items: rows.map(
          (r): RegisterRow => ({
            paperId: r.paper_id,
            subject: r.subject,
            subjectId: r.subject_id,
            subjectName: r.subject_name,
            paper: r.paper,
            number: r.number,
            expiresOn: r.expires_on,
            state: r.state,
            hasScan: r.has_scan === true,
          }),
        ),
        total: rows[0] ? Number(rows[0].total) : 0,
        page,
        pageSize,
        counts: { expired: counts[0]?.expired ?? 0, dueSoon: counts[0]?.due_soon ?? 0, missing: counts[0]?.missing ?? 0 },
      };
    });
  }

  /** Records or renews a paper. Fitness, permit, insurance and licence keep their older columns true. */
  async setPaper(tenantId: string, userId: string, body: SetPaper): Promise<RegisterRow> {
    const allowed: readonly string[] = body.subject === 'vehicle' ? VEHICLE_PAPERS : CREW_PAPERS;
    if (!allowed.includes(body.paper)) throw new BadRequestException(`A ${body.subject} does not carry that paper.`);
    const branchId = await this.branchOfSubject(tenantId, userId, body.subject, body.subjectId);
    if (body.subject === 'crew' && body.paper === 'licence') await this.mustBeDriver(tenantId, body.subjectId);
    const number = body.number?.trim() || null;
    const today = this.transport.today();

    const id = await this.db.mutate(async (client, audit) => {
      const column = body.subject === 'vehicle' ? 'vehicle_id' : 'crew_id';
      const { rows: before } = await client.query<{ id: string; number: string | null; expires_on: string }>(
        `SELECT id, number, to_char(expires_on, 'YYYY-MM-DD') AS expires_on FROM transport_paper WHERE ${column} = $1 AND paper = $2 FOR UPDATE`,
        [body.subjectId, body.paper],
      );
      const was = before[0];
      let paperId: string;
      if (was) {
        paperId = was.id;
        await client.query('UPDATE transport_paper SET number = $2, expires_on = $3 WHERE id = $1', [paperId, number, body.expiresOn]);
      } else {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_paper (tenant_id, branch_id, ${column}, paper, number, expires_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5) RETURNING id`,
          [branchId, body.subjectId, body.paper, number, body.expiresOn],
        );
        paperId = (rows[0] as { id: string }).id;
      }
      await this.keepColumnTrue(client, body, number);
      audit({
        action: was ? 'transport.paper_renewed' : 'transport.paper_recorded',
        entityType: 'transport_paper',
        entityId: paperId,
        branchId,
        summary: `${body.paper} now runs to ${body.expiresOn}`,
        ...(was ? { before: { number: was.number, expiresOn: was.expires_on } } : {}),
        after: { subject: body.subject, subjectId: body.subjectId, paper: body.paper, number, expiresOn: body.expiresOn },
      });
      return paperId;
    });

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RegisterSqlRow>(
        `SELECT r.* FROM (${REGISTER}) r WHERE r.paper_id = $4`,
        [[...VEHICLE_PAPERS], [...CREW_PAPERS], today, id],
      );
      return rows[0] as RegisterSqlRow;
    });
    return {
      paperId: row.paper_id,
      subject: row.subject,
      subjectId: row.subject_id,
      subjectName: row.subject_name,
      paper: row.paper,
      number: row.number,
      expiresOn: row.expires_on,
      state: row.state,
      hasScan: row.has_scan === true,
    };
  }

  private async keepColumnTrue(client: PoolClient, body: SetPaper, number: string | null): Promise<void> {
    if (body.subject === 'vehicle') {
      const column = { fitness: 'fitness_expires_on', insurance: 'insurance_expires_on', permit: 'permit_expires_on' }[body.paper as string];
      if (column) await client.query(`UPDATE transport_vehicle SET ${column} = $2 WHERE id = $1`, [body.subjectId, body.expiresOn]);
    } else if (body.paper === 'licence') {
      await client.query('UPDATE transport_crew SET licence_expires_on = $2, licence_no = coalesce($3, licence_no) WHERE id = $1', [body.subjectId, body.expiresOn, number]);
    }
  }

  private async mustBeDriver(tenantId: string, crewId: string): Promise<void> {
    const duty = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ duty: string }>('SELECT duty FROM transport_crew WHERE id = $1', [crewId]);
      return rows[0]?.duty;
    });
    if (duty !== 'driver') throw new BadRequestException('Only a driver carries a licence here.');
  }

  /** The campus, once the caller is known to reach it. Elsewhere and nowhere answer alike. */
  private async branchOfSubject(tenantId: string, userId: string, subject: SubjectKind, id: string): Promise<string> {
    const reach = await this.transport.campuses(tenantId, userId);
    const branch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        `SELECT branch_id FROM ${subject === 'vehicle' ? 'transport_vehicle' : 'transport_crew'} WHERE id = $1`,
        [id],
      );
      return rows[0]?.branch_id;
    });
    if (!branch || !(reach.everyone || reach.branchIds.includes(branch))) throw new NotFoundException(`No such ${subject} at this school.`);
    return branch;
  }

  private async paperInReach(tenantId: string, userId: string, id: string): Promise<{ branch_id: string; scan_key: string | null; scan_content_type: string | null }> {
    const reach = await this.transport.campuses(tenantId, userId);
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; scan_key: string | null; scan_content_type: string | null }>(
        'SELECT branch_id, scan_key, scan_content_type FROM transport_paper WHERE id = $1',
        [id],
      );
      return rows[0];
    });
    if (!found || !(reach.everyone || reach.branchIds.includes(found.branch_id))) throw new NotFoundException('No such paper at this school.');
    return found;
  }

  /** The bytes decide the type. A photo is re-encoded, which drops its metadata; a PDF is kept as sent. */
  async setScan(tenantId: string, userId: string, id: string, bytes: Buffer): Promise<void> {
    await this.paperInReach(tenantId, userId, id);
    const sniffed = sniffUpload(bytes);
    if (!sniffed) throw new UnsupportedMediaTypeException('A scan must be a photo or a PDF.');
    if (bytes.length > MAX_UPLOAD_BYTES[sniffed.kind]) throw new BadRequestException('That file is too large.');
    const stored = sniffed.kind === 'photo' ? (await cleanImage(bytes, sniffed.contentType)).bytes : bytes;
    const contentType = sniffed.contentType;
    const key = objectKey(tenantId, 'transport-paper', id);
    await this.files.put(key, stored, contentType);
    const old = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ scan_key: string | null; branch_id: string }>(
        'SELECT scan_key, branch_id FROM transport_paper WHERE id = $1 FOR UPDATE',
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such paper at this school.');
      await client.query('UPDATE transport_paper SET scan_key = $2, scan_content_type = $3 WHERE id = $1', [id, key, contentType]);
      audit({
        action: row.scan_key ? 'transport.paper_scan_replaced' : 'transport.paper_scan_added',
        entityType: 'transport_paper',
        entityId: id,
        branchId: row.branch_id,
        summary: 'A scan of a transport paper was filed',
        after: { contentType, bytes: stored.length },
      });
      return row.scan_key;
    });
    // After the record points at the new one. A failure here leaves a stray object, not a broken record.
    if (old && tenantOf(old) === tenantId) await this.files.remove(old).catch(() => undefined);
  }

  async openScan(tenantId: string, userId: string, id: string): Promise<{ stream: ObjectStream; contentType: string }> {
    const paper = await this.paperInReach(tenantId, userId, id);
    if (!paper.scan_key || tenantOf(paper.scan_key) !== tenantId) throw new NotFoundException('This paper has no scan.');
    const stream = await this.files.open(paper.scan_key);
    if (!stream) throw new NotFoundException('This paper has no scan.');
    return { stream, contentType: paper.scan_content_type ?? stream.contentType };
  }

  // ------------------------------------------------------------------ the log

  async addLogEntry(tenantId: string, userId: string, vehicleId: string, body: AddLogEntry): Promise<LogEntry> {
    const branchId = await this.branchOfSubject(tenantId, userId, 'vehicle', vehicleId);
    if (body.onDate > this.transport.today()) throw new BadRequestException('That date has not come yet.');
    if (body.kind !== 'fuel' && body.litres !== undefined) throw new BadRequestException('Litres are for a fuel entry.');
    if (body.kind === 'fuel' && body.litres === undefined) throw new BadRequestException('A fuel entry needs the litres.');
    if (body.kind !== 'service' && (body.nextServiceOn !== undefined || body.nextServiceKm !== undefined)) {
      throw new BadRequestException('The next service belongs on a service entry.');
    }
    if (body.nextServiceKm !== undefined && body.nextServiceKm < body.odometerKm) {
      throw new BadRequestException('The next service is behind the reading.');
    }
    const by = label();
    return this.db.mutate(async (client, audit) => {
      await client.query('SELECT 1 FROM transport_vehicle WHERE id = $1 FOR UPDATE', [vehicleId]);
      // An odometer only goes up, so a reading must sit between its neighbours in time.
      const { rows: around } = await client.query<{ below: number | null; above: number | null }>(
        `SELECT (SELECT max(odometer_km) FROM transport_vehicle_log WHERE vehicle_id = $1 AND on_date <= $2::date) AS below,
                (SELECT min(odometer_km) FROM transport_vehicle_log WHERE vehicle_id = $1 AND on_date > $2::date) AS above`,
        [vehicleId, body.onDate],
      );
      const { below, above } = around[0] ?? { below: null, above: null };
      if (below !== null && body.odometerKm < below) throw new ConflictException(`The odometer already read ${below} km by that date.`);
      if (above !== null && body.odometerKm > above) throw new ConflictException(`A later entry reads ${above} km.`);
      const { rows } = await client.query<LogRow>(
        `INSERT INTO transport_vehicle_log (tenant_id, branch_id, vehicle_id, kind, on_date, odometer_km, litres, cost_paise, note, next_service_on, next_service_km, recorded_by, recorded_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING ${LOG_COLUMNS}`,
        [branchId, vehicleId, body.kind, body.onDate, body.odometerKm, body.litres ?? null, body.costPaise ?? null, body.note?.trim() || null, body.nextServiceOn ?? null, body.nextServiceKm ?? null, userId, by],
      );
      const entry = logEntry(rows[0] as LogRow);
      audit({
        action: `transport.vehicle_${body.kind}_logged`,
        entityType: 'transport_vehicle_log',
        entityId: entry.id,
        branchId,
        summary: `A ${body.kind} entry at ${body.odometerKm} km`,
        after: { vehicleId, ...body },
      });
      return entry;
    });
  }

  async log(tenantId: string, userId: string, vehicleId: string, query: LogQuery): Promise<VehicleLog> {
    await this.branchOfSubject(tenantId, userId, 'vehicle', vehicleId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const today = this.transport.today();
    return this.db.withTenant(tenantId, async (client) => {
      const range = `vehicle_id = $1 AND ($2::date IS NULL OR on_date >= $2::date) AND ($3::date IS NULL OR on_date <= $3::date)`;
      const params = [vehicleId, query.from ?? null, query.to ?? null];
      const { rows } = await client.query<LogRow & { total: string }>(
        `SELECT ${LOG_COLUMNS}, count(*) OVER () AS total FROM transport_vehicle_log
          WHERE ${range} ORDER BY on_date DESC, created_at DESC, id DESC LIMIT $4 OFFSET $5`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      const { rows: sums } = await client.query<{ first_km: number | null; last_km: number | null; litres: string | null; cost: string | null }>(
        `SELECT min(odometer_km) AS first_km, max(odometer_km) AS last_km, sum(litres) AS litres, sum(cost_paise) AS cost
           FROM transport_vehicle_log WHERE ${range}`,
        params,
      );
      const { rows: latest } = await client.query<{ last_km: number | null; next_on: string | null; next_km: number | null }>(
        `SELECT (SELECT max(odometer_km) FROM transport_vehicle_log WHERE vehicle_id = $1) AS last_km,
                s.next_on, s.next_km
           FROM (SELECT 1) one
           LEFT JOIN LATERAL (
             SELECT to_char(next_service_on, 'YYYY-MM-DD') AS next_on, next_service_km AS next_km
               FROM transport_vehicle_log WHERE vehicle_id = $1 AND kind = 'service'
              ORDER BY on_date DESC, created_at DESC LIMIT 1) s ON true`,
        [vehicleId],
      );
      const sum = sums[0];
      const km = sum?.first_km != null && sum.last_km != null ? sum.last_km - sum.first_km : 0;
      const cost = Number(sum?.cost ?? 0);
      const newest = latest[0];
      const lastKm = newest?.last_km ?? null;
      const nextOn = newest?.next_on ?? null;
      const nextKm = newest?.next_km ?? null;
      const summary: LogSummary = {
        km,
        litres: Number(sum?.litres ?? 0),
        costPaise: cost,
        costPerKmPaise: km > 0 ? Math.round(cost / km) : null,
        lastOdometerKm: lastKm,
        nextServiceOn: nextOn,
        nextServiceKm: nextKm,
        serviceDue: (nextOn !== null && nextOn <= today) || (nextKm !== null && lastKm !== null && lastKm >= nextKm),
      };
      return { items: rows.map(logEntry), total: rows[0] ? Number(rows[0].total) : 0, page, pageSize, summary };
    });
  }
}
