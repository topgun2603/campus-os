import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, DialogDescription, DialogHeader, DialogTitle, Field, Skeleton, Textarea } from '../ui/index.js';
import { FormDialog } from './FormDialog.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { AddonError } from '../settings/addon.source.js';
import type { ClaudeAddon, PlatformAddonSource, School, SwitchClaudeAddon } from '../settings/addon.source.js';
import { usd, when } from '../settings/addon.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';
import { DateTimeInput } from '../ui/index.js';

/**
 * The platform's Claude add-on switch, /platform/claude-addon (S4-WEB-12).
 *
 * Every school with its add-on state, and for the one chosen: its dated
 * history, this month's spend against its cap, and a form to switch it on or
 * off from now or a date, with a reason. A billing act, insert-only: a wrong
 * one is corrected by a later switch. Gated by the `platform_ai_addon` cell,
 * which the API answers; a 403 is drawn as no-permission.
 *
 * A 409 means it is already in that state at that moment, or the moment is
 * taken: the school reloads rather than retrying.
 */
export interface PlatformAddonScreenProps {
  source: PlatformAddonSource;
  /** Opens the usage page. Absent (a test of the switch alone), no link is drawn. */
  onSeeUsage?: () => void;
}

type Loaded = ClaudeAddon | 'failed';

export function PlatformAddonScreen({ source, onSeeUsage }: PlatformAddonScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [schools, setSchools] = useState<School[] | null>(null);
  const [addons, setAddons] = useState<Record<string, Loaded>>({});
  const [failure, setFailure] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const loadOne = useCallback(
    (id: string, mine: number) => {
      source
        .get(id)
        .then((data) => {
          if (mine === token.current) setAddons((a) => ({ ...a, [id]: data }));
        })
        .catch((error: unknown) => {
          if (mine !== token.current) return;
          if (error instanceof AddonError && error.status === 403) setFailure(403);
          else setAddons((a) => ({ ...a, [id]: 'failed' }));
        });
    },
    [source],
  );

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setSchools(null);
    setAddons({});
    source
      .schools()
      .then((list) => {
        if (mine !== token.current) return;
        setSchools(list);
        for (const school of list) loadOne(school.id, mine);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof AddonError ? error.status : 0);
      });
  }, [source, loadOne]);

  useEffect(() => load(), [load]);

  const status = platformAddonStatus({ t, schools, failure, roles: user.roles, onRetry: load });
  const chosen = schools?.find((s) => s.id === selected) ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="platform-addon">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.platformAddon.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.platformAddon.lead}</p>
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="addon-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="platform-addon">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '30%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 140 }} />
            </Card>
          </div>
        }
      >
        {schools ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Summary schools={schools} addons={addons} t={t} onSeeUsage={onSeeUsage} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {schools.map((school) => (
                <SchoolCard
                  key={school.id}
                  school={school}
                  loaded={addons[school.id]}
                  t={t}
                  active={school.id === selected}
                  onManage={() => setSelected(school.id)}
                />
              ))}
            </div>

            {/* A school's add-on opens over the page, never under the cards (S4-PLT-65). */}
            <FormDialog open={chosen !== null && typeof addons[chosen.id] === 'object'} onClose={() => setSelected(null)} name="addon" width={1080}>
              {chosen && typeof addons[chosen.id] === 'object' ? (
                <Detail
                  key={chosen.id}
                  school={chosen}
                  addon={addons[chosen.id] as ClaudeAddon}
                  source={source}
                  t={t}
                  onDone={(said, reload) => {
                    setMessage(said);
                    if (reload) loadOne(chosen.id, token.current);
                  }}
                  onChanged={(next) => setAddons((a) => ({ ...a, [chosen.id]: next }))}
                  onClose={() => setSelected(null)}
                />
              ) : null}
            </FormDialog>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

/** Four counts across the schools, from the add-ons the page has read. */
function Summary({
  schools,
  addons,
  t,
  onSeeUsage,
}: {
  schools: School[];
  addons: Record<string, Loaded>;
  t: Strings;
  onSeeUsage?: (() => void) | undefined;
}) {
  const read = schools.map((s) => addons[s.id]).filter((a): a is ClaudeAddon => typeof a === 'object');
  const on = read.filter((a) => a.enabled).length;
  const scheduled = read.filter((a) => a.scheduled).length;
  const spend = read.reduce((sum, a) => sum + a.spentThisMonthUsd, 0);
  const tiles: { label: string; value: string; hint?: string; icon: IconName; tone: string; part: string }[] = [
    { label: t.platformAddon.sumOn, value: String(on), icon: 'sparkle', tone: 'from-[#8B5CF6] to-[#4F46E5]', part: 'sum-on' },
    { label: t.platformAddon.sumOff, value: String(read.length - on), icon: 'consent', tone: 'from-[#94A3B8] to-[#475569]', part: 'sum-off' },
    { label: t.platformAddon.sumScheduled, value: String(scheduled), icon: 'calendar', tone: 'from-[#F59E0B] to-[#EA580C]', part: 'sum-scheduled' },
    { label: t.platformAddon.sumSpend, value: usd(spend), hint: t.platformAddon.sumSpendHint, icon: 'ledger', tone: 'from-[#22C55E] to-[#15803D]', part: 'sum-spend' },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.part}
            className="flex items-center gap-4 rounded-[20px] border border-border bg-card px-5 py-4 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
            data-part={tile.part}
          >
            <span
              aria-hidden="true"
              className={cn('flex size-12 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-6', tile.tone)}
            >
              <Icon name={tile.icon} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-body font-semibold text-foreground">{tile.label}</span>
              {tile.hint ? <span className="text-meta text-muted-foreground">{tile.hint}</span> : null}
            </span>
            <span className="text-[28px] font-extrabold leading-none tabular-nums text-foreground">{tile.value}</span>
          </div>
        ))}
      </div>
      {onSeeUsage ? (
        <button
          type="button"
          className="flex w-fit cursor-pointer items-center gap-2 rounded-full border-0 bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] px-4 py-2 text-meta font-semibold text-white shadow-[0_10px_24px_-14px_#4F46E5] hover:opacity-95"
          data-part="see-usage"
          onClick={onSeeUsage}
        >
          <span className="[&_svg]:size-4" aria-hidden="true">
            <Icon name="analytics" />
          </span>
          {t.platformAddon.seeUsage}
        </button>
      ) : null}
    </div>
  );
}

/** One school: whether Claude is on, since when, its model, and this month against its cap. */
function SchoolCard({
  school,
  loaded,
  t,
  active,
  onManage,
}: {
  school: School;
  loaded: Loaded | undefined;
  t: Strings;
  active: boolean;
  onManage: () => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const addon = typeof loaded === 'object' ? loaded : null;
  const share = addon?.monthlyCapUsd ? Math.min(1, addon.spentThisMonthUsd / addon.monthlyCapUsd) : null;
  const initials = school.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <article
      className={cn(
        'flex flex-col gap-4 overflow-hidden rounded-[20px] border bg-card shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)] transition-shadow',
        active ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]/20' : 'border-border',
      )}
      data-school={school.id}
    >
      <header
        className={cn(
          'relative flex items-center gap-3 px-5 pb-4 pt-5',
          addon?.enabled ? 'bg-gradient-to-br from-[#7C3AED] via-[#6D28D9] to-[#4338CA] text-white' : 'bg-[#F1F5F9] text-foreground',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-12 flex-none items-center justify-center rounded-2xl text-[17px] font-extrabold',
            addon?.enabled ? 'bg-white/20 text-white' : 'bg-white text-[#475569]',
          )}
        >
          {initials}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[17px] font-bold">{school.name}</span>
          <span className={cn('text-meta', addon?.enabled ? 'text-white/75' : 'text-muted-foreground')}>
            {addon?.since ? `${t.platformAddon.sinceLabel} ${day(addon.since, locale)}` : t.platformAddon.neverSwitched}
          </span>
        </span>
        <span data-part="state">
          {loaded === undefined ? (
            <Skeleton style={{ width: 56, height: 24 }} />
          ) : loaded === 'failed' ? (
            <span className="text-meta text-destructive">{t.platformAddon.rowFailed}</span>
          ) : (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-meta font-bold',
                loaded.enabled ? 'bg-white text-[#6D28D9]' : 'bg-white text-[#64748B]',
              )}
            >
              <span aria-hidden="true" className={cn('size-2 rounded-full', loaded.enabled ? 'bg-[#22C55E]' : 'bg-[#94A3B8]')} />
              {loaded.enabled ? t.platformAddon.on : t.platformAddon.off}
            </span>
          )}
        </span>
      </header>

      <div className="flex flex-col gap-3 px-5">
        {addon?.scheduled ? (
          <span className="w-fit rounded-full bg-[#FEF3C7] px-3 py-1 text-meta font-semibold text-[#92400E]">
            {t.platformAddon.scheduledAt(addon.scheduled.enabled, when(addon.scheduled.effectiveFrom))}
          </span>
        ) : null}
        <dl className="m-0 grid grid-cols-2 gap-3 rounded-2xl bg-[#F6F8FC] p-3 text-meta">
          <span className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t.platformAddon.tierLabel}</dt>
            <dd className="m-0 font-semibold capitalize text-foreground">{addon ? addon.tier : '-'}</dd>
          </span>
          <span className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t.platformAddon.sumSpend}</dt>
            <dd className="m-0 font-semibold tabular-nums text-foreground">
              {addon ? (addon.monthlyCapUsd == null ? usd(addon.spentThisMonthUsd) : `${usd(addon.spentThisMonthUsd)} / ${usd(addon.monthlyCapUsd)}`) : '-'}
            </dd>
          </span>
        </dl>
        {share !== null ? (
          <span className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
            <span
              className={cn('block h-full rounded-full', share >= 1 ? 'bg-[#E11D48]' : share >= 0.75 ? 'bg-[#F59E0B]' : 'bg-[#7C3AED]')}
              style={{ width: `${share * 100}%` }}
            />
          </span>
        ) : null}
      </div>

      <span className="mt-auto flex border-t border-dashed border-border px-5 py-4">
        <Button
          size="sm"
          variant={active ? 'secondary' : 'default'}
          disabled={loaded === undefined || loaded === 'failed'}
          aria-pressed={active}
          data-part="manage"
          onClick={onManage}
        >
          {active ? t.platformAddon.close : t.platformAddon.manage}
        </Button>
      </span>
    </article>
  );
}

/** What the form holds, as typed. */
export interface SwitchDraft {
  enabled: boolean;
  /** A `datetime-local` value in the operator's own time zone; blank is now. */
  effectiveFrom: string;
  reason: string;
}

const YEAR_MS = 366 * 24 * 60 * 60 * 1000;

/** The draft as the API's body, or the first thing wrong with it. */
export function switchFromDraft(
  draft: SwitchDraft,
  now: number = Date.now(),
): { body: SwitchClaudeAddon } | { problem: keyof Strings['platformAddon']['problems'] } {
  const reason = draft.reason.trim();
  if (reason.length < 1 || reason.length > 500) return { problem: 'reason' };
  if (draft.effectiveFrom.trim() === '') return { body: { enabled: draft.enabled, reason } };
  const from = new Date(draft.effectiveFrom);
  if (Number.isNaN(from.getTime())) return { problem: 'date' };
  if (from.getTime() <= now) return { problem: 'past' };
  if (from.getTime() > now + YEAR_MS) return { problem: 'far' };
  return { body: { enabled: draft.enabled, effectiveFrom: from.toISOString(), reason } };
}

function Detail({
  school,
  addon,
  source,
  t,
  onDone,
  onChanged,
  onClose,
}: {
  school: School;
  addon: ClaudeAddon;
  source: PlatformAddonSource;
  t: Strings;
  onDone: (message: string, reload: boolean) => void;
  onChanged: (next: ClaudeAddon) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<SwitchDraft>({ enabled: !addon.enabled, effectiveFrom: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    const made = switchFromDraft(draft);
    if ('problem' in made) {
      setRefused(t.platformAddon.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.platformAddon.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const next = await source.switchTo(school.id, made.body);
      onChanged(next);
      setDraft({ enabled: !next.enabled, effectiveFrom: '', reason: '' });
      onDone(t.platformAddon.switched(school.name), false);
    } catch (error) {
      if (error instanceof AddonError && error.status === 409) {
        setDraft((d) => ({ ...d, reason: '' }));
        onDone(t.platformAddon.stale, true);
      } else if (error instanceof AddonError && error.status === 0) setRefused(t.platformAddon.offlineAction);
      else if (error instanceof AddonError && error.status === 403) setRefused(t.platformAddon.mayNotSwitch);
      else if (error instanceof AddonError && error.status === 422) setRefused(error.said || t.platformAddon.problems.past);
      else setRefused(t.platformAddon.actFailed);
    } finally {
      setBusy(false);
    }
  };

  const share = addon.monthlyCapUsd ? Math.min(1, addon.spentThisMonthUsd / addon.monthlyCapUsd) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-part="detail" data-form="addon-switch" data-school={school.id}>
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">{school.name}</DialogTitle>
        <DialogDescription>{t.platformAddon.formLead}</DialogDescription>
      </DialogHeader>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <div
          className={cn(
            'relative flex flex-col gap-3 overflow-hidden rounded-2xl p-5',
            addon.enabled ? 'bg-gradient-to-br from-[#7C3AED] via-[#6D28D9] to-[#4338CA] text-white' : 'bg-[#F1F5F9] text-foreground',
          )}
        >
          <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 size-36 rounded-full bg-white/10" />
          <span className="relative flex items-center justify-between gap-2">
            <span className="text-[18px] font-bold">{school.name}</span>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-meta font-bold',
                addon.enabled ? 'text-[#6D28D9]' : 'text-[#64748B]',
              )}
            >
              <span aria-hidden="true" className={cn('size-2 rounded-full', addon.enabled ? 'bg-[#22C55E]' : 'bg-[#94A3B8]')} />
              {addon.enabled ? t.platformAddon.on : t.platformAddon.off}
            </span>
          </span>
          <p className={cn('relative m-0 text-body tabular-nums', addon.enabled ? 'text-white/90' : 'text-muted-foreground')} data-part="spend-line">
            {addon.monthlyCapUsd == null
              ? t.platformAddon.spendNoCap(usd(addon.spentThisMonthUsd))
              : t.platformAddon.spendOfCap(usd(addon.spentThisMonthUsd), usd(addon.monthlyCapUsd))}
            {addon.capReached ? ` ${t.platformAddon.capReached}` : ''}
          </p>
          {share !== null ? (
            <span className={cn('relative h-2 overflow-hidden rounded-full', addon.enabled ? 'bg-white/20' : 'bg-[#E2E8F0]')} aria-hidden="true">
              <span
                className={cn('block h-full rounded-full', share >= 1 ? 'bg-[#FB7185]' : addon.enabled ? 'bg-white' : 'bg-[#7C3AED]')}
                style={{ width: `${share * 100}%` }}
              />
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="m-0 text-[16px] font-bold text-foreground">{t.platformAddon.historyTitle}</h2>
          {addon.switches.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="no-history">
              {t.platformAddon.noHistory}
            </p>
          ) : (
            <ol className="m-0 flex list-none flex-col p-0">
              {addon.switches.map((s, index) => (
                <li key={s.id} className="relative flex gap-3 pb-4" data-switch={s.id}>
                  {index < addon.switches.length - 1 ? (
                    <span aria-hidden="true" className="absolute left-[11px] top-6 h-[calc(100%-12px)] w-0.5 bg-border" />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'relative mt-0.5 flex size-6 flex-none items-center justify-center rounded-full text-white',
                      s.enabled ? 'bg-[#7C3AED]' : 'bg-[#94A3B8]',
                    )}
                  >
                    <span className="size-2 rounded-full bg-white" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-body font-semibold text-foreground">
                      {s.enabled ? t.platformAddon.on : t.platformAddon.off}
                      <span className="text-meta font-normal tabular-nums text-muted-foreground">{when(s.effectiveFrom)}</span>
                      {s.inForce ? null : (
                        <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-meta font-semibold text-[#92400E]">
                          {t.platformAddon.scheduledBadge}
                        </span>
                      )}
                    </span>
                    <span className="text-body text-foreground">{s.reason}</span>
                    <span className="text-meta text-muted-foreground">{s.switchedBy}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-[#FBFCFE] p-5">
        <h2 className="m-0 text-[16px] font-bold text-foreground">{t.platformAddon.formTitle}</h2>
        <div role="radiogroup" aria-label={t.platformAddon.formTitle} className="grid grid-cols-2 gap-3">
          {[true, false].map((value) => {
            const picked = draft.enabled === value;
            return (
              <label
                key={String(value)}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 text-body font-semibold transition-colors',
                  picked
                    ? value
                      ? 'border-[#7C3AED] bg-[#F5F3FF] text-[#5B21B6]'
                      : 'border-[#475569] bg-[#F1F5F9] text-[#334155]'
                    : 'border-border bg-card text-muted-foreground hover:border-[#C4B5FD]',
                )}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name={`switch-${school.id}`}
                  checked={picked}
                  data-field={value ? 'switch-on' : 'switch-off'}
                  onChange={() => setDraft((d) => ({ ...d, enabled: value }))}
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-9 flex-none items-center justify-center rounded-xl text-white [&_svg]:size-5',
                    value ? 'bg-gradient-to-br from-[#8B5CF6] to-[#4F46E5]' : 'bg-gradient-to-br from-[#94A3B8] to-[#475569]',
                  )}
                >
                  <Icon name={value ? 'sparkle' : 'consent'} />
                </span>
                {value ? t.platformAddon.optOn : t.platformAddon.optOff}
              </label>
            );
          })}
        </div>
        <Field label={t.platformAddon.fromLabel} hint={t.platformAddon.fromHint}>
          <DateTimeInput
            value={draft.effectiveFrom}
            data-field="from"
            onChange={(v) => setDraft((d) => ({ ...d, effectiveFrom: v }))}
          />
        </Field>
        <Field label={t.platformAddon.reasonLabel}>
          <Textarea
            rows={3}
            maxLength={500}
            value={draft.reason}
            data-field="reason"
            onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
          />
        </Field>
      </div>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <span className="min-w-0 flex-1">
          {refused ? (
            <p className="m-0 text-meta font-medium text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
        </span>
        <span className="flex gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.platformAddon.close}
          </Button>
          <Button disabled={busy} className="font-bold" data-part="apply" onClick={() => void submit()}>
            {busy ? t.platformAddon.working : t.platformAddon.apply}
          </Button>
        </span>
      </footer>
    </div>
  );
}

/** All five states, from what the load produced. */
export function platformAddonStatus({
  t,
  schools,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  schools: School[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.platformAddon.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.platformAddon.offline : t.platformAddon.failed,
      wrote: 'nothing',
      traceId: `platform-addon-${failure}`,
      onRetry,
    };
  }
  if (schools === null) return { kind: 'loading' };
  if (schools.length === 0) return { kind: 'empty', what: t.platformAddon.emptyWhat, action: t.platformAddon.emptyAction };
  return { kind: 'ready' };
}
