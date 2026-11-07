import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge, Button, Card, CardTitle, Checkbox, DateTimeInput, Field, Input, Screen, Skeleton, Textarea } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { Icon } from '../shell/icons.js';
import { useTenant } from '../shell/tenant-context.js';
import { cn } from '../lib/cn.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import { ProductsError } from './products.source.js';
import type {
  ChangeProduct,
  Product,
  ProductChange,
  ProductKey,
  ProductOverview,
  ProductsSource,
  SchoolProducts,
} from './products.source.js';
import { PRODUCT_TONES } from './product-tones.js';
import { SchoolModulesPanel } from './ModuleTiles.js';
import type { PlatformModulesSource } from './modules.source.js';

export { PRODUCT_TONES };

/**
 * Selling products to a school (S4-PLT-07, on S4-API-37; ADR-0026).
 *
 * On the Schools page, under the plan MRR: the five products as tinted cards
 * with their per-student price, who holds each and what it lists at a month;
 * then every school with the products it holds, where the operator adds or
 * ends one from a date with a reason. Ending a product that closes a module
 * the school holds data in comes back 409 with the modules named; the form
 * shows them by name and asks again, never silently.
 *
 * Its own five states, apart from the plan list above it: a school page whose
 * products fail to load still shows its plans.
 */
export interface ProductSalesProps {
  source: ProductsSource;
  /** A school's modules as tiles (S4-PLT-09). Absent, no Modules button. */
  modules?: PlatformModulesSource;
}


export type Pending = { school: SchoolProducts; product: ProductKey; held: boolean };

export function ProductSalesPanel({ source, modules }: ProductSalesProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<ProductOverview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [tilesFor, setTilesFor] = useState<SchoolProducts | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    source
      .products()
      .then((overview) => {
        if (mine === token.current) setLoaded(overview);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof ProductsError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const done = (said: string) => {
    setMessage(said);
    setPending(null);
    load();
  };

  const status = productsStatus({ t, loaded, failure, roles: user.roles, onRetry: load });

  return (
    <section className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-part="product-sales" aria-labelledby="product-sales-title">
      <header className="flex flex-col gap-1">
        <h2 id="product-sales-title" className="cos-type-section-title m-0 text-[20px] font-bold text-foreground">
          {t.productSales.title}
        </h2>
        <p className="cos-type-body m-0 text-muted-foreground">{t.productSales.lead}</p>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#DCFCE7] px-4 py-2.5 text-body font-semibold text-[#166534]" role="status" data-part="products-message">
          {message}
        </p>
      ) : null}
      <Screen status={status} skeleton={<ProductsSkeleton />}>
        {loaded ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <MrrBand overview={loaded} t={t} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5" data-part="product-cards">
              {loaded.items.map((p) => (
                <ProductCard key={p.key} product={p} source={source} t={t} onSaved={done} />
              ))}
            </div>
            <Schools
              overview={loaded}
              t={t}
              onPick={(school, product, held) => setPending({ school, product, held })}
              {...(modules ? { onModules: (school: SchoolProducts) => setTilesFor(school) } : {})}
            />
            <AnimatePresence initial={false}>
              {tilesFor && modules ? (
                <motion.div
                  key={`tiles-${tilesFor.schoolId}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <SchoolModulesPanel
                    schoolId={tilesFor.schoolId}
                    schoolName={tilesFor.name}
                    source={modules}
                    onClose={() => {
                      setTilesFor(null);
                      load();
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {pending ? (
                <motion.div
                  key={`${pending.school.schoolId}-${pending.product}-${String(pending.held)}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <ChangeForm pending={pending} source={source} t={t} onDone={done} onCancel={() => setPending(null)} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </Screen>
    </section>
  );
}

/** Mirrors the layout: the band, five cards, the schools list. */
function ProductsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="product-sales">
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton style={{ width: '30%', height: 18 }} />
        <Skeleton style={{ width: '22%', height: 36 }} />
        <Skeleton style={{ width: '100%', height: 60 }} />
      </Card>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Card key={i} pad="default" className="flex flex-col gap-3">
            <Skeleton style={{ width: '60%', height: 18 }} />
            <Skeleton style={{ width: '45%', height: 28 }} />
            <Skeleton style={{ width: '100%', height: 48 }} />
          </Card>
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton style={{ width: '25%', height: 18 }} />
        <Skeleton style={{ width: '100%', height: 64 }} />
        <Skeleton style={{ width: '100%', height: 64 }} />
      </Card>
    </div>
  );
}

/** What products list at a month, split by product, and what the figure is. */
function MrrBand({ overview, t }: { overview: ProductOverview; t: Strings }) {
  const largest = Math.max(1, ...overview.items.map((p) => p.monthlyPaise));
  return (
    <section
      className="relative flex flex-col gap-5 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#4C1D95] p-6 text-white shadow-[0_24px_50px_-30px_rgba(30,27,75,0.9)]"
      data-part="product-mrr"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-24 size-40 rounded-full bg-[#A78BFA]/20" />
      <span className="relative text-body font-semibold text-white/80">{t.productSales.mrrTitle}</span>
      <span className="relative flex flex-wrap items-end gap-x-8 gap-y-3">
        <span className="flex items-baseline gap-1.5">
          <span className="text-[40px] font-extrabold leading-none tabular-nums" data-part="product-mrr-now">
            {rupees(overview.mrr.currentPaise)}
          </span>
          <span className="text-body text-white/70">{t.productSales.perMonth}</span>
        </span>
        <span className="flex flex-col gap-1">
          <span className="text-meta text-white/60">{t.productSales.perYearLabel}</span>
          <span className="text-[20px] font-bold tabular-nums" data-part="product-arr">
            {rupees(overview.mrr.currentAnnualPaise)}
          </span>
        </span>
        <span className="flex flex-col gap-1">
          <span className="text-meta text-white/60">{t.productSales.schoolsWithProducts}</span>
          <span className="text-[20px] font-bold tabular-nums" data-part="product-schools">
            {overview.mrr.schoolsWithProducts}
          </span>
        </span>
      </span>
      <span className="relative flex flex-col gap-2.5">
        <span className="text-meta font-semibold uppercase tracking-wider text-white/60">{t.productSales.byProduct}</span>
        {overview.items.map((p) => (
          <span key={p.key} className={cn('flex items-center gap-3 text-meta', p.schools === 0 && 'opacity-60')} data-product-row={p.key}>
            <span className="w-24 truncate font-semibold sm:w-28">{t.productSales.names[p.key]}</span>
            <span className="hidden w-24 flex-none text-white/70 sm:block">{t.productSales.schoolsCount(p.schools)}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
              <motion.span
                className={cn('block h-full rounded-full bg-gradient-to-r', PRODUCT_TONES[p.key].band)}
                initial={{ width: 0 }}
                animate={{ width: `${p.monthlyPaise === 0 ? 0 : Math.max(4, (p.monthlyPaise / largest) * 100)}%` }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              />
            </span>
            <span className="w-20 text-right tabular-nums text-white/85 sm:w-28">{rupees(p.monthlyPaise)}</span>
          </span>
        ))}
      </span>
      <span className="relative text-[11px] leading-snug text-white/50" data-part="product-basis">
        {overview.mrr.basis}
      </span>
    </section>
  );
}

/** One product: its band and price, who holds it, and setting its price. */
function ProductCard({
  product,
  source,
  t,
  onSaved,
}: {
  product: Product;
  source: ProductsSource;
  t: Strings;
  onSaved: (said: string) => void;
}) {
  const tone = PRODUCT_TONES[product.key];
  const [editing, setEditing] = useState(false);
  const [rupeesDraft, setRupeesDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const save = async () => {
    const value = Number(rupeesDraft);
    if (!Number.isFinite(value) || value < 0 || rupeesDraft.trim() === '') {
      setRefused(t.productSales.priceProblem);
      return;
    }
    if (isOffline()) {
      setRefused(t.productSales.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.setPrice(product.key, Math.round(value * 100));
      setEditing(false);
      onSaved(t.productSales.priceSaved(t.productSales.names[product.key]));
    } catch (error) {
      setRefused(refusal(t, error));
    } finally {
      setBusy(false);
    }
  };

  const stat = (value: string | number, label: string, part: string) => (
    <span className="flex flex-1 flex-col items-center gap-0.5 px-1" data-part={part}>
      <span className="text-[17px] font-extrabold leading-none tabular-nums text-foreground">{value}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </span>
  );

  return (
    <article
      className="flex h-full flex-col overflow-hidden rounded-[20px] border border-border bg-card shadow-[0_18px_40px_-28px_rgba(15,23,42,0.55)]"
      data-product={product.key}
    >
      <header className={cn('relative flex flex-col gap-3 bg-gradient-to-br px-5 pb-5 pt-4 text-white', tone.band)}>
        <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 size-32 rounded-full bg-white/10" />
        <span className="flex items-center gap-2.5">
          <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-xl bg-white/20 [&_svg]:size-5">
            <Icon name={tone.icon} />
          </span>
          <span className="text-[16px] font-bold leading-tight">{t.productSales.names[product.key]}</span>
        </span>
        <span className="flex min-h-[34px] items-end gap-1.5" data-part="product-price">
          {product.perStudentMonthPaise === null ? (
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-meta font-semibold">{t.productSales.notPriced}</span>
          ) : (
            <>
              <span className="text-[28px] font-extrabold leading-none tabular-nums">{rupees(product.perStudentMonthPaise)}</span>
              <span className="pb-0.5 text-meta text-white/80">{t.productSales.perStudentMonth}</span>
            </>
          )}
        </span>
      </header>
      <div className="flex flex-1 flex-col gap-3 px-4 py-4">
        <p className="m-0 min-h-[40px] text-meta text-muted-foreground">{t.productSales.blurbs[product.key]}</p>
        <div className="flex divide-x divide-border rounded-2xl bg-[#F6F8FC] py-2.5">
          {stat(product.schools, t.productSales.statSchools, 'product-schools')}
          {stat(product.students, t.productSales.statStudents, 'product-students')}
          {stat(rupees(product.monthlyPaise), t.productSales.statMonthly, 'product-monthly')}
        </div>
        {editing ? (
          <div className="flex flex-col gap-2" data-form="product-price">
            <Field label={t.productSales.priceLabel} hint={t.productSales.priceHint}>
              <Input
                inputMode="decimal"
                value={rupeesDraft}
                data-field="price"
                onChange={(e) => setRupeesDraft(e.target.value)}
              />
            </Field>
            {refused ? (
              <p className="m-0 text-meta text-destructive" role="alert" data-part="price-refused">
                {refused}
              </p>
            ) : null}
            <span className="flex justify-end gap-2">
              <Button size="xs" variant="secondary" disabled={busy} onClick={() => setEditing(false)}>
                {t.productSales.cancel}
              </Button>
              <Button size="xs" disabled={busy} data-part="save-price" onClick={() => void save()}>
                {busy ? t.productSales.working : t.productSales.savePrice}
              </Button>
            </span>
          </div>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="mt-auto"
            data-part="set-price"
            onClick={() => {
              setRupeesDraft(product.perStudentMonthPaise === null ? '' : String(product.perStudentMonthPaise / 100));
              setRefused(null);
              setEditing(true);
            }}
          >
            {t.productSales.setPrice}
          </Button>
        )}
      </div>
    </article>
  );
}

/** Every school, the products it holds as tinted chips, and adding or ending one. */
function Schools({
  overview,
  t,
  onPick,
  onModules,
}: {
  overview: ProductOverview;
  t: Strings;
  onPick: (school: SchoolProducts, product: ProductKey, held: boolean) => void;
  onModules?: (school: SchoolProducts) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  return (
    <Card pad="default" className="flex flex-col gap-4" data-part="school-products">
      <span className="flex flex-col gap-0.5">
        <CardTitle>{t.productSales.schoolsTitle}</CardTitle>
        <span className="text-meta text-muted-foreground">{t.productSales.schoolsLead}</span>
      </span>
      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 lg:grid-cols-2">
        {overview.schools.map((school) => (
          <li
            key={school.schoolId}
            className="flex flex-col gap-3 rounded-2xl border border-border bg-[#F8FAFF] p-4"
            data-school={school.schoolId}
          >
            <span className="flex flex-wrap items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body font-bold text-foreground">{school.name}</span>
                <span className="text-meta text-muted-foreground">
                  {t.productSales.studentsCount(school.students)}
                  {school.held.length > 0 ? ` · ${t.productSales.monthlyOf(rupees(school.monthlyPaise))}` : ''}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {school.byProducts ? null : (
                  <Badge tone="pending" data-part="on-plan">
                    {t.productSales.onPlan}
                  </Badge>
                )}
                {onModules ? (
                  <Button size="xs" variant="secondary" data-part="open-modules" onClick={() => onModules(school)}>
                    {t.moduleTiles.open}
                  </Button>
                ) : null}
              </span>
            </span>
            <span className="flex flex-wrap gap-2">
              {overview.items.map((p) => {
                const held = school.held.find((h) => h.key === p.key);
                const next = school.scheduled.find((s) => s.key === p.key);
                return (
                  <span
                    key={p.key}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full py-1 pl-3 pr-1 text-meta font-semibold',
                      held ? PRODUCT_TONES[p.key].chip : 'border border-dashed border-border bg-card text-muted-foreground',
                    )}
                    data-chip={p.key}
                    data-held={held ? 'yes' : 'no'}
                    title={held ? t.productSales.heldSince(day(held.since, locale)) : undefined}
                  >
                    {t.productSales.names[p.key]}
                    {next ? (
                      <span className="font-normal opacity-80">
                        {' '}
                        · {next.held ? t.productSales.startsOn(day(next.effectiveFrom, locale)) : t.productSales.endsOn(day(next.effectiveFrom, locale))}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-bold',
                        held ? 'bg-white/70 text-foreground hover:bg-white' : 'bg-[#0A66FF] text-white hover:bg-[#0952CC]',
                      )}
                      data-part={held ? 'end-product' : 'add-product'}
                      aria-label={
                        held
                          ? t.productSales.endTitle(t.productSales.names[p.key], school.name)
                          : t.productSales.addTitle(t.productSales.names[p.key], school.name)
                      }
                      onClick={() => onPick(school, p.key, !held)}
                    >
                      {held ? t.productSales.end : t.productSales.add}
                    </button>
                  </span>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface ChangeDraft {
  effectiveFrom: string;
  reason: string;
}

/** The draft as the API's body, or the first thing wrong with it. */
export function changeFromDraft(
  product: ProductKey,
  held: boolean,
  draft: ChangeDraft,
  now: number = Date.now(),
): { body: ChangeProduct } | { problem: 'start' | 'reason' } {
  let effectiveFrom: string | undefined;
  if (draft.effectiveFrom) {
    const from = new Date(draft.effectiveFrom);
    if (Number.isNaN(from.getTime()) || from.getTime() < now - 60_000) return { problem: 'start' };
    effectiveFrom = from.toISOString();
  }
  const reason = draft.reason.trim();
  if (reason.length < 3) return { problem: 'reason' };
  return { body: { productKey: product, held, reason, ...(effectiveFrom ? { effectiveFrom } : {}) } };
}

/**
 * Add or end one product for one school. The date and the reason first; then
 * the API is asked, as a dry run, what the change opens and closes (S4-PLT-50),
 * and the operator ticks every closing module the school holds data in before
 * the change can be sent - with exactly those ticks as the acknowledgement.
 * If something moved in between and the API still answers 409 with modules,
 * the form names them and asks again, as before.
 */
export function ChangeForm({
  pending,
  source,
  t,
  onDone,
  onCancel,
}: {
  pending: Pending;
  source: ProductsSource;
  t: Strings;
  onDone: (said: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<ChangeDraft>({ effectiveFrom: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [needsAck, setNeedsAck] = useState<readonly string[]>([]);
  const [preview, setPreview] = useState<ProductChange | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const name = t.productSales.names[pending.product];
  const tone = PRODUCT_TONES[pending.product];
  const stale = () => {
    setPreview(null);
    setTicked(new Set());
    setNeedsAck([]);
  };

  const check = async () => {
    const made = changeFromDraft(pending.product, pending.held, draft);
    if ('problem' in made) {
      setRefused(t.productSales.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.productSales.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      setPreview(await source.change(pending.school.schoolId, { ...made.body, dryRun: true }));
      setTicked(new Set());
    } catch (error) {
      setRefused(refusal(t, error));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (acknowledge: readonly string[]) => {
    const made = changeFromDraft(pending.product, pending.held, draft);
    if ('problem' in made) {
      setRefused(t.productSales.problems[made.problem]);
      return;
    }
    if (preview && preview.closedModulesWithData.some((m) => !ticked.has(m))) {
      setRefused(t.platformProducts.problems.ack);
      return;
    }
    if (isOffline()) {
      setRefused(t.productSales.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.change(
        pending.school.schoolId,
        acknowledge.length ? { ...made.body, acknowledgeClosedModules: [...acknowledge] } : made.body,
      );
      onDone(pending.held ? t.productSales.added(name, pending.school.name) : t.productSales.ended(name, pending.school.name));
    } catch (error) {
      if (error instanceof ProductsError && error.status === 409 && error.code === 'closes_modules_with_data') {
        // Something moved since the check: name what closes now and ask again.
        setPreview(null);
        setNeedsAck(error.modules);
        setRefused(null);
      } else setRefused(refusal(t, error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-4" data-form="change-product" data-school={pending.school.schoolId}>
      <span className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', tone.band)}>
          <Icon name={tone.icon} />
        </span>
        <span className="flex flex-col">
          <CardTitle>
            {pending.held ? t.productSales.addTitle(name, pending.school.name) : t.productSales.endTitle(name, pending.school.name)}
          </CardTitle>
          <span className="text-meta text-muted-foreground">
            {pending.held ? t.productSales.addLead : t.productSales.endLead}
          </span>
        </span>
      </span>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.productSales.fromLabel} hint={t.productSales.fromHint}>
          <DateTimeInput
            value={draft.effectiveFrom}
            data-field="from"
            onChange={(v) => {
              setDraft((d) => ({ ...d, effectiveFrom: v }));
              stale();
            }}
          />
        </Field>
        <Field label={t.productSales.reasonLabel}>
          <Textarea
            rows={2}
            maxLength={500}
            value={draft.reason}
            data-field="reason"
            onChange={(e) => {
              setDraft((d) => ({ ...d, reason: e.target.value }));
              stale();
            }}
          />
        </Field>
      </div>
      {preview ? <ChangePreview preview={preview} ticked={ticked} onTick={setTicked} t={t} /> : null}
      {needsAck.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4" role="alert" data-part="closes-modules">
          <span className="text-body font-semibold text-[#92400E]">{t.productSales.closesTitle}</span>
          <span className="flex flex-wrap gap-1.5">
            {needsAck.map((m) => (
              <span key={m} className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-meta font-semibold text-[#92400E]" data-module={m}>
                {t.planModules.items[m]?.name ?? m}
              </span>
            ))}
          </span>
          <span className="text-meta text-[#92400E]">{t.productSales.closesNote}</span>
        </div>
      ) : null}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} data-part="cancel" onClick={onCancel}>
          {t.productSales.cancel}
        </Button>
        {needsAck.length > 0 ? (
          <Button size="sm" disabled={busy} data-part="confirm-close" onClick={() => void submit(needsAck)}>
            {busy ? t.productSales.working : t.productSales.confirmClose}
          </Button>
        ) : preview ? (
          <Button
            size="sm"
            variant={pending.held ? 'default' : 'destructive'}
            disabled={busy || preview.closedModulesWithData.some((m) => !ticked.has(m))}
            data-part="confirm-change"
            onClick={() => void submit([...preview.closedModulesWithData])}
          >
            {busy ? t.productSales.working : t.platformProducts.confirm(pending.held ? 'add' : 'end')}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} data-part="submit-change" onClick={() => void check()}>
            {busy ? t.platformProducts.reviewing : t.platformProducts.review}
          </Button>
        )}
      </span>
    </Card>
  );
}

/** What a change opens and closes, from the dry run; a tick for each closing module that holds data. */
export function ChangePreview({
  preview,
  ticked,
  onTick,
  t,
}: {
  preview: ProductChange;
  ticked: ReadonlySet<string>;
  onTick: (next: ReadonlySet<string>) => void;
  t: Strings;
}) {
  const p = t.platformProducts;
  const name = (m: string) => t.planModules.items[m]?.name ?? m;
  const list = (title: string, empty: string, modules: readonly string[], part: string, chip: string, ink: string) => (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4" data-part={part}>
      <span className={cn('text-meta font-bold uppercase tracking-wider', ink)}>{title}</span>
      {modules.length === 0 ? (
        <span className="text-meta text-muted-foreground">{empty}</span>
      ) : (
        <span className="flex flex-wrap gap-1.5">
          {modules.map((m) => (
            <span key={m} className={cn('rounded-full px-2.5 py-1 text-meta font-semibold', chip)} data-module={m}>
              {name(m)}
              {preview.closedModulesWithData.includes(m) ? <b className="ml-1">· {p.holdsData}</b> : null}
            </span>
          ))}
        </span>
      )}
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-part="product-preview">
      {list(p.opens, p.opensNothing, preview.openedModules, 'opens', 'bg-[#DCFCE7] text-[#166534]', 'text-[#166534]')}
      {list(p.closes, p.closesNothing, preview.closedModules, 'closes', 'bg-[#FFE4E6] text-[#9F1239]', 'text-[#9F1239]')}
      {preview.closedModulesWithData.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 md:col-span-2" data-part="acknowledge">
          <p className="m-0 text-body text-[#92400E]">{p.acknowledgeLead}</p>
          {preview.closedModulesWithData.map((m) => (
            <label key={m} className="flex cursor-pointer items-center gap-2 text-body text-[#92400E]" data-ack={m}>
              <Checkbox
                checked={ticked.has(m)}
                onCheckedChange={(on) => {
                  const next = new Set(ticked);
                  if (on === true) next.add(m);
                  else next.delete(m);
                  onTick(next);
                }}
              />
              {p.acknowledge(name(m))}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function refusal(t: Strings, error: unknown): string {
  if (!(error instanceof ProductsError)) return t.productSales.failed;
  if (error.status === 0) return t.productSales.offlineAction;
  if (error.status === 403) return t.productSales.mayNotWrite;
  if (error.status === 409) return error.said || t.productSales.already;
  if (error.status === 422 || error.status === 400) return error.said || t.productSales.failed;
  return t.productSales.failed;
}

export function productsStatus({
  t,
  loaded,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  loaded: ProductOverview | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.productSales.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.productSales.offline : t.productSales.loadFailed,
      wrote: 'nothing',
      traceId: `platform-products-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  if (loaded.schools.length === 0) return { kind: 'empty', what: t.productSales.emptyWhat, action: t.productSales.emptyAction };
  return { kind: 'ready' };
}
