/**
 * Course assignments on the website (S4-PUB-16): the shapes the player and
 * the studio draw, read from the API's answers (S4-API-33) field by field.
 * A network learner is only ever their order's buyer reference (C6).
 */

export type SubmissionState = 'submitted' | 'needs_work' | 'passed';

export interface HandedFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** This site's address for the short-lived link. */
  url: string;
}

export interface AssignmentRound {
  id: string;
  round: number;
  state: SubmissionState;
  body: string | null;
  files: HandedFile[];
  submittedAt: string;
  feedback: string | null;
  scorePct: number | null;
  reviewedAt: string | null;
}

export interface LearnerAssignment {
  brief: string;
  images: Record<string, string>;
  acceptsText: boolean;
  acceptsFiles: boolean;
  suggestedDays: number | null;
  state: 'not_started' | SubmissionState;
  rounds: AssignmentRound[];
}

export interface InboxItem {
  id: string;
  source: 'school' | 'network';
  assignmentId: string;
  assignmentTitle: string;
  learner: string;
  round: number;
  state: SubmissionState;
  fileCount: number;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface SubmissionDetail extends InboxItem {
  brief: string;
  body: string | null;
  files: HandedFile[];
  feedback: string | null;
  scorePct: number | null;
  reviewedBy: string | null;
}

/** What a learner may hand in, as the API takes it. */
export const HANDED_IN_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
export const HANDED_IN_ACCEPT = Object.keys(HANDED_IN_TYPES)
  .map((e) => `.${e}`)
  .join(',');
export const MAX_HANDED_IN_FILES = 5;
export const MAX_HANDED_IN_BYTES = 20 * 1024 * 1024;
export const MAX_HANDED_IN_CHARS = 20_000;

/** The type a file is sent as, or null when it cannot be handed in. */
export function handedInType(file: { name: string; type: string }): string | null {
  if (Object.values(HANDED_IN_TYPES).includes(file.type)) return file.type;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  return ext ? (HANDED_IN_TYPES[ext] ?? null) : null;
}

const STATES: readonly SubmissionState[] = ['submitted', 'needs_work', 'passed'];
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const stateOf = (v: unknown): SubmissionState => STATES.find((s) => s === v) ?? 'submitted';

/** The API's /v1/learning/media/.. link as this site serves it. */
export const siteMediaLink = (url: string): string =>
  url.startsWith('/v1/learning/media/') ? `/api/learning/media/${url.slice('/v1/learning/media/'.length)}` : url;

function readFiles(v: unknown): HandedFile[] {
  return list(v).flatMap((x) => {
    const f = rec(x);
    const url = str(f['url']);
    if (!str(f['id']) || !url) return [];
    return [{ id: str(f['id']), name: str(f['name']) || 'file', contentType: str(f['contentType']), size: num(f['size']), url: siteMediaLink(url) }];
  });
}

export function readLearnerAssignment(raw: unknown): LearnerAssignment {
  const r = rec(raw);
  const images: Record<string, string> = {};
  for (const x of list(r['images'])) {
    const i = rec(x);
    if (str(i['id']) && str(i['url'])) images[str(i['id'])] = siteMediaLink(str(i['url']));
  }
  const state = r['state'] === 'not_started' ? 'not_started' : stateOf(r['state']);
  return {
    brief: str(r['brief']),
    images,
    acceptsText: r['acceptsText'] !== false,
    acceptsFiles: r['acceptsFiles'] !== false,
    suggestedDays: typeof r['suggestedDays'] === 'number' ? r['suggestedDays'] : null,
    state,
    rounds: list(r['rounds']).map((x) => {
      const q = rec(x);
      return {
        id: str(q['id']),
        round: num(q['round'], 1),
        state: stateOf(q['state']),
        body: strOrNull(q['body']),
        files: readFiles(q['files']),
        submittedAt: str(q['submittedAt']),
        feedback: strOrNull(q['feedback']),
        scorePct: typeof q['scorePct'] === 'number' ? q['scorePct'] : null,
        reviewedAt: strOrNull(q['reviewedAt']),
      };
    }),
  };
}

export function readInboxItem(raw: unknown): InboxItem | null {
  const r = rec(raw);
  if (!str(r['id']) || !str(r['assignmentId'])) return null;
  return {
    id: str(r['id']),
    source: r['source'] === 'network' ? 'network' : 'school',
    assignmentId: str(r['assignmentId']),
    assignmentTitle: str(r['assignmentTitle']),
    learner: str(r['learner']),
    round: num(r['round'], 1),
    state: stateOf(r['state']),
    fileCount: num(r['fileCount']),
    submittedAt: str(r['submittedAt']),
    reviewedAt: strOrNull(r['reviewedAt']),
  };
}

export function readSubmission(raw: unknown): SubmissionDetail | null {
  const item = readInboxItem(raw);
  if (!item) return null;
  const r = rec(raw);
  return {
    ...item,
    brief: str(r['brief']),
    body: strOrNull(r['body']),
    files: readFiles(r['files']),
    feedback: strOrNull(r['feedback']),
    scorePct: typeof r['scorePct'] === 'number' ? r['scorePct'] : null,
    reviewedBy: strOrNull(r['reviewedBy']),
  };
}
