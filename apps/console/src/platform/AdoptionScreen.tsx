import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, ConfirmDelete, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableWrapper } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { SupportError } from './support.source.js';
import type { AdoptionComponent, AdoptionOverview, AdoptionSource, SchoolAdoption } from './support.source.js';

/**
 * Adoption health per school and the sandbox reset, /platform/adoption
 * (S4-PLT-02). The score and each of its four components come from the API,
 * which counts recorded rows over 30 days; nothing here estimates anything. A
 * component with nothing to measure says so rather than showing a zero. The
 * reset is offered only on a school the API says is a sandbox, and asks for
 * its slug to be typed; the API refuses anything else regardless.
 */
export interface AdoptionScreenProps {
  source: AdoptionSource;
}

const BAND_TONE = { healthy: 'paid', watch: 'pending', at_risk: 'highRisk', no_data: 'skipped' } as const;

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
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="adoption">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.adoption.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.adoption.lead}</p>
        {data ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="basis">
            {t.adoption.window(data.windowDays)}. {data.basis}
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
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <TableWrapper>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.adoption.colSchool}</TableHead>
                    <TableHead>{t.adoption.colScore}</TableHead>
                    <TableHead>{t.adoption.colBand}</TableHead>
                    <TableHead>{t.adoption.colComponents}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.adoption.resetButton}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((school) => (
                    <TableRow key={school.schoolId} data-school={school.schoolId}>
                      <TableCell>
                        {school.schoolName}{' '}
                        {school.isSandbox ? <Badge tone="read">{t.adoption.sandboxBadge}</Badge> : null}
                      </TableCell>
                      <TableCell className="tabular-nums" data-part="score">
                        {school.score === null ? t.adoption.noScore : school.score}
                      </TableCell>
                      <TableCell>
                        <Badge tone={BAND_TONE[school.band]}>{bandLabel(t, school.band)}</Badge>
                      </TableCell>
                      <TableCell>
                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-meta" data-part="components">
                          {school.components.map((c) => (
                            <li key={c.key} data-component={c.key} title={c.basis}>
                              {componentName(t, c.key)}: <span className="tabular-nums">{componentFigure(t, c)}</span>
                            </li>
                          ))}
                        </ul>
                      </TableCell>
                      <TableCell>
                        {school.isSandbox ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            data-part="reset"
                            onClick={() => {
                              setRefused(null);
                              setResetting(school);
                            }}
                          >
                            {t.adoption.resetButton}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>
          </motion.div>
        ) : null}
      </Screen>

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
