import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, DataTable, DatePicker, FilterPills, SearchBox, Select, Skeleton, Textarea, usePaged, withinDays, type Column } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';

/**
 * Parents' DPDP data requests (owner, 2026-11-01, S4-PLT-20). One screen,
 * two seats: the platform watches every school's queue, overdue first; a
 * school (consent W) answers its own - starting on one, or closing it as done
 * or refused with what was done or why not, which the parent reads.
 *
 * S4-WEB-48 (owner, 2026-11-02: "the data request page is not informational";
 * "every table that will grow needs pagination and filters"): what each kind
 * of request means and the 30-day clock, the counts that matter, and the
 * requests as a paged table - searched, filtered by status, kind, school and
 * the day asked - with each one's full story a click away.
 */
export type DataRequest = components['schemas']['DataRequest'] & { schoolId?: string; schoolName?: string };
type Outcome = 'in_progress' | 'done' | 'refused';

export interface DataRequestsSource {
  list(): Promise<DataRequest[]>;
  answer?(id: string, status: Outcome, answer?: string): Promise<DataRequest>;
}

class RequestsError extends Error {
  constructor(readonly status: number) {
    super(`The data requests API returned ${status}`);
  }
}

async function call<T>(run: () => Promise<{ data?: T; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new RequestsError(0);
  }
  if (!result.response.ok || !result.data) throw new RequestsError(result.response.status);
  return result.data;
}

export const apiPlatformRequestsSource = (client: ApiClient): DataRequestsSource => ({
  list: () => call(() => client.GET('/v1/platform/data-requests')),
});

export const apiSchoolRequestsSource = (client: ApiClient): DataRequestsSource => ({
  list: () => call(() => client.GET('/v1/data-requests')),
  answer: (id, status, answer) =>
    call(() => client.POST('/v1/data-requests/{id}/answer', { params: { path: { id } }, body: { status, ...(answer ? { answer } : {}) } })),
});

const KIND_LOOK: Record<DataRequest['kind'], { icon: IconName; tone: string; pill: string }> = {
  access: { icon: 'review', tone: 'from-[#38BDF8] to-[#0A66FF]', pill: 'bg-[#E0F2FE] text-[#0369A1]' },
  correct: { icon: 'students', tone: 'from-[#F59E0B] to-[#C2410C]', pill: 'bg-[#FEF3C7] text-[#92400E]' },
  erase: { icon: 'consent', tone: 'from-[#F43F5E] to-[#BE123C]', pill: 'bg-[#FFE4E6] text-[#BE123C]' },
};
const STATUS_PILL: Record<string, string> = {
  open: 'bg-[#E0EAFF] text-[#1D4ED8]',
  in_progress: 'bg-[#FEF3C7] text-[#92400E]',
  overdue: 'bg-[#FFE4E6] text-[#BE123C]',
  done: 'bg-[#DCFCE7] text-[#15803D]',
  refused: 'bg-muted text-muted-foreground',
};

type Filter = 'open' | 'overdue' | 'closed' | 'all';
type KindFilter = 'any' | DataRequest['kind'];
const DAY = 86_400_000;
const isOpen = (r: DataRequest) => r.status === 'open' || r.status === 'in_progress';

/** Whole days from now to a moment; negative once it has passed. */
export const daysUntil = (iso: string, now = Date.now()) => Math.ceil((Date.parse(iso) - now) / DAY);

/** The requests the filters leave. */
export function visibleRequests(
  list: readonly DataRequest[],
  f: { filter: Filter; kind: KindFilter; school: string; search: string; from: string; to: string },
): DataRequest[] {
  const q = f.search.trim().toLowerCase();
  return list.filter(
    (r) =>
      (f.filter === 'all' || (f.filter === 'open' && isOpen(r)) || (f.filter === 'overdue' && r.overdue) || (f.filter === 'closed' && !isOpen(r))) &&
      (f.kind === 'any' || r.kind === f.kind) &&
      (!f.school || r.schoolId === f.school) &&
      (!q || [r.studentName, r.requestedBy, r.schoolName ?? ''].some((v) => v.toLowerCase().includes(q))) &&
      withinDays(r.createdAt, f.from, f.to),
  );
}

/** The counts the page leads with. */
export function requestCounts(list: readonly DataRequest[], now = Date.now()) {
  const closed = list.filter((r) => r.resolvedAt);
  const days = closed.map((r) => Math.max(0, Math.round((Date.parse(r.resolvedAt!) - Date.parse(r.createdAt)) / DAY)));
  return {
    open: list.filter(isOpen).length,
    dueSoon: list.filter((r) => isOpen(r) && !r.overdue && daysUntil(r.dueAt, now) <= 7).length,
    overdue: list.filter((r) => r.overdue).length,
    done: list.filter((r) => r.status === 'done').length,
    refused: list.filter((r) => r.status === 'refused').length,
    averageDays: days.length ? Math.round(days.reduce((n, d) => n + d, 0) / days.length) : null,
  };
}

export function DataRequestsScreen({ source, seat }: { source: DataRequestsSource; seat: 'platform' | 'school' }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const d = t.dataRequests;
  const [list, setList] = useState<DataRequest[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [kind, setKind] = useState<KindFilter>('any');
  const [school, setSchool] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .list()
      .then((l) => {
        if (mine === token.current) setList(l);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof RequestsError ? error.status : 0);
      });
  }, [source]);
  useEffect(() => load(), [load]);

  const matching = useMemo(() => visibleRequests(list ?? [], { filter, kind, school, search, from, to }), [list, filter, kind, school, search, from, to]);
  const { shown, pager, reset } = usePaged(matching);
  useEffect(() => reset(), [filter, kind, school, search, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = requestCounts(list ?? []);
  const schools = useMemo(
    () => [...new Map((list ?? []).filter((r) => r.schoolId).map((r) => [r.schoolId!, r.schoolName ?? ''])).entries()].map(([value, label]) => ({ value, label })),
    [list],
  );
  const picked = (list ?? []).find((r) => r.id === chosen) ?? null;

  const columns = useMemo<Column<DataRequest>[]>(
    () => [
      { id: 'raised', header: d.colRaised, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{day(row.original.createdAt, locale)}</span> },
      ...(seat === 'platform'
        ? [{ id: 'school', header: d.colSchool, cell: ({ row }: { row: { original: DataRequest } }) => <span className="font-semibold text-foreground">{row.original.schoolName}</span> } as Column<DataRequest>]
        : []),
      { id: 'child', header: d.colChild, cell: ({ row }) => row.original.studentName },
      {
        id: 'kind',
        header: d.colKind,
        cell: ({ row }) => <span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-meta font-semibold', KIND_LOOK[row.original.kind].pill)}>{d.kinds[row.original.kind]}</span>,
      },
      { id: 'by', header: d.colAskedBy, cell: ({ row }) => row.original.requestedBy },
      {
        id: 'due',
        header: d.colDue,
        cell: ({ row }) => {
          const r = row.original;
          const left = daysUntil(r.dueAt);
          return (
            <span className="flex flex-col whitespace-nowrap" data-part="due">
              <span className="tabular-nums">{day(r.dueAt, locale)}</span>
              {r.resolvedAt ? (
                <span className="text-meta text-[#15803D]">{d.answeredIn(Math.max(0, Math.round((Date.parse(r.resolvedAt) - Date.parse(r.createdAt)) / DAY)))}</span>
              ) : (
                <span className={cn('text-meta font-semibold', left < 0 ? 'text-[#BE123C]' : left <= 7 ? 'text-[#B45309]' : 'text-muted-foreground')}>
                  {left < 0 ? d.daysOver(-left) : d.daysLeft(left)}
                </span>
              )}
            </span>
          );
        },
      },
      {
        id: 'status',
        header: d.colStatus,
        cell: ({ row }) => {
          const s = row.original.overdue ? 'overdue' : row.original.status;
          return (
            <span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-meta font-semibold', STATUS_PILL[s])} data-part="status">
              {d.status[s]}
            </span>
          );
        },
      },
      {
        id: 'view',
        header: () => <span className="sr-only">{d.view}</span>,
        cell: ({ row }) => (
          <Button size="sm" variant="secondary" aria-pressed={chosen === row.original.id} data-part="view" onClick={() => setChosen(chosen === row.original.id ? null : row.original.id)}>
            <Eye aria-hidden="true" className="size-4" />
            {d.view}
          </Button>
        ),
      },
    ],
    [d, locale, seat, chosen],
  );

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: seat === 'platform' ? 'platform tenants' : d.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? d.offline : d.failed, wrote: 'nothing', traceId: `data-requests-${failure}`, onRetry: load }
        : list === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen={`data-requests-${seat}`}>
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{seat === 'platform' ? d.platformTitle : d.schoolTitle}</h1>
        <p className="ais-type-body m-0 max-w-3xl text-muted-foreground">{seat === 'platform' ? d.platformLead : d.schoolLead}</p>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="requests-message">
          {message}
        </p>
      ) : null}
      <Screen
        status={status}
        skeleton={
          <Card pad="default" aria-hidden="true" data-skeleton="data-requests">
            <Skeleton style={{ width: '50%', height: 22 }} />
          </Card>
        }
      >
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-[20px] border border-[#E9D5FF] bg-[#FAF5FF] p-5" data-part="explain">
            <h2 className="m-0 text-[16px] font-bold text-[#581C87]">{d.explainTitle}</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {(['access', 'correct', 'erase'] as const).map((k) => (
                <div key={k} className="flex items-start gap-3 rounded-2xl bg-white p-3" data-explain={k}>
                  <span aria-hidden="true" className={cn('flex size-9 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-4', KIND_LOOK[k].tone)}>
                    <Icon name={KIND_LOOK[k].icon} />
                  </span>
                  <span className="text-meta text-foreground">{d.explain[k]}</span>
                </div>
              ))}
            </div>
            <p className="m-0 text-meta font-semibold text-[#6B21A8]">{d.explainClock}</p>
          </section>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {(
              [
                ['open', d.counts.open, String(counts.open), 'from-[#38BDF8] to-[#0A66FF]', 'calendar'],
                ['due-soon', d.dueSoon, String(counts.dueSoon), 'from-[#F59E0B] to-[#C2410C]', 'calendar'],
                ['overdue', d.counts.overdue, String(counts.overdue), 'from-[#F43F5E] to-[#BE123C]', 'risk'],
                ['done', d.counts.done, String(counts.done), 'from-[#22C55E] to-[#15803D]', 'review'],
                ['refused', d.refusedCount, String(counts.refused), 'from-[#94A3B8] to-[#475569]', 'consent'],
                ['average', d.averageDays, d.averageDaysValue(counts.averageDays), 'from-[#A855F7] to-[#7E22CE]', 'pulse'],
              ] as const
            ).map(([k, label, n, tone, icon]) => (
              <div key={k} className="flex items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-count={k}>
                <span aria-hidden="true" className={cn('flex size-10 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', tone)}>
                  <Icon name={icon} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-meta font-semibold text-muted-foreground">{label}</span>
                  <span className="text-[22px] font-extrabold leading-tight tabular-nums text-foreground">{n}</span>
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-3" data-part="toolbar">
            <div className="flex flex-wrap items-center gap-2">
              <SearchBox value={search} onChange={setSearch} label={d.listSearch} />
              {seat === 'platform' ? (
                <Select className="w-52" label={d.colSchool} placeholder={d.schoolAll} clearable value={school} onChange={setSchool} options={schools} />
              ) : null}
              <span className="flex items-center gap-2" data-part="day-range">
                <DatePicker className="w-40" label={d.raisedFrom} placeholder={d.raisedFrom} locale={locale} value={from} onChange={(v) => { setFrom(v); if (to && v > to) setTo(''); }} />
                <DatePicker className="w-40" label={d.raisedTo} placeholder={d.raisedTo} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-part="filters">
              <FilterPills label={d.colStatus} value={filter} onChange={setFilter} options={(['open', 'overdue', 'closed', 'all'] as const).map((f) => ({ key: f, label: d.filters[f] }))} />
              <FilterPills
                label={d.colKind}
                attr="data-kind-filter"
                value={kind}
                onChange={setKind}
                options={(['any', 'access', 'correct', 'erase'] as const).map((k) => ({ key: k, label: k === 'any' ? d.kindAll : d.kinds[k] }))}
              />
            </div>
          </div>

          {(list ?? []).length === 0 ? (
            <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
              {d.none}
            </p>
          ) : matching.length === 0 ? (
            <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="no-match">
              {d.noMatch}
            </p>
          ) : (
            <DataTable label={seat === 'platform' ? d.platformTitle : d.schoolTitle} columns={columns} data={shown} pager={pager} rowData={(r) => ({ 'data-request': r.id })} />
          )}

          {picked ? (
            <RequestDetail
              key={picked.id}
              request={picked}
              t={t}
              source={seat === 'school' ? source : undefined}
              onChanged={(said) => {
                setMessage(said);
                load();
              }}
            />
          ) : null}
        </div>
      </Screen>
    </div>
  );
}

/** One request's whole story: who asked what, the clock, the answer, and - for the school - the actions. */
function RequestDetail({
  request: r,
  t,
  source,
  onChanged,
}: {
  request: DataRequest;
  t: Strings;
  source?: DataRequestsSource | undefined;
  onChanged: (said: string) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const d = t.dataRequests;
  const [closing, setClosing] = useState<'done' | 'refused' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const look = KIND_LOOK[r.kind];
  const open = isOpen(r);
  const shownStatus = r.overdue ? 'overdue' : r.status;
  const act = async (status: Outcome, answer?: string) => {
    if (!source?.answer) return;
    if (status !== 'in_progress' && (answer ?? '').trim().length < 3) return setRefused(d.problems.answer);
    if (isOffline()) return setRefused(d.offline);
    setBusy(true);
    setRefused(null);
    try {
      await source.answer(r.id, status, answer?.trim());
      onChanged(d.saved);
    } catch (error) {
      if (error instanceof RequestsError && error.status === 409) onChanged(d.stale);
      else setRefused(d.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-part="detail" data-detail={r.id}>
      <div className="flex flex-wrap items-start gap-3">
        <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', look.tone)}>
          <Icon name={look.icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[16px] font-bold text-foreground">{d.kinds[r.kind]}</span>
            <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', STATUS_PILL[shownStatus])}>{d.status[shownStatus]}</span>
            {r.schoolName ? <span className="rounded-full bg-[#E0EAFF] px-2.5 py-0.5 text-meta font-semibold text-[#1D4ED8]">{r.schoolName}</span> : null}
          </span>
          <span className="text-body text-foreground">
            {d.about(r.studentName)}, {d.by(r.requestedBy)}
          </span>
          <span className="text-meta text-muted-foreground" data-part="timeline">
            {d.timeline(day(r.createdAt, locale), day(r.dueAt, locale), r.resolvedAt ? day(r.resolvedAt, locale) : null)}
          </span>
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-2xl bg-[#F6F8FC] p-3">
          <span className="text-meta font-semibold text-muted-foreground">{d.detailAsked}</span>
          <span className="text-body italic text-foreground">{r.details ? `“${r.details}”` : '-'}</span>
        </div>
        <div className="flex flex-col gap-1 rounded-2xl bg-[#F0FDF4] p-3" data-part="answer">
          <span className="text-meta font-semibold text-muted-foreground">{d.detailAnswer}</span>
          <span className={cn('text-body', r.answer ? 'text-[#15803D]' : 'text-muted-foreground')}>{r.answer ?? d.noAnswerYet}</span>
        </div>
      </div>
      {source?.answer && open ? (
        closing ? (
          <div className="flex flex-col gap-2 rounded-2xl bg-[#F6F8FC] p-3">
            <Textarea rows={2} maxLength={1000} value={text} placeholder={d.answerHint} aria-label={d.answer} data-field="answer" onChange={(e) => setText(e.target.value)} />
            <span className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setClosing(null)}>
                {d.cancel}
              </Button>
              <Button size="sm" variant={closing === 'refused' ? 'destructive' : 'default'} disabled={busy} data-part="confirm" onClick={() => void act(closing, text)}>
                {closing === 'done' ? d.done : d.refuse}
              </Button>
            </span>
          </div>
        ) : (
          <span className="flex flex-wrap gap-2 border-t border-dashed border-border pt-3">
            {r.status === 'open' ? (
              <Button size="sm" variant="secondary" disabled={busy} data-part="start" onClick={() => void act('in_progress')}>
                {d.start}
              </Button>
            ) : null}
            <Button size="sm" disabled={busy} data-part="mark-done" onClick={() => setClosing('done')}>
              {d.done}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} data-part="refuse" onClick={() => setClosing('refused')}>
              {d.refuse}
            </Button>
          </span>
        )
      ) : null}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
    </section>
  );
}
