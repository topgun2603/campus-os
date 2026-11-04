import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, CardDescription, CardTitle, DateInput, Input, Label, Textarea } from '../ui/index.js';
import { DataTable, type Column } from '../ui/data-table.js';
import { useStrings } from '../i18n/context.js';
import {
  TransportError,
  type DeskStopChange,
  type NotRidingList,
  type NotRidingRow,
  type StopChangeList,
  type StopChangeStatus,
  type TransportSource,
} from './transport.source.js';

const PAGE_SIZE = 25;
const NOT_RIDING_PAGE_SIZE = 10;

const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Monday 1, as the API counts, in the reader's language. */
const weekdayName = (day: number): string =>
  new Date(Date.UTC(2024, 0, day)).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });

const STATUS_TONE: Record<StopChangeStatus, 'pending' | 'paid' | 'highRisk' | 'skipped'> = {
  pending: 'pending',
  approved: 'paid',
  rejected: 'highRisk',
  withdrawn: 'skipped',
  ended: 'skipped',
};

/**
 * What parents have told the bus (S4-TRA-07). A stop change waits here for a person,
 * with the seats left on the route asked for. Not riding needs nobody, so its table
 * is only for looking: it took effect when the parent said so.
 */
export function RequestsTab({
  source,
  can,
  onChanged,
}: {
  source: TransportSource;
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings().transport.requests;
  const [status, setStatus] = useState<StopChangeStatus | null>('pending');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<StopChangeList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [declining, setDeclining] = useState<DeskStopChange | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setFailure(null);
    source
      .stopChanges({ status, from, to, page, pageSize: PAGE_SIZE })
      .then((list) => {
        if (live) setData(list);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof TransportError && error.status === 403 ? t.noAccess : t.failed);
      });
    return () => {
      live = false;
    };
  }, [source, status, from, to, page, t]);
  useEffect(load, [load]);

  const decide = useCallback(
    async (act: () => Promise<DeskStopChange>, message: (change: DeskStopChange) => string) => {
      setBusy(true);
      setFailure(null);
      try {
        const change = await act();
        setDeclining(null);
        setReason('');
        onChanged(message(change));
        load();
      } catch (error) {
        setFailure(error instanceof TransportError && error.said ? error.said : t.failed);
      } finally {
        setBusy(false);
      }
    },
    [load, onChanged, t],
  );

  const columns = useMemo<Column<DeskStopChange>[]>(
    () => [
      {
        id: 'pupil',
        header: t.colPupil,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="font-bold">{row.original.studentName}</span>
            <span className="text-caption text-muted-foreground">{t.askedBy(row.original.requestedBy)}</span>
          </span>
        ),
      },
      {
        id: 'move',
        header: t.colMove,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="text-muted-foreground">
              {row.original.fromRouteCode}, {row.original.fromStopName}
            </span>
            <span className="font-bold">
              {row.original.toRouteCode}, {row.original.toStopName}
            </span>
          </span>
        ),
      },
      {
        id: 'when',
        header: t.colWhen,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span>
              {row.original.weekdays
                ? t.everyWeek(row.original.weekdays.map(weekdayName).join(', '))
                : t.fromDate}
            </span>
            <span className="text-caption text-muted-foreground">{row.original.effectiveFrom}</span>
          </span>
        ),
      },
      {
        id: 'seats',
        header: t.colSeats,
        cell: ({ row }) =>
          row.original.seatsLeft === null ? (
            <span className="text-muted-foreground">{t.noBus}</span>
          ) : (
            <Badge tone={row.original.seatsLeft > 0 ? 'paid' : 'highRisk'}>{t.seats(row.original.seatsLeft)}</Badge>
          ),
      },
      {
        id: 'said',
        header: t.colReason,
        cell: ({ row }) => row.original.decisionReason ?? row.original.reason ?? '',
      },
      {
        id: 'status',
        header: t.colStatus,
        cell: ({ row }) => {
          const change = row.original;
          if (can && change.status === 'pending') {
            return (
              <span className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  data-action="approve"
                  disabled={busy}
                  onClick={() => void decide(() => source.approveStopChange(change.id), (c) => t.approved(c.studentName))}
                >
                  {t.approve}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  data-action="decline"
                  disabled={busy}
                  onClick={() => {
                    setDeclining(change);
                    setReason('');
                  }}
                >
                  {t.decline}
                </Button>
              </span>
            );
          }
          if (can && change.status === 'approved' && change.kind === 'recurring') {
            return (
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone={STATUS_TONE[change.status]}>{t.status[change.status]}</Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  data-action="end-weekly"
                  disabled={busy}
                  onClick={() => void decide(() => source.endStopChange(change.id), (c) => t.ended(c.studentName))}
                >
                  {t.end}
                </Button>
              </span>
            );
          }
          return <Badge tone={STATUS_TONE[change.status]}>{t.status[change.status]}</Badge>;
        },
      },
    ],
    [t, can, busy, decide, source],
  );

  const moved = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  const chooseStatus = (next: StopChangeStatus | null) => {
    setStatus(next);
    setPage(1);
  };

  return (
    <div className="flex flex-col gap-4" data-view="requests">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4" data-part="waiting">
        <div className="flex flex-col gap-1">
          <CardTitle>{t.waiting(data?.pending ?? 0)}</CardTitle>
          <CardDescription>{t.lead}</CardDescription>
        </div>
      </Card>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.colStatus}>
          <Button size="sm" variant={status === 'pending' ? 'default' : 'secondary'} aria-pressed={status === 'pending'} data-action="only-waiting" onClick={() => chooseStatus('pending')}>
            {t.status.pending}
          </Button>
          <Button size="sm" variant={status === null ? 'default' : 'secondary'} aria-pressed={status === null} data-action="all-requests" onClick={() => chooseStatus(null)}>
            {t.all}
          </Button>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="requests-from">{t.from}</Label>
          <DateInput id="requests-from" value={from} onChange={moved(setFrom)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="requests-to">{t.to}</Label>
          <DateInput id="requests-to" value={to} onChange={moved(setTo)} />
        </div>
      </div>

      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}

      {declining ? (
        <Card className="flex flex-col gap-3 p-4" data-part="decline">
          <CardTitle>{t.declineHeading(declining.studentName)}</CardTitle>
          <CardDescription>{t.declineLead}</CardDescription>
          <Label htmlFor="decline-reason">{t.declineReason}</Label>
          <Textarea id="decline-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <Button
              size="sm"
              data-action="decline-confirm"
              disabled={busy || !reason.trim()}
              onClick={() => void decide(() => source.rejectStopChange(declining.id, reason.trim()), (c) => t.declined(c.studentName))}
            >
              {t.decline}
            </Button>
            <Button size="sm" variant="secondary" data-action="decline-cancel" disabled={busy} onClick={() => setDeclining(null)}>
              {t.keep}
            </Button>
          </div>
        </Card>
      ) : null}

      {data && data.total === 0 && !failure ? (
        <Card className="p-6 text-center" data-state="empty">
          <CardTitle>{status === 'pending' ? t.emptyWaiting : t.empty}</CardTitle>
          <CardDescription>{t.emptyLead}</CardDescription>
        </Card>
      ) : (
        <DataTable
          label={t.heading}
          columns={columns}
          data={data?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onPage: setPage }}
        />
      )}

      <NotRidingTable source={source} can={can} onChanged={onChanged} />
    </div>
  );
}

/** Who is off the bus. Today and the week ahead to begin with, and any range after that. */
function NotRidingTable({ source, can, onChanged }: { source: TransportSource; can: boolean; onChanged: (message: string) => void }) {
  const t = useStrings().transport.requests;
  const [from, setFrom] = useState(() => isoDay(new Date()));
  const [to, setTo] = useState(() => isoDay(new Date(Date.now() + 7 * 86_400_000)));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<NotRidingList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setFailure(null);
    source
      .notRiding({ from, to, page, pageSize: NOT_RIDING_PAGE_SIZE })
      .then((list) => {
        if (live) setData(list);
      })
      .catch(() => {
        if (live) setFailure(t.failed);
      });
    return () => {
      live = false;
    };
  }, [source, from, to, page, t]);
  useEffect(load, [load]);

  const callOff = useCallback(
    (row: NotRidingRow) => {
      setBusy(true);
      setFailure(null);
      source
        .cancelNotRiding(row.id)
        .then(() => {
          onChanged(t.ridingAfterAll(row.studentName));
          load();
        })
        .catch((error: unknown) => setFailure(error instanceof TransportError && error.said ? error.said : t.failed))
        .finally(() => setBusy(false));
    },
    [source, onChanged, load, t],
  );

  const columns = useMemo<Column<NotRidingRow>[]>(
    () => [
      {
        id: 'pupil',
        header: t.colPupil,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="font-bold">{row.original.studentName}</span>
            <span className="text-caption text-muted-foreground">{row.original.routeCode ?? ''}</span>
          </span>
        ),
      },
      {
        id: 'days',
        header: t.colDays,
        cell: ({ row }) => (row.original.from === row.original.to ? row.original.from : `${row.original.from} – ${row.original.to}`),
      },
      {
        id: 'session',
        header: t.colSession,
        cell: ({ row }) => (row.original.active ? <Badge tone="pending">{t.session[row.original.session]}</Badge> : <Badge tone="skipped">{t.calledOff}</Badge>),
      },
      { id: 'reason', header: t.colReason, cell: ({ row }) => row.original.reason ?? '' },
      { id: 'by', header: t.colBy, cell: ({ row }) => row.original.requestedBy },
      {
        id: 'act',
        header: '',
        cell: ({ row }) =>
          can && row.original.active && row.original.to >= isoDay(new Date()) ? (
            <Button size="sm" variant="secondary" data-action="call-off" disabled={busy} onClick={() => callOff(row.original)}>
              {t.callOff}
            </Button>
          ) : null,
      },
    ],
    [t, can, busy, callOff],
  );

  const moved = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  return (
    <Card className="flex flex-col gap-3 p-4" data-part="not-riding">
      <CardTitle>{t.notRidingHeading}</CardTitle>
      <CardDescription>{t.notRidingLead}</CardDescription>
      {can ? (
        <PhonedIn
          source={source}
          onDone={(name) => {
            onChanged(t.phonedSaved(name));
            load();
          }}
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="not-riding-from">{t.from}</Label>
          <DateInput id="not-riding-from" value={from} onChange={moved(setFrom)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="not-riding-to">{t.to}</Label>
          <DateInput id="not-riding-to" value={to} onChange={moved(setTo)} />
        </div>
      </div>
      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}
      {data && data.total === 0 && !failure ? (
        <p className="m-0 text-body text-muted-foreground" data-state="not-riding-empty">
          {t.notRidingEmpty}
        </p>
      ) : (
        <DataTable
          label={t.notRidingHeading}
          columns={columns}
          data={data?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: NOT_RIDING_PAGE_SIZE, total: data?.total ?? 0, onPage: setPage }}
        />
      )}
    </Card>
  );
}

/** A parent phoned instead of using the app. The same mark, and the trail says who took the call. */
function PhonedIn({ source, onDone }: { source: TransportSource; onDone: (name: string) => void }) {
  const t = useStrings().transport.requests;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<readonly { id: string; fullName: string; className?: string | null }[]>([]);
  const [pupil, setPupil] = useState<{ id: string; fullName: string } | null>(null);
  const [from, setFrom] = useState(() => isoDay(new Date()));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [session, setSession] = useState<'morning' | 'evening' | 'both'>('both');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // One key per pupil and dates, so pressing again after a dropped answer marks nothing new.
  const [sendKey, setSendKey] = useState(() => `phoned:${crypto.randomUUID()}`);

  useEffect(() => {
    if (pupil || q.trim().length < 2) {
      setFound([]);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      source
        .pupils(q.trim())
        .then((list) => {
          if (live) setFound(list);
        })
        .catch(() => {
          if (live) setFailure(t.failed);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, q, pupil, t]);

  const send = async () => {
    if (!pupil) return;
    setBusy(true);
    setFailure(null);
    try {
      await source.markNotRiding({
        idempotencyKey: sendKey,
        studentId: pupil.id,
        from,
        to,
        session,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      onDone(pupil.fullName);
      setPupil(null);
      setQ('');
      setReason('');
      setSendKey(`phoned:${crypto.randomUUID()}`);
    } catch (error) {
      setFailure(error instanceof TransportError && error.said ? error.said : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-inner border border-border p-3" data-part="phoned-in">
      <span className="text-body font-semibold">{t.phonedHeading}</span>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[240px] flex-col gap-1">
          <Label htmlFor="phoned-pupil">{t.phonedPupil}</Label>
          <Input
            id="phoned-pupil"
            value={pupil ? pupil.fullName : q}
            onChange={(e) => {
              setPupil(null);
              setQ(e.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="phoned-from">{t.phonedFrom}</Label>
          <DateInput id="phoned-from" value={from} onChange={setFrom} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="phoned-to">{t.phonedTo}</Label>
          <DateInput id="phoned-to" value={to} onChange={setTo} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="phoned-session">{t.colSession}</Label>
          <select
            id="phoned-session"
            className="h-10 rounded-control border border-input bg-card px-3 text-body"
            value={session}
            onChange={(e) => setSession(e.target.value as 'morning' | 'evening' | 'both')}
          >
            {(['both', 'morning', 'evening'] as const).map((s) => (
              <option key={s} value={s}>
                {t.session[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-[200px] flex-col gap-1">
          <Label htmlFor="phoned-reason">{t.colReason}</Label>
          <Input id="phoned-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </div>
        <Button size="sm" data-action="phoned-save" disabled={busy || !pupil || !from || !to} onClick={() => void send()}>
          {t.phonedSave}
        </Button>
      </div>
      {found.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={t.phonedPupil}>
          {found.map((p) => (
            <li key={p.id}>
              <Button
                size="sm"
                variant="secondary"
                data-action="phoned-pick"
                onClick={() => {
                  setPupil({ id: p.id, fullName: p.fullName });
                  setSendKey(`phoned:${crypto.randomUUID()}`);
                }}
              >
                {p.fullName}
                {p.className ? ` · ${p.className}` : ''}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="phoned-error">
          {failure}
        </p>
      ) : null}
    </div>
  );
}
