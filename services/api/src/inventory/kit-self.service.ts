import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { InventoryService, type Reach } from './inventory.service';
import { KitHandoutsService } from './kit-handouts.service';
import { KitsService } from './kits.service';
import type { MyHeldItem, MyKit, MyKitCharge, MyKitItems } from './kit-self.dto';

/**
 * A person's own kit and holdings (S4-MOB-29), for the parent and teacher apps.
 *
 * The office reads these through `inventory` R and a grant's campus reach. A
 * parent holds no inventory cell and a teacher may not either, so these routes
 * hold none: the authority is being the person, or their guardian. Who that is
 * comes from the login alone - staff.user_id for a member of staff, the
 * caller's own student_guardian row for a child - and anybody else is not
 * found, whether another family's child, another school's or an id that names
 * nobody. Once the holder is proved, the office's own reads run for them with
 * the whole school as reach (row level security still keeps it to this school),
 * so the numbers are the ones the office sees. Read-only: nothing is audited.
 */
@Injectable()
export class KitSelfService {
  constructor(
    private readonly db: DatabaseService,
    private readonly kits: KitsService,
    private readonly handouts: KitHandoutsService,
    private readonly inventory: InventoryService,
  ) {}

  /** A member of staff's own: their staff record is the one whose login this is. */
  async mine(tenantId: string, userId: string): Promise<MyKitItems> {
    const staffId = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM staff WHERE user_id = $1', [userId]);
      return rows[0]?.id;
    });
    if (!staffId) throw new NotFoundException('This login is not a member of staff’s own.');
    return this.view(tenantId, { staffId });
  }

  /** A guardian's child's: current pupils only, as /v1/me/children. */
  async child(tenantId: string, userId: string, studentId: string): Promise<MyKitItems> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query(
        `SELECT 1 FROM student s
          WHERE s.id = $2 AND s.status IN ('enrolled', 'suspended')
            AND EXISTS (SELECT 1 FROM student_guardian sg WHERE sg.student_id = s.id AND sg.user_id = $1)`,
        [userId, studentId],
      );
      return (rowCount ?? 0) > 0;
    });
    if (!found) throw new NotFoundException('No such child of yours.');
    return this.view(tenantId, { studentId });
  }

  private async view(tenantId: string, who: { studentId?: string; staffId?: string }): Promise<MyKitItems> {
    const whole: Reach = { everyone: true, branchIds: [] };
    const [entitled, handed, holdings] = await Promise.all([
      this.kits.entitlementsWithin(tenantId, whole, who),
      this.handouts.listWithin(tenantId, whole, who),
      this.inventory.holdingsWithin(tenantId, whole, who),
    ]);
    // Oldest first, so the last one seen for a line is the latest.
    const live = handed.items.filter((h) => h.state === 'handed').reverse();

    const kits: MyKit[] = entitled.kits.map((kit) => {
      const lines = kit.lines.map((line) => {
        const mine = live.filter((h) => h.kitLineId === line.id);
        const last = mine[mine.length - 1];
        const receivedQty = mine.reduce((n, h) => n + h.qty, 0);
        return {
          kitLineId: line.id,
          itemId: line.itemId,
          itemName: line.itemName,
          unit: line.unit,
          itemKind: line.itemKind,
          entitledQty: line.qty,
          receivedQty,
          pendingQty: Math.max(0, line.qty - receivedQty),
          charged: line.charged,
          pricePaise: line.pricePaise,
          lastCollectedBy: last?.collectedBy ?? null,
          lastCollectorName: last?.collectedByName ?? null,
          lastCollectorRelationship: last?.collectedRelationship ?? null,
          lastHandedOn: last?.handedOn ?? null,
        };
      });
      return {
        kitId: kit.id,
        name: kit.name,
        academicYear: kit.academicYear,
        termName: kit.termName,
        lines,
        pendingQty: lines.reduce((n, l) => n + l.pendingQty, 0),
      };
    });

    const kitOfIssue = new Map(live.map((h) => [h.issueId, h.kitName]));
    const held: MyHeldItem[] = holdings.items.map((i) => ({
      issueId: i.id,
      itemName: i.itemName,
      kind: i.kind,
      unit: i.unit,
      qty: i.qty,
      outstandingQty: i.outstandingQty,
      issuedOn: i.issuedOn,
      dueOn: i.dueOn,
      overdue: i.overdue,
      kitName: kitOfIssue.get(i.id) ?? null,
    }));

    const charges: MyKitCharge[] = handed.items.flatMap((h) =>
      h.state === 'handed' && h.charge?.state === 'billed'
        ? [
            {
              handoutId: h.id,
              kitName: h.kitName,
              itemName: h.itemName,
              qty: h.charge.qty,
              amountPaise: h.charge.amountPaise,
              invoiceId: h.charge.invoiceId,
              invoiceNumber: h.charge.invoiceNumber,
              handedOn: h.handedOn,
            },
          ]
        : [],
    );

    return {
      holder: handed.holder,
      academicYear: entitled.academicYear,
      kits,
      held,
      charges,
      chargedTotalPaise: charges.reduce((n, c) => n + c.amountPaise, 0),
    };
  }
}
