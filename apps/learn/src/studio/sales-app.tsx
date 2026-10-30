'use client';

/**
 * The Sales page's client half (S4-PUB-07): the skeleton first, then the
 * page, or the state that stopped it - offline, an error with a retry, a
 * session that ended (back to sign-in), or a learner account. Changing the
 * period keeps the page and dims it while the new numbers load.
 */
import { useCallback, useEffect, useState } from 'react';
import { useOnline } from '../ui/motion.tsx';
import { getJson } from './client.ts';
import type { DayRange, Period, StudioSales } from './sales-bff.ts';
import { salesStrings } from './sales-strings.ts';
import { SalesSkeleton, SalesView } from './sales-views.tsx';
import { CourseSalesTable, PayoutLinesTable } from './sales-tables.tsx';
import { studioStrings } from './strings.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

type Load = { kind: 'loading' } | { kind: 'ok'; data: StudioSales; busy: boolean } | { kind: 'state'; state: StudioStateKind };

export function SalesApp() {
  const s = salesStrings();
  const studio = studioStrings('en');
  const online = useOnline();
  const [period, setPeriod] = useState<Period>('month');
  const [range, setRange] = useState<DayRange | null>(null);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const fetchSales = useCallback(async (p: Period, r: DayRange | null) => {
    setLoad((was) => (was.kind === 'ok' ? { ...was, busy: true } : { kind: 'loading' }));
    const res = await getJson<StudioSales>(`/api/studio/sales?period=${p}${p === 'custom' && r ? `&from=${r.from}&to=${r.to}` : ''}`);
    if (res.ok) {
      setLoad({ kind: 'ok', data: res.data, busy: false });
      return;
    }
    switch (res.error) {
      case 'expired':
        window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
        return;
      case 'forbidden':
        setLoad({ kind: 'state', state: 'learner' });
        return;
      case 'offline':
        setLoad({ kind: 'state', state: 'offline' });
        return;
      case 'busy':
        setLoad({ kind: 'state', state: 'busy' });
        return;
      default:
        setLoad({ kind: 'state', state: 'error' });
    }
  }, []);

  useEffect(() => {
    void fetchSales(period, range);
  }, [fetchSales, period, range]);

  // Back online after an offline start: load without being asked.
  useEffect(() => {
    if (online && load.kind === 'state' && load.state === 'offline') void fetchSales(period, range);
  }, [online, load, fetchSales, period, range]);

  if (load.kind === 'loading') return <SalesSkeleton s={s} period={period} range={range} />;
  if (load.kind === 'state') {
    return <StudioState s={studio} kind={!online ? 'offline' : load.state} onRetry={() => void fetchSales(period, range)} />;
  }
  return <SalesView s={s} data={load.data} busy={load.busy} onPeriod={(p) => p !== period && setPeriod(p)}
      coursesTable={<CourseSalesTable s={s} from={load.data.from} to={load.data.to} />}
      payoutsTable={<PayoutLinesTable s={s} />}
      onRange={(r) => {
        setRange(r);
        setPeriod('custom');
      }}
    />;
}
