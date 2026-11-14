/**
 * The words the nightly AI reading workflow and its activities share (S4-AI-11).
 *
 * Its own file for payroll.shared.ts's reason: workflow code runs in a
 * deterministic sandbox and may import nothing that reaches Nest, the
 * database or the network.
 */

export const PUPIL_READINGS_TASK_QUEUE = 'campus-os-pupil-readings';

/** The Temporal Schedule that starts the night, and the workflow it starts. */
export const PUPIL_READINGS_SCHEDULE_ID = 'pupil-readings-nightly';
export const PUPIL_READINGS_WORKFLOW = 'pupilReadingsNightly';

/**
 * 21:00 in India, every day: after the day's registers close and homework is
 * marked, and early enough that most batches end before the school opens.
 */
export const PUPIL_READINGS_CRON = '0 21 * * *';
export const PUPIL_READINGS_TIME_ZONE = 'Asia/Kolkata';

/** How often to ask after the night's batches. Most end within the hour. */
export const POLL_INTERVAL = '15 minutes';
/** A batch the provider has not ended in a day is ended by it (expired); give it slack. */
export const POLL_FOR_AT_MOST_MS = 26 * 60 * 60 * 1000;

export interface NightSent {
  tenantId: string;
  batchRowId: string | null;
  pupils: number;
  skipped: string | null;
}

export interface PupilReadingsNightResult {
  schools: number;
  sent: number;
  batches: number;
  /** Batches still with the model when the workflow stopped asking; the next night collects them. */
  leftOpen: number;
}

export interface PupilReadingsActivities {
  /** Every school with the Claude add-on on now. */
  schoolsToRead(): Promise<string[]>;
  /** A school's batches still with the model, from tonight or an earlier night. */
  openBatches(tenantId: string): Promise<string[]>;
  /** One school's changed pupils, in one Message Batches request. */
  submitNight(tenantId: string): Promise<NightSent>;
  /** Ask after one batch; once ended, its readings are filed. */
  collectBatch(tenantId: string, batchRowId: string): Promise<'in_progress' | 'ended' | 'failed'>;
}
