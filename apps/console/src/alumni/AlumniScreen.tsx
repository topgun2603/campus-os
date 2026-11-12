import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Input, Label, Select } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import {
  cashBars80g,
  compactMoney,
  daysLeft,
  financialYearOf,
  freshKey,
  initials,
  isValidPan,
  money,
  normalisePan,
  paiseOf,
  panNeeded,
  progress,
  refundable,
  todayInIndia,
} from './alumni.js';
import { AlumniError } from './alumni.source.js';
import type {
  AlumniSource,
  AlumnusView,
  CampaignView,
  DonationType,
  DonationView,
  GiveBackKind,
  GivingSnapshot,
  OptInSource,
  ReceiptView,
  RegisterSnapshot,
  RegistrationView,
} from './alumni.source.js';
import { DateInput } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';

/**
 * /alumni: campaigns, donations with 80G receipts, the opt-in alumni register
 * and what alumni give back (S4-WEB-06). The console's half of S4-API-09.
 *
 * Two modules. `donations` is money - campaigns, donations, receipts, Form
 * 10BD - and its tab is drawn only for a person who holds it; `alumni` is the
 * register, drawn only for a person who holds that. R reads, W records, and A
 * (on donations) refunds, closes campaigns and records the 80G registration -
 * a grant, never a role name. A donor's PAN arrives masked unless the API
 * decided the person holds the finance permission; this screen never unmasks.
 */
const ALUMNI = 'alumni';
const DONATIONS = 'donations';
const SEARCH_DELAY_MS = 250;
const ease = [0.22, 1, 0.36, 1] as const;

type Tab = 'giving' | 'register';

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** What to say about a refused or failed write. The API's sentence wins; it names the rule. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof AlumniError) {
    if (error.status === 0) return t.alumni.offlineWrite;
    if (error.said) return error.said;
  }
  return t.alumni.actionFailed;
}

/** Which of the five states a tab is in. Offline is the banner above, not a state. */
export function sectionStatus({
  t,
  loaded,
  empty,
  failure,
  offline,
  roles,
  moduleName,
  emptyWhat,
  emptyNote,
  onRetry,
}: {
  t: Strings;
  loaded: boolean;
  empty: boolean;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  moduleName: string;
  emptyWhat: string;
  emptyNote: string;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: moduleName, roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.alumni.offline : t.alumni.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!loaded) return { kind: 'loading' };
  if (empty) return { kind: 'empty', what: emptyWhat, action: t.alumni.refresh, onAction: onRetry, note: emptyNote };
  return { kind: 'ready' };
}

function useLevel(module: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === module)?.level ?? null;
}

const mayWriteAt = (level: string | null | undefined) => level === undefined || level === 'W' || level === 'A';
const mayAdminAt = (level: string | null | undefined) => level === undefined || level === 'A';
const mayRead = (level: string | null | undefined) => level === undefined || level !== null;

function useOnline(onBack: () => void): boolean {
  const [offline, setOffline] = useState(isOffline);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      back.current();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

function useSection<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);
  const loader = useRef(load);
  loader.current = load;
  const read = useCallback((quiet: boolean) => {
    const mine = ++token.current;
    if (!quiet) {
      setFailure(null);
      setData(null);
    }
    return loader
      .current()
      .then((next) => {
        if (mine !== token.current) return;
        setData(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current || quiet) return;
        setFailure(error instanceof AlumniError ? error.status : 0);
      });
  }, []);
  useEffect(() => {
    void read(false);
    return () => {
      token.current += 1;
    };
  }, [read]);
  return { data, failure, loadedAt, reload: () => void read(false), refresh: () => void read(true) };
}

const plain = 'flex flex-col gap-4';
const panel = 'flex flex-col gap-3 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] p-3';

export function AlumniScreen({ source }: { source: AlumniSource }) {
  const t = useStrings();
  const modules = useModules();
  const { user } = useTenant();
  const donations = useLevel(DONATIONS);
  const alumni = useLevel(ALUMNI);

  const tabs: Tab[] = [];
  if (mayRead(donations)) tabs.push('giving');
  if (mayRead(alumni)) tabs.push('register');
  const [tab, setTab] = useState<Tab>(tabs[0] ?? 'giving');
  const shown: Tab = tabs.includes(tab) ? tab : (tabs[0] ?? 'giving');

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="alumni">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.alumni.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.alumni.lead}</p>
      </header>
      {modules && tabs.length === 0 ? (
        <Screen
          status={{ kind: 'noPermission', module: t.alumni.module, roles: [...user.roles], onRefused: () => undefined }}
          skeleton={null}
        >
          {null}
        </Screen>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t.alumni.title}>
            {tabs.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={shown === id ? 'default' : 'secondary'}
                role="tab"
                aria-selected={shown === id}
                data-tab={id}
                onClick={() => setTab(id)}
              >
                {t.alumni.tabs[id]}
              </Button>
            ))}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={shown}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease }}
            >
              {shown === 'giving' ? (
                <GivingTab source={source} write={mayWriteAt(donations)} admin={mayAdminAt(donations)} />
              ) : (
                <RegisterTab source={source} write={mayWriteAt(alumni)} />
              )}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

function TabFrame({
  status,
  offline,
  loadedAt,
  hasData,
  write,
  notice,
  skeleton,
  children,
}: {
  status: ScreenStatus;
  offline: boolean;
  loadedAt: Date | null;
  hasData: boolean;
  write: boolean;
  notice: string | null;
  skeleton: ReactNode;
  children: ReactNode;
}) {
  const t = useStrings();
  return (
    <Screen status={status} {...(offline && hasData && loadedAt ? { offline: { since: loadedAt } } : {})} skeleton={skeleton}>
      <div className="flex flex-col gap-[var(--cos-space-base)]">
        {!write ? (
          <p
            className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
            data-part="read-only"
          >
            {t.alumni.readOnly}
          </p>
        ) : offline ? (
          <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
            {t.alumni.offlineWrite}
          </p>
        ) : null}
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
        {children}
      </div>
    </Screen>
  );
}

function StatCards({ cells }: { cells: { key: string; label: string; value: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-part="stats">
      {cells.map((c) => (
        <Card key={c.key} pad="default" className="flex flex-col gap-1" data-stat={c.key}>
          <span className="text-meta text-muted-foreground">{c.label}</span>
          <span className="text-page-title font-extrabold" data-part="value">
            {c.value}
          </span>
        </Card>
      ))}
    </div>
  );
}

function TabSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton width="50%" height={12} />
            <Skeleton width="40%" height={26} />
          </Card>
        ))}
      </div>
      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,340px)]">
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="30%" height={18} />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={44} />
          ))}
        </Card>
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="40%" height={14} />
          <Skeleton height={80} />
        </Card>
      </div>
    </div>
  );
}

function ErrorLine({ id, message }: { id: string; message: string | null }) {
  return message ? (
    <p role="alert" className="m-0 text-body text-destructive" data-part={id}>
      {message}
    </p>
  ) : null;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Reveal({ show, id, children }: { show: boolean; id: string; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key={id}
          className="overflow-hidden"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2, ease }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** A form a button opens: over the page, not under the row (S4-WEB-62). */
function Opens({
  show,
  name,
  title,
  description,
  onClose,
  width = 560,
  children,
}: {
  show: boolean;
  name: string;
  title: string;
  description: string;
  onClose: () => void;
  width?: number;
  children: ReactNode;
}) {
  return (
    <FormDialog open={show} onClose={onClose} name={name} title={title} description={description} width={width}>
      {children}
    </FormDialog>
  );
}

// ================================================================ giving

const STATUS_TONE = { pending: 'pending', received: 'paid', failed: 'skipped', refunded: 'highRisk' } as const;

function GivingTab({ source, write, admin }: { source: AlumniSource; write: boolean; admin: boolean }) {
  const t = useStrings();
  const { user } = useTenant();
  const section = useSection<GivingSnapshot>(() => source.giving());
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<'none' | 'donation' | 'campaign'>('none');
  const snapshot = section.data;
  const can = write && !offline;
  const changed = (message: string) => {
    setNotice(message);
    setForm('none');
    section.refresh();
  };

  const status = sectionStatus({
    t,
    loaded: snapshot !== null,
    empty: snapshot !== null && snapshot.campaigns.length === 0 && snapshot.donations.total === 0 && !can,
    failure: section.failure,
    offline,
    roles: user.roles,
    moduleName: t.alumni.donationsModule,
    emptyWhat: t.alumni.giving.empty,
    emptyNote: t.alumni.giving.emptyLead,
    onRetry: section.reload,
  });

  return (
    <TabFrame
      status={status}
      offline={offline}
      loadedAt={section.loadedAt}
      hasData={snapshot !== null}
      write={write}
      notice={notice}
      skeleton={<TabSkeleton />}
    >
      {snapshot ? (
        <>
          <StatCards
            cells={[
              { key: 'raised', label: t.alumni.giving.stats.raised, value: compactMoney(snapshot.overview.raisedThisYearPaise) },
              { key: 'donors', label: t.alumni.giving.stats.donors, value: snapshot.overview.donorsThisYear.toLocaleString('en-IN') },
              { key: 'campaigns', label: t.alumni.giving.stats.campaigns, value: String(snapshot.overview.openCampaigns) },
              { key: 'pending', label: t.alumni.giving.stats.pending, value: String(snapshot.overview.pending) },
            ]}
          />
          {can ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" data-action="record-open" onClick={() => setForm(form === 'donation' ? 'none' : 'donation')}>
                {t.alumni.giving.record}
              </Button>
              <Button size="sm" variant="secondary" data-action="campaign-open" onClick={() => setForm(form === 'campaign' ? 'none' : 'campaign')}>
                {t.alumni.giving.addCampaign}
              </Button>
            </div>
          ) : null}
          <Opens show={can && form === 'donation'} name="donation" title={t.alumni.giving.record} description={t.formDialogs.alumniDonation} width={720} onClose={() => setForm('none')}>
            <DonationForm
              source={source}
              campaigns={snapshot.campaigns.filter((c) => c.status === 'open')}
              onDone={changed}
              onCancel={() => setForm('none')}
            />
          </Opens>
          <Opens show={can && form === 'campaign'} name="campaign" title={t.alumni.giving.addCampaign} description={t.formDialogs.alumniCampaign} onClose={() => setForm('none')}>
            <CampaignForm source={source} onDone={changed} onCancel={() => setForm('none')} />
          </Opens>
          <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,340px)]">
            <Card pad="default" className="flex min-w-0 flex-col gap-4" data-panel="campaigns">
              <CardTitle>{t.alumni.giving.campaigns}</CardTitle>
              {snapshot.campaigns.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-campaigns">
                  {t.alumni.giving.noCampaigns}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                  {snapshot.campaigns.map((c, i) => (
                    <motion.li
                      key={c.id}
                      data-campaign={c.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(i, 6) * 0.03, ease }}
                    >
                      <CampaignRow campaign={c} admin={admin && !offline} source={source} onChanged={changed} />
                    </motion.li>
                  ))}
                </ul>
              )}
              <div className="h-px bg-border" />
              <CardTitle>{t.alumni.giving.recent}</CardTitle>
              {snapshot.donations.items.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-donations">
                  {t.alumni.giving.noDonations}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" data-panel="donations">
                  {snapshot.donations.items.map((d, i) => (
                    <motion.li
                      key={d.id}
                      data-donation={d.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(i, 8) * 0.02, ease }}
                    >
                      <DonationRow donation={d} admin={admin && !offline} source={source} onChanged={changed} />
                    </motion.li>
                  ))}
                </ul>
              )}
            </Card>
            <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
              <RegistrationCard
                registration={snapshot.registration}
                admin={admin && !offline}
                source={source}
                onChanged={changed}
              />
              <Form10bdCard source={source} offline={offline} onDone={setNotice} />
              <p className="m-0 text-meta text-muted-foreground" data-part="footnote">
                {t.alumni.giving.footnote}
              </p>
            </div>
          </div>
        </>
      ) : null}
    </TabFrame>
  );
}

function CampaignRow({
  campaign,
  admin,
  source,
  onChanged,
}: {
  campaign: CampaignView;
  admin: boolean;
  source: AlumniSource;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const pct = progress(campaign);
  const left = daysLeft(campaign, todayInIndia());
  const close = () => {
    setBusy(true);
    setError(null);
    source
      .closeCampaign(campaign.id)
      .then((c) => onChanged(t.alumni.giving.campaignClosed(c.name)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="min-w-[150px] flex-1 text-body font-bold">{campaign.name}</span>
        <span className="text-body font-bold" data-part="raised">
          {money(campaign.raisedPaise, locale)}
        </span>
        {campaign.goalPaise ? (
          <span className="text-meta text-muted-foreground">{t.alumni.giving.of(money(campaign.goalPaise, locale))}</span>
        ) : null}
      </div>
      {pct !== null ? (
        <div className="h-2 overflow-hidden rounded-pill bg-[var(--cos-state-loading-bg)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <motion.div
            className="h-full rounded-pill bg-primary"
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.5, ease }}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 text-meta text-muted-foreground">
        <span>{t.alumni.giving.donors(campaign.donors)}</span>
        <span>{t.alumni.giving.types[campaign.donationType]}</span>
        <span data-part="left">
          {campaign.status === 'closed'
            ? t.alumni.giving.closed
            : left === null
              ? t.alumni.giving.noEnd
              : t.alumni.giving.daysLeft(left)}
        </span>
        {admin && campaign.status === 'open' ? (
          <Button size="sm" variant="ghost" disabled={busy} data-action="campaign-close" onClick={close}>
            {t.alumni.giving.closeCampaign}
          </Button>
        ) : null}
      </div>
      <ErrorLine id="campaign-error" message={error} />
    </div>
  );
}

function DonationRow({
  donation,
  admin,
  source,
  onChanged,
}: {
  donation: DonationView;
  admin: boolean;
  source: AlumniSource;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const [open, setOpen] = useState<'none' | 'receipt' | 'refund'>('none');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const receipt = donation.receipt;
  const meta = [
    donation.campaignName ?? t.alumni.giving.generalFund,
    t.alumni.giving.modes[donation.mode],
    receipt ? (receipt.eligible80g ? t.alumni.giving.receipt80g : t.alumni.giving.receiptNo80g) + ` ${receipt.number}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const refund = () => {
    if (note.trim().length < 5 || busy) return;
    setBusy(true);
    setError(null);
    source
      .refund(donation.id, note.trim())
      .then((d) => onChanged(t.alumni.giving.refunded(d.receipt?.number ?? '')))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <div className="flex flex-col gap-2 rounded-inner border border-border px-3 py-2">
      <div className="flex items-center gap-3">
        <span
          className="flex h-8 w-8 flex-none items-center justify-center rounded-inner bg-[var(--cos-state-loading-bg)] text-meta font-bold"
          aria-hidden="true"
        >
          {initials(donation.donorName)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-body font-bold">
            {donation.donorName}
            {donation.batchYear ? ` · ${donation.batchYear}` : ''}
          </div>
          <div className="text-meta text-muted-foreground" data-part="meta">
            {meta}
            {donation.donorPan ? (
              <span data-part="pan">
                {' · PAN '}
                {donation.donorPan}
                {donation.panMasked ? ` (${t.alumni.giving.panMasked})` : ''}
              </span>
            ) : null}
          </div>
        </div>
        <div className="text-right">
          <div className="text-body font-bold">{money(donation.amountPaise, locale)}</div>
          <Badge tone={STATUS_TONE[donation.status]} data-part="status">
            {t.alumni.giving.status[donation.status]}
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {receipt ? (
          <Button size="sm" variant="ghost" data-action="receipt" onClick={() => setOpen(open === 'receipt' ? 'none' : 'receipt')}>
            {open === 'receipt' ? t.alumni.giving.hideReceipt : t.alumni.giving.viewReceipt}
          </Button>
        ) : null}
        {admin && refundable(donation) ? (
          <Button size="sm" variant="ghost" data-action="refund-open" onClick={() => setOpen(open === 'refund' ? 'none' : 'refund')}>
            {t.alumni.giving.refund}
          </Button>
        ) : null}
      </div>
      <Reveal show={open === 'receipt' && receipt !== null} id="receipt">
        {receipt ? <ReceiptCard receipt={receipt} /> : null}
      </Reveal>
      <Opens show={open === 'refund'} name="refund" title={t.alumni.giving.refund} description={t.formDialogs.alumniRefund} width={480} onClose={() => setOpen('none')}>
        <form
          className={plain}
          data-form="refund"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            refund();
          }}
        >
          <Field id={`refund-${donation.id}`} label={t.alumni.giving.refundNote}>
            <Input id={`refund-${donation.id}`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorLine id="refund-error" message={error} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="destructive" disabled={busy || note.trim().length < 5} data-action="refund-confirm">
              {busy ? t.alumni.saving : t.alumni.giving.confirmRefund}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen('none')}>
              {t.alumni.cancel}
            </Button>
          </div>
        </form>
      </Opens>
    </div>
  );
}

/** The receipt as the donor's copy prints it: 80G particulars, masked PAN, amount in words, mode. */
export function ReceiptCard({ receipt }: { receipt: ReceiptView }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const r = t.alumni.giving.receipt;
  const rows: [string, string, string][] = [
    ['number', r.number, receipt.number],
    ['date', r.issuedOn, receipt.issuedOn],
    ['donor', r.donor, receipt.donorName + (receipt.donorAddress ? `, ${receipt.donorAddress}` : '')],
    ['pan', r.pan, receipt.donorPan ?? '—'],
    ['amount', r.amount, money(receipt.amountPaise, locale)],
    ['words', r.words, receipt.amountInWords],
    ['mode', r.mode, t.alumni.giving.modes[receipt.mode] + (receipt.instrumentRef ? ` · ${receipt.instrumentRef}` : '')],
  ];
  if (receipt.trustName) rows.push(['trust', r.trust, `${receipt.trustName}${receipt.trustPan ? ` · PAN ${receipt.trustPan}` : ''}`]);
  if (receipt.registrationNo && receipt.registrationValidFrom && receipt.registrationValidUntil) {
    rows.push([
      'registration',
      r.registration,
      `${receipt.registrationNo}, ${r.validity(receipt.registrationValidFrom, receipt.registrationValidUntil)}`,
    ]);
  }
  return (
    <div className={panel} data-part="receipt" data-status={receipt.status}>
      <strong className="text-body">{r.title}</strong>
      <dl className="m-0 grid grid-cols-[minmax(110px,auto)_1fr] gap-x-3 gap-y-1 text-body">
        {rows.map(([key, label, value]) => (
          <div key={key} className="contents" data-field={key}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="m-0">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-body font-semibold" data-part="eligibility">
        {receipt.eligible80g ? r.eligible : `${r.notEligible} ${receipt.notEligibleReason ?? ''}`.trim()}
      </p>
      {receipt.status === 'cancelled' ? (
        <p className="m-0 text-body text-destructive" data-part="cancelled">
          {r.cancelled(receipt.cancelNote ?? '')}
        </p>
      ) : null}
    </div>
  );
}

type Mode = 'cash' | 'cheque' | 'bank_transfer' | 'online';

function DonationForm({
  source,
  campaigns,
  onDone,
  onCancel,
}: {
  source: AlumniSource;
  campaigns: CampaignView[];
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const g = t.alumni.giving;
  const { branches, branch } = useTenant();
  const [mode, setMode] = useState<Mode>('cheque');
  const [campaignId, setCampaignId] = useState('');
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [pan, setPan] = useState('');
  const [wants80g, setWants80g] = useState(true);
  const [address, setAddress] = useState('');
  const [instrument, setInstrument] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per form: a double submit is one donation and one receipt.
  const key = useRef(freshKey());
  const mounted = useMounted();

  const paise = paiseOf(amount);
  const panText = normalisePan(pan);
  const panBad = panText !== '' && !isValidPan(panText);
  const needsPan = paise !== null && panNeeded({ wants80g, mode, amountPaise: paise }) && !panText;
  const cashWarn = paise !== null && wants80g && cashBars80g(mode, paise);
  const needsInstrument = (mode === 'cheque' || mode === 'bank_transfer') && !instrument.trim();
  const ready = !busy && name.trim() !== '' && paise !== null && !panBad && !needsPan && !needsInstrument && (campaignId !== '' || branchId !== '');

  const submit = () => {
    if (!ready || paise === null) return;
    setBusy(true);
    setError(null);
    const donor = {
      ...(campaignId ? { campaignId } : { branchId }),
      donorName: name.trim(),
      ...(panText ? { donorPan: panText } : {}),
      ...(address.trim() ? { donorAddress: address.trim() } : {}),
      amountPaise: paise,
      wants80g,
      idempotencyKey: key.current,
    };
    const done =
      mode === 'online'
        ? source.checkout(donor).then((c) => g.checkoutOpened(c.orderId))
        : source
            .record({ ...donor, mode, ...(instrument.trim() ? { instrumentRef: instrument.trim() } : {}) })
            .then((d) => g.recorded(d.receipt?.number ?? ''));
    done
      .then((message) => {
        key.current = freshKey();
        onDone(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className={plain}
      data-form="donation"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="donation-mode" label={g.mode}>
          <Select
            id="donation-mode"
            label={g.mode}
            value={mode}
            onChange={(v) => setMode(v as Mode)}
            options={(['cheque', 'bank_transfer', 'cash', 'online'] as const).map((m) => ({ value: m, label: g.modes[m] }))}
          />
        </Field>
        <Field id="donation-campaign" label={g.campaign}>
          <Select
            id="donation-campaign"
            label={g.campaign}
            value={campaignId}
            onChange={setCampaignId}
            placeholder={g.generalFund}
            clearable
            options={campaigns.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Field>
        {campaignId === '' ? (
          <Field id="donation-campus" label={t.alumni.campus}>
            <Select
              id="donation-campus"
              label={t.alumni.campus}
              value={branchId}
              onChange={setBranchId}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          </Field>
        ) : null}
        <Field id="donation-name" label={g.donorName}>
          <Input id="donation-name" value={name} maxLength={160} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="donation-amount" label={g.amount}>
          <Input id="donation-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="donation-pan" label={g.donorPan}>
          <Input id="donation-pan" value={pan} maxLength={12} autoComplete="off" onChange={(e) => setPan(e.target.value)} />
        </Field>
        {mode === 'cheque' || mode === 'bank_transfer' ? (
          <Field id="donation-instrument" label={g.instrument}>
            <Input id="donation-instrument" value={instrument} maxLength={60} onChange={(e) => setInstrument(e.target.value)} />
          </Field>
        ) : null}
        <Field id="donation-address" label={g.address}>
          <Input id="donation-address" value={address} maxLength={400} onChange={(e) => setAddress(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-body" htmlFor="donation-80g">
        <input id="donation-80g" type="checkbox" checked={wants80g} onChange={(e) => setWants80g(e.target.checked)} />
        {g.wants80g}
      </label>
      <p className="m-0 text-meta text-muted-foreground">{g.panHint}</p>
      {amount && paise === null ? <ErrorLine id="amount-hint" message={g.amountInvalid} /> : null}
      {panBad ? <ErrorLine id="pan-invalid" message={g.panInvalid} /> : null}
      {needsPan ? <ErrorLine id="pan-needed" message={g.panNeeded} /> : null}
      {cashWarn ? (
        <p className="m-0 text-body text-muted-foreground" data-part="cash-no-80g">
          {g.cashNo80g}
        </p>
      ) : null}
      <ErrorLine id="donation-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready} data-action="donation-save">
          {busy ? t.alumni.saving : mode === 'online' ? g.openCheckout : g.saveDonation}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t.alumni.cancel}
        </Button>
      </div>
    </form>
  );
}

function CampaignForm({
  source,
  onDone,
  onCancel,
}: {
  source: AlumniSource;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const g = t.alumni.giving;
  const { branches, branch } = useTenant();
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [goal, setGoal] = useState('');
  const [startsOn, setStartsOn] = useState(todayInIndia());
  const [endsOn, setEndsOn] = useState('');
  const [type, setType] = useState<DonationType>('others');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const goalPaise = goal.trim() ? paiseOf(goal) : null;
  const ready = !busy && name.trim() !== '' && branchId !== '' && (goal.trim() === '' || goalPaise !== null) && startsOn !== '';

  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    source
      .addCampaign({
        branchId,
        name: name.trim(),
        ...(purpose.trim() ? { purpose: purpose.trim() } : {}),
        ...(goalPaise ? { goalPaise } : {}),
        startsOn,
        ...(endsOn ? { endsOn } : {}),
        donationType: type,
      })
      .then((c) => onDone(g.campaignAdded(c.name)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className={plain}
      data-form="campaign"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="campaign-campus" label={t.alumni.campus}>
          <Select
            id="campaign-campus"
            label={t.alumni.campus}
            value={branchId}
            onChange={setBranchId}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
        </Field>
        <Field id="campaign-name" label={g.campaignName}>
          <Input id="campaign-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="campaign-goal" label={g.goal}>
          <Input id="campaign-goal" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} />
        </Field>
        <Field id="campaign-type" label={g.donationType}>
          <Select
            id="campaign-type"
            label={g.donationType}
            value={type}
            onChange={(v) => setType(v as DonationType)}
            options={(['others', 'specific_grant', 'corpus'] as const).map((k) => ({ value: k, label: g.types[k] }))}
          />
        </Field>
        <Field id="campaign-starts" label={g.startsOn}>
          <DateInput id="campaign-starts" value={startsOn} onChange={(v) => setStartsOn(v)} />
        </Field>
        <Field id="campaign-ends" label={g.endsOn}>
          <DateInput id="campaign-ends" value={endsOn} onChange={(v) => setEndsOn(v)} />
        </Field>
      </div>
      <Field id="campaign-purpose" label={g.purpose}>
        <Input id="campaign-purpose" value={purpose} maxLength={600} onChange={(e) => setPurpose(e.target.value)} />
      </Field>
      <ErrorLine id="campaign-form-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready} data-action="campaign-save">
          {busy ? t.alumni.saving : g.saveCampaign}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t.alumni.cancel}
        </Button>
      </div>
    </form>
  );
}

function RegistrationCard({
  registration,
  admin,
  source,
  onChanged,
}: {
  registration: RegistrationView | null;
  admin: boolean;
  source: AlumniSource;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const r = t.alumni.giving.registration;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    trustName: registration?.trustName ?? '',
    trustPan: registration?.trustPan ?? '',
    trustAddress: registration?.trustAddress ?? '',
    registrationNo: registration?.registrationNo ?? '',
    validFrom: registration?.validFrom ?? '',
    validUntil: registration?.validUntil ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const ready =
    !busy &&
    draft.trustName.trim() !== '' &&
    isValidPan(draft.trustPan) &&
    draft.registrationNo.trim().length >= 6 &&
    draft.validFrom !== '' &&
    draft.validUntil >= draft.validFrom;
  const save = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    source
      .setRegistration({
        trustName: draft.trustName.trim(),
        trustPan: normalisePan(draft.trustPan),
        ...(draft.trustAddress.trim() ? { trustAddress: draft.trustAddress.trim() } : {}),
        registrationNo: draft.registrationNo.trim(),
        validFrom: draft.validFrom,
        validUntil: draft.validUntil,
      })
      .then(() => {
        setEditing(false);
        onChanged(r.saved);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <Card pad="default" className="flex flex-col gap-2" data-panel="registration">
      <CardTitle>{r.heading}</CardTitle>
      {registration ? (
        <>
          <p className="m-0 text-body font-semibold">{registration.registrationNo}</p>
          <p className="m-0 text-meta text-muted-foreground">
            {registration.trustName} · PAN {registration.trustPan}
          </p>
          <p
            className={registration.currentlyValid ? 'm-0 text-body' : 'm-0 text-body text-destructive'}
            data-part="validity"
            data-valid={registration.currentlyValid ? 'true' : 'false'}
          >
            {registration.currentlyValid
              ? r.valid(registration.validFrom, registration.validUntil)
              : r.expired(registration.validFrom, registration.validUntil)}
          </p>
        </>
      ) : (
        <p className="m-0 text-body text-muted-foreground" data-part="no-registration">
          {r.none}
        </p>
      )}
      {admin && !editing ? (
        <Button size="sm" variant="secondary" data-action="registration-open" onClick={() => setEditing(true)}>
          {r.edit}
        </Button>
      ) : null}
      <Opens show={admin && editing} name="registration" title={r.edit} description={t.formDialogs.alumniRegistration} width={600} onClose={() => setEditing(false)}>
        <form
          className={plain}
          data-form="registration"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field id="reg-trust" label={r.trustName}>
            <Input id="reg-trust" value={draft.trustName} onChange={set('trustName')} />
          </Field>
          <Field id="reg-pan" label={r.trustPan}>
            <Input id="reg-pan" value={draft.trustPan} maxLength={12} onChange={set('trustPan')} />
          </Field>
          <Field id="reg-address" label={r.trustAddress}>
            <Input id="reg-address" value={draft.trustAddress} onChange={set('trustAddress')} />
          </Field>
          <Field id="reg-number" label={r.number}>
            <Input id="reg-number" value={draft.registrationNo} maxLength={50} onChange={set('registrationNo')} />
          </Field>
          <Field id="reg-from" label={r.validFrom}>
            <DateInput id="reg-from" value={draft.validFrom} onChange={(v) => set('validFrom')({ target: { value: v } })} />
          </Field>
          <Field id="reg-until" label={r.validUntil}>
            <DateInput id="reg-until" value={draft.validUntil} onChange={(v) => set('validUntil')({ target: { value: v } })} />
          </Field>
          <ErrorLine id="registration-error" message={error} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!ready} data-action="registration-save">
              {busy ? t.alumni.saving : r.save}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t.alumni.cancel}
            </Button>
          </div>
        </form>
      </Opens>
    </Card>
  );
}

function Form10bdCard({
  source,
  offline,
  onDone,
}: {
  source: AlumniSource;
  offline: boolean;
  onDone: (message: string) => void;
}) {
  const t = useStrings();
  const f = t.alumni.giving.form10bd;
  const current = financialYearOf(todayInIndia());
  const start = Number(current.slice(0, 4));
  const years = [0, 1, 2].map((back) => `${start - back}-${String((start - back + 1) % 100).padStart(2, '0')}`);
  const [year, setYear] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const download = () => {
    setBusy(true);
    setError(null);
    source
      .form10bd(year)
      .then((csv) => {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
          const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = `form-10bd-${year}.csv`;
          a.click();
          URL.revokeObjectURL(url);
        }
        onDone(f.downloaded(year));
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <Card pad="default" className="flex flex-col gap-2" data-panel="form10bd">
      <CardTitle>{f.heading}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{f.lead}</p>
      <Field id="form10bd-year" label={f.year}>
        <Select id="form10bd-year" label={f.year} value={year} onChange={setYear} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
      </Field>
      <ErrorLine id="form10bd-error" message={error} />
      <Button size="sm" variant="secondary" disabled={busy || offline} data-action="form10bd" onClick={download}>
        {busy ? t.alumni.saving : f.download}
      </Button>
    </Card>
  );
}

// ============================================================== register

function RegisterTab({ source, write }: { source: AlumniSource; write: boolean }) {
  const t = useStrings();
  const reg = t.alumni.register;
  const { user } = useTenant();
  const [query, setQuery] = useState('');
  const asked = useRef('');
  const section = useSection<RegisterSnapshot>(() => source.register(asked.current));
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const snapshot = section.data;
  const can = write && !offline;
  // Only a query that differs from the last one asked for reads again. A
  // first-run flag here was spent by StrictMode's first effect run, so the
  // second searched for '' as well: a needless re-read that took the token from
  // a slow first read, and left the skeleton up for good if it failed.
  useEffect(() => {
    if (query === asked.current) return undefined;
    const timer = setTimeout(() => {
      asked.current = query;
      section.refresh();
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // Only a change of the search text reads again; the section's own refresh is stable.
  }, [query]);
  const changed = (message: string) => {
    setNotice(message);
    setAdding(false);
    section.refresh();
  };

  const status = sectionStatus({
    t,
    loaded: snapshot !== null,
    empty: snapshot !== null && snapshot.overview.onRecord === 0 && !can && query === '',
    failure: section.failure,
    offline,
    roles: user.roles,
    moduleName: t.alumni.alumniModule,
    emptyWhat: reg.empty,
    emptyNote: reg.emptyLead,
    onRetry: section.reload,
  });

  return (
    <TabFrame
      status={status}
      offline={offline}
      loadedAt={section.loadedAt}
      hasData={snapshot !== null}
      write={write}
      notice={notice}
      skeleton={<TabSkeleton />}
    >
      {snapshot ? (
        <>
          <StatCards
            cells={[
              { key: 'onRecord', label: reg.stats.onRecord, value: snapshot.overview.onRecord.toLocaleString('en-IN') },
              { key: 'newThisYear', label: reg.stats.newThisYear, value: String(snapshot.overview.newThisYear) },
              { key: 'contactable', label: reg.stats.contactable, value: String(snapshot.overview.contactable) },
              { key: 'mentors', label: reg.stats.mentors, value: String(snapshot.overview.mentors) },
            ]}
          />
          <p className="m-0 text-meta text-muted-foreground" data-part="opt-in-only">
            {reg.optInOnly}
          </p>
          <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,340px)]">
            <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="register">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle>{reg.heading}</CardTitle>
                {can && !adding ? (
                  <Button size="sm" variant="secondary" data-action="alumnus-open" onClick={() => setAdding(true)}>
                    {reg.add}
                  </Button>
                ) : null}
              </div>
              <Opens show={can && adding} name="alumnus" title={reg.add} description={t.formDialogs.alumniAlumnus} width={640} onClose={() => setAdding(false)}>
                <AlumnusForm source={source} onDone={changed} onCancel={() => setAdding(false)} />
              </Opens>
              <Input
                aria-label={reg.search}
                placeholder={reg.search}
                value={query}
                data-part="search"
                onChange={(e) => setQuery(e.target.value)}
              />
              {snapshot.alumni.items.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-alumni">
                  {query ? reg.noAlumni : reg.empty}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {snapshot.alumni.items.map((a, i) => (
                    <motion.li
                      key={a.id}
                      data-alumnus={a.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(i, 8) * 0.02, ease }}
                    >
                      <AlumnusRow alumnus={a} write={can} source={source} onChanged={changed} />
                    </motion.li>
                  ))}
                </ul>
              )}
            </Card>
            <Card pad="default" className="flex flex-col gap-3 bg-foreground text-background" data-panel="give-back">
              <span className="text-meta uppercase tracking-wide opacity-60">{reg.giveBack.heading}</span>
              {snapshot.giveBack.byKind.length === 0 ? (
                <p className="m-0 text-body opacity-70" data-part="no-give-back">
                  {reg.giveBack.none}
                </p>
              ) : (
                snapshot.giveBack.byKind.map((k) => (
                  <div key={k.kind} className="rounded-inner bg-[rgba(255,255,255,.06)] p-3" data-kind={k.kind}>
                    <div className="text-body font-bold">{reg.giveBack.kinds[k.kind]}</div>
                    <div className="text-meta opacity-60">{reg.giveBack.entries(k.entries, k.alumni)}</div>
                  </div>
                ))
              )}
              {snapshot.giveBack.recent.slice(0, 4).map((g) => (
                <p key={g.id} className="m-0 text-meta opacity-70" data-recent={g.id}>
                  {g.alumnusName} · {reg.giveBack.kinds[g.kind]} · {g.happenedOn}
                </p>
              ))}
            </Card>
          </div>
        </>
      ) : null}
    </TabFrame>
  );
}

function AlumnusRow({
  alumnus,
  write,
  source,
  onChanged,
}: {
  alumnus: AlumnusView;
  write: boolean;
  source: AlumniSource;
  onChanged: (message: string) => void;
}) {
  const t = useStrings();
  const reg = t.alumni.register;
  const [open, setOpen] = useState<'none' | 'giveBack' | 'optOut'>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<GiveBackKind>('career_talk');
  const [note, setNote] = useState('');
  const [day, setDay] = useState(todayInIndia());
  const mounted = useMounted();
  const run = (work: Promise<string>) => {
    setBusy(true);
    setError(null);
    work
      .then(onChanged)
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  const details = [alumnus.occupation, alumnus.city, alumnus.contactConsent ? alumnus.email : null].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-2 rounded-inner border border-border px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-inner bg-[var(--cos-state-loading-bg)] text-meta font-bold" aria-hidden="true">
          {initials(alumnus.fullName)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-body font-bold">
            {alumnus.fullName} · {reg.batch(alumnus.batchYear)}
          </div>
          {details ? <div className="text-meta text-muted-foreground">{details}</div> : null}
        </div>
        <Badge tone={alumnus.contactConsent ? 'paid' : 'skipped'} data-part="consent">
          {alumnus.contactConsent ? reg.contactable : reg.notContactable}
        </Badge>
      </div>
      {write ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" data-action="give-back-open" onClick={() => setOpen(open === 'giveBack' ? 'none' : 'giveBack')}>
            {reg.giveBack.add}
          </Button>
          {alumnus.contactConsent ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              data-action="consent-withdraw"
              onClick={() => run(source.setContactConsent(alumnus.id, false).then((a) => reg.consentChanged(a.fullName)))}
            >
              {reg.withdrawConsent}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" data-action="opt-out-open" onClick={() => setOpen(open === 'optOut' ? 'none' : 'optOut')}>
            {reg.optOut}
          </Button>
        </div>
      ) : null}
      <Opens show={write && open === 'giveBack'} name="give-back" title={reg.giveBack.add} description={t.formDialogs.alumniGiveBack} width={560} onClose={() => setOpen('none')}>
        <form
          className={plain}
          data-form="give-back"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim().length < 3 || busy) return;
            run(source.addGiveBack(alumnus.id, { kind, note: note.trim(), happenedOn: day }).then((g) => reg.giveBack.added(g.alumnusName)));
          }}
        >
          <div className="grid gap-3 md:grid-cols-2">
            <Field id={`gb-kind-${alumnus.id}`} label={reg.giveBack.kind}>
              <Select
                id={`gb-kind-${alumnus.id}`}
                label={reg.giveBack.kind}
                value={kind}
                onChange={(v) => setKind(v as GiveBackKind)}
                options={(['career_talk', 'mentorship', 'internship', 'content', 'other'] as const).map((k) => ({
                  value: k,
                  label: reg.giveBack.kinds[k],
                }))}
              />
            </Field>
            <Field id={`gb-day-${alumnus.id}`} label={reg.giveBack.happenedOn}>
              <DateInput id={`gb-day-${alumnus.id}`} value={day} max={todayInIndia()} onChange={(v) => setDay(v)} />
            </Field>
          </div>
          <Field id={`gb-note-${alumnus.id}`} label={reg.giveBack.note}>
            <Input id={`gb-note-${alumnus.id}`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorLine id="give-back-error" message={error} />
          <Button type="submit" size="sm" disabled={busy || note.trim().length < 3} data-action="give-back-save">
            {busy ? t.alumni.saving : reg.giveBack.save}
          </Button>
        </form>
      </Opens>
      <Reveal show={write && open === 'optOut'} id="opt-out">
        <div className={panel} data-form="opt-out">
          <p className="m-0 text-body">{reg.optOutAsk(alumnus.fullName)}</p>
          <ErrorLine id="opt-out-error" message={error} />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              data-action="opt-out-confirm"
              onClick={() => run(source.optOut(alumnus.id, '').then((a) => reg.optedOut(a.fullName)))}
            >
              {reg.confirmOptOut}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen('none')}>
              {t.alumni.cancel}
            </Button>
          </div>
        </div>
      </Reveal>
      {open === 'none' ? <ErrorLine id="row-error" message={error} /> : null}
    </div>
  );
}

function AlumnusForm({
  source,
  onDone,
  onCancel,
}: {
  source: AlumniSource;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const reg = t.alumni.register;
  const { branches, branch } = useTenant();
  const [branchId, setBranchId] = useState(branch?.id ?? branches[0]?.id ?? '');
  const [name, setName] = useState('');
  const [batch, setBatch] = useState('');
  const [optIn, setOptIn] = useState<OptInSource>('form');
  const [consent, setConsent] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [occupation, setOccupation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const year = Number(batch);
  const ready = !busy && name.trim() !== '' && branchId !== '' && Number.isInteger(year) && year >= 1900 && year <= 2200;
  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    source
      .addAlumnus({
        branchId,
        fullName: name.trim(),
        batchYear: year,
        optInSource: optIn,
        contactConsent: consent,
        // Contact details are only sent with consent: the API refuses them otherwise.
        ...(consent && email.trim() ? { email: email.trim() } : {}),
        ...(consent && phone.trim() ? { phone: phone.trim() } : {}),
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(occupation.trim() ? { occupation: occupation.trim() } : {}),
      })
      .then((a) => onDone(reg.added(a.fullName)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return (
    <form
      className={plain}
      data-form="alumnus"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="alumnus-campus" label={t.alumni.campus}>
          <Select
            id="alumnus-campus"
            label={t.alumni.campus}
            value={branchId}
            onChange={setBranchId}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
        </Field>
        <Field id="alumnus-name" label={reg.fullName}>
          <Input id="alumnus-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="alumnus-batch" label={reg.batchYear}>
          <Input id="alumnus-batch" inputMode="numeric" value={batch} maxLength={4} onChange={(e) => setBatch(e.target.value)} />
        </Field>
        <Field id="alumnus-source" label={reg.optInSource}>
          <Select
            id="alumnus-source"
            label={reg.optInSource}
            value={optIn}
            onChange={(v) => setOptIn(v as OptInSource)}
            options={(['form', 'email', 'event', 'in_person', 'phone', 'other'] as const).map((s) => ({
              value: s,
              label: reg.sources[s],
            }))}
          />
        </Field>
        <Field id="alumnus-city" label={reg.city}>
          <Input id="alumnus-city" value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} />
        </Field>
        <Field id="alumnus-occupation" label={reg.occupation}>
          <Input id="alumnus-occupation" value={occupation} maxLength={120} onChange={(e) => setOccupation(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-body" htmlFor="alumnus-consent">
        <input id="alumnus-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        {reg.contactConsent}
      </label>
      <p className="m-0 text-meta text-muted-foreground">{reg.contactHint}</p>
      {consent ? (
        <div className="grid gap-3 md:grid-cols-2" data-part="contact">
          <Field id="alumnus-email" label={reg.email}>
            <Input id="alumnus-email" type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="alumnus-phone" label={reg.phone}>
            <Input id="alumnus-phone" inputMode="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
      ) : null}
      <ErrorLine id="alumnus-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready} data-action="alumnus-save">
          {busy ? t.alumni.saving : reg.save}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t.alumni.cancel}
        </Button>
      </div>
    </form>
  );
}
