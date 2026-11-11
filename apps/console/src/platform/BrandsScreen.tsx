import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Copy, Globe, Hourglass, PauseCircle, Pencil, Plus, Palette, RefreshCw, UserPlus } from 'lucide-react';
import { DataTable, Screen, Skeleton, type Column, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Checkbox, Field, Input, Select, StatCard, StatRow } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { BrandsStrings, Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { BrandsError } from './brands.source.js';
import type { Brand, BrandColours, BrandsSource, Seller } from './brands.source.js';
import { OpenSchoolForm, OpenedCard } from './OpenSchoolForm.js';
import type { Plan } from './plans.source.js';
import type { CreatedSchool, SchoolsSource } from './schools.source.js';

/**
 * White-label brands (S4-PLT-08, ADR-0026), on the white_label cell.
 *
 * Setting up a white-label customer without a developer: their seller - or,
 * for a customer not on the platform yet, their school opened right here
 * (S4-PLT-52) - the name, logo and four colours the LMS site wears for them (with a preview of
 * the header and the call to action), and the domain - with the TXT record
 * the customer adds and a Check button that serves the brand once DNS shows
 * it. The API refuses what will not read (text too light on white) and says
 * so in its own words; this screen shows those words. Pausing a brand makes
 * its domain the marketplace again.
 */
export interface BrandsScreenProps {
  source: BrandsSource;
  /**
   * Opens a customer who is not on the platform yet, from the brand form
   * (S4-PLT-52). Absent, a brand can be made only for someone already there.
   */
  schools?: SchoolsSource | undefined;
  plans?: (() => Promise<Plan[]>) | undefined;
}

type BrandState = 'live' | 'waiting' | 'noDomain' | 'paused';

export const brandState = (b: Brand): BrandState =>
  b.state === 'paused' ? 'paused' : b.live ? 'live' : b.domain ? 'waiting' : 'noDomain';

const STATE_TONE: Record<BrandState, 'paid' | 'pending' | 'skipped' | 'read'> = {
  live: 'paid',
  waiting: 'pending',
  noDomain: 'skipped',
  paused: 'read',
};

const HEX = /^#[0-9A-Fa-f]{6}$/;
const COLOUR_KEYS = ['primary', 'deep', 'cta', 'ink'] as const;
const DEFAULT_COLOURS: BrandColours = { primary: '#1F6FEB', deep: '#123E7A', cta: '#FFB020', ink: '#0F172A' };

/** Black or white, whichever reads better on [hex] - as the API and the site choose it. */
export function inkOn(hex: string): string {
  const lum = (h: string) => {
    const channel = (i: number) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  if (!HEX.test(hex)) return '#000000';
  const l = lum(hex);
  return (1.05 / (l + 0.05) >= (l + 0.05) / 0.05) ? '#FFFFFF' : '#000000';
}

type Editing = { kind: 'new' } | { kind: 'edit'; brand: Brand };

export function BrandsScreen({ source, schools, plans }: BrandsScreenProps) {
  const all = useStrings();
  const t = all.brands;
  const { user } = useTenant();
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source.list().then(
      (rows) => mine === token.current && setBrands(rows),
      (error: unknown) => mine === token.current && setFailure(error instanceof BrandsError ? error.status : 0),
    );
  }, [source]);

  useEffect(load, [load]);

  /** Puts a changed brand in its row, so the table moves without a reload. */
  const replace = (b: Brand) => setBrands((rows) => (rows ? rows.map((r) => (r.id === b.id ? b : r)) : rows));

  const act = async (b: Brand, what: 'check' | 'pause' | 'resume') => {
    if (isOffline()) return setMessage(t.offlineAction);
    setBusy(`${what}:${b.id}`);
    setMessage(null);
    try {
      if (what === 'check') {
        const next = await source.verify(b.id);
        replace(next);
        setMessage(t.provenNow(next.domain ?? ''));
      } else {
        const next = await source.update(b.id, { state: what === 'pause' ? 'paused' : 'active' });
        replace(next);
        setMessage(what === 'pause' ? t.pausedNow(next.name) : t.resumedNow(next.name));
      }
    } catch (error) {
      // A missing TXT record is a 422 that names the record: shown as said.
      if (error instanceof BrandsError && error.status === 422 && error.detail) setMessage(error.detail);
      else if (error instanceof BrandsError && error.status === 0) setMessage(t.offlineAction);
      else setMessage(t.saveFailed);
    } finally {
      setBusy(null);
    }
  };

  const totals = useMemo(() => {
    if (!brands) return null;
    const by = (s: BrandState) => brands.filter((b) => brandState(b) === s).length;
    return { all: brands.length, live: by('live'), waiting: by('waiting'), paused: by('paused') };
  }, [brands]);

  const columns = useMemo<Column<Brand>[]>(
    () => [
      {
        id: 'brand',
        header: t.col.brand,
        cell: ({ row }) => <BrandName brand={row.original} />,
      },
      {
        id: 'seller',
        header: t.col.seller,
        cell: ({ row }) => <span className="whitespace-nowrap">{row.original.seller.name}</span>,
      },
      {
        id: 'domain',
        header: t.col.domain,
        cell: ({ row }) => {
          const b = row.original;
          const s = brandState(b);
          return (
            <span className="flex flex-col items-start gap-1">
              {b.domain ? <span className="whitespace-nowrap font-medium">{b.domain}</span> : null}
              <Badge tone={STATE_TONE[s]} data-part="state" data-state={s}>
                {t.states[s]}
              </Badge>
            </span>
          );
        },
      },
      {
        id: 'shows',
        header: t.col.shows,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-muted-foreground">{row.original.showMarketplace ? t.showsMarketplace : t.showsOwn}</span>
        ),
      },
      {
        id: 'actions',
        header: t.col.actions,
        cell: ({ row }) => {
          const b = row.original;
          const s = brandState(b);
          return (
            <span className="flex flex-wrap justify-end gap-1.5">
              {s === 'waiting' ? (
                <Button size="sm" data-part="check" disabled={busy !== null} onClick={() => void act(b, 'check')}>
                  <RefreshCw className="size-4" aria-hidden="true" /> {busy === `check:${b.id}` ? t.checking : t.check}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                data-part="edit"
                onClick={() => {
                  setMessage(null);
                  setEditing({ kind: 'edit', brand: b });
                }}
              >
                <Pencil className="size-4" aria-hidden="true" /> {t.edit}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                data-part={b.state === 'paused' ? 'resume' : 'pause'}
                disabled={busy !== null}
                onClick={() => void act(b, b.state === 'paused' ? 'resume' : 'pause')}
              >
                {b.state === 'paused' ? t.resume : t.pause}
              </Button>
            </span>
          );
        },
      },
    ],
    // act reads the latest state through its setters, so busy and t are enough.
    [t, busy],
  );

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `brands-${failure}`, onRetry: load }
        : brands === null
          ? { kind: 'loading' }
          : brands.length === 0 && !editing
            ? { kind: 'empty', what: t.emptyWhat, action: t.emptyAction, onAction: () => setEditing({ kind: 'new' }) }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="brands">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{t.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
        </span>
        {failure === 403 ? null : (
          <Button
            data-part="add"
            onClick={() => {
              setMessage(null);
              setEditing({ kind: 'new' });
            }}
          >
            <Plus className="size-4" aria-hidden="true" /> {t.add}
          </Button>
        )}
      </header>

      {failure === 403 ? null : (
        <StatRow>
          <StatCard label={t.stats.brands} value={totals ? String(totals.all) : null} icon={<Palette />} tint="purple" />
          <StatCard label={t.stats.live} value={totals ? String(totals.live) : null} icon={<CheckCircle2 />} tint="green" note={t.statsNote.live} />
          <StatCard label={t.stats.waiting} value={totals ? String(totals.waiting) : null} icon={<Hourglass />} tint="amber" note={t.statsNote.waiting} />
          <StatCard label={t.stats.paused} value={totals ? String(totals.paused) : null} icon={<PauseCircle />} tint="rose" note={t.statsNote.paused} />
        </StatRow>
      )}

      {message ? (
        <p className="m-0 rounded-section border border-border bg-card px-4 py-3 text-body text-foreground" role="status" data-part="brands-message">
          {message}
        </p>
      ) : null}

      <AnimatePresence initial={false}>
        {editing ? (
          <motion.div
            key={editing.kind === 'edit' ? editing.brand.id : 'new'}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <BrandForm
              editing={editing}
              source={source}
              t={t}
              all={all}
              schools={schools}
              plans={plans}
              onCancel={() => setEditing(null)}
              onDone={(saved, said) => {
                setEditing(null);
                setMessage(said);
                setBrands((rows) => (rows ? [saved, ...rows.filter((r) => r.id !== saved.id)] : [saved]));
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Screen
        status={status}
        skeleton={
          <Card pad="default" className="flex flex-col gap-3" aria-hidden="true">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} width="100%" height={22} />
            ))}
          </Card>
        }
      >
        <DataTable label={t.title} columns={columns} data={brands ?? []} rowTone={(b) => (brandState(b) === 'waiting' ? 'attention' : undefined)} />
      </Screen>
    </div>
  );
}

/** The brand's name beside a swatch of its colours, or its logo. */
function BrandName({ brand }: { brand: Brand }) {
  const c = brand.colours;
  return (
    <span className="flex items-center gap-2.5">
      {brand.logoUrl ? (
        <img src={brand.logoUrl} alt="" className="size-9 rounded-[10px] border border-border object-contain" />
      ) : (
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-[10px]"
          style={{ background: `linear-gradient(135deg, ${c.deep}, ${c.primary})` }}
        >
          <span className="size-3 rounded-full" style={{ background: c.cta }} />
        </span>
      )}
      <span className="whitespace-nowrap font-semibold">{brand.name}</span>
    </span>
  );
}

function BrandForm({
  editing,
  source,
  t,
  all,
  schools,
  plans,
  onCancel,
  onDone,
}: {
  editing: Editing;
  source: BrandsSource;
  t: BrandsStrings;
  all: Strings;
  schools: SchoolsSource | undefined;
  plans: (() => Promise<Plan[]>) | undefined;
  onCancel: () => void;
  onDone: (saved: Brand, said: string) => void;
}) {
  const before = editing.kind === 'edit' ? editing.brand : null;
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [sellerId, setSellerId] = useState('');
  /** Opening a customer first: the form, then their sign-in shown once. */
  const [opening, setOpening] = useState<'form' | CreatedSchool | null>(null);
  const [planList, setPlanList] = useState<Plan[]>([]);
  const [name, setName] = useState(before?.name ?? '');
  const [logoUrl, setLogoUrl] = useState(before?.logoUrl ?? '');
  const [colours, setColours] = useState<BrandColours>(before?.colours ?? DEFAULT_COLOURS);
  const [domain, setDomain] = useState(before?.domain ?? '');
  const [showMarketplace, setShowMarketplace] = useState(before?.showMarketplace ?? false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (before) return;
    source.sellers().then(setSellers, () => setSellers([]));
  }, [before, source]);

  useEffect(() => {
    if (opening === 'form' && plans) void plans().then(setPlanList, () => setPlanList([]));
  }, [opening, plans]);

  /** A seller has one brand at most, so those who have one are not offered. */
  const free = useMemo(() => (sellers ?? []).filter((s) => !s.hasBrand), [sellers]);

  const opened = (school: CreatedSchool) => {
    const fresh: Seller = { tenantId: school.id, name: school.name, slug: '', onSale: false, hasBrand: false };
    setSellers((rows) => [...(rows ?? []).filter((r) => r.tenantId !== school.id), fresh]);
    setSellerId(school.id);
    if (!name.trim()) setName(school.name);
    setRefused(null);
    setOpening(school);
  };

  const valid = COLOUR_KEYS.every((k) => HEX.test(colours[k]));

  const submit = async () => {
    if (!before && !sellerId) return setRefused(t.sellerMissing);
    if (!name.trim()) return setRefused(t.nameMissing);
    const bad = COLOUR_KEYS.find((k) => !HEX.test(colours[k]));
    if (bad) return setRefused(t.invalidHex(t.colour[bad]));
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    const common = {
      name: name.trim(),
      logoUrl: logoUrl.trim() || null,
      colours,
      domain: domain.trim().toLowerCase() || null,
      showMarketplace,
    };
    try {
      const saved = before ? await source.update(before.id, common) : await source.create({ sellerTenantId: sellerId, ...common });
      onDone(saved, before ? t.saved(saved.name) : t.created(saved.name));
    } catch (error) {
      if (error instanceof BrandsError && error.status === 409) setRefused(t.conflict);
      else if (error instanceof BrandsError && (error.status === 422 || error.status === 400) && error.detail) setRefused(error.detail);
      else if (error instanceof BrandsError && error.status === 0) setRefused(t.offlineAction);
      else setRefused(t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(text), () => undefined);
  };

  return (
    <Card pad="default" className="flex flex-col gap-4" data-form="brand">
      <CardTitle>{before ? t.formEdit(before.name) : t.formNew}</CardTitle>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-4">
          {before ? null : opening === 'form' && schools ? (
            <section className="flex flex-col gap-2" data-part="new-customer-form">
              <p className="m-0 text-meta text-muted-foreground">{t.newCustomerLead}</p>
              <OpenSchoolForm
                source={schools}
                plans={planList}
                t={all}
                initial={{ name: name.trim(), board: 'other', applyTemplate: false }}
                onCancel={() => setOpening(null)}
                onOpened={opened}
              />
            </section>
          ) : opening && opening !== 'form' ? (
            <OpenedCard opened={opening} t={all} onDone={() => setOpening(null)} />
          ) : (
            <Field label={t.seller} hint={sellers && free.length === 0 ? t.sellerNone : t.sellerHint}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  <Select
                    label={t.seller}
                    value={sellerId}
                    onChange={(v) => {
                      setSellerId(v);
                      const picked = free.find((s) => s.tenantId === v);
                      if (picked && !name.trim()) setName(picked.name);
                    }}
                    options={free.map((s) => ({ value: s.tenantId, label: s.onSale ? s.name : t.sellerUnsold(s.name) }))}
                    placeholder={t.sellerPick}
                    disabled={!sellers || free.length === 0}
                  />
                </span>
                {schools ? (
                  <Button variant="secondary" data-part="new-customer" onClick={() => setOpening('form')}>
                    <UserPlus className="size-4" aria-hidden="true" /> {t.newCustomer}
                  </Button>
                ) : null}
              </span>
            </Field>
          )}
          <Field label={t.name}>
            <Input value={name} maxLength={80} data-field="name" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t.logo} hint={t.logoHint}>
            <Input value={logoUrl} placeholder="https://" data-field="logo" onChange={(e) => setLogoUrl(e.target.value)} />
          </Field>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.colours}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {COLOUR_KEYS.map((k) => (
                <Field key={k} label={t.colour[k]} hint={t.colourHint[k]}>
                  <span className="flex items-center gap-2">
                    {/* The swatch is the picker: the browser's own, so no library. It
                        holds only a valid hex, so a half-typed value shows black. */}
                    <input
                      type="color"
                      aria-label={t.pickColour(t.colour[k])}
                      data-field={`colour-${k}-picker`}
                      className="size-9 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-[10px] border border-border bg-transparent p-0 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0"
                      value={HEX.test(colours[k]) ? colours[k].toLowerCase() : '#000000'}
                      onChange={(e) => setColours({ ...colours, [k]: e.target.value.toUpperCase() })}
                    />
                    <Input
                      value={colours[k]}
                      maxLength={7}
                      aria-invalid={HEX.test(colours[k]) ? undefined : true}
                      data-field={`colour-${k}`}
                      onChange={(e) => setColours({ ...colours, [k]: e.target.value.trim() })}
                    />
                  </span>
                </Field>
              ))}
            </div>
          </fieldset>
          <Field label={t.domain} hint={t.domainHint}>
            <Input value={domain} placeholder="learn.customer.in" data-field="domain" onChange={(e) => setDomain(e.target.value)} />
          </Field>
          <label className="flex items-start gap-3">
            <Checkbox checked={showMarketplace} data-field="show-marketplace" onCheckedChange={(v) => setShowMarketplace(v === true)} />
            <span className="flex flex-col gap-0.5">
              <span className="text-body font-medium">{t.showMarketplace}</span>
              <span className="text-meta text-muted-foreground">{t.showMarketplaceHint}</span>
            </span>
          </label>
        </div>

        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2" data-part="preview">
            <h3 className="cos-type-section-label m-0">{t.preview}</h3>
            <div className="overflow-hidden rounded-section border border-border bg-card">
              <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
                {logoUrl.trim().startsWith('https://') ? (
                  <img src={logoUrl.trim()} alt="" className="size-8 rounded-[9px] object-contain" />
                ) : (
                  <span aria-hidden="true" className="size-8 rounded-[9px]" style={{ background: valid ? colours.primary : '#ccc' }} />
                )}
                <span className="truncate font-extrabold" style={{ color: valid ? colours.ink : undefined }}>
                  {name.trim() || t.name}
                </span>
              </div>
              <div
                className="flex flex-col gap-3 px-4 py-5"
                style={valid ? { background: `linear-gradient(135deg, ${colours.deep}, ${colours.primary})`, color: inkOn(colours.primary) } : undefined}
              >
                <span className="text-body font-bold">{t.previewLead}</span>
                <span
                  className="w-fit rounded-full px-4 py-2 text-body font-bold"
                  data-part="preview-cta"
                  style={valid ? { background: colours.cta, color: inkOn(colours.cta) } : undefined}
                >
                  {t.previewCta}
                </span>
              </div>
            </div>
          </section>

          {before?.domain ? (
            <section className="flex flex-col gap-2 rounded-section border border-border bg-muted/40 p-4" data-part="record">
              <h3 className="cos-type-section-label m-0 flex items-center gap-1.5">
                <Globe className="size-4" aria-hidden="true" /> {t.record}
              </h3>
              {before.domainVerifiedAt ? (
                <Badge tone="paid">{t.proven(before.domainVerifiedAt.slice(0, 10))}</Badge>
              ) : (
                <>
                  <p className="m-0 text-meta text-muted-foreground">{t.recordLead}</p>
                  {(
                    [
                      [t.recordName, before.verification.recordName ?? ''],
                      [t.recordValue, before.verification.recordValue],
                    ] as const
                  ).map(([label, value]) => (
                    <span key={label} className="flex flex-col gap-1">
                      <span className="text-meta text-muted-foreground">{label}</span>
                      <span className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 truncate rounded-[8px] bg-card px-2 py-1.5 text-meta" data-part="record-value">
                          {value}
                        </code>
                        <Button size="sm" variant="secondary" onClick={() => copy(value)} aria-label={`${t.copy}: ${label}`}>
                          <Copy className="size-4" aria-hidden="true" /> {copied === value ? t.copied : t.copy}
                        </Button>
                      </span>
                    </span>
                  ))}
                </>
              )}
            </section>
          ) : null}
        </div>
      </div>

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button disabled={busy} data-part="save" onClick={() => void submit()}>
          {busy ? t.saving : t.save}
        </Button>
      </span>
    </Card>
  );
}
