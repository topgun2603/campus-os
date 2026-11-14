import { runInTenantContext } from '../database/tenant-context';
import type { PupilReadingsService } from '../pupil-readings/pupil-readings.service';
import type { PupilReadingsActivities } from './pupil-readings.shared';

const ACTOR = 'System: AI readings overnight';

/**
 * What the nightly AI reading workflow may touch: the real
 * PupilReadingsService, inside the school's tenant context, so a batch the
 * night writes is the same row with the same audit event as any other
 * (ADR-0010's bargain, as payroll and settlement make it).
 */
export function pupilReadingsActivities(readings: PupilReadingsService): PupilReadingsActivities {
  const asSchool = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
    runInTenantContext({ tenantId, actorLabel: ACTOR }, fn);

  return {
    schoolsToRead: () => readings.schoolsToRead(),
    openBatches: (tenantId) => asSchool(tenantId, () => readings.openBatches(tenantId)),
    submitNight: async (tenantId) => ({ tenantId, ...(await asSchool(tenantId, () => readings.submitNight(tenantId))) }),
    collectBatch: (tenantId, batchRowId) => asSchool(tenantId, () => readings.collect(tenantId, batchRowId)),
  };
}
