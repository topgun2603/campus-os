import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { schoolDay } from '../dash/dash.service';
import {
  actorLabel,
  CAMPUS,
  CampusReach,
  clean,
  escapeLike,
  isUniqueViolation,
} from './facilities.shared';
import type {
  AddBeds,
  AllotBed,
  AllotmentView,
  BedView,
  BlockKind,
  BlockView,
  CreateBlock,
  CreateRoom,
  HostelCampusQuery,
  HostelGrid,
  HostelPupilList,
  HostelPupilQuery,
  RoomView,
  VacateBed,
} from './hostel.dto';

/** What a pupil's recorded gender must read as for a boys' or a girls' block. Free text, so matched loosely. */
const GENDER_WORDS: Record<'boys' | 'girls', readonly string[]> = {
  boys: ['male', 'm', 'boy', 'boys'],
  girls: ['female', 'f', 'girl', 'girls'],
};

interface BlockRow {
  id: string;
  branch_id: string;
  name: string;
  kind: BlockKind;
}
interface RoomRow {
  id: string;
  block_id: string;
  label: string;
  floor: number;
  in_maintenance: boolean;
}
interface BedRow {
  id: string;
  room_id: string;
  label: string;
  status: 'active' | 'retired';
  allotment_id: string | null;
  student_id: string | null;
  student_name: string | null;
  student_label: string | null;
  allotted_on: string | null;
}
interface AllotmentRow {
  id: string;
  branch_id: string;
  bed_id: string;
  bed_label: string;
  student_id: string;
  student_name: string;
  allotted_on: string;
  vacated_on: string | null;
  vacate_note: string | null;
}

const ALLOTMENT_SELECT = `
  SELECT a.id, a.branch_id, a.bed_id,
         bl.name || ' / ' || r.label || ' / ' || b.label AS bed_label,
         a.student_id, s.full_name AS student_name,
         to_char(a.allotted_on, 'YYYY-MM-DD') AS allotted_on,
         to_char(a.vacated_on, 'YYYY-MM-DD') AS vacated_on, a.vacate_note
    FROM hostel_allotment a
    JOIN hostel_bed b ON b.tenant_id = a.tenant_id AND b.id = a.bed_id
    JOIN hostel_room r ON r.tenant_id = b.tenant_id AND r.id = b.room_id
    JOIN hostel_block bl ON bl.tenant_id = r.tenant_id AND bl.id = r.block_id
    JOIN student s ON s.tenant_id = a.tenant_id AND s.id = a.student_id`;

/** Whether an open maintenance job has closed the room (column alias `r`). */
const ROOM_CLOSED = `EXISTS (SELECT 1 FROM facility_ticket t
                              WHERE t.tenant_id = r.tenant_id AND t.room_id = r.id
                                AND t.status <> 'closed' AND t.closes_room)`;

/**
 * Hostel (S4-API-05): blocks, rooms and beds, and who is allotted which bed.
 *
 * **Who sleeps where is child-safety data.** Every read and write needs the
 * `hostel` module, and acts only at the campuses whose pupils the caller's
 * grants reach whole (a grant narrowed to a section reaches no hostel). A
 * parent holds no hostel cell, so there is no path by which a guardian reads
 * even their own child's bed through this service.
 *
 * **One bed, one pupil.** Allotting locks the bed, and two partial unique
 * indexes on open allotments (per bed, per pupil) are the rule behind it. A
 * boys' block takes only a pupil whose recorded gender reads as male, a girls'
 * block only female; a pupil with no gender recorded is refused for either,
 * and a mixed block takes anyone. The handoff states no age rule, so none is
 * invented.
 *
 * **Vacating is one-way.** A vacated allotment answers 409 the second time.
 * A room an open job has closed takes no allotment. Every write is audited in
 * its own transaction, with what it replaced.
 */
@Injectable()
export class HostelService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reach: CampusReach,
  ) {}

  today(): string {
    return schoolDay(new Date());
  }

  // ----------------------------------------------------------- reading

  async grid(tenantId: string, userId: string, query: HostelCampusQuery): Promise<HostelGrid> {
    const reach = await this.reach.of(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      const { rows: blocks } = await client.query<BlockRow>(
        `SELECT bl.id, bl.branch_id, bl.name, bl.kind FROM hostel_block bl
          WHERE ${CAMPUS('bl')} ORDER BY lower(bl.name), bl.id`,
        args,
      );
      if (!blocks.length) return { totals: { beds: 0, occupied: 0, free: 0, maintenance: 0 }, blocks: [] };
      const ids = blocks.map((b) => b.id);
      const { rows: rooms } = await client.query<RoomRow>(
        `SELECT r.id, r.block_id, r.label, r.floor, ${ROOM_CLOSED} AS in_maintenance
           FROM hostel_room r WHERE r.block_id = ANY($1::uuid[]) ORDER BY r.floor, r.label, r.id`,
        [ids],
      );
      const { rows: beds } = await client.query<BedRow>(
        `SELECT b.id, b.room_id, b.label, b.status,
                a.id AS allotment_id, a.student_id, s.full_name AS student_name,
                nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '') AS student_label,
                to_char(a.allotted_on, 'YYYY-MM-DD') AS allotted_on
           FROM hostel_bed b
           JOIN hostel_room r ON r.tenant_id = b.tenant_id AND r.id = b.room_id
           LEFT JOIN hostel_allotment a
                  ON a.tenant_id = b.tenant_id AND a.bed_id = b.id AND a.vacated_on IS NULL
           LEFT JOIN student s ON s.tenant_id = a.tenant_id AND s.id = a.student_id
           LEFT JOIN section sec ON sec.tenant_id = s.tenant_id AND sec.id = s.section_id
           LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
          WHERE r.block_id = ANY($1::uuid[]) ORDER BY b.label, b.id`,
        [ids],
      );

      const totals = { beds: 0, occupied: 0, free: 0, maintenance: 0 };
      const out: BlockView[] = blocks.map((block) => ({
        id: block.id,
        branchId: block.branch_id,
        name: block.name,
        kind: block.kind,
        rooms: rooms
          .filter((r) => r.block_id === block.id)
          .map((room): RoomView => {
            const views = beds
              .filter((b) => b.room_id === room.id)
              .map((bed): BedView => {
                const occupant =
                  bed.allotment_id && bed.student_id
                    ? {
                        allotmentId: bed.allotment_id,
                        studentId: bed.student_id,
                        name: bed.student_name as string,
                        label: bed.student_label,
                        allottedOn: bed.allotted_on as string,
                      }
                    : null;
                const state: BedView['state'] =
                  bed.status === 'retired'
                    ? 'retired'
                    : occupant
                      ? 'occupied'
                      : room.in_maintenance
                        ? 'maintenance'
                        : 'free';
                if (state !== 'retired') totals.beds += 1;
                if (state === 'occupied') totals.occupied += 1;
                if (state === 'free') totals.free += 1;
                if (state === 'maintenance') totals.maintenance += 1;
                return { id: bed.id, label: bed.label, status: bed.status, state, occupant };
              });
            return {
              id: room.id,
              label: room.label,
              floor: room.floor,
              inMaintenance: room.in_maintenance,
              beds: views,
            };
          }),
      }));
      return { totals, blocks: out };
    });
  }

  /** Pupils to allot: a few columns of the register, enrolled pupils at the campuses the hostel grant reaches. */
  async searchPupils(tenantId: string, userId: string, query: HostelPupilQuery): Promise<HostelPupilList> {
    const reach = await this.reach.of(tenantId, userId);
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        full_name: string;
        admission_no: string;
        gender: string | null;
        branch_id: string;
        label: string | null;
        allotted: boolean;
      }>(
        `SELECT s.id, s.full_name, s.admission_no, s.gender, s.branch_id,
                nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '') AS label,
                EXISTS (SELECT 1 FROM hostel_allotment a
                         WHERE a.tenant_id = s.tenant_id AND a.student_id = s.id AND a.vacated_on IS NULL) AS allotted
           FROM student s
           LEFT JOIN section sec ON sec.tenant_id = s.tenant_id AND sec.id = s.section_id
           LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
          WHERE ${CAMPUS('s')} AND s.status = 'enrolled'
            AND ($4::text IS NULL OR s.full_name ILIKE $4 OR s.admission_no ILIKE $4)
            AND (NOT $5::boolean OR NOT EXISTS (SELECT 1 FROM hostel_allotment a
                         WHERE a.tenant_id = s.tenant_id AND a.student_id = s.id AND a.vacated_on IS NULL))
          ORDER BY lower(s.full_name), s.id LIMIT $6`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, like, query.unallottedOnly === true, query.pageSize ?? 10],
      );
      return {
        items: rows.map((r) => ({
          id: r.id,
          name: r.full_name,
          admissionNo: r.admission_no,
          label: r.label,
          gender: r.gender,
          branchId: r.branch_id,
          allotted: r.allotted,
        })),
      };
    });
  }

  // --------------------------------------------------------- structure

  async createBlock(tenantId: string, userId: string, body: CreateBlock): Promise<BlockView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A block needs a name.');
    await this.reach.mayWriteAt(tenantId, userId, body.branchId);
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<BlockRow>(
          `INSERT INTO hostel_block (tenant_id, branch_id, name, kind) VALUES ($1, $2, $3, $4)
           RETURNING id, branch_id, name, kind`,
          [tenantId, body.branchId, name, body.kind],
        );
        const block = rows[0] as BlockRow;
        audit({
          action: 'hostel.block_added',
          entityType: 'hostel_block',
          entityId: block.id,
          branchId: block.branch_id,
          summary: `${block.name} (${block.kind}) was added to the hostel`,
          after: { name: block.name, kind: block.kind },
        });
        return { id: block.id, branchId: block.branch_id, name: block.name, kind: block.kind, rooms: [] };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'hostel_block_name_unique')) {
        throw new ConflictException('This campus already has a block with that name.');
      }
      throw error;
    }
  }

  async createRoom(tenantId: string, userId: string, blockId: string, body: CreateRoom): Promise<RoomView> {
    const label = body.label.trim();
    if (!label) throw new BadRequestException('A room needs a label.');
    const beds = this.bedLabels(body.beds);
    const block = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<BlockRow>(
        'SELECT id, branch_id, name, kind FROM hostel_block WHERE id = $1',
        [blockId],
      );
      return rows[0];
    });
    if (!block) throw new NotFoundException('No such block.');
    await this.reach.mayWriteAt(tenantId, userId, block.branch_id);
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO hostel_room (tenant_id, branch_id, block_id, label, floor)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [tenantId, block.branch_id, blockId, label, body.floor],
        );
        const roomId = (rows[0] as { id: string }).id;
        await this.insertBeds(client, tenantId, block.branch_id, roomId, beds);
        audit({
          action: 'hostel.room_added',
          entityType: 'hostel_room',
          entityId: roomId,
          branchId: block.branch_id,
          summary: `Room ${label} was added to ${block.name} with ${beds.length} beds`,
          after: { block: block.name, label, floor: body.floor, beds },
        });
        return this.roomView(client, roomId);
      });
    } catch (error) {
      this.duplicateStructure(error);
      throw error;
    }
  }

  async addBeds(tenantId: string, userId: string, roomId: string, body: AddBeds): Promise<RoomView> {
    const beds = this.bedLabels(body.beds);
    const room = await this.roomOf(tenantId, roomId);
    await this.reach.mayWriteAt(tenantId, userId, room.branch_id);
    try {
      return await this.db.mutate(async (client, audit) => {
        await this.insertBeds(client, tenantId, room.branch_id, roomId, beds);
        audit({
          action: 'hostel.beds_added',
          entityType: 'hostel_room',
          entityId: roomId,
          branchId: room.branch_id,
          summary: `${beds.length} beds were added to room ${room.label}`,
          after: { beds },
        });
        return this.roomView(client, roomId);
      });
    } catch (error) {
      this.duplicateStructure(error);
      throw error;
    }
  }

  async retireBed(tenantId: string, userId: string, bedId: string): Promise<RoomView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; room_id: string }>(
        'SELECT branch_id, room_id FROM hostel_bed WHERE id = $1',
        [bedId],
      );
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such bed.');
    await this.reach.mayWriteAt(tenantId, userId, found.branch_id);
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ label: string; status: string }>(
        'SELECT label, status FROM hostel_bed WHERE id = $1 FOR UPDATE',
        [bedId],
      );
      const bed = rows[0] as { label: string; status: string };
      if (bed.status === 'retired') throw new ConflictException(`Bed ${bed.label} is already retired.`);
      const { rowCount } = await client.query(
        'SELECT 1 FROM hostel_allotment WHERE bed_id = $1 AND vacated_on IS NULL',
        [bedId],
      );
      if ((rowCount ?? 0) > 0) {
        throw new ConflictException(`Bed ${bed.label} holds a pupil: vacate it before retiring it.`);
      }
      await client.query("UPDATE hostel_bed SET status = 'retired' WHERE id = $1", [bedId]);
      audit({
        action: 'hostel.bed_retired',
        entityType: 'hostel_bed',
        entityId: bedId,
        branchId: found.branch_id,
        summary: `Bed ${bed.label} was retired`,
        before: { status: 'active' },
        after: { status: 'retired' },
      });
      return this.roomView(client, found.room_id);
    });
  }

  // ------------------------------------------------- allot and vacate

  async allot(tenantId: string, userId: string, body: AllotBed): Promise<AllotmentView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM hostel_bed WHERE id = $1', [
        body.bedId,
      ]);
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such bed at this school.');
    await this.reach.mayWriteAt(tenantId, userId, found.branch_id);
    const label = actorLabel();
    const today = this.today();

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: locked } = await client.query<{
          id: string;
          label: string;
          status: string;
          branch_id: string;
          room_label: string;
          block_name: string;
          kind: BlockKind;
          closed: boolean;
        }>(
          `SELECT b.id, b.label, b.status, b.branch_id, r.label AS room_label, bl.name AS block_name, bl.kind,
                  ${ROOM_CLOSED} AS closed
             FROM hostel_bed b
             JOIN hostel_room r ON r.tenant_id = b.tenant_id AND r.id = b.room_id
             JOIN hostel_block bl ON bl.tenant_id = r.tenant_id AND bl.id = r.block_id
            WHERE b.id = $1 FOR UPDATE OF b`,
          [body.bedId],
        );
        const bed = locked[0];
        if (!bed) throw new NotFoundException('No such bed at this school.');
        const where = `${bed.block_name} / ${bed.room_label} / ${bed.label}`;
        if (bed.status !== 'active') throw new ConflictException(`Bed ${where} is retired and cannot be allotted.`);
        if (bed.closed) {
          throw new ConflictException(`Room ${bed.room_label} is in maintenance: no bed in it can be allotted.`);
        }
        const { rows: taken } = await client.query<{ full_name: string }>(
          `SELECT s.full_name FROM hostel_allotment a JOIN student s ON s.tenant_id = a.tenant_id AND s.id = a.student_id
            WHERE a.bed_id = $1 AND a.vacated_on IS NULL`,
          [bed.id],
        );
        if (taken[0]) throw new ConflictException(`Bed ${where} is already allotted.`);

        // The pupil must be enrolled at the bed's own campus; anything else reads as not found.
        const { rows: pupils } = await client.query<{
          id: string;
          full_name: string;
          gender: string | null;
          status: string;
        }>('SELECT id, full_name, gender, status FROM student WHERE id = $1 AND branch_id = $2', [
          body.studentId,
          bed.branch_id,
        ]);
        const pupil = pupils[0];
        if (!pupil) throw new NotFoundException('No such pupil at this campus.');
        if (pupil.status !== 'enrolled') {
          throw new ConflictException(`${pupil.full_name} is not enrolled, so cannot be given a bed.`);
        }
        if (bed.kind !== 'mixed') {
          const g = pupil.gender?.trim().toLowerCase() ?? '';
          if (!g) {
            throw new ConflictException(
              `${pupil.full_name} has no gender recorded, so cannot be placed in a ${bed.kind}’ block.`,
            );
          }
          if (!GENDER_WORDS[bed.kind].includes(g)) {
            throw new ConflictException(`${bed.block_name} is a ${bed.kind}’ block and does not take ${pupil.full_name}.`);
          }
        }
        const { rows: holding } = await client.query<{ bed_label: string }>(
          `SELECT bl.name || ' / ' || r.label || ' / ' || b.label AS bed_label
             FROM hostel_allotment a
             JOIN hostel_bed b ON b.tenant_id = a.tenant_id AND b.id = a.bed_id
             JOIN hostel_room r ON r.tenant_id = b.tenant_id AND r.id = b.room_id
             JOIN hostel_block bl ON bl.tenant_id = r.tenant_id AND bl.id = r.block_id
            WHERE a.student_id = $1 AND a.vacated_on IS NULL`,
          [pupil.id],
        );
        if (holding[0]) {
          throw new ConflictException(`${pupil.full_name} already holds bed ${holding[0].bed_label}.`);
        }

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO hostel_allotment (tenant_id, branch_id, bed_id, student_id, allotted_on, allotted_by_label)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [tenantId, bed.branch_id, bed.id, pupil.id, today, label],
        );
        const view = await this.allotmentById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'hostel.bed_allotted',
          entityType: 'hostel_allotment',
          entityId: view.id,
          branchId: view.branchId,
          summary: `${view.studentName} was allotted bed ${view.bedLabel}`,
          before: { bedState: 'free' },
          after: { bedId: view.bedId, studentId: view.studentId, allottedOn: view.allottedOn },
        });
        return view;
      });
    } catch (error) {
      // Two wardens at once: the partial unique indexes are the rule.
      if (isUniqueViolation(error, 'hostel_allotment_one_open_per_bed')) {
        throw new ConflictException('That bed has just been allotted.');
      }
      if (isUniqueViolation(error, 'hostel_allotment_one_open_per_student')) {
        throw new ConflictException('That pupil has just been given a bed.');
      }
      throw error;
    }
  }

  async vacate(tenantId: string, userId: string, allotmentId: string, body: VacateBed): Promise<AllotmentView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM hostel_allotment WHERE id = $1',
        [allotmentId],
      );
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such allotment at this school.');
    await this.reach.mayWriteAt(tenantId, userId, found.branch_id);
    const label = actorLabel();
    const today = this.today();
    const note = clean(body.note);

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ vacated_on: string | null }>(
        `SELECT to_char(vacated_on, 'YYYY-MM-DD') AS vacated_on FROM hostel_allotment WHERE id = $1 FOR UPDATE`,
        [allotmentId],
      );
      const current = rows[0];
      if (!current) throw new NotFoundException('No such allotment at this school.');
      if (current.vacated_on) throw new ConflictException(`This bed was already vacated on ${current.vacated_on}.`);
      await client.query(
        'UPDATE hostel_allotment SET vacated_on = $2, vacate_note = $3, vacated_by_label = $4 WHERE id = $1',
        [allotmentId, today, note, label],
      );
      const view = await this.allotmentById(client, allotmentId);
      audit({
        action: 'hostel.bed_vacated',
        entityType: 'hostel_allotment',
        entityId: view.id,
        branchId: view.branchId,
        summary: `${view.studentName} vacated bed ${view.bedLabel}`,
        ...(note ? { reason: note } : {}),
        before: { vacatedOn: null },
        after: { vacatedOn: today },
      });
      return view;
    });
  }

  // ----------------------------------------------------------- helpers

  private bedLabels(beds: readonly string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of beds) {
      const label = raw.trim();
      if (!label) throw new BadRequestException('A bed needs a label.');
      if (seen.has(label.toLowerCase())) throw new BadRequestException(`Bed ${label} is listed twice.`);
      seen.add(label.toLowerCase());
      out.push(label);
    }
    return out;
  }

  private duplicateStructure(error: unknown): void {
    if (isUniqueViolation(error, 'hostel_room_label_unique')) {
      throw new ConflictException('This block already has a room with that label.');
    }
    if (isUniqueViolation(error, 'hostel_bed_label_unique')) {
      throw new ConflictException('This room already has a bed with one of those labels.');
    }
  }

  private async insertBeds(
    client: PoolClient,
    tenantId: string,
    branchId: string,
    roomId: string,
    labels: readonly string[],
  ): Promise<void> {
    for (const label of labels) {
      await client.query(
        'INSERT INTO hostel_bed (tenant_id, branch_id, room_id, label) VALUES ($1, $2, $3, $4)',
        [tenantId, branchId, roomId, label],
      );
    }
  }

  private async roomOf(tenantId: string, roomId: string): Promise<{ branch_id: string; label: string }> {
    const room = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; label: string }>(
        'SELECT branch_id, label FROM hostel_room WHERE id = $1',
        [roomId],
      );
      return rows[0];
    });
    if (!room) throw new NotFoundException('No such room.');
    return room;
  }

  private async roomView(client: PoolClient, roomId: string): Promise<RoomView> {
    const { rows } = await client.query<RoomRow>(
      `SELECT r.id, r.block_id, r.label, r.floor, ${ROOM_CLOSED} AS in_maintenance FROM hostel_room r WHERE r.id = $1`,
      [roomId],
    );
    const room = rows[0] as RoomRow;
    const { rows: beds } = await client.query<{ id: string; label: string; status: 'active' | 'retired'; held: boolean }>(
      `SELECT b.id, b.label, b.status,
              EXISTS (SELECT 1 FROM hostel_allotment a
                       WHERE a.tenant_id = b.tenant_id AND a.bed_id = b.id AND a.vacated_on IS NULL) AS held
         FROM hostel_bed b WHERE b.room_id = $1 ORDER BY b.label, b.id`,
      [roomId],
    );
    // A bed here is shown without its occupant: the grid is where names are read.
    return {
      id: room.id,
      label: room.label,
      floor: room.floor,
      inMaintenance: room.in_maintenance,
      beds: beds.map((b) => ({
        id: b.id,
        label: b.label,
        status: b.status,
        state: b.status === 'retired' ? 'retired' : b.held ? 'occupied' : room.in_maintenance ? 'maintenance' : 'free',
        occupant: null,
      })),
    };
  }

  private async allotmentById(client: PoolClient, id: string): Promise<AllotmentView> {
    const { rows } = await client.query<AllotmentRow>(`${ALLOTMENT_SELECT} WHERE a.id = $1`, [id]);
    const r = rows[0] as AllotmentRow;
    return {
      id: r.id,
      branchId: r.branch_id,
      bedId: r.bed_id,
      bedLabel: r.bed_label,
      studentId: r.student_id,
      studentName: r.student_name,
      allottedOn: r.allotted_on,
      vacatedOn: r.vacated_on,
      vacateNote: r.vacate_note,
    };
  }
}
