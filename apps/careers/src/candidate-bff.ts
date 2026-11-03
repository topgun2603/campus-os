/**
 * The candidate's own screens, from this site's server to the API: the
 * profile, the resume, applying, and the applications with their status.
 *
 * Every function is what a route handler under app/api/careers answers. A
 * signed-out visitor gets `expired` (401) and the page draws its
 * no-permission state with a way to sign in. With CAREERS_DEMO=1 a demo
 * session is answered from an in-memory store seeded from the fixture, one
 * per browser, so applying and withdrawing can be seen working; it is lost
 * when the server restarts, which is the point. S4-API-49 removes the demo
 * branch.
 */
import type { Application, ApplicationList, ApplyInput, Candidate, Job, Resume } from './careers-api.ts';
import { WRITE_PATHS, canWithdraw, checkApply, checkProfile, getJob, isDemo, isInputError, summaryOf } from './careers-api.ts';
import type { BffContext, BffResult, SessionCookies } from './auth/bff.ts';
import { call, fail, isResult, refusal, withSession } from './auth/bff.ts';
import { clearedCookies, isDemoSession } from './auth/session.ts';
import { demoApplications, demoCandidate, fixtureJobs } from './fixtures/index.ts';

// ---------------------------------------------------------- the demo store

interface DemoState {
  candidate: Candidate;
  applications: Application[];
  /** Idempotency keys already spent, to the application they made. */
  keys: Map<string, string>;
}

const demoStore = new Map<string, DemoState>();

function demoState(refresh: string, now = Date.now()): DemoState {
  let state = demoStore.get(refresh);
  if (!state) {
    if (demoStore.size > 500) demoStore.clear();
    state = { candidate: demoCandidate(now), applications: demoApplications(fixtureJobs(now), now), keys: new Map() };
    demoStore.set(refresh, state);
  }
  return state;
}

/** For the tests: forget every demo browser. */
export const resetDemoStore = (): void => demoStore.clear();

const ok = (body: Record<string, unknown>, cookies: BffResult['cookies'] = []): BffResult => ({ status: 200, body, cookies });

type Mode = { kind: 'demo'; state: DemoState } | { kind: 'api' } | { kind: 'refused'; result: BffResult };

function modeOf(session: SessionCookies, ctx: BffContext): Mode {
  if (!session.refresh) return { kind: 'refused', result: fail(401, 'expired', clearedCookies()) };
  if (isDemoSession(session.refresh)) {
    // A demo cookie on a server that is not in demo mode is no session at all.
    if (!isDemo(ctx)) return { kind: 'refused', result: fail(401, 'expired', clearedCookies()) };
    return { kind: 'demo', state: demoState(session.refresh) };
  }
  return { kind: 'api' };
}

async function asCandidate(session: SessionCookies, ctx: BffContext, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<BffResult> {
  const outcome = await withSession(session, ctx, (token) => call(ctx, method, path, body, token));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies);
  try {
    return ok((await response.json()) as Record<string, unknown>, cookies);
  } catch {
    return fail(502, 'server', cookies);
  }
}

// ------------------------------------------------------------------ reads

export async function readMe(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  if (mode.kind === 'demo') return ok({ ...mode.state.candidate });
  return asCandidate(session, ctx, 'GET', '/v1/careers/me');
}

export async function readApplications(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  if (mode.kind === 'demo') {
    const items = [...mode.state.applications].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    return ok({ items } satisfies ApplicationList as unknown as Record<string, unknown>);
  }
  return asCandidate(session, ctx, 'GET', '/v1/careers/me/applications');
}

// ----------------------------------------------------------------- writes

export async function saveProfile(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkProfile(input);
  if (isInputError(checked)) return fail(422, 'fields', [], { field: checked.field });
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  if (mode.kind === 'demo') {
    mode.state.candidate = { ...mode.state.candidate, ...checked };
    return ok({ ...mode.state.candidate });
  }
  return asCandidate(session, ctx, 'PUT', WRITE_PATHS.profile, checked);
}

export const RESUME_TYPES = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] as const;
export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

/** Whether a file can be a resume: PDF or Word, under 5 MB, with a sane name. */
export function checkResume(file: { name: string; type: string; size: number } | null): { ok: true } | { ok: false; field: 'resume'; why: 'missing' | 'type' | 'size' } {
  if (!file || file.size === 0) return { ok: false, field: 'resume', why: 'missing' };
  if (!(RESUME_TYPES as readonly string[]).includes(file.type) || !/\.(pdf|docx?)$/i.test(file.name)) return { ok: false, field: 'resume', why: 'type' };
  if (file.size > RESUME_MAX_BYTES) return { ok: false, field: 'resume', why: 'size' };
  return { ok: true };
}

export async function uploadResume(file: File | null, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkResume(file);
  if (!checked.ok) return fail(422, 'fields', [], { field: 'resume', why: checked.why });
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  const f = file as File;
  if (mode.kind === 'demo') {
    const resume: Resume = { fileName: f.name.slice(0, 120), sizeBytes: f.size, uploadedAt: new Date().toISOString() };
    mode.state.candidate = { ...mode.state.candidate, resume };
    return ok({ ...mode.state.candidate });
  }
  const form = new FormData();
  form.set('file', f, f.name);
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.resume, form);
}

/**
 * Applying. The job is read first so its own questions are checked, and the
 * idempotency key makes a double tap or a retried request one application,
 * not two - the API holds the same rule.
 */
export async function apply(slug: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  const job = await getJob(slug, { ...(ctx.baseUrl ? { baseUrl: ctx.baseUrl } : {}), ...(ctx.fetch ? { fetch: ctx.fetch } : {}), demo: mode.kind === 'demo' });
  if (job.kind === 'notFound') return fail(404, 'notFound');
  if (job.kind !== 'ok') return fail(502, job.kind === 'noPermission' ? 'forbidden' : 'unreachable');
  const checked = checkApply(input, job.data.questions);
  if (isInputError(checked)) return fail(422, 'fields', [], { field: checked.field });
  if (mode.kind === 'demo') return demoApply(mode.state, job.data, checked);
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.apply(slug), checked);
}

function demoApply(state: DemoState, job: Job, input: ApplyInput): BffResult {
  const replay = state.keys.get(input.idempotencyKey);
  const existing = state.applications.find((a) => a.id === replay);
  if (existing) return ok({ ...existing, replayed: true });
  const live = state.applications.find((a) => a.job.slug === job.slug && a.status !== 'withdrawn');
  if (live) return fail(409, 'conflict', [], { applicationId: live.id });
  const now = new Date().toISOString();
  const application: Application = {
    id: `00000000-0000-4000-c000-${String(state.applications.length + 1).padStart(12, '0')}`,
    job: summaryOf(job),
    status: 'submitted',
    submittedAt: now,
    timeline: [{ status: 'submitted', at: now, note: null }],
    interviewAt: null,
    coverNote: input.coverNote,
  };
  state.applications.push(application);
  state.keys.set(input.idempotencyKey, application.id);
  return ok({ ...application });
}

export async function withdraw(id: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail(404, 'notFound');
  const mode = modeOf(session, ctx);
  if (mode.kind === 'refused') return mode.result;
  if (mode.kind === 'demo') {
    const a = mode.state.applications.find((x) => x.id === id);
    if (!a) return fail(404, 'notFound');
    if (a.status === 'withdrawn') return ok({ ...a });
    if (!canWithdraw(a.status)) return fail(409, 'conflict');
    const at = new Date().toISOString();
    a.status = 'withdrawn';
    a.timeline = [...a.timeline, { status: 'withdrawn', at, note: null }];
    a.interviewAt = null;
    return ok({ ...a });
  }
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.withdraw(id));
}
