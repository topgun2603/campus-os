import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquareQuote, PhoneCall, Smile, ThumbsUp, Users } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  ChartCardSkeleton,
  Checkbox,
  FilterPills,
  StatCard,
  StatCardSkeleton,
  StatRow,
  Textarea,
  tintSolid,
  tintWash,
  type Tint,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * NPS (owner, 2026-11-02, S4-PLT-41). Two halves:
 *
 * - NpsPrompt, in every school console's shell: the quarter's question, for
 *   whoever the API says to ask (the `support` cell at W). 0 to 10, a
 *   comment, "you may call me", or "not now" - each asked once a quarter.
 * - NpsScreen, on the platform: the score overall and for principals and
 *   parents, the trend by quarter, each school, detractors to call (named
 *   only by consent) and comments.
 */
export type NpsOverview = components['schemas']['NpsOverview'];
export type NpsAnswer = components['schemas']['NpsAnswer'];
type NpsFigure = components['schemas']['NpsFigure'];
export type AnswerNps = components['schemas']['AnswerNps'];

export class NpsError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `nps ${status}`);
  }
}

export interface NpsSource {
  overview(months: number): Promise<NpsOverview>;
}

export interface MyNpsSource {
  mine(): Promise<{ ask: boolean; quarter: string }>;
  answer(body: Omit<AnswerNps, 'app'>): Promise<unknown>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new NpsError(0);
  }
  if (!result.response.ok || !result.data) throw new NpsError(result.response.status, said(result.error));
  return result.data;
}

export function apiNpsSource(client: ApiClient): NpsSource {
  return { overview: (months) => call(() => client.GET('/v1/platform/nps', { params: { query: { months } } })) };
}

export function apiMyNpsSource(client: ApiClient): MyNpsSource {
  return {
    mine: () => call(() => client.GET('/v1/me/nps', { params: { query: { app: 'console' } } })),
    answer: (body) => call(() => client.POST('/v1/me/nps', { body: { app: 'console', ...body } })),
  };
}

let promptSource: MyNpsSource | null = null;
/** Set once by the routes, as the announcement banner's is; absent in tests of the shell. */
export const setNpsPromptSource = (source: MyNpsSource | null): void => {
  promptSource = source;
};

/** A score's colour: red to amber to green, as the scale reads. */
export const scoreTint = (n: number): Tint => (n >= 9 ? 'green' : n >= 7 ? 'amber' : 'rose');
const npsText = (n: number | null | undefined) => (n === null || n === undefined ? null : `${n > 0 ? '+' : ''}${n}`);

/** The quarter's question in a school's console. Renders nothing unless asked. */
export function NpsPrompt({ source: given }: { source?: MyNpsSource | undefined } = {}) {
  const s = useStrings().nps;
  const source = given ?? promptSource;
  const [ask, setAsk] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [mayContact, setMayContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    if (!source) return;
    let alive = true;
    source.mine().then(
      (m) => alive && setAsk(m.ask),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [source]);

  const send = async (body: Omit<AnswerNps, 'app'>) => {
    if (!source) return;
    if (isOffline()) return setRefused(s.offline);
    setBusy(true);
    setRefused(null);
    try {
      await source.answer(body);
      setDone(true);
      window.setTimeout(() => setAsk(false), body.score === undefined ? 0 : 2500);
    } catch (error) {
      const e = error as NpsError;
      if (e.status === 409) setAsk(false);
      else setRefused(e.status === 0 ? s.offline : s.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {ask ? (
        <motion.div
          key="nps"
          className="px-[var(--cos-space-base)] pt-[var(--cos-space-base)]"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
        >
          <Card pad="default" className="flex flex-col gap-3 border-[color-mix(in_srgb,var(--cos-tint-purple-solid)_25%,var(--cos-color-border-hairline))]" data-part="nps-prompt">
            {done ? (
              <span className="flex items-center gap-2 text-body font-semibold text-foreground" role="status">
                <Smile className="size-5 text-[var(--cos-tint-green-ink)]" /> {s.thanks}
              </span>
            ) : (
              <>
                <span className="flex flex-wrap items-start justify-between gap-2">
                  <span className="flex flex-col">
                    <span className="text-body font-bold text-foreground">{s.question}</span>
                    <span className="text-meta text-muted-foreground">{s.questionHint}</span>
                  </span>
                  <Button size="sm" variant="secondary" disabled={busy} data-part="nps-not-now" onClick={() => void send({})}>
                    {s.notNow}
                  </Button>
                </span>
                <span className="flex flex-wrap gap-1.5" role="group" aria-label={s.question}>
                  {Array.from({ length: 11 }, (_, n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={score === n}
                      data-score={n}
                      className={cn(
                        'size-9 rounded-xl text-body font-bold transition-transform hover:scale-105',
                        score === n ? tintSolid({ tint: scoreTint(n) }) : tintWash({ tint: scoreTint(n) }),
                      )}
                      onClick={() => setScore(n)}
                    >
                      {n}
                    </button>
                  ))}
                </span>
                <span className="flex justify-between text-meta text-muted-foreground" style={{ maxWidth: 11 * 42 }}>
                  <span>{s.unlikely}</span>
                  <span>{s.likely}</span>
                </span>
                {score !== null ? (
                  <div className="flex flex-col gap-2">
                    <Textarea rows={2} maxLength={1000} placeholder={s.commentPlaceholder} value={comment} data-field="nps-comment" onChange={(e) => setComment(e.currentTarget.value)} />
                    <label className="flex items-center gap-2 text-meta text-foreground">
                      <Checkbox checked={mayContact} data-field="nps-contact" onCheckedChange={(v) => setMayContact(v === true)} />
                      {s.mayContact}
                    </label>
                    <span>
                      <Button size="sm" disabled={busy} data-part="nps-send" onClick={() => void send({ score, ...(comment.trim() ? { comment: comment.trim() } : {}), mayContact })}>
                        {s.send}
                      </Button>
                    </span>
                  </div>
                ) : null}
                {refused ? (
                  <p className="m-0 text-meta text-destructive" role="alert" data-part="nps-refused">
                    {refused}
                  </p>
                ) : null}
              </>
            )}
          </Card>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

const figureNote = (f: NpsFigure, s: { split: (p: number, m: number, d: number) => string; noAnswers: string }) =>
  f.responses ? s.split(f.promoters, f.passives, f.detractors) : s.noAnswers;

export function NpsScreen({ source }: { source: NpsSource }) {
  const t = useStrings();
  const s = t.nps;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [months, setMonths] = useState<'3' | '12' | '24'>('12');
  const [data, setData] = useState<NpsOverview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.overview(Number(months)).then(
      (d) => mine === token.current && setData(d),
      (error: unknown) => mine === token.current && setFailure((error as NpsError).status ?? 0),
    );
  }, [source, months]);
  useEffect(() => load(), [load]);

  const day = (iso: string) => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' });
  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offlineRead : s.failed, wrote: 'nothing', traceId: `nps-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : data.all.responses === 0
            ? { kind: 'empty', what: s.empty, action: s.wider, onAction: () => setMonths('24') }
            : { kind: 'ready' };

  const maxAbs = 100;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="nps">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{s.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{s.lead}</p>
        </span>
        <FilterPills label={s.period} value={months} onChange={setMonths} attr="data-months" options={(['3', '12', '24'] as const).map((k) => ({ key: k, label: s.months(Number(k)) }))} />
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="nps">
            <StatRow>
              {[0, 1, 2, 3].map((i) => (
                <StatCardSkeleton key={i} />
              ))}
            </StatRow>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <ChartCardSkeleton height={200} />
              <ChartCardSkeleton height={200} />
            </div>
            <ChartCardSkeleton height={240} />
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <StatRow>
              <StatCard label={s.kpi.all} value={npsText(data.all.nps)} icon={<ThumbsUp />} tint="purple" note={s.answers(data.all.responses)} />
              <StatCard label={s.kpi.staff} value={npsText(data.staff.nps)} icon={<Users />} tint="blue" note={figureNote(data.staff, s)} />
              <StatCard label={s.kpi.parents} value={npsText(data.parents.nps)} icon={<Smile />} tint="teal" note={figureNote(data.parents, s)} />
              <StatCard label={s.kpi.detractors} value={String(data.detractors.length)} icon={<PhoneCall />} tint="rose" note={s.toCall(data.detractors.filter((d) => d.contactName).length)} />
            </StatRow>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card pad="default" className="flex flex-col gap-3" data-part="trend">
                <CardTitle>{s.trend}</CardTitle>
                <div className="flex h-48 items-end gap-3">
                  {data.trend.map((q) => {
                    const n = q.nps ?? 0;
                    return (
                      <div key={q.quarter} className="flex flex-1 flex-col items-center gap-1" data-quarter={q.quarter}>
                        <span className="text-meta font-bold tabular-nums text-foreground">{npsText(q.nps)}</span>
                        <div className="relative flex h-36 w-full max-w-16 flex-col justify-center">
                          <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
                          <motion.span
                            className={cn('absolute inset-x-0 rounded-md', tintSolid({ tint: n >= 30 ? 'green' : n >= 0 ? 'amber' : 'rose' }), n >= 0 ? 'bottom-1/2' : 'top-1/2')}
                            initial={{ height: 0 }}
                            animate={{ height: `${(Math.abs(n) / maxAbs) * 50}%` }}
                            transition={{ duration: 0.4 }}
                          />
                        </div>
                        <span className="text-meta text-muted-foreground">{q.quarter}</span>
                        <span className="text-meta text-muted-foreground">{s.answers(q.responses)}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>
              <Card pad="default" className="flex flex-col gap-3" data-part="split">
                <CardTitle>{s.splitTitle}</CardTitle>
                {(['staff', 'parents'] as const).map((k) => {
                  const f = data[k];
                  const total = Math.max(1, f.responses);
                  return (
                    <div key={k} className="flex flex-col gap-1.5" data-split={k}>
                      <span className="flex justify-between text-meta font-semibold text-foreground">
                        <span>{s.kpi[k]}</span>
                        <span className="tabular-nums">{s.answers(f.responses)}</span>
                      </span>
                      <span className="flex h-3 overflow-hidden rounded-full bg-muted">
                        {([['promoters', 'green'], ['passives', 'amber'], ['detractors', 'rose']] as const).map(([part, tint]) => (
                          <motion.span key={part} className={tintSolid({ tint })} initial={{ width: 0 }} animate={{ width: `${(f[part] / total) * 100}%` }} transition={{ duration: 0.4 }} />
                        ))}
                      </span>
                    </div>
                  );
                })}
                <span className="flex flex-wrap gap-3 text-meta text-muted-foreground">
                  {([['promoters', 'green'], ['passives', 'amber'], ['detractors', 'rose']] as const).map(([part, tint]) => (
                    <span key={part} className="flex items-center gap-1.5">
                      <span className={cn('size-2.5 rounded-full', tintSolid({ tint }))} />
                      {s.parts[part]}
                    </span>
                  ))}
                </span>
              </Card>
            </div>

            <Card pad="default" className="flex flex-col gap-3" data-part="schools">
              <CardTitle>{s.bySchool}</CardTitle>
              <div className="flex flex-col gap-2">
                {data.schools.map((x) => (
                  <div key={x.schoolId} className="grid grid-cols-1 items-center gap-2 rounded-2xl border border-border p-3 md:grid-cols-[1.6fr_repeat(3,0.8fr)_1fr]" data-school={x.schoolId}>
                    <GoLink to={`/platform/schools/${x.schoolId}`} className="truncate text-body font-bold text-foreground hover:text-primary">
                      {x.schoolName}
                    </GoLink>
                    {(['all', 'staff', 'parents'] as const).map((k) => (
                      <span key={k} className="flex flex-col">
                        <span className="text-meta text-muted-foreground">{s.columns[k]}</span>
                        <span className={cn('w-fit rounded-full px-2.5 py-0.5 text-meta font-bold', x[k].nps === null ? 'bg-muted text-muted-foreground' : tintWash({ tint: (x[k].nps ?? 0) >= 30 ? 'green' : (x[k].nps ?? 0) >= 0 ? 'amber' : 'rose' }))}>
                          {npsText(x[k].nps) ?? s.none}
                          {x[k].responses ? ` · ${x[k].responses}` : ''}
                        </span>
                      </span>
                    ))}
                    <span className="text-meta text-muted-foreground">{s.last(day(x.lastAt))}</span>
                  </div>
                ))}
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <AnswerList title={s.detractorsTitle} empty={s.noDetractors} items={data.detractors} day={day} part="detractors" />
              <AnswerList title={s.commentsTitle} empty={s.noComments} items={data.comments} day={day} part="comments" />
            </div>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function AnswerList({ title, empty, items, day, part }: { title: string; empty: string; items: NpsAnswer[]; day: (iso: string) => string; part: string }) {
  const s = useStrings().nps;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-part={part}>
      <CardTitle>{title}</CardTitle>
      {items.length === 0 ? (
        <p className="m-0 rounded-2xl border border-dashed border-border p-6 text-center text-meta text-muted-foreground">{empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.slice(0, 20).map((a) => (
            <li key={a.id} className="flex gap-3 rounded-2xl border border-border p-3" data-answer={a.id}>
              <span className={cn('flex size-10 flex-none items-center justify-center rounded-xl text-body font-extrabold', tintSolid({ tint: scoreTint(a.score) }))}>{a.score}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 text-meta">
                  <span className="font-bold text-foreground">{a.schoolName}</span>
                  <Badge tone={a.audience === 'parent' ? 'selected' : 'read'}>{s.audiences[a.audience]}</Badge>
                  <span className="text-muted-foreground">{day(a.at)}</span>
                </span>
                {a.comment ? (
                  <span className="flex items-start gap-1.5 text-body text-foreground">
                    <MessageSquareQuote className="mt-0.5 size-4 flex-none text-muted-foreground" />
                    {a.comment}
                  </span>
                ) : null}
                <span className="text-meta" data-part="contact">
                  {a.contactName ? (
                    <span className="font-semibold text-[var(--cos-tint-green-ink)]">{s.callable(a.contactName, a.contactPhone ?? s.noPhone)}</span>
                  ) : (
                    <span className="text-muted-foreground">{s.anonymous}</span>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
