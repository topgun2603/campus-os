import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, CardDescription, CardTitle, DateInput, Input, Label } from '../ui/index.js';
import { DataTable, type Column } from '../ui/data-table.js';
import { useStrings } from '../i18n/context.js';
import { TransportError, type PreTripCheckView, type PreTripList, type TransportSource } from './transport.source.js';

const PAGE_SIZE = 25;

/** Local midnight's date, as a date field writes it. */
const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const KEY_SAFE = /[^a-z0-9]+/g;
const keyOf = (label: string): string => label.toLowerCase().replace(KEY_SAFE, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/**
 * The pre-trip check on the transport desk (S4-TRA-06): what failed, how each item
 * has fared over a date range, and the school's own list. A failed item never
 * stopped the bus, so this is where somebody decides what to do about it.
 */
export function PreTripTab({
  source,
  can,
  onChanged,
}: {
  source: TransportSource;
  can: boolean;
  onChanged: (message: string) => void;
}) {
  const t = useStrings().transport.preTrip;
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 7 * 86_400_000)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [failedOnly, setFailedOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PreTripList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setFailure(null);
    source
      .preTripChecks({ from, to, failedOnly, page, pageSize: PAGE_SIZE })
      .then((list) => {
        if (live) setData(list);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof TransportError && error.status === 403 ? t.noAccess : t.failed);
      });
    return () => {
      live = false;
    };
  }, [source, from, to, failedOnly, page, t]);

  const columns = useMemo<Column<PreTripCheckView>[]>(
    () => [
      {
        id: 'when',
        header: t.colWhen,
        cell: ({ row }) => new Date(row.original.checkedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
      },
      {
        id: 'route',
        header: t.colRoute,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="font-bold">{row.original.routeCode}</span>
            {row.original.vehicle ? <span className="text-caption text-muted-foreground">{row.original.vehicle}</span> : null}
          </span>
        ),
      },
      { id: 'by', header: t.colBy, cell: ({ row }) => row.original.checkedBy },
      {
        id: 'photo',
        header: t.colPhoto,
        cell: ({ row }) =>
          row.original.hasPhoto ? (
            <Button
              size="sm"
              variant="secondary"
              data-action="open-photo"
              onClick={() => {
                source.openPreTripPhoto(row.original.id).catch(() => setFailure(t.failed));
              }}
            >
              {t.openPhoto}
            </Button>
          ) : (
            <span className="text-muted-foreground">{t.noPhoto}</span>
          ),
      },
      {
        id: 'result',
        header: t.colResult,
        cell: ({ row }) => {
          const failed = row.original.results.filter((r) => !r.passed);
          if (failed.length === 0) return <Badge tone="paid">{t.allPassed}</Badge>;
          return (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {failed.map((f) => (
                <li key={f.key}>
                  <Badge tone="highRisk">{f.label}</Badge>
                  {f.note ? <span className="ml-2 text-body text-muted-foreground">{f.note}</span> : null}
                </li>
              ))}
            </ul>
          );
        },
      },
    ],
    [t, source],
  );

  const moved = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  return (
    <div className="flex flex-col gap-4" data-view="pre-trip">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="pre-trip-from">{t.from}</Label>
          <DateInput id="pre-trip-from" value={from} onChange={moved(setFrom)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pre-trip-to">{t.to}</Label>
          <DateInput id="pre-trip-to" value={to} onChange={moved(setTo)} />
        </div>
        <Button
          size="sm"
          variant={failedOnly ? 'default' : 'secondary'}
          aria-pressed={failedOnly}
          data-action="failed-only"
          onClick={() => {
            setFailedOnly(!failedOnly);
            setPage(1);
          }}
        >
          {t.failedOnly}
        </Button>
      </div>

      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}

      {data && data.byItem.length > 0 ? (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3" aria-label={t.byItem}>
          {data.byItem.map((item) => (
            <li key={item.key}>
              <Card className="p-4" data-item={item.key}>
                <CardTitle className="text-row-title">{item.label}</CardTitle>
                <CardDescription>
                  {item.failed > 0 ? <span className="font-bold text-destructive">{t.failedCount(item.failed)}</span> : null}
                  {item.failed > 0 ? ' · ' : null}
                  {t.passedCount(item.passed)}
                </CardDescription>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      {data && data.total === 0 && !failure ? (
        <Card className="p-6 text-center" data-state="empty">
          <CardTitle>{failedOnly ? t.emptyFailed : t.empty}</CardTitle>
          <CardDescription>{failedOnly ? t.emptyFailedLead : t.emptyLead}</CardDescription>
        </Card>
      ) : (
        <DataTable
          label={t.heading}
          columns={columns}
          data={data?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onPage: setPage }}
        />
      )}

      {can ? <ListEditor source={source} onChanged={onChanged} /> : null}
    </div>
  );
}

/** The school's own list. Whatever is saved here is what the crew's phones ask next. */
function ListEditor({ source, onChanged }: { source: TransportSource; onChanged: (message: string) => void }) {
  const t = useStrings().transport.preTrip;
  const [items, setItems] = useState<{ key: string; label: string }[] | null>(null);
  const [isPreset, setIsPreset] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(() => {
    source
      .preTripItems()
      .then((list) => {
        setItems(list.items);
        setIsPreset(list.isPreset);
      })
      .catch(() => setFailure(t.failed));
  }, [source, t]);
  useEffect(load, [load]);

  if (!items) return null;

  const add = () => {
    const label = draft.trim();
    const key = keyOf(label);
    if (!label || !key) return;
    if (items.some((i) => i.key === key)) {
      setFailure(t.duplicate);
      return;
    }
    setFailure(null);
    setItems([...items, { key, label }]);
    setDraft('');
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const saved = await source.setPreTripItems(items);
      setItems(saved.items);
      setIsPreset(saved.isPreset);
      onChanged(t.saved);
    } catch (error) {
      setFailure(error instanceof TransportError && error.said ? error.said : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3 p-4" data-view="pre-trip-list">
      <CardTitle>{t.listHeading}</CardTitle>
      <CardDescription>{isPreset ? t.listPreset : t.listOwn}</CardDescription>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((item, i) => (
          <li key={item.key} className="flex items-center gap-2">
            <Input
              aria-label={t.itemLabel(i + 1)}
              value={item.label}
              maxLength={120}
              onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <Button size="sm" variant="secondary" disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))}>
              {t.remove}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Input aria-label={t.addLabel} value={draft} maxLength={120} placeholder={t.addPlaceholder} onChange={(e) => setDraft(e.target.value)} />
        <Button size="sm" variant="secondary" data-action="add-item" disabled={!draft.trim()} onClick={add}>
          {t.add}
        </Button>
      </div>
      {failure ? (
        <p role="alert" className="m-0 text-body text-destructive">
          {failure}
        </p>
      ) : null}
      <div>
        <Button size="sm" data-action="save-list" disabled={busy} onClick={() => void save()}>
          {busy ? t.saving : t.save}
        </Button>
      </div>
    </Card>
  );
}
