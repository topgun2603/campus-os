import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Card, CardTitle } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import type { Strings } from '../i18n/strings.js';
import { isOffline } from './LibraryPanel.js';
import { LmsError } from './lms.source.js';
import { rupees } from './authoring.js';
import type { CourseSale, CourseSaleReport, SalesSource } from './sales.source.js';

/**
 * A course's sales and their GST documents, on the seller's side (S2-PAY-17).
 *
 * Every sale shows the document it was billed on: a tax invoice, or a bill of
 * supply when it was exempt. A refunded taxable sale shows the credit note
 * that reversed its invoice (CGST s.34) beside it - issued in the refund's own
 * commit, whichever path refunded it. A refunded exempt sale says plainly
 * that it has none, because its bill of supply charged no tax to reverse.
 *
 * Whose sales are listed is the API's: finance reads every sale on its
 * campuses, a creator their own. A 403 is the no-permission state.
 */
const STATUS_TONE: Record<CourseSale['status'], 'paid' | 'pending' | 'highRisk' | 'skipped'> = {
  paid: 'paid',
  pending: 'pending',
  failed: 'skipped',
  refunded: 'highRisk',
};

/** How many sales the panel lists before saying there are more. */
export const SALES_SHOWN = 20;

/** What the reversal line says for a sale. Pure, so a test can hold the table. */
export function documentLine(
  sale: Pick<CourseSale, 'status' | 'invoiceNumber' | 'gstRateBp' | 'creditNoteNumber' | 'creditNoteIssuedOn'>,
): 'creditNote' | 'exemptNoNote' | 'awaitingNote' | null {
  if (sale.status !== 'refunded' || !sale.invoiceNumber) return null;
  if (sale.creditNoteNumber) return 'creditNote';
  // A taxable sale refunded with no note: the refund and the note are one
  // commit, so this is a sale refunded before 0118 widened the note.
  return sale.gstRateBp > 0 ? 'awaitingNote' : 'exemptNoNote';
}

/** All five states, from what the load produced. */
export function salesStatus({
  t,
  report,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  report: CourseSaleReport | undefined;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.courseSales.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 ? t.courseSales.offline : t.courseSales.failed,
      wrote: 'nothing',
      traceId: `sales-${failure}`,
      onRetry,
    };
  }
  if (report === undefined) return { kind: 'loading' };
  if (report.items.length === 0) {
    return { kind: 'empty', what: t.courseSales.empty, action: t.states.retry, onAction: onRetry };
  }
  return { kind: 'ready' };
}

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

export function SalesPanel({ source, courseId, t }: { source: SalesSource; courseId: string; t: Strings }) {
  const { user } = useTenant();
  const [report, setReport] = useState<CourseSaleReport | undefined>(undefined);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [offline, setOffline] = useState(isOffline);

  const load = useCallback(() => {
    setFailure(null);
    setReport(undefined);
    let live = true;
    source
      .sales(courseId)
      .then((found) => {
        if (!live) return;
        setReport(found);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (!live) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
    return () => {
      live = false;
    };
  }, [source, courseId]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, []);

  const view = salesStatus({ t, report, failure, roles: user.roles, onRetry: load });
  const shown = report ? report.items.slice(0, SALES_SHOWN) : [];

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="sales">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.courseSales.heading}</CardTitle>
      </header>
      <p className="m-0 text-meta text-muted-foreground">{t.courseSales.lead}</p>

      <Screen
        status={view}
        {...(offline && report && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={
          <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-hidden="true" data-skeleton="sales">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex flex-col gap-1.5">
                <span className="flex justify-between gap-2">
                  <Skeleton width="40%" height={16} />
                  <Skeleton width={64} height={20} />
                </span>
                <Skeleton width="60%" height={14} />
              </li>
            ))}
          </ul>
        }
      >
        {report ? (
          <>
            <ul className="m-0 flex list-none flex-col divide-y divide-border p-0" data-part="sales-list">
              {shown.map((sale) => (
                <SaleRow key={sale.id} sale={sale} t={t} />
              ))}
            </ul>
            {report.items.length > shown.length ? (
              <p className="m-0 text-meta text-muted-foreground" data-part="sales-more">
                {t.courseSales.more(shown.length, report.items.length)}
              </p>
            ) : null}
          </>
        ) : null}
      </Screen>
    </Card>
  );
}

function SaleRow({ sale, t }: { sale: CourseSale; t: Strings }) {
  const line = documentLine(sale);
  const exempt = sale.gstRateBp === 0;
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2.5" data-part="sale" data-sale={sale.id} data-status={sale.status}>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-body font-semibold text-foreground tabular-nums">
          {sale.invoiceNumber
            ? exempt
              ? t.courseSales.billOfSupply(sale.invoiceNumber)
              : t.courseSales.taxInvoice(sale.invoiceNumber)
            : t.courseSales.notInvoiced}
        </span>
        <Badge tone={STATUS_TONE[sale.status]}>{t.courseSales.status[sale.status]}</Badge>
      </span>
      <span className="text-meta text-muted-foreground tabular-nums">
        {[
          t.courseSales.kind[sale.kind],
          t.courseSales.seats(sale.seats),
          rupees(sale.totalPaise),
          day(sale.invoicedOn ?? sale.createdAt),
        ].join(' · ')}
      </span>
      <AnimatePresence initial={false}>
        {line ? (
          <motion.span
            key={line}
            data-part="credit-note"
            data-document={line}
            className={
              line === 'creditNote'
                ? 'text-meta font-semibold text-foreground tabular-nums'
                : 'text-meta text-muted-foreground'
            }
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {line === 'creditNote'
              ? t.courseSales.creditNote(sale.creditNoteNumber ?? '', day(sale.creditNoteIssuedOn), rupees(sale.totalPaise))
              : line === 'exemptNoNote'
                ? t.courseSales.exemptNoNote
                : t.courseSales.awaitingNote}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </li>
  );
}
