import { Injectable, NotFoundException } from '@nestjs/common';
import { PupilConsentService } from '../consent/consent.service';
import { DatabaseService } from '../database/database.service';
import type { MyChildAiReadings } from './pupil-readings.dto';
import { approvedReadings } from './pupil-readings.service';

/** Approved readings a family sees at once: the newest, and the ones before it. */
export const FAMILY_READINGS_LIMIT = 10;

/**
 * A guardian's own child's approved AI readings, for the parent app (S4-MOB-30).
 *
 * The guard is the one S4-MOB-29's kit items use: no module cell, the caller's
 * own student_guardian row is the authority, and any other id - another
 * family's child, another school's, an id that names nobody, a pupil who has
 * left - is not found. Only approved text is read (approvedReadings(), the one
 * table a teacher's approval writes), never a draft, a dropped reading or the
 * proposal's figures. Read-only: nothing is audited.
 *
 * **Consent not in force reads as none.** Owner, 2026-11-14: be conservative
 * with children's data. Once the pupil's ai_performance_analysis consent is
 * withdrawn - or was never recorded - the family is shown no reading at all,
 * not even one a teacher approved while consent stood. The rows stay (the
 * approval is the school's record); the family's view of them stops. The
 * answer says which, so the app can say why there is nothing.
 */
@Injectable()
export class ReadingSelfService {
  constructor(
    private readonly db: DatabaseService,
    private readonly consent: PupilConsentService,
  ) {}

  async child(tenantId: string, userId: string, studentId: string): Promise<MyChildAiReadings> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query(
        `SELECT 1 FROM student s
          WHERE s.id = $2 AND s.status IN ('enrolled', 'suspended')
            AND EXISTS (SELECT 1 FROM student_guardian sg WHERE sg.student_id = s.id AND sg.user_id = $1)`,
        [userId, studentId],
      );
      if (!rowCount) throw new NotFoundException('No such child of yours.');
      const consent = await this.consent.stateOf(client, studentId, 'ai_performance_analysis');
      const items = consent === 'granted' ? await approvedReadings(client, studentId, FAMILY_READINGS_LIMIT) : [];
      return { studentId, consent, items };
    });
  }
}
