import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, ConfirmDelete, DataTable, FilterPills, SearchBox, Skeleton, usePaged, type Column } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { SupportError } from './support.source.js';
import { ModuleUsagePanel } from './ModuleUsagePanel.js';
import type { AdoptionComponent, AdoptionOverview, AdoptionSource, SchoolAdoption } from './support.source.js';

/**
 * Adoption health per school and the sandbox reset, /platform/adoption
 * (S4-PLT-02). The score and each of its four components come from the API,
 * which counts recorded rows over 30 days; nothing here estimates anything. A
 * component with nothing to measure says so rather than showing a zero. The
 * reset is offered only on a school the API says is a sandbox, and asks for
 * its slug to be typed; the API refuses anything else regardless.
 *
 * Under the scores, module usage per school (S4-PLT-40): which plug-in modules
 * each school uses, and which it holds but has not touched in 30 days.
 */
export interface AdoptionScreenProps {
  source: AdoptionSource;
}

const BAND_TONE = { healthy: 'paid', watch: 'pending', at_risk: 'highRisk', no_data: 'skipped' } as const;
const BAND_LOOK = {
  healthy: { tile: 'from-[#22C55E] to-[#15803D]', soft: 'bg-[#DCFCE7] text-[#14532D]', bar: '#16A34A' },
  watch: { tile: 'from-[#F59E0B] to-[#C2410C]', soft: 'bg-[#FEF3C7] text-[#78350F]', bar: '#D97706' },
  at_risk: { tile: 'from-[#F43F5E] to-[#BE123C]', soft: 'bg-[#FFE4E6] text-[#881337]', bar: '#E11D48' },
  no_data: { tile: 'from-[#94A3B8] to-[#475569]', soft: 'bg-muted text-muted-foreground', bar: '#94A3B8' },
} as const;

/** The same bands for one signal's share, so a 20% shows red as a 20 score would. */
const bandFromScore = (score: number): SchoolAdoption['band'] => (score >= 70 ? 'healthy' : score >= 40 ? 'watch' : 'at_risk');

/** The signal pulling a school down the most - the first thing to fix - when any is below healthy. */
export function weakestSignal(school: SchoolAdoption): AdoptionComponent | null {
  const measured = school.components.filter((c) => c.score !== null);
  if (!measured.length) return null;
  const low = [...measured].sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0]!;
  return (low.score ?? 0) < 70 ? low : null;
}

export function bandLabel(t: Strings, band: SchoolAdoption['band']): string {
  const b = t.adoption.band;
  return band === 'healthy' ? b.healthy : band === 'watch' ? b.watch : band === 'at_risk' ? b.atRisk : b.noData;
}

export function componentName(t: Strings, key: AdoptionComponent['key']): string {
  const c = t.adoption.component;
  return key === 'logins' ? c.logins : key === 'attendance' ? c.attendance : key === 'online_fees' ? c.onlineFees : c.homework;
}

/** Fees are shown as whole rupees, the one component counted in money. */
export function componentFigure(t: Strings, c: AdoptionComponent): string {
  if (c.score === null) return t.adoption.noMeasure;
  const money = c.key === 'online_fees';
  const n = money ? Math.round(c.numerator / 100) : c.numerator;
  const d = money ? Math.round(c.denominator / 100) : c.denominator;
  return `${c.score}% (${t.adoption.share(n, d)})`;
}

export function AdoptionScreen({ source }: AdoptionScreenProps) {
  const t = useStrings();
  // Module usage per school (S4-PLT-40): its own states, under the scores.
  const usage = useMemo(() => (source.moduleUsage ? () => source.moduleUsage!() : null), [source]);
  const { user } = useTenant();
  const [data, setData] = useState<AdoptionOverview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [resetting, setResetting] = useState<SchoolAdoption | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source
      .overview()
      .then((d) => {
        if (mine === token.current) setData(d);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof SupportError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const status = adoptionStatus({ t, data, failure, roles: user.roles, onRetry: load });
  const [search, setSearch] = useState('');
  const [bandFilter, setBandFilter] = useState<'all' | SchoolAdoption['band']>('all');
  const matching = useMemo(
    () =>
      (data?.items ?? []).filter(
        (s) => (bandFilter === 'all' || s.band === bandFilter) && (!search.trim() || s.schoolName.toLowerCase().includes(search.trim().toLowerCase())),
      ),
    [data, bandFilter, search],
  );
  const { shown, pager, reset } = usePaged(matching);
  useEffect(() => reset(), [bandFilter, search]); // eslint-disable-line react-hooks/exhaustive-deps
  const scored = (data?.items ?? []).filter((s) => s.score !== null);
  const average = scored.length ? Math.round(scored.reduce((n, s) => n + (s.score ?? 0), 0) / scored.length) : null;
  const columns = useMemo<Column<SchoolAdoption>[]>(
    () => [
      {
        id: 'school',
        header: t.adoption.colSchool,
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
            {row.original.schoolName}
            {row.original.isSandbox ? <Badge tone="read">{t.adoption.sandboxBadge}</Badge> : null}
          </span>
        ),
      },
      {
        id: 'score',
        header: t.adoption.colScore,
        cell: ({ row }) => {
          const school = row.original;
          return (
            <span className="flex min-w-32 flex-col gap-1" data-part="score">
              <span className="flex items-center gap-2">
                <span className="text-[18px] font-extrabold tabular-nums text-foreground">{school.score === null ? t.adoption.noScore : school.score}</span>
                <Badge tone={BAND_TONE[school.band]}>{bandLabel(t, school.band)}</Badge>
              </span>
              {school.score !== null ? (
                <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full" style={{ width: `${Math.max(3, school.score)}%`, background: BAND_LOOK[school.band].bar }} />
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        id: 'signals',
        header: t.adoption.colComponents,
        cell: ({ row }) => (
          <ul className="m-0 grid min-w-64 list-none grid-cols-1 gap-1 p-0 text-meta sm:grid-cols-2" data-part="components">
            {row.original.components.map((c) => (
              <li key={c.key} data-component={c.key} title={c.basis} className="flex flex-col gap-0.5">
                <span className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{componentName(t, c.key)}</span>
                  <span className="tabular-nums text-foreground">{componentFigure(t, c)}</span>
                </span>
                {c.score !== null ? (
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, c.score)}%`, background: BAND_LOOK[bandFromScore(c.score)].bar }} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ),
      },
      {
        id: 'weakest',
        header: t.adoption.colWeakest,
        cell: ({ row }) => {
          const weak = weakestSignal(row.original);
          return (
            <span className="flex max-w-72 flex-col gap-0.5 text-meta" data-part="weakest">
              {weak ? (
                <>
                  <span className="font-semibold text-[#B45309]">{t.adoption.weakest(componentName(t, weak.key), weak.score ?? 0)}</span>
                  <span className="text-foreground">{t.adoption.signal[weak.key].low}</span>
                </>
              ) : (
                <span className="text-[#15803D]">{row.original.score === null ? t.adoption.noScore : t.adoption.allStrong}</span>
              )}
            </span>
          );
        },
      },
      {
        id: 'reset',
        header: () => <span className="sr-only">{t.adoption.resetButton}</span>,
        cell: ({ row }) =>
          row.original.isSandbox ? (
            <Button
              size="sm"
              variant="secondary"
              data-part="reset"
              onClick={() => {
                setRefused(null);
                setResetting(row.original);
              }}
            >
              {t.adoption.resetButton}
            </Button>
          ) : null,
      },
    ],
    [t],
  );

  const doReset = async () => {
    if (!resetting) return;
    if (isOffline()) {
      setRefused(t.adoption.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const done = await source.reset(resetting.schoolId, resetting.schoolSlug);
      setResetting(null);
      setMessage(t.adoption.resetDone(done.rowsDeleted));
      load();
    } catch (error) {
      const e = error instanceof SupportError ? error : null;
      setRefused(
        e?.code === 'not_a_sandbox'
          ? t.adoption.notSandbox
          : e?.code === 'confirmation_mismatch'
            ? t.adoption.mismatch
            : e?.code === 'reset_blocked'
              ? t.adoption.blocked
              : e?.status === 0
                ? t.adoption.offline
                : t.adoption.resetFailed,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="adoption">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.adoption.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.adoption.lead}</p>
        {data ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="basis">
            {t.adoption.window(data.windowDays)}
          </p>
        ) : null}
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="adoption-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="adoption">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '30%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 160 }} />
            </Card>
          </div>
        }
      >
        {data ? (
          <motion.div
            className="flex flex-col gap-4"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <section className="flex flex-col gap-4 rounded-[20px] border border-[#BBF7D0] bg-[#F0FDF4] p-5" data-part="how">
              <span className="flex flex-col gap-1">
                <h2 className="m-0 text-[16px] font-bold text-[#14532D]">{t.adoption.howTitle}</h2>
                <p className="m-0 text-meta text-[#166534]">{t.adoption.howLead(data.windowDays)}</p>
              </span>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-part="bands">
                {(['healthy', 'watch', 'at_risk', 'no_data'] as const).map((band) => (
                  <span key={band} className={cn('flex flex-col rounded-2xl px-3 py-2', BAND_LOOK[band].soft)} data-band-range={band}>
                    <span className="text-meta font-bold">{bandLabel(t, band)}</span>
                    <span className="text-meta">{t.adoption.bandRange[band === 'at_risk' ? 'atRisk' : band === 'no_data' ? 'noData' : band]}</span>
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4" data-part="signals">
                {(['logins', 'attendance', 'online_fees', 'homework'] as const).map((key) => (
                  <div key={key} className="flex flex-col gap-1 rounded-2xl bg-white p-3" data-signal={key}>
                    <span className="text-meta font-bold text-foreground">{componentName(t, key)}</span>
                    <span className="text-meta text-foreground">{t.adoption.signal[key].what}</span>
                    <span className="text-meta text-[#B45309]">{t.adoption.signal[key].low}</span>
                  </div>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-part="tiles">
              {(['healthy', 'watch', 'at_risk', 'no_data'] as const).map((band) => (
                <button
                  key={band}
                  type="button"
                  aria-pressed={bandFilter === band}
                  onClick={() => setBandFilter(bandFilter === band ? 'all' : band)}
                  className={cn('flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-4 text-left text-white', BAND_LOOK[band].tile, bandFilter === band ? 'ring-4 ring-offset-2 ring-[#93C5FD]' : '')}
                  data-tile={band}
                >
                  <span className="text-meta font-semibold text-white/85">{bandLabel(t, band)}</span>
                  <span className="text-[26px] font-extrabold leading-none tabular-nums">{data.items.filter((i) => i.band === band).length}</span>
                </button>
              ))}
              <div className="flex flex-col gap-1 rounded-[20px] bg-gradient-to-br from-[#3B82F6] to-[#1D4ED8] p-4 text-white" data-tile="average">
                <span className="text-meta font-semibold text-white/85">{t.adoption.averageScore}</span>
                <span className="text-[26px] font-extrabold leading-none tabular-nums">{average === null ? '-' : average}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-[20px] border border-border bg-card p-3" data-part="toolbar">
              <SearchBox value={search} onChange={setSearch} label={t.adoption.search} />
              <FilterPills
                label={t.adoption.colBand}
                value={bandFilter}
                onChange={setBandFilter}
                options={(['all', 'healthy', 'watch', 'at_risk', 'no_data'] as const).map((k) => ({ key: k, label: t.adoption.bandFilter[k] }))}
              />
            </div>

            {matching.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-6 text-center text-muted-foreground" data-part="no-match">
                {t.adoption.noMatch}
              </p>
            ) : (
              <DataTable label={t.adoption.title} columns={columns} data={shown} pager={pager} rowData={(r) => ({ 'data-school': r.schoolId })} />
            )}
          </motion.div>
        ) : null}
      </Screen>
      {usage ? <ModuleUsagePanel load={usage} /> : null}

      <ConfirmDelete
        open={resetting !== null}
        title={resetting ? t.adoption.resetTitle(resetting.schoolName) : ''}
        body={t.adoption.resetLead}
        confirmWord={resetting?.schoolSlug ?? ''}
        confirmLabel={t.adoption.resetDo}
        typePrompt={resetting ? t.adoption.resetConfirmLabel(resetting.schoolSlug) : ''}
        cancelLabel={t.adoption.cancel}
        busy={busy}
        error={refused}
        onConfirm={() => void doReset()}
        onClose={() => setResetting(null)}
      />
    </div>
  );
}

export function adoptionStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  data: AdoptionOverview | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.adoption.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.adoption.offline : t.adoption.failed,
      wrote: 'nothing',
      traceId: `adoption-${failure}`,
      onRetry,
    };
  }
  if (data === null) return { kind: 'loading' };
  if (data.items.length === 0) return { kind: 'empty', what: t.adoption.emptyWhat, action: t.adoption.emptyAction, onAction: onRetry };
  return { kind: 'ready' };
}
