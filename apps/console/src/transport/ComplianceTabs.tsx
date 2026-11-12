import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, CardDescription, CardTitle, DateInput, Field, Input, Label, Select } from '../ui/index.js';
import { DataTable, type Column } from '../ui/data-table.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useStrings } from '../i18n/context.js';
import {
  TransportError,
  type LogEntry,
  type LogKind,
  type PaperList,
  type PaperRow,
  type PaperState,
  type PaperSubject,
  type TransportSource,
  type VehicleLog,
  type VehicleView,
} from './transport.source.js';

const PAGE_SIZE = 25;

const STATE_TONE: Record<PaperState, 'highRisk' | 'pending' | 'skipped' | 'paid'> = {
  expired: 'highRisk',
  due_soon: 'pending',
  missing: 'skipped',
  ok: 'paid',
};

const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const rupees = (paise: number): string =>
  (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: paise % 100 === 0 ? 0 : 2 });

/**
 * The compliance register (S4-TRA-08): every paper each bus and crew member should
 * have, worst first, including the ones nobody has recorded. An expired paper never
 * stops a bus here. It is flagged, and the school decides.
 */
export function PapersTab({
  source,
  can,
  onChanged,
}: {
  source: TransportSource;
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings().transport.papers;
  const [subject, setSubject] = useState<PaperSubject | null>(null);
  const [state, setState] = useState<PaperState | null>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaperList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [editing, setEditing] = useState<PaperRow | null>(null);
  const [opening, setOpening] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setFailure(null);
    source
      .papers({ subject, state, q, page, pageSize: PAGE_SIZE })
      .then((list) => {
        if (live) setData(list);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof TransportError && error.status === 403 ? t.noAccess : t.failed);
      });
    return () => {
      live = false;
    };
  }, [source, subject, state, q, page, t]);
  useEffect(load, [load]);

  const columns = useMemo<Column<PaperRow>[]>(
    () => [
      { id: 'who', header: t.colWho, cell: ({ row }) => <span className="font-bold">{row.original.subjectName}</span> },
      { id: 'paper', header: t.colPaper, cell: ({ row }) => t.names[row.original.paper] },
      { id: 'number', header: t.colNumber, cell: ({ row }) => row.original.number ?? '' },
      { id: 'expires', header: t.colExpires, cell: ({ row }) => row.original.expiresOn ?? '' },
      { id: 'state', header: t.colState, cell: ({ row }) => <Badge tone={STATE_TONE[row.original.state]}>{t.states[row.original.state]}</Badge> },
      {
        id: 'scan',
        header: t.colScan,
        cell: ({ row }) =>
          row.original.hasScan && row.original.paperId ? (
            <Button
              size="sm"
              variant="secondary"
              data-action="open-scan"
              disabled={opening}
              onClick={() => {
                setOpening(true);
                source
                  .openPaperScan(row.original.paperId as string)
                  .catch(() => setFailure(t.failed))
                  .finally(() => setOpening(false));
              }}
            >
              {t.open}
            </Button>
          ) : (
            <span className="text-muted-foreground">{t.noScan}</span>
          ),
      },
      {
        id: 'act',
        header: '',
        cell: ({ row }) =>
          can ? (
            <Button
              size="sm"
              variant={row.original.state === 'ok' ? 'secondary' : 'default'}
              data-action="edit-paper"
              onClick={() => setEditing(row.original)}
            >
              {row.original.paperId ? t.update : t.record}
            </Button>
          ) : null,
      },
    ],
    [t, can, source, opening],
  );

  const toggleState = (next: PaperState) => {
    setState(state === next ? null : next);
    setPage(1);
  };
  const cards: readonly { key: PaperState; label: string; count: number }[] = [
    { key: 'expired', label: t.expired, count: data?.counts.expired ?? 0 },
    { key: 'due_soon', label: t.dueSoon, count: data?.counts.dueSoon ?? 0 },
    { key: 'missing', label: t.missing, count: data?.counts.missing ?? 0 },
  ];

  return (
    <div className="flex flex-col gap-4" data-view="papers">
      <p className="m-0 text-body text-muted-foreground">{t.lead}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            className="rounded-card text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
            aria-pressed={state === card.key}
            data-count={card.key}
            onClick={() => toggleState(card.key)}
          >
            <Card className={`p-4 ${state === card.key ? 'border-primary' : ''}`}>
              <CardDescription>{card.label}</CardDescription>
              <CardTitle className={card.key === 'expired' && card.count > 0 ? 'text-destructive' : ''}>{card.count}</CardTitle>
            </Card>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="papers-search">{t.search}</Label>
          <Input
            id="papers-search"
            value={q}
            maxLength={60}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.colWho}>
          {([
            [null, t.everyone],
            ['vehicle', t.vehicles],
            ['crew', t.crew],
          ] as const).map(([value, name]) => (
            <Button
              key={name}
              size="sm"
              variant={subject === value ? 'default' : 'secondary'}
              aria-pressed={subject === value}
              onClick={() => {
                setSubject(value);
                setPage(1);
              }}
            >
              {name}
            </Button>
          ))}
        </div>
        {state ? (
          <Button size="sm" variant="secondary" data-action="show-all" onClick={() => toggleState(state)}>
            {t.showAll}
          </Button>
        ) : null}
      </div>

      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}

      {editing ? (
        <PaperEditor
          key={`${editing.subjectId}:${editing.paper}`}
          source={source}
          row={editing}
          onDone={(message) => {
            setEditing(null);
            onChanged(message);
            load();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}

      {data && data.total === 0 && !failure ? (
        <Card className="p-6 text-center" data-state="empty">
          <CardTitle>{t.empty}</CardTitle>
          <CardDescription>{t.emptyLead}</CardDescription>
        </Card>
      ) : (
        <DataTable
          label={t.colPaper}
          columns={columns}
          data={data?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onPage: setPage }}
        />
      )}
    </div>
  );
}

function PaperEditor({
  source,
  row,
  onDone,
  onCancel,
}: {
  source: TransportSource;
  row: PaperRow;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const all = useStrings();
  const t = all.transport.papers;
  const [number, setNumber] = useState(row.number ?? '');
  const [expiresOn, setExpiresOn] = useState(row.expiresOn ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const name = t.names[row.paper];

  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const saved = await source.setPaper({
        subject: row.subject,
        subjectId: row.subjectId,
        paper: row.paper,
        ...(number.trim() ? { number: number.trim() } : {}),
        expiresOn,
      });
      if (file && saved.paperId) {
        try {
          await source.setPaperScan(saved.paperId, file);
        } catch (error) {
          // The dates are in. Say so, and leave the form open for the scan alone.
          setFailure(error instanceof TransportError && error.said ? `${t.savedNoScan} ${error.said}` : t.savedNoScan);
          return;
        }
      }
      onDone(t.saved(name, row.subjectName));
    } catch (error) {
      setFailure(error instanceof TransportError && error.said ? error.said : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      onClose={onCancel}
      name="paper"
      width={720}
      title={t.editHeading(name, row.subjectName)}
      description={all.formDialogs.paperEdit}
    >
    <div className="flex flex-col gap-5" data-part="paper-editor">
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={t.number}>
          <Input id="paper-number" value={number} maxLength={60} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-1">
          <Label htmlFor="paper-expires">{t.expires}</Label>
          <DateInput id="paper-expires" value={expiresOn} onChange={setExpiresOn} />
        </div>
        <Field label={t.scan} hint={t.scanHint}>
          <input
            id="paper-scan"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
      </div>
      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="sm" data-action="save-paper" disabled={busy || !expiresOn} onClick={() => void save()}>
          {t.save}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
    </FormDialog>
  );
}

/** One bus's readings, fuel and services, with what they add up to over the dates chosen. */
export function VehicleLogTab({
  source,
  vehicles,
  can,
  onChanged,
}: {
  source: TransportSource;
  vehicles: readonly VehicleView[];
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings().transport.fleetLog;
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? '');
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 90 * 86_400_000)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<VehicleLog | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!vehicleId) return undefined;
    let live = true;
    setFailure(null);
    source
      .vehicleLog(vehicleId, { from, to, page, pageSize: PAGE_SIZE })
      .then((log) => {
        if (live) setData(log);
      })
      .catch(() => {
        if (live) setFailure(t.failed);
      });
    return () => {
      live = false;
    };
  }, [source, vehicleId, from, to, page, t]);
  useEffect(load, [load]);

  const columns = useMemo<Column<LogEntry>[]>(
    () => [
      { id: 'date', header: t.colDate, cell: ({ row }) => row.original.onDate },
      { id: 'kind', header: t.colKind, cell: ({ row }) => <Badge tone={row.original.kind === 'service' ? 'selected' : 'read'}>{t.kinds[row.original.kind]}</Badge> },
      { id: 'km', header: t.colOdometer, cell: ({ row }) => t.kmValue(row.original.odometerKm) },
      {
        id: 'detail',
        header: t.colDetail,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            {row.original.litres !== null ? <span>{t.litresValue(row.original.litres)}</span> : null}
            {row.original.note ? <span>{row.original.note}</span> : null}
            {row.original.nextServiceOn || row.original.nextServiceKm !== null ? (
              <span className="text-caption text-muted-foreground">
                {t.nextService}: {[row.original.nextServiceOn, row.original.nextServiceKm !== null ? t.kmValue(row.original.nextServiceKm) : null].filter(Boolean).join(' · ')}
              </span>
            ) : null}
          </span>
        ),
      },
      { id: 'cost', header: t.colCost, cell: ({ row }) => (row.original.costPaise !== null ? rupees(row.original.costPaise) : '') },
      { id: 'by', header: t.colBy, cell: ({ row }) => row.original.recordedBy },
    ],
    [t],
  );

  if (vehicles.length === 0) {
    return (
      <Card className="p-6 text-center" data-state="empty">
        <CardTitle>{t.noVehicles}</CardTitle>
      </Card>
    );
  }

  const summary = data?.summary;
  const next = summary ? [summary.nextServiceOn, summary.nextServiceKm !== null ? t.kmValue(summary.nextServiceKm) : null].filter(Boolean).join(' · ') : '';
  const moved = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  return (
    <div className="flex flex-col gap-4" data-view="fleet-log">
      <p className="m-0 text-body text-muted-foreground">{t.lead}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="log-vehicle">{t.vehicle}</Label>
          <Select
            id="log-vehicle"
            label={t.vehicle}
            className="w-auto min-w-40"
            value={vehicleId}
            onChange={moved(setVehicleId)}
            options={vehicles.map((v) => ({ value: v.id, label: v.registrationNo }))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="log-from">{t.from}</Label>
          <DateInput id="log-from" value={from} onChange={moved(setFrom)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="log-to">{t.to}</Label>
          <DateInput id="log-to" value={to} onChange={moved(setTo)} />
        </div>
      </div>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-part="log-summary">
          <Card className="p-4">
            <CardDescription>{t.km}</CardDescription>
            <CardTitle>{t.kmValue(summary.km)}</CardTitle>
            <CardDescription>
              {t.lastReading}: {summary.lastOdometerKm !== null ? t.kmValue(summary.lastOdometerKm) : t.noService}
            </CardDescription>
          </Card>
          <Card className="p-4">
            <CardDescription>{t.cost}</CardDescription>
            <CardTitle>{rupees(summary.costPaise)}</CardTitle>
            <CardDescription>
              {t.fuel}: {t.litresValue(summary.litres)}
            </CardDescription>
          </Card>
          <Card className="p-4" data-part="cost-per-km">
            <CardDescription>{t.perKm}</CardDescription>
            <CardTitle>{summary.costPerKmPaise !== null ? rupees(summary.costPerKmPaise) : t.noDistance}</CardTitle>
          </Card>
          <Card className="p-4" data-part="next-service">
            <CardDescription>{t.nextService}</CardDescription>
            <CardTitle>{next || t.noService}</CardTitle>
            {summary.serviceDue ? <Badge tone="highRisk">{t.serviceDue}</Badge> : null}
          </Card>
        </div>
      ) : null}

      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}

      {can ? (
        <EntryForm
          source={source}
          vehicleId={vehicleId}
          onAdded={() => {
            onChanged(t.added);
            load();
          }}
        />
      ) : null}

      {data && data.total === 0 && !failure ? (
        <Card className="p-6 text-center" data-state="empty">
          <CardTitle>{t.empty}</CardTitle>
          <CardDescription>{t.emptyLead}</CardDescription>
        </Card>
      ) : (
        <DataTable
          label={t.vehicle}
          columns={columns}
          data={data?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onPage: setPage }}
        />
      )}
    </div>
  );
}

function EntryForm({ source, vehicleId, onAdded }: { source: TransportSource; vehicleId: string; onAdded: () => void }) {
  const t = useStrings().transport.fleetLog;
  const [kind, setKind] = useState<LogKind>('odometer');
  const [onDate, setOnDate] = useState(() => isoDay(new Date()));
  const [km, setKm] = useState('');
  const [litres, setLitres] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [nextOn, setNextOn] = useState('');
  const [nextKm, setNextKm] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const add = async () => {
    const odometerKm = Number(km);
    const fuel = Number(litres);
    const money = Number(amount);
    const nextReading = Number(nextKm);
    if (
      !Number.isInteger(odometerKm) || odometerKm < 0 || !km.trim() ||
      (kind === 'fuel' && !(fuel > 0)) ||
      (amount.trim() !== '' && !(money >= 0)) ||
      (nextKm.trim() !== '' && !Number.isInteger(nextReading))
    ) {
      setFailure(t.badNumber);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await source.addLogEntry(vehicleId, {
        kind,
        onDate,
        odometerKm,
        ...(kind === 'fuel' ? { litres: fuel } : {}),
        ...(amount.trim() ? { costPaise: Math.round(money * 100) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(kind === 'service' && nextOn ? { nextServiceOn: nextOn } : {}),
        ...(kind === 'service' && nextKm.trim() ? { nextServiceKm: nextReading } : {}),
      });
      setKm('');
      setLitres('');
      setAmount('');
      setNote('');
      setNextOn('');
      setNextKm('');
      onAdded();
    } catch (error) {
      setFailure(error instanceof TransportError && error.said ? error.said : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3 p-4" data-part="log-form">
      <CardTitle>{t.add}</CardTitle>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="log-kind">{t.kind}</Label>
          <Select
            id="log-kind"
            label={t.kind}
            value={kind}
            onChange={(v) => setKind(v as LogKind)}
            options={(['odometer', 'fuel', 'service'] as const).map((k) => ({ value: k, label: t.kinds[k] }))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="log-date">{t.date}</Label>
          <DateInput id="log-date" value={onDate} onChange={setOnDate} />
        </div>
        <Field label={t.odometer}>
          <Input id="log-km" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
        </Field>
        {kind === 'fuel' ? (
          <Field label={t.litres}>
            <Input id="log-litres" inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} />
          </Field>
        ) : null}
        {kind !== 'odometer' ? (
          <Field label={t.amount}>
            <Input id="log-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        ) : null}
        {kind === 'service' ? (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="log-next-on">{t.nextOn}</Label>
              <DateInput id="log-next-on" value={nextOn} onChange={setNextOn} />
            </div>
            <Field label={t.nextKm}>
              <Input id="log-next-km" inputMode="numeric" value={nextKm} onChange={(e) => setNextKm(e.target.value)} />
            </Field>
          </>
        ) : null}
        <Field label={t.note}>
          <Input id="log-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}
      <div>
        <Button size="sm" data-action="add-entry" disabled={busy} onClick={() => void add()}>
          {t.add}
        </Button>
      </div>
    </Card>
  );
}
