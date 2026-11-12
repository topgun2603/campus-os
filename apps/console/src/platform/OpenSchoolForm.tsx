import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Checkbox, Field, Input, Label, Select } from '../ui/index.js';
import { ProductChips } from './PackagePicker.js';
import { Check } from 'lucide-react';
import { byPrice, listPrice, planPrice, planTone, rupees } from './plan-price.js';
import type { Strings } from '../i18n/strings.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { SchoolsError } from './schools.source.js';
import type { CreateSchool, CreatedSchool, SchoolsSource } from './schools.source.js';
import type { Plan } from './plans.source.js';

/**
 * Opening a school from the Schools page (owner, 2026-11-01: "add a school
 * from the panel", S4-PLT-10). Its name and address, board and city, its first
 * campus, its principal, a plan and a trial. Checked here before anything is
 * sent; once open, the principal's sign-in is shown once and never again.
 */
export interface OpenSchoolDraft {
  name: string;
  slug: string;
  board: string;
  city: string;
  stateCode: string;
  campus: string;
  adminName: string;
  adminPhone: string;
  adminEmail: string;
  planId: string;
  trialDays: string;
  /** The board template and state holidays (S4-PLT-38); on unless unticked. */
  applyTemplate: boolean;
}

export const EMPTY_DRAFT: OpenSchoolDraft = {
  name: '',
  slug: '',
  board: 'cbse',
  city: '',
  stateCode: '',
  campus: '',
  adminName: '',
  adminPhone: '+91',
  adminEmail: '',
  planId: '',
  trialDays: '30',
  applyTemplate: true,
};

/** An address from a name: "St. Mary's Convent" is st-marys-convent. */
export const slugFrom = (name: string): string =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/** The draft as the API's body, or the first thing wrong with it. */
export function openFromDraft(
  draft: OpenSchoolDraft,
): { body: CreateSchool } | { problem: keyof Strings['platformSchool']['problems'] } {
  const name = draft.name.trim();
  if (name.length < 3) return { problem: 'name' };
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(draft.slug)) return { problem: 'slug' };
  if (draft.adminName.trim().length < 2) return { problem: 'admin' };
  const phone = draft.adminPhone.replace(/[\s-]/g, '');
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) return { problem: 'phone' };
  const email = draft.adminEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { problem: 'email' };
  // Every school opens on a package (ADR-0033).
  if (!draft.planId) return { problem: 'plan' };
  const trial = Math.min(90, Math.max(0, Math.round(Number(draft.trialDays) || 0)));
  return {
    body: {
      name,
      slug: draft.slug,
      board: draft.board as NonNullable<CreateSchool['board']>,
      adminName: draft.adminName.trim(),
      adminPhone: phone,
      trialDays: trial,
      planId: draft.planId,
      ...(draft.city.trim() ? { city: draft.city.trim() } : {}),
      ...(/^\d{2}$/.test(draft.stateCode) ? { stateCode: draft.stateCode } : {}),
      ...(draft.campus.trim() ? { campusName: draft.campus.trim() } : {}),
      ...(email ? { adminEmail: email } : {}),
      ...(draft.applyTemplate ? {} : { applyTemplate: false }),
    },
  };
}

export function OpenSchoolForm({
  source,
  plans,
  t,
  onOpened,
  onCancel,
  initial,
  framed = true,
}: {
  source: SchoolsSource;
  plans: Plan[];
  t: Strings;
  onOpened: (opened: CreatedSchool) => void;
  onCancel: () => void;
  /** Filled in from somewhere else: a sales lead becoming a trial (S4-PLT-37). */
  initial?: Partial<OpenSchoolDraft> | undefined;
  /**
   * In its own card with its own heading, as the brand form embeds it; false
   * inside the Schools screen's dialog (S4-PLT-57), which titles it and scrolls it.
   */
  framed?: boolean;
}) {
  const s = t.platformSchool;
  const [draft, setDraft] = useState<OpenSchoolDraft>(() =>
    initial ? { ...EMPTY_DRAFT, ...initial, slug: initial.slug ?? slugFrom(initial.name ?? '') } : EMPTY_DRAFT,
  );
  // Every school opens on a package (ADR-0033); with only one on offer, it is
  // that one - also when the plans arrive after the form is drawn.
  const onlyPlan = useMemo(() => {
    const active = plans.filter((p) => p.state === 'active');
    return active.length === 1 ? active[0]!.id : '';
  }, [plans]);
  useEffect(() => {
    if (onlyPlan) setDraft((d) => (d.planId ? d : { ...d, planId: onlyPlan }));
  }, [onlyPlan]);
  const [slugTouched, setSlugTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const set = (key: keyof OpenSchoolDraft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({
      ...d,
      [key]: e.target.value,
      ...(key === 'name' && !slugTouched ? { slug: slugFrom(e.target.value) } : {}),
    }));

  const submit = async () => {
    const made = openFromDraft(draft);
    if ('problem' in made) {
      setRefused(s.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(s.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onOpened(await source.open(made.body));
    } catch (error) {
      if (error instanceof SchoolsError && error.status === 409) setRefused(s.taken);
      else if (error instanceof SchoolsError && error.status === 403) setRefused(s.notAllowed);
      else if (error instanceof SchoolsError && error.status === 0) setRefused(s.offline);
      else if (error instanceof SchoolsError && error.status === 400 && error.said) setRefused(error.said);
      else setRefused(s.failed);
    } finally {
      setBusy(false);
    }
  };

  const body = (
    <>
      {framed ? (
        <header className="flex flex-col gap-1">
          <h2 className="m-0 text-[18px] font-bold text-foreground">{s.formTitle}</h2>
          <p className="m-0 text-meta text-muted-foreground">{s.formLead}</p>
        </header>
      ) : null}
      <div className={cn('grid grid-cols-1 gap-4 md:grid-cols-2', framed && 'xl:grid-cols-3')}>
        <Field label={s.name}>
          <Input value={draft.name} maxLength={120} data-field="name" onChange={set('name')} />
        </Field>
        <Field label={s.slug} hint={s.slugHint}>
          <Input
            value={draft.slug}
            maxLength={40}
            data-field="slug"
            onChange={(e) => {
              setSlugTouched(true);
              set('slug')({ target: { value: e.target.value.toLowerCase() } });
            }}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="open-board">{s.board}</Label>
          <Select
            label={s.board}
            value={draft.board}
            onChange={(v) => setDraft((d) => ({ ...d, board: v }))}
            options={Object.entries(s.boards).map(([value, label]) => ({ value, label }))}
          />
        </div>
        <Field label={s.city}>
          <Input value={draft.city} maxLength={80} data-field="city" onChange={set('city')} />
        </Field>
        <Field label={s.stateCode} hint={s.stateCodeHint}>
          <Input value={draft.stateCode} maxLength={2} inputMode="numeric" data-field="state" onChange={set('stateCode')} />
        </Field>
        <Field label={s.campus}>
          <Input value={draft.campus} maxLength={80} placeholder="Main Campus" data-field="campus" onChange={set('campus')} />
        </Field>
      </div>

      <div className={cn('grid grid-cols-1 gap-4 rounded-2xl bg-muted p-4', framed ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
        <Field label={s.adminName}>
          <Input value={draft.adminName} maxLength={120} data-field="admin-name" onChange={set('adminName')} />
        </Field>
        <Field label={s.adminPhone} hint={s.adminPhoneHint}>
          <Input value={draft.adminPhone} inputMode="tel" maxLength={16} data-field="admin-phone" onChange={set('adminPhone')} />
        </Field>
        <Field label={s.adminEmail} hint={s.adminEmailHint}>
          <Input type="email" value={draft.adminEmail} maxLength={200} data-field="admin-email" onChange={set('adminEmail')} />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label={s.trialDays} hint={s.trialHint}>
          <Input value={draft.trialDays} inputMode="numeric" maxLength={2} data-field="trial" onChange={set('trialDays')} />
        </Field>
      </div>

      <PackageCards
        plans={plans.filter((p) => p.state === 'active')}
        value={draft.planId}
        onChange={(planId) => setDraft((d) => ({ ...d, planId }))}
        t={t}
      />

      <label className="flex items-center gap-2 text-meta text-foreground">
        <Checkbox
          checked={draft.applyTemplate}
          data-field="apply-template"
          onCheckedChange={(v) => setDraft((d) => ({ ...d, applyTemplate: v === true }))}
        />
        {s.applyTemplate}
      </label>

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={busy} data-part="cancel" onClick={onCancel}>
          {s.cancel}
        </Button>
        <Button disabled={busy} data-part="open-school" onClick={() => void submit()}>
          {busy ? s.opening : s.open}
        </Button>
      </span>
    </>
  );

  return framed ? (
    <Card pad="default" className="flex flex-col gap-5 rounded-[20px]" data-form="open-school">
      {body}
    </Card>
  ) : (
    <div className="flex flex-col gap-5" data-form="open-school">
      {body}
    </div>
  );
}

/**
 * The package a school opens on (ADR-0033), as cards to choose from: its
 * name, its price and the products it holds. Cards, not a drop-down, because
 * there are two to five packages and the operator is choosing what is sold.
 */
export function PackageCards({
  plans,
  value,
  onChange,
  t,
  current,
  group = 'open-package',
}: {
  plans: Plan[];
  value: string;
  onChange: (planId: string) => void;
  t: Strings;
  /** The package the school is on now, marked so the change reads as a change (S4-PLT-63). */
  current?: string | null | undefined;
  /** The radio group's name, so two sets of cards on a page do not share one. */
  group?: string;
}) {
  const s = t.platformSchool;
  /*
   * Cheapest first, each in the colour its card has on the Plans page
   * (owner, 2026-11-12): a coloured band with the name and the price, the
   * products under it, and a tick on the one chosen. The radio is still there,
   * for the keyboard and a screen reader, drawn as the tick.
   */
  const ordered = byPrice(plans);
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label={s.plan} data-part="package-cards">
      <span className="cos-type-section-label">{s.plan}</span>
      {plans.length === 0 ? (
        <p className="m-0 rounded-card border border-dashed border-border p-4 text-meta text-muted-foreground" data-part="no-packages">
          {s.packageNone}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {ordered.map((p) => {
            const chosen = value === p.id;
            const perStudent = p.priceBasis === 'per_student_year';
            return (
              <label
                key={p.id}
                data-package={p.id}
                title={planPrice(p, t)}
                className={cn(
                  'group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-card transition-[transform,box-shadow,border-color] duration-150',
                  // Focus is a dashed outline, the choice a solid ring: the dialog focuses
                  // the first card on opening, and that must not read as chosen.
                  'outline-offset-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-dashed has-[:focus-visible]:outline-primary/60',
                  chosen
                    ? 'border-transparent ring-[3px] ring-primary ring-offset-2 ring-offset-card shadow-[0_18px_36px_-18px_var(--color-primary)]'
                    : 'border-border opacity-90 hover:-translate-y-0.5 hover:opacity-100 hover:shadow-raised',
                )}
              >
                <input
                  type="radio"
                  name={group}
                  className="sr-only"
                  checked={chosen}
                  data-package-choice={p.id}
                  onChange={() => onChange(p.id)}
                />
                <span className={cn('relative flex flex-col gap-1 bg-gradient-to-br px-4 pb-4 pt-3.5 text-white', planTone(plans, p.id))}>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold">{p.name}</span>
                    {current === p.id ? (
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide" data-part="package-current">
                        {s.packageCurrent}
                      </span>
                    ) : null}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-5 flex-none items-center justify-center rounded-full border-2 transition-colors',
                        chosen ? 'border-[#fff] bg-[#fff] text-[#0F172A]' : 'border-[#fff]/60',
                      )}
                    >
                      {chosen ? <Check className="size-3.5" strokeWidth={3.5} /> : null}
                    </span>
                  </span>
                  <span className="flex items-baseline gap-1.5" data-part="package-price">
                    <span className="text-[26px] font-extrabold leading-none tabular-nums">{rupees(listPrice(p))}</span>
                    {' '}
                    <span className="text-[11.5px] font-semibold opacity-85">
                      {perStudent ? t.platformTenants.unitPerStudentYear : t.platformTenants.unitPerSchoolMonth}
                    </span>
                  </span>
                </span>
                <span className="flex flex-1 flex-col gap-2 p-3.5">
                  <ProductChips keys={p.products} t={t} part="package-products" />
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** What the principal signs in with, shown once. */
export function OpenedCard({
  opened,
  t,
  onView,
  onDone,
}: {
  opened: CreatedSchool;
  t: Strings;
  onView?: (() => void) | undefined;
  onDone: () => void;
}) {
  const s = t.platformSchool;
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(key), () => undefined);
  };
  const row = (key: string, label: string, value: string) => (
    <span className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/15 px-4 py-3">
      <span className="flex flex-col">
        <span className="text-meta text-white/70">{label}</span>
        <span className="font-mono text-[17px] font-bold tracking-wide" data-part={key}>
          {value}
        </span>
      </span>
      <button
        type="button"
        className="rounded-full border-0 bg-white px-3 py-1 text-meta font-semibold text-[#15803D]"
        onClick={() => copy(key, value)}
      >
        {copied === key ? s.copied : s.copy}
      </button>
    </span>
  );
  return (
    <div
      className="relative flex flex-col gap-4 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#16A34A] via-[#15803D] to-[#065F46] p-6 text-white shadow-[0_24px_50px_-30px_rgba(21,128,61,0.9)]"
      data-part="opened"
      role="status"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-14 size-48 rounded-full bg-white/10" />
      <span className="relative flex flex-col gap-1">
        <span className="text-[20px] font-extrabold">{s.openedTitle(opened.name)}</span>
        <span className="text-body text-white/80">{s.openedLead}</span>
      </span>
      <div className="relative grid grid-cols-1 gap-3 md:grid-cols-2">
        {row('opened-login', s.login, opened.adminLogin)}
        {opened.temporaryPassword ? row('opened-password', s.password, opened.temporaryPassword) : null}
      </div>
      <span className={cn('relative text-meta text-white/80')}>
        {opened.temporaryPassword ? s.passwordNote : s.phoneOnly}
      </span>
      <span className="relative flex flex-wrap gap-2">
        {onView ? (
          <button
            type="button"
            className="rounded-full border-0 bg-white px-4 py-2 text-meta font-bold text-[#15803D]"
            data-part="view-opened"
            onClick={onView}
          >
            {s.view}
          </button>
        ) : null}
        <button
          type="button"
          className="rounded-full border border-white/60 bg-transparent px-4 py-2 text-meta font-semibold text-white"
          data-part="opened-done"
          onClick={onDone}
        >
          {s.done}
        </button>
      </span>
    </div>
  );
}
