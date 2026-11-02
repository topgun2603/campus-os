import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  DataTable,
  DatePicker,
  FilterPills,
  SearchBox,
  Skeleton,
  tintCard,
  tintInk,
  tintSolid,
  tintWash,
  usePaged,
  withinDays,
  type Column,
  type Tint,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon, type IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import { ChangeForm, type Pending } from './ProductSales.js';
import {
  PRODUCT_ORDER,
  ProductsError,
  type Product,
  type ProductHistoryEntry,
  type ProductKey,
  type ProductOverview,
  type ProductsSource,
  type SchoolProducts,
} from './products.source.js';

/**
 * One school's products, on its own page (S4-PLT-50, beside S4-PLT-07's
 * Schools-page panel and on S4-API-37, ADR-0026).
 *
 * On a school's page: the five products as tinted cards - held or not, since
 * when, what is scheduled, the student count and what that is a month and a
 * year - with Add or End from a date and a reason. The form is the Schools
 * page's own (ProductSales' ChangeForm): a dry run says what the change opens
 * and closes, and every closing module the school holds data in is ticked
 * before it goes through. Below, every product change for the school,
 * searchable and filtered by kind and by date.
 */

export const PRODUCT_LOOK: Record<ProductKey, { tint: Tint; icon: IconName }> = {
  school_erp: { tint: 'blue', icon: 'school' },
  lms: { tint: 'purple', icon: 'learning' },
  transport: { tint: 'amber', icon: 'transport' },
  marketplace: { tint: 'teal', icon: 'payouts' },
  careers: { tint: 'rose', icon: 'rocket' },
};

const ease = [0.22, 1, 0.36, 1] as const;

const moduleName = (t: Strings, key: string): string => t.planModules.items[key]?.name ?? key;

interface Loaded {
  overview: ProductOverview;
  school: SchoolProducts;
  history: ProductHistoryEntry[];
}

export interface SchoolProductsPanelProps {
  schoolId: string;
  source: ProductsSource;
  /** Told after a change lands, so the page can reload what depends on it (the plan card, the modules). */
  onChanged?: () => void;
}

export function SchoolProductsPanel({ schoolId, source, onChanged }: SchoolProductsPanelProps) {
  const t = useStrings();
  const p = t.platformProducts;
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [changing, setChanging] = useState<Pending | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    Promise.all([source.products(), source.history(schoolId)])
      .then(([overview, history]) => {
        if (mine !== token.current) return;
        const school = overview.schools.find((s) => s.schoolId === schoolId);
        if (!school) {
          setFailure(404);
          return;
        }
        setLoaded({ overview, school, history: history.items });
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof ProductsError ? error.status : 0);
      });
  }, [source, schoolId]);

  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: p.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? {
            kind: 'error',
            what: failure === 0 || isOffline() ? p.offline : p.failed,
            wrote: 'nothing',
            traceId: `school-products-${failure}`,
            onRetry: load,
          }
        : loaded === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-part="school-products"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="m-0 text-[18px] font-bold text-foreground">{p.title}</h2>
          <p className="m-0 max-w-3xl text-body text-muted-foreground">{p.lead}</p>
        </span>
        {loaded ? <Totals school={loaded.school} t={t} /> : null}
      </header>
      {message ? (
        <p className={cn('m-0 rounded-2xl px-4 py-3 text-body', tintWash({ tint: 'green' }))} role="status" data-part="products-message">
          {message}
        </p>
      ) : null}
      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-hidden="true" data-skeleton="school-products">
            {PRODUCT_ORDER.map((k) => (
              <div key={k} className="flex flex-col gap-3 rounded-[18px] border border-border p-4">
                <Skeleton style={{ width: 40, height: 40 }} />
                <Skeleton style={{ width: '60%', height: 18 }} />
                <Skeleton style={{ width: '90%', height: 14 }} />
                <Skeleton style={{ width: '50%', height: 32 }} />
              </div>
            ))}
          </div>
        }
      >
        {loaded ? (
          <motion.div
            className="flex min-w-0 flex-col gap-4"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease }}
          >
            <span
              className={cn(
                'w-fit rounded-full px-3 py-1 text-meta font-semibold',
                tintWash({ tint: loaded.school.byProducts ? 'green' : 'amber' }),
              )}
              data-part="sold-by"
            >
              {loaded.school.byProducts ? p.soldBy.products : p.soldBy.plan}
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" data-part="product-cards">
              {PRODUCT_ORDER.map((key) => {
                const product = loaded.overview.items.find((i) => i.key === key);
                if (!product) return null;
                return (
                  <ProductCard
                    key={key}
                    product={product}
                    school={loaded.school}
                    t={t}
                    active={changing?.product === key}
                    onAct={(action) => {
                      setMessage(null);
                      setChanging({ school: loaded.school, product: key, held: action === 'add' });
                    }}
                  />
                );
              })}
            </div>
            <AnimatePresence initial={false}>
              {changing ? (
                <motion.div
                  key={`${changing.product}-${String(changing.held)}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease }}
                  className="overflow-hidden"
                >
                  <ChangeForm
                    pending={changing}
                    source={source}
                    t={t}
                    onCancel={() => setChanging(null)}
                    onDone={(said) => {
                      setChanging(null);
                      setMessage(said);
                      load();
                      onChanged?.();
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <p className="m-0 text-meta text-muted-foreground" data-part="shared-modules">
              {p.shared(loaded.overview.sharedModules.map((m) => moduleName(t, m)).join(', '))}
            </p>
            <History items={loaded.history} t={t} />
          </motion.div>
        ) : null}
      </Screen>
    </section>
  );
}

function Totals({ school, t }: { school: SchoolProducts; t: Strings }) {
  const p = t.platformProducts;
  return (
    <span className="flex flex-wrap gap-2" data-part="product-totals">
      <span className={cn('flex flex-col rounded-2xl px-4 py-2', tintWash({ tint: 'blue' }))}>
        <span className="text-meta">{p.students(school.students)}</span>
      </span>
      <span className={cn('flex flex-col rounded-2xl px-4 py-2', tintWash({ tint: 'green' }))}>
        <span className="text-meta">{p.monthTotal}</span>
        <b className="text-[18px] tabular-nums" data-part="month-total">
          {rupees(school.monthlyPaise)}
        </b>
      </span>
      <span className={cn('flex flex-col rounded-2xl px-4 py-2', tintWash({ tint: 'purple' }))}>
        <span className="text-meta">{p.yearTotal}</span>
        <b className="text-[18px] tabular-nums" data-part="year-total">
          {rupees(school.monthlyPaise * 12)}
        </b>
      </span>
    </span>
  );
}

function ProductCard({
  product,
  school,
  t,
  active,
  onAct,
}: {
  product: Product;
  school: SchoolProducts;
  t: Strings;
  active: boolean;
  onAct: (action: 'add' | 'end') => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const p = t.platformProducts;
  const look = PRODUCT_LOOK[product.key];
  const held = school.held.find((h) => h.key === product.key);
  const next = school.scheduled.find((s) => s.key === product.key);
  const onSale = product.modules.length > 0;
  const price = product.perStudentMonthPaise;
  const month = held && price !== null ? school.students * price : 0;
  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-[18px] border p-4 transition-shadow',
        tintCard({ tint: look.tint }),
        active && 'ring-2 ring-[var(--ais-color-focus-ring,#0A66FF)]',
        !held && 'opacity-95',
      )}
      data-product={product.key}
      data-held={held ? 'yes' : 'no'}
    >
      <span className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn('flex size-10 flex-none items-center justify-center rounded-2xl [&_svg]:size-5', tintSolid({ tint: look.tint }))}
        >
          <Icon name={look.icon} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className={cn('truncate text-[16px] font-bold', tintInk({ tint: look.tint }))}>{p.names[product.key]}</span>
          <span className="text-meta text-muted-foreground">{p.modulesCount(product.modules.length)}</span>
        </span>
      </span>
      <span className="text-meta text-muted-foreground">{p.blurbs[product.key]}</span>
      <span className="flex flex-wrap gap-1.5">
        {held ? (
          <Badge tone="paid" data-part="held">
            {p.since(day(held.since, locale))}
          </Badge>
        ) : (
          <Badge tone="skipped" data-part="not-held">
            {p.notHeld}
          </Badge>
        )}
        {next ? (
          <Badge tone="pending" data-part="scheduled">
            {next.held ? p.scheduledAdd(day(next.effectiveFrom, locale)) : p.scheduledEnd(day(next.effectiveFrom, locale))}
          </Badge>
        ) : null}
      </span>
      {onSale ? (
      <span className="flex flex-col gap-0.5 rounded-2xl bg-card/80 p-3 text-meta">
        <span className="text-muted-foreground" data-part="price">
          {price === null ? p.noPrice : p.perStudentMonth(rupees(price))}
        </span>
        <span className="text-[18px] font-extrabold tabular-nums text-foreground" data-part="product-month">
          {p.monthly(rupees(month))}
        </span>
        <span className="tabular-nums text-muted-foreground">{p.yearly(rupees(month * 12))}</span>
      </span>
      ) : null}
      {onSale ? (
        <Button
          size="sm"
          variant={held ? 'secondary' : 'default'}
          className="mt-auto w-fit"
          data-part={held ? 'end-product' : 'add-product'}
          onClick={() => onAct(held ? 'end' : 'add')}
        >
          {held ? p.end : p.add}
        </Button>
      ) : (
        <span className="mt-auto text-meta italic text-muted-foreground" data-part="not-on-sale">
          {p.notOnSale}
        </span>
      )}
    </article>
  );
}

type HistoryFilter = 'all' | 'added' | 'ended';

function History({ items, t }: { items: ProductHistoryEntry[]; t: Strings }) {
  const locale = useLanguage()?.locale ?? 'en';
  const p = t.platformProducts;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<HistoryFilter>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = query.trim().toLowerCase();
  const matching = items.filter(
    (i) =>
      (q === '' ||
        i.reason.toLowerCase().includes(q) ||
        i.byLabel.toLowerCase().includes(q) ||
        p.names[i.productKey].toLowerCase().includes(q)) &&
      (kind === 'all' || (kind === 'added' ? i.held : !i.held)) &&
      withinDays(i.effectiveFrom, from, to),
  );
  const { shown, pager, reset } = usePaged(matching);

  const columns = useMemo<Column<ProductHistoryEntry>[]>(
    () => [
      {
        id: 'product',
        header: p.colProduct,
        cell: ({ row }) => {
          const look = PRODUCT_LOOK[row.original.productKey];
          return (
            <span className="flex items-center gap-2 font-semibold">
              <span aria-hidden="true" className={cn('size-2.5 rounded-full', tintSolid({ tint: look.tint }))} />
              {p.names[row.original.productKey]}
            </span>
          );
        },
      },
      {
        id: 'action',
        header: p.colAction,
        cell: ({ row }) => <Badge tone={row.original.held ? 'paid' : 'highRisk'}>{row.original.held ? p.actionAdd : p.actionEnd}</Badge>,
      },
      {
        id: 'from',
        header: p.colFrom,
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{day(row.original.effectiveFrom, locale)}</span>,
      },
      {
        id: 'reason',
        header: p.colReason,
        cell: ({ row }) => (
          <span className="flex flex-col gap-0.5">
            <span>{row.original.reason}</span>
            {row.original.acknowledgedModules.length > 0 ? (
              <span className="text-meta text-muted-foreground">
                {p.acknowledged(row.original.acknowledgedModules.map((m) => moduleName(t, m)).join(', '))}
              </span>
            ) : null}
          </span>
        ),
      },
      { id: 'by', header: p.colBy, cell: ({ row }) => <span className="text-muted-foreground">{row.original.byLabel}</span> },
    ],
    [p, t, locale],
  );

  return (
    <section className="flex flex-col gap-3" data-part="product-history">
      <h3 className="m-0 text-[16px] font-bold text-foreground">{p.historyTitle}</h3>
      {items.length === 0 ? (
        <p className="m-0 rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground" data-part="history-empty">
          {p.historyEmpty}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2.5" data-part="history-toolbar">
            <SearchBox
              value={query}
              label={p.searchHistory}
              onChange={(v) => {
                setQuery(v);
                reset();
              }}
            />
            <FilterPills
              value={kind}
              label={p.colAction}
              onChange={(k) => {
                setKind(k);
                reset();
              }}
              options={[
                { key: 'all', label: p.filterAll, count: items.length },
                { key: 'added', label: p.filterAdded, count: items.filter((i) => i.held).length },
                { key: 'ended', label: p.filterEnded, count: items.filter((i) => !i.held).length },
              ]}
            />
            <span className="flex shrink-0 items-center gap-2" data-part="history-range">
              <DatePicker
                className="w-40"
                label={p.fromDay}
                placeholder={p.fromDay}
                clearLabel={t.calendarsUi.clearDate}
                locale={locale}
                value={from}
                onChange={(d) => {
                  setFrom(d);
                  reset();
                }}
              />
              <DatePicker
                className="w-40"
                label={p.toDay}
                placeholder={p.toDay}
                clearLabel={t.calendarsUi.clearDate}
                locale={locale}
                value={to}
                {...(from ? { min: from } : {})}
                onChange={(d) => {
                  setTo(d);
                  reset();
                }}
              />
            </span>
          </div>
          {matching.length === 0 ? (
            <p className="m-0 rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground" data-part="history-no-match">
              {t.platformTenants.noMatch}
            </p>
          ) : (
            <DataTable
              label={p.historyTitle}
              columns={columns}
              data={shown}
              pager={pager}
              rowData={(row) => ({ 'data-change': row.id })}
            />
          )}
        </>
      )}
    </section>
  );
}
