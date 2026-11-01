import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient, components } from '@ai-school/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Skeleton, Textarea } from '../ui/index.js';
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

const KIND_LOOK: Record<DataRequest['kind'], { icon: IconName; tone: string }> = {
  access: { icon: 'review', tone: 'from-[#38BDF8] to-[#0A66FF]' },
  correct: { icon: 'students', tone: 'from-[#F59E0B] to-[#C2410C]' },
  erase: { icon: 'consent', tone: 'from-[#F43F5E] to-[#BE123C]' },
};

type Filter = 'open' | 'overdue' | 'closed' | 'all';

export function DataRequestsScreen({ source, seat }: { source: DataRequestsSource; seat: 'platform' | 'school' }) {
  const t = useStrings();
  const { user } = useTenant();
  const d = t.dataRequests;
  const [list, setList] = useState<DataRequest[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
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

  const open = (r: DataRequest) => r.status === 'open' || r.status === 'in_progress';
  const shown = (list ?? []).filter(
    (r) => filter === 'all' || (filter === 'open' && open(r)) || (filter === 'overdue' && r.overdue) || (filter === 'closed' && !open(r)),
  );
  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: seat === 'platform' ? 'platform tenants' : d.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? d.offline : d.failed, wrote: 'nothing', traceId: `data-requests-${failure}`, onRetry: load }
        : list === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const counts = {
    open: (list ?? []).filter(open).length,
    overdue: (list ?? []).filter((r) => r.overdue).length,
    done: (list ?? []).filter((r) => !open(r)).length,
  };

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
          <div className="grid grid-cols-3 gap-4">
            {(
              [
                ['open', counts.open, 'from-[#38BDF8] to-[#0A66FF]', 'calendar'],
                ['overdue', counts.overdue, 'from-[#F43F5E] to-[#BE123C]', 'risk'],
                ['done', counts.done, 'from-[#22C55E] to-[#15803D]', 'review'],
              ] as const
            ).map(([k, n, tone, icon]) => (
              <div key={k} className="flex items-center gap-4 rounded-[20px] border border-border bg-card px-5 py-4 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-count={k}>
                <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', tone)}>
                  <Icon name={icon} />
                </span>
                <span className="flex-1 text-body font-semibold text-foreground">{d.counts[k]}</span>
                <span className="text-[28px] font-extrabold leading-none tabular-nums text-foreground">{n}</span>
              </div>
            ))}
          </div>
          <span className="flex flex-wrap gap-1.5" data-part="filters">
            {(['open', 'overdue', 'closed', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                data-filter={f}
                className={cn('rounded-full border px-3 py-1 text-meta font-semibold', filter === f ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-muted-foreground')}
                onClick={() => setFilter(f)}
              >
                {d.filters[f]}
              </button>
            ))}
          </span>
          {(list ?? []).length === 0 ? (
            <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
              {d.none}
            </p>
          ) : shown.length === 0 ? (
            <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="no-match">
              {d.noMatch}
            </p>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {shown.map((r) => (
                <RequestCard
                  key={r.id}
                  request={r}
                  t={t}
                  source={seat === 'school' ? source : undefined}
                  onChanged={(said) => {
                    setMessage(said);
                    load();
                  }}
                />
              ))}
            </ol>
          )}
        </div>
      </Screen>
    </div>
  );
}

function RequestCard({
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
  const open = r.status === 'open' || r.status === 'in_progress';
  const shown = r.overdue ? 'overdue' : r.status;
  const pill: Record<string, string> = {
    open: 'bg-[#E0EAFF] text-[#1D4ED8]',
    in_progress: 'bg-[#FEF3C7] text-[#92400E]',
    overdue: 'bg-[#FFE4E6] text-[#BE123C]',
    done: 'bg-[#DCFCE7] text-[#15803D]',
    refused: 'bg-muted text-muted-foreground',
  };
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
    <li className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-request={r.id}>
      <div className="flex flex-wrap items-start gap-3">
        <span aria-hidden="true" className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', look.tone)}>
          <Icon name={look.icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[16px] font-bold text-foreground">{d.kinds[r.kind]}</span>
            <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', pill[shown])} data-part="status">
              {d.status[shown]}
            </span>
            {r.schoolName ? <span className="rounded-full bg-[#E0EAFF] px-2.5 py-0.5 text-meta font-semibold text-[#1D4ED8]">{r.schoolName}</span> : null}
          </span>
          <span className="text-body text-foreground">
            {d.about(r.studentName)}, {d.by(r.requestedBy)}
          </span>
          {r.details ? <span className="w-fit rounded-xl bg-[#F6F8FC] px-3 py-1.5 text-meta italic text-foreground">“{r.details}”</span> : null}
          {r.answer ? <span className="text-meta text-[#15803D]">{r.answer}</span> : null}
        </span>
        <span className="flex-none text-meta tabular-nums text-muted-foreground">
          {r.resolvedAt ? d.closed(day(r.resolvedAt, locale)) : d.due(day(r.dueAt, locale))}
        </span>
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
    </li>
  );
}
