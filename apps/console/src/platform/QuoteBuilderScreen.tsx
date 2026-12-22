import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  DatePicker,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Screen,
  Select,
  Skeleton,
  StatCard,
  Textarea,
} from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { LOCALES, LOCALE_NAMES, stringsFor } from '../i18n/strings.js';
import type { Locale, Strings } from '../i18n/strings.js';
import { Icon } from '../shell/icons.js';
import { useTenant } from '../shell/tenant-context.js';
import { cn } from '../lib/cn.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import { PRODUCT_TONES } from './product-tones.js';
import { MODULE_ICONS, PRODUCT_ORDER } from './ModuleTiles.js';
import type { PlugInModuleKey } from './modules.source.js';
import type { ProductKey } from './products.source.js';
import { FormDialog } from './FormDialog.js';
import { QuotesError } from './quotes.source.js';
import type { CreateQuote, Quote, QuoteBuilderData, QuotesSource } from './quotes.source.js';

/**
 * The quote builder (S4-PLT-36, META-88).
 *
 * Pick products, the optional modules inside them and a student count; the
 * price - each product's base plus each module's add-on, per student a month
 * (DEC-10), times the students, a month and a year, GST at 18% beside it -
 * follows as you pick. Saved against a lead or a school, it gets a number and
 * a validity date, and prints as a one-page quote in the language the
 * principal reads; the browser's print makes the PDF.
 *
 * The arithmetic here is the API's (quotes.ts, priceQuote); what is saved is
 * what the API worked out, at the prices of the moment it was saved.
 */
export interface QuoteBuilderProps {
  source: QuotesSource;
}

export interface Pick {
  products: ProductKey[];
  modules: PlugInModuleKey[];
  students: number;
}

export interface Priced {
  lines: { kind: 'product' | 'module'; key: string; perStudentMonthPaise: number }[];
  perStudentMonthPaise: number;
  monthlyPaise: number;
  monthlyGstPaise: number;
  yearlyPaise: number;
  yearlyGstPaise: number;
}

/** The API's priceQuote, for the figures shown while picking. */
export function priceOf(pick: Pick, data: QuoteBuilderData): Priced {
  const productPrice = new Map(data.products.items.map((p) => [p.key, p.perStudentMonthPaise ?? 0]));
  const modulePrice = new Map(data.catalogue.items.map((m) => [m.key, m.perStudentMonthPaise ?? 0]));
  const lines = [
    ...PRODUCT_ORDER.filter((k) => pick.products.includes(k)).map((key) => ({
      kind: 'product' as const,
      key,
      perStudentMonthPaise: productPrice.get(key) ?? 0,
    })),
    ...data.catalogue.items
      .filter((m) => pick.modules.includes(m.key))
      .map((m) => ({ kind: 'module' as const, key: m.key, perStudentMonthPaise: modulePrice.get(m.key) ?? 0 })),
  ];
  const perStudent = lines.reduce((s, l) => s + l.perStudentMonthPaise, 0);
  const monthly = perStudent * Math.max(0, pick.students);
  const tax = (amount: number) => Math.round((amount * data.quotes.gstBasisPoints) / 10_000);
  return {
    lines,
    perStudentMonthPaise: perStudent,
    monthlyPaise: monthly,
    monthlyGstPaise: tax(monthly),
    yearlyPaise: monthly * 12,
    yearlyGstPaise: tax(monthly * 12),
  };
}

interface Draft {
  products: ProductKey[];
  modules: PlugInModuleKey[];
  students: string;
  recipient: 'lead' | 'school';
  recipientId: string;
  language: Locale;
  validUntil: string;
  note: string;
}

/** The draft as the API's body, or the first thing wrong with it. */
export function quoteFromDraft(draft: Draft): { body: CreateQuote } | { problem: keyof Strings['quotes']['problems'] } {
  if (draft.products.length === 0) return { problem: 'products' };
  const students = Number(draft.students);
  if (!Number.isInteger(students) || students < 1 || students > 100_000) return { problem: 'students' };
  if (!draft.recipientId) return { problem: 'recipient' };
  return {
    body: {
      products: draft.products,
      modules: draft.modules,
      students,
      language: draft.language,
      ...(draft.recipient === 'lead' ? { leadId: draft.recipientId } : { schoolId: draft.recipientId }),
      ...(draft.validUntil ? { validUntil: draft.validUntil } : {}),
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
    },
  };
}

const EMPTY: Draft = {
  products: [],
  modules: [],
  students: '',
  recipient: 'lead',
  recipientId: '',
  language: 'en',
  validUntil: '',
  note: '',
};

export function QuoteBuilderScreen({ source }: QuoteBuilderProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<QuoteBuilderData | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printing, setPrinting] = useState<Quote | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    source
      .load()
      .then((data) => {
        if (mine === token.current) setLoaded(data);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof QuotesError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const priced = useMemo(
    () =>
      loaded
        ? priceOf({ products: draft.products, modules: draft.modules, students: Number(draft.students) || 0 }, loaded)
        : null,
    [loaded, draft.products, draft.modules, draft.students],
  );

  const toggleProduct = (key: ProductKey) =>
    setDraft((d) => {
      const on = d.products.includes(key);
      const modules = on
        ? d.modules.filter((m) => loaded?.catalogue.items.find((i) => i.key === m)?.product !== key)
        : d.modules;
      return { ...d, products: on ? d.products.filter((p) => p !== key) : [...d.products, key], modules };
    });
  const toggleModule = (key: PlugInModuleKey) =>
    setDraft((d) => ({ ...d, modules: d.modules.includes(key) ? d.modules.filter((m) => m !== key) : [...d.modules, key] }));

  const save = async () => {
    const made = quoteFromDraft(draft);
    if ('problem' in made) {
      setRefused(t.quotes.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.quotes.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const quote = await source.create(made.body);
      setMessage(t.quotes.saved(quote.number));
      setDraft(EMPTY);
      setPrinting(quote);
      setLoaded((l) => (l ? { ...l, quotes: { ...l.quotes, items: [quote, ...l.quotes.items] } } : l));
    } catch (error) {
      if (error instanceof QuotesError && error.status === 0) setRefused(t.quotes.offlineAction);
      else if (error instanceof QuotesError && error.status === 403) setRefused(t.quotes.mayNotWrite);
      else if (error instanceof QuotesError && (error.status === 422 || error.status === 404 || error.status === 400)) {
        setRefused(error.said || t.quotes.failed);
      } else setRefused(t.quotes.failed);
    } finally {
      setBusy(false);
    }
  };

  const status = quotesStatus({ t, loaded, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="quote-builder">
      <style>{PRINT_CSS}</style>
      <header className="flex flex-col gap-1" data-noprint="">
        <h1 className="cos-type-page-title m-0">{t.quotes.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.quotes.lead}</p>
      </header>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#DCFCE7] px-4 py-2.5 text-body font-semibold text-[#166534]" role="status" data-part="quote-message">
          {message}
        </p>
      ) : null}
      <Screen status={status} skeleton={<QuotesSkeleton />}>
        {loaded && priced ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Stats data={loaded} t={t} />
            <div className="grid grid-cols-1 gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1fr)_360px]">
              <Builder data={loaded} draft={draft} setDraft={setDraft} t={t} onProduct={toggleProduct} onModule={toggleModule} />
              <Summary priced={priced} students={Number(draft.students) || 0} t={t} busy={busy} refused={refused} onSave={() => void save()} />
            </div>
            {/* The sheet opens over the page to read and print, never under the list (S4-PLT-65). */}
            <FormDialog open={printing !== null} onClose={() => setPrinting(null)} name="quote-sheet" width={900}>
              {printing ? <QuoteSheet key={printing.id} quote={printing} catalogue={loaded.catalogue} onClose={() => setPrinting(null)} /> : null}
            </FormDialog>
            <Saved data={loaded} t={t} onPrint={(q) => setPrinting(q)} />
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

/** Print the quote sheet alone: the browser's own print to PDF. */
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  [data-print-sheet], [data-print-sheet] * { visibility: visible !important; }
  [data-print-sheet] { position: absolute; inset: 0 auto auto 0; width: 100%; box-shadow: none !important; border: 0 !important; }
  [data-print-sheet] [data-noprint] { display: none !important; }
  [data-dialog="quote-sheet"] { position: static !important; transform: none !important; max-height: none !important; max-width: none !important; width: 100% !important; overflow: visible !important; border: 0 !important; box-shadow: none !important; }
  [data-dialog="quote-sheet"] * { overflow: visible !important; max-height: none !important; }
}`;

function QuotesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="quote-builder">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} style={{ height: 88 }} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton style={{ width: '30%', height: 18 }} />
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} style={{ height: 96 }} />
            ))}
          </div>
          <Skeleton style={{ width: '100%', height: 120 }} />
        </Card>
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton style={{ width: '50%', height: 18 }} />
          <Skeleton style={{ width: '100%', height: 220 }} />
        </Card>
      </div>
    </div>
  );
}

function Stats({ data, t }: { data: QuoteBuilderData; t: Strings }) {
  const open = data.quotes.items.filter((q) => !q.expired);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" data-part="quote-stats" data-noprint="">
      <StatCard label={t.quotes.statSaved} value={String(data.quotes.items.length)} tint="blue" icon={<Icon name="invoices" />} />
      <StatCard label={t.quotes.statOpen} value={String(open.length)} tint="green" icon={<Icon name="plans" />} />
      <StatCard
        label={t.quotes.statOpenValue}
        value={rupees(open.reduce((s, q) => s + q.monthlyPaise, 0))}
        tint="purple"
        icon={<Icon name="billing" />}
        note={t.quotes.statOpenValueNote}
      />
      <StatCard label={t.quotes.statExpired} value={String(data.quotes.items.length - open.length)} tint="amber" icon={<Icon name="overdue" />} />
    </div>
  );
}

function Builder({
  data,
  draft,
  setDraft,
  t,
  onProduct,
  onModule,
}: {
  data: QuoteBuilderData;
  draft: Draft;
  setDraft: (fn: (d: Draft) => Draft) => void;
  t: Strings;
  onProduct: (key: ProductKey) => void;
  onModule: (key: PlugInModuleKey) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const optional = data.catalogue.items.filter((m) => !m.core && draft.products.includes(m.product));
  const recipients =
    draft.recipient === 'lead'
      ? data.leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost').map((l) => ({ value: l.id, label: l.schoolName }))
      : data.products.schools.map((s) => ({ value: s.schoolId, label: s.name }));
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-5" data-part="builder" data-noprint="">
      <section className="flex flex-col gap-3">
        <CardTitle>{t.quotes.stepProducts}</CardTitle>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
          {data.products.items.map((p) => {
            const on = draft.products.includes(p.key);
            const tone = PRODUCT_TONES[p.key];
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={on}
                data-pick-product={p.key}
                onClick={() => onProduct(p.key)}
                className={cn(
                  'relative flex flex-col items-start gap-2 overflow-hidden rounded-2xl border p-3 text-left transition-shadow',
                  on ? cn('border-transparent bg-gradient-to-br text-white shadow-[0_16px_30px_-20px_rgba(15,23,42,0.8)]', tone.band) : 'border-border bg-card hover:shadow-[0_12px_24px_-20px_rgba(15,23,42,0.6)]',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('flex size-8 items-center justify-center rounded-lg [&_svg]:size-4', on ? 'bg-white/20' : cn('bg-gradient-to-br text-white', tone.band))}
                >
                  <Icon name={tone.icon} />
                </span>
                <span className="text-body font-bold">{t.productSales.names[p.key]}</span>
                <span className={cn('text-meta', on ? 'text-white/85' : 'text-muted-foreground')}>
                  {p.perStudentMonthPaise === null ? t.productSales.notPriced : t.quotes.perStudent(rupees(p.perStudentMonthPaise))}
                </span>
                {on ? (
                  <span aria-hidden="true" className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-white text-[#15803D]">
                    <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <span className="flex flex-col gap-0.5">
          <CardTitle>{t.quotes.stepModules}</CardTitle>
          <span className="text-meta text-muted-foreground">{t.quotes.modulesLead}</span>
        </span>
        {optional.length === 0 ? (
          <p className="m-0 rounded-2xl border border-dashed border-border px-4 py-3 text-meta text-muted-foreground" data-part="no-optional">
            {draft.products.length === 0 ? t.quotes.pickProductFirst : t.quotes.noOptional}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {optional.map((m) => {
              const on = draft.modules.includes(m.key);
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={on}
                  data-pick-module={m.key}
                  onClick={() => onModule(m.key)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-meta font-semibold transition-colors',
                    on ? cn('border-transparent', PRODUCT_TONES[m.product].chip) : 'border-border bg-card text-foreground hover:bg-[#F6F8FC]',
                  )}
                >
                  <span aria-hidden="true" className={cn('flex size-6 items-center justify-center rounded-full bg-gradient-to-br text-white [&_svg]:size-3.5', PRODUCT_TONES[m.product].band)}>
                    <Icon name={MODULE_ICONS[m.key]} />
                  </span>
                  {t.moduleTiles.names[m.key]}
                  <span className="font-normal opacity-75">
                    {m.perStudentMonthPaise === null ? t.quotes.unpriced : `+${rupees(m.perStudentMonthPaise)}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <CardTitle>{t.quotes.stepFor}</CardTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t.quotes.studentsLabel}>
            <Input
              inputMode="numeric"
              value={draft.students}
              data-field="students"
              onChange={(e) => {
                const value = e.target.value;
                setDraft((d) => ({ ...d, students: value }));
              }}
            />
          </Field>
          <Field label={t.quotes.languageLabel}>
            <Select
              label={t.quotes.languageLabel}
              value={draft.language}
              onChange={(v) => setDraft((d) => ({ ...d, language: v as Locale }))}
              options={LOCALES.map((code) => ({ value: code, label: LOCALE_NAMES[code] }))}
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-body font-medium text-foreground">{t.quotes.forLabel}</span>
            <span className="flex rounded-full border border-border bg-card p-0.5" role="group">
              {(['lead', 'school'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={draft.recipient === r}
                  data-recipient={r}
                  className={cn(
                    'flex-1 rounded-full px-3 py-1.5 text-meta font-semibold',
                    draft.recipient === r ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => setDraft((d) => ({ ...d, recipient: r, recipientId: '' }))}
                >
                  {r === 'lead' ? t.quotes.forLead : t.quotes.forSchool}
                </button>
              ))}
            </span>
          </div>
          <Field label={draft.recipient === 'lead' ? t.quotes.leadLabel : t.quotes.schoolLabel}>
            <Select
              label={draft.recipient === 'lead' ? t.quotes.leadLabel : t.quotes.schoolLabel}
              value={draft.recipientId}
              placeholder={recipients.length === 0 ? t.quotes.noneToPick : t.quotes.pick}
              onChange={(v) => setDraft((d) => ({ ...d, recipientId: v }))}
              options={recipients}
            />
          </Field>
          <Field label={t.quotes.validLabel} hint={t.quotes.validHint}>
            <DatePicker
              label={t.quotes.validLabel}
              placeholder={t.quotes.validLabel}
              clearLabel={t.calendarsUi.clearDate}
              locale={locale}
              value={draft.validUntil}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(v) => setDraft((d) => ({ ...d, validUntil: v }))}
            />
          </Field>
          <Field label={t.quotes.noteLabel}>
            <Textarea rows={2} maxLength={1000} value={draft.note} data-field="note" onChange={(e) => {
              const value = e.target.value;
              setDraft((d) => ({ ...d, note: value }));
            }} />
          </Field>
        </div>
      </section>
    </Card>
  );
}

function Summary({
  priced,
  students,
  t,
  busy,
  refused,
  onSave,
}: {
  priced: Priced;
  students: number;
  t: Strings;
  busy: boolean;
  refused: string | null;
  onSave: () => void;
}) {
  const row = (label: string, value: string, part: string, strong = false) => (
    <span className={cn('flex items-baseline justify-between gap-3', strong ? 'text-body font-bold text-white' : 'text-meta text-white/75')} data-part={part}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </span>
  );
  return (
    <aside className="lg:sticky lg:top-4 lg:self-start" data-part="summary" data-noprint="">
      <div className="relative flex flex-col gap-4 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-5 text-white shadow-[0_24px_50px_-30px_rgba(13,42,107,0.9)]">
        <span aria-hidden="true" className="pointer-events-none absolute -right-14 -top-14 size-44 rounded-full bg-white/10" />
        <span className="relative text-body font-semibold text-white/80">{t.quotes.summaryTitle}</span>
        <span className="relative flex items-baseline gap-1.5">
          <span className="text-[34px] font-extrabold leading-none tabular-nums" data-part="sum-monthly">
            {rupees(priced.monthlyPaise)}
          </span>
          <span className="text-meta text-white/70">{t.quotes.perMonthBeforeGst}</span>
        </span>
        <span className="relative flex flex-col gap-1.5 border-y border-white/15 py-3">
          {priced.lines.length === 0 ? (
            <span className="text-meta text-white/70">{t.quotes.nothingPicked}</span>
          ) : (
            priced.lines.map((l) => (
              <span key={`${l.kind}-${l.key}`} className="flex items-baseline justify-between gap-3 text-meta" data-line={l.key}>
                <span className={cn(l.kind === 'module' && 'pl-3 text-white/75')}>
                  {l.kind === 'product' ? t.productSales.names[l.key as ProductKey] : `+ ${t.moduleTiles.names[l.key as PlugInModuleKey]}`}
                </span>
                <span className="tabular-nums text-white/85">{rupees(l.perStudentMonthPaise)}</span>
              </span>
            ))
          )}
        </span>
        <span className="relative flex flex-col gap-1.5">
          {row(t.quotes.perStudentLabel, rupees(priced.perStudentMonthPaise), 'sum-per-student')}
          {row(t.quotes.studentsTimes(students), rupees(priced.monthlyPaise), 'sum-month')}
          {row(t.quotes.gst, rupees(priced.monthlyGstPaise), 'sum-month-gst')}
          {row(t.quotes.monthWithGst, rupees(priced.monthlyPaise + priced.monthlyGstPaise), 'sum-month-total', true)}
          {row(t.quotes.yearWithGst, rupees(priced.yearlyPaise + priced.yearlyGstPaise), 'sum-year-total', true)}
        </span>
        {refused ? (
          <p className="relative m-0 rounded-xl bg-white/95 px-3 py-2 text-meta font-semibold text-destructive" role="alert" data-part="refused">
            {refused}
          </p>
        ) : null}
        <Button className="relative bg-white text-[#0B1E4A] hover:bg-white/90" disabled={busy} data-part="save-quote" onClick={onSave}>
          {busy ? t.quotes.working : t.quotes.save}
        </Button>
        <span className="relative text-[11px] leading-snug text-white/55">{t.quotes.basis}</span>
      </div>
    </aside>
  );
}

function Saved({ data, t, onPrint }: { data: QuoteBuilderData; t: Strings; onPrint: (q: Quote) => void }) {
  const locale = useLanguage()?.locale ?? 'en';
  return (
    <Card pad="default" className="flex flex-col gap-4" data-part="saved-quotes" data-noprint="">
      <CardTitle>{t.quotes.savedTitle}</CardTitle>
      {data.quotes.items.length === 0 ? (
        <p className="m-0 rounded-2xl border border-dashed border-border px-4 py-6 text-center text-meta text-muted-foreground" data-part="no-quotes">
          {t.quotes.noQuotes}
        </p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
          {data.quotes.items.map((q) => (
            <li key={q.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-[#F8FAFF] p-4" data-quote={q.number}>
              <span className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 flex-col">
                  <span className="font-mono text-meta font-bold text-[#0A66FF]">{q.number}</span>
                  <span className="truncate text-body font-bold text-foreground">{q.recipientName}</span>
                </span>
                <Badge tone={q.expired ? 'highRisk' : 'paid'} data-part="validity">
                  {q.expired ? t.quotes.expiredOn(day(q.validUntil, locale)) : t.quotes.validTill(day(q.validUntil, locale))}
                </Badge>
              </span>
              <span className="flex flex-wrap gap-1.5">
                {q.lines.map((l) => (
                  <span
                    key={`${l.kind}-${l.key}`}
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                      l.kind === 'product' ? PRODUCT_TONES[l.key as ProductKey]?.chip : 'bg-[#F1F5F9] text-[#475569]',
                    )}
                  >
                    {l.kind === 'product' ? t.productSales.names[l.key as ProductKey] : t.moduleTiles.names[l.key as PlugInModuleKey]}
                  </span>
                ))}
              </span>
              <span className="flex items-end justify-between gap-2">
                <span className="flex flex-col">
                  <span className="text-[20px] font-extrabold leading-none tabular-nums text-foreground">{rupees(q.monthlyPaise)}</span>
                  <span className="text-meta text-muted-foreground">{t.quotes.monthFor(q.students)}</span>
                </span>
                <Button size="xs" variant="secondary" data-part="print" onClick={() => onPrint(q)}>
                  {t.quotes.print}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The quote as a principal reads it, in the quote's own language. Printed alone. */
export function QuoteSheet({
  quote,
  catalogue,
  onClose,
}: {
  quote: Quote;
  catalogue: QuoteBuilderData['catalogue'];
  onClose: () => void;
}) {
  const s = stringsFor(quote.language);
  const ui = useStrings();
  const name = (l: Quote['lines'][number]) =>
    l.kind === 'product' ? s.productSales.names[l.key as ProductKey] : s.moduleTiles.names[l.key as PlugInModuleKey];
  const included = (product: ProductKey) =>
    catalogue.items.filter((m) => m.core && m.product === product).map((m) => s.moduleTiles.names[m.key]);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-part="quote-sheet">
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5" data-noprint="">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">
          {s.quotes.sheet.title} {quote.number}
        </DialogTitle>
        <DialogDescription>{quote.recipientName}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
    <Card pad="default" className="flex flex-col gap-5 bg-white" data-print-sheet="" data-sheet={quote.number} lang={quote.language}>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <span className="flex flex-col gap-1">
          <img src="/brand/realtime-schools-logo.svg" alt="Realtime Schools" className="h-16 w-fit" />
          <span className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#041D5D]">Learn. Grow. Lead.</span>
          <span className="text-meta text-muted-foreground">{s.quotes.sheet.from}</span>
        </span>
        <span className="flex flex-col items-end gap-1 text-right">
          <span className="text-[20px] font-bold text-foreground">{s.quotes.sheet.title}</span>
          <span className="font-mono text-body font-bold text-[#0A66FF]">{quote.number}</span>
          <span className="text-meta text-muted-foreground">{s.quotes.sheet.dated(day(quote.createdAt, quote.language))}</span>
          <span className="text-meta text-muted-foreground">{s.quotes.sheet.valid(day(quote.validUntil, quote.language))}</span>
        </span>
      </header>
      <span className="flex flex-col gap-0.5">
        <span className="text-meta text-muted-foreground">{s.quotes.sheet.to}</span>
        <span className="text-[18px] font-bold text-foreground">{quote.recipientName}</span>
        <span className="text-meta text-muted-foreground">{s.quotes.sheet.forStudents(quote.students)}</span>
      </span>
      <table className="w-full border-collapse text-body">
        <thead>
          <tr className="border-b border-border text-left text-meta text-muted-foreground">
            <th className="py-2 font-semibold">{s.quotes.sheet.item}</th>
            <th className="py-2 text-right font-semibold">{s.quotes.sheet.perStudent}</th>
            <th className="py-2 text-right font-semibold">{s.quotes.sheet.monthly}</th>
          </tr>
        </thead>
        <tbody>
          {quote.lines.map((l) => (
            <tr key={`${l.kind}-${l.key}`} className="border-b border-dashed border-border align-top">
              <td className="py-2">
                <span className="font-semibold text-foreground">{name(l)}</span>
                {l.kind === 'product' ? (
                  <span className="block text-meta text-muted-foreground">{s.quotes.sheet.includes(included(l.key as ProductKey).join(', ') || '-')}</span>
                ) : (
                  <span className="block text-meta text-muted-foreground">{s.quotes.sheet.optional}</span>
                )}
              </td>
              <td className="py-2 text-right tabular-nums">{rupees(l.perStudentMonthPaise)}</td>
              <td className="py-2 text-right tabular-nums">{rupees(l.perStudentMonthPaise * quote.students)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="m-0 ml-auto grid w-full max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-body">
        <dt className="text-muted-foreground">{s.quotes.sheet.monthBeforeGst}</dt>
        <dd className="m-0 text-right tabular-nums">{rupees(quote.monthlyPaise)}</dd>
        <dt className="text-muted-foreground">{s.quotes.gst}</dt>
        <dd className="m-0 text-right tabular-nums">{rupees(quote.monthlyGstPaise)}</dd>
        <dt className="font-bold text-foreground">{s.quotes.monthWithGst}</dt>
        <dd className="m-0 text-right font-bold tabular-nums">{rupees(quote.monthlyPaise + quote.monthlyGstPaise)}</dd>
        <dt className="font-bold text-foreground">{s.quotes.yearWithGst}</dt>
        <dd className="m-0 text-right font-bold tabular-nums" data-part="sheet-year">
          {rupees(quote.yearlyPaise + quote.yearlyGstPaise)}
        </dd>
      </dl>
      {quote.note ? <p className="m-0 rounded-xl bg-[#F6F8FC] px-4 py-3 text-meta text-foreground">{quote.note}</p> : null}
      <p className="m-0 text-[11px] leading-snug text-muted-foreground">{s.quotes.sheet.terms}</p>
    </Card>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-6 py-4" data-noprint="">
        <Button variant="secondary" onClick={onClose}>
          {ui.quotes.closeSheet}
        </Button>
        <Button className="font-bold" data-part="print-now" onClick={() => window.print()}>
          {ui.quotes.printNow}
        </Button>
      </footer>
    </div>
  );
}

export function quotesStatus({
  t,
  loaded,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  loaded: QuoteBuilderData | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) return { kind: 'noPermission', module: t.quotes.module, roles: [...roles], onRefused: () => undefined };
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.quotes.offline : t.quotes.loadFailed,
      wrote: 'nothing',
      traceId: `platform-quotes-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  if (loaded.products.items.every((p) => p.perStudentMonthPaise === null)) {
    return { kind: 'empty', what: t.quotes.emptyWhat, action: t.quotes.emptyAction };
  }
  return { kind: 'ready' };
}
