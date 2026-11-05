import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Card, DatePicker, DonutChart, Skeleton, type Segment } from '../ui/index.js';
import type { Tint } from '../ui/tint.js';
import { tintSolid } from '../ui/tint.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { approxInr } from '../settings/addon.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';
import { UsageError } from './usage.source.js';
import type { ClaudeUsage, ClaudeUsageSource, UsageDay, UsageRange, UsageWindow } from './usage.source.js';

/**
 * Claude usage across the schools, /platform/claude-usage (owner,
 * 2026-11-01: "an analytics page, how much Claude add-on usage and
 * insights").
 *
 * What the add-on did over the last 7, 30 or 90 days: proposals filed, how
 * many teachers accepted, the tokens and the list-price spend, each against
 * the same span before it; every day as a chart; the work and the models the
 * money went on; each school with its month against its cap; and a handful
 * of insights worked out from those numbers. Read on platform_ai_addon R.
 */
export interface ClaudeUsageScreenProps {
  source: ClaudeUsageSource;
}

const WINDOWS: UsageWindow[] = [7, 30, 90];

export function ClaudeUsageScreen({ source }: ClaudeUsageScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const locale = useLanguage()?.locale ?? 'en';
  // A preset span, or 'custom' with the two days picked (both needed to ask).
  const [days, setDays] = useState<UsageWindow | 'custom'>(30);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [usage, setUsage] = useState<ClaudeUsage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const range: UsageRange | null = days !== 'custom' ? { days } : from && to ? { from, to } : null;
  const rangeKey = range ? JSON.stringify(range) : null;

  const load = useCallback(() => {
    if (rangeKey === null) return;
    const mine = ++token.current;
    setFailure(null);
    setUsage(null);
    source
      .usage(JSON.parse(rangeKey) as UsageRange)
      .then((u) => {
        if (mine === token.current) setUsage(u);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof UsageError ? error.status : 0);
      });
  }, [source, rangeKey]);

  useEffect(() => load(), [load]);

  const status = usageStatus({ t, usage, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="claude-usage">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="ais-type-page-title m-0">{t.claudeUsage.title}</h1>
          <p className="ais-type-body m-0 max-w-3xl text-muted-foreground">{t.claudeUsage.lead}</p>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-2">
          {days === 'custom' ? (
            <span className="flex items-center gap-2" data-part="custom-range">
              <DatePicker
                className="w-44"
                label={t.claudeUsage.customFrom}
                placeholder={t.claudeUsage.customFrom}
                clearLabel={t.claudeUsage.clearDate}
                locale={locale}
                value={from}
                onChange={(d) => {
                  setFrom(d);
                  if (to && d > to) setTo('');
                }}
              />
              <DatePicker
                className="w-44"
                label={t.claudeUsage.customTo}
                placeholder={t.claudeUsage.customTo}
                clearLabel={t.claudeUsage.clearDate}
                locale={locale}
                value={to}
                {...(from ? { min: from } : {})}
                onChange={setTo}
              />
            </span>
          ) : null}
          <span
            className="flex rounded-full border border-border bg-card p-1 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.5)]"
            role="group"
            aria-label={t.claudeUsage.windowLabel}
            data-part="window"
          >
            {[...WINDOWS, 'custom' as const].map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={days === w}
                data-days={w}
                className={cn(
                  'rounded-full px-4 py-1.5 text-meta font-semibold',
                  days === w ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white' : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => {
                  if (w === 'custom' && days !== 'custom' && usage) {
                    // Start from the span on screen, so Custom shows something at once.
                    setFrom(usage.from);
                    setTo(usage.to);
                  }
                  setDays(w);
                }}
              >
                {w === 'custom' ? t.claudeUsage.custom : t.claudeUsage.window(w)}
              </button>
            ))}
          </span>
        </span>
      </header>

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="claude-usage">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Card key={i} pad="default" className="flex flex-col gap-3">
                  <Skeleton style={{ width: '40%', height: 14 }} />
                  <Skeleton style={{ width: '60%', height: 30 }} />
                </Card>
              ))}
            </div>
            <Card pad="default">
              <Skeleton style={{ width: '100%', height: 240 }} />
            </Card>
          </div>
        }
      >
        {usage ? <Loaded usage={usage} t={t} /> : null}
      </Screen>
    </div>
  );
}

// ---------------------------------------------------------------- numbers

const usd = (n: number): string =>
  n >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`;
const pctOf = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const tokensShort = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : String(n);
const change = (now: number, before: number): number | null =>
  before > 0 ? Math.round(((now - before) / before) * 100) : null;

/** US$ per million tokens at list price, by the family a model id names. */
function price(model: string): { in: number; out: number } {
  if (model.includes('opus')) return { in: 15, out: 75 };
  if (model.includes('haiku')) return { in: 1, out: 5 };
  return { in: 3, out: 15 };
}

const kindName = (t: Strings, kind: string): string => t.claudeUsage.kinds[kind] ?? kind;

export interface Insight {
  key: string;
  tone: 'good' | 'warn' | 'bad' | 'info';
  icon: IconName;
  text: string;
}

/**
 * What stands out, worked out from the numbers on the page and nothing else:
 * the trend, the pace, a model that costs more than its share, the work
 * teachers trust least and most, what is waiting, schools near their cap or
 * paying for nothing, and a school that dominates the spend.
 */
export function usageInsights(u: ClaudeUsage, t: Strings): Insight[] {
  const i = t.claudeUsage.insight;
  const out: Insight[] = [];
  const { totals } = u;

  const trend = change(totals.costUsd, totals.previousCostUsd);
  if (trend !== null && Math.abs(trend) >= 5) {
    out.push(
      trend > 0
        ? { key: 'trend', tone: 'info', icon: 'analytics', text: i.spendUp(trend, u.days) }
        : { key: 'trend', tone: 'good', icon: 'analytics', text: i.spendDown(-trend, u.days) },
    );
  }

  const week = u.daily.slice(-7);
  const weekCost = week.reduce((s, d) => s + d.costUsd, 0);
  if (weekCost > 0) {
    const month = (weekCost / week.length) * 30;
    out.push({ key: 'pace', tone: 'info', icon: 'ledger', text: i.pace(usd(month), approxInr(month)) });
  }

  const opus = u.byModel.filter((m) => m.key.includes('opus'));
  const opusCost = opus.reduce((s, m) => s + m.costUsd, 0);
  const opusProposals = opus.reduce((s, m) => s + m.proposals, 0);
  if (opusCost > 0 && pctOf(opusCost, totals.costUsd) >= 20) {
    const sonnet = price('sonnet');
    const onSonnet = opus.reduce((s, m) => s + (m.inputTokens * sonnet.in + m.outputTokens * sonnet.out) / 1_000_000, 0);
    out.push({
      key: 'opus',
      tone: 'warn',
      icon: 'sparkle',
      text: i.opus(pctOf(opusProposals, totals.proposals), pctOf(opusCost, totals.costUsd), usd(opusCost - onSonnet)),
    });
  }

  const judged = u.byKind
    .map((k) => ({ k, decided: k.accepted + k.rejected }))
    .filter((x) => x.decided >= 10)
    .map((x) => ({ ...x, rate: pctOf(x.k.accepted, x.decided) }))
    .sort((a, b) => a.rate - b.rate);
  const lowest = judged[0];
  const highest = judged[judged.length - 1];
  if (lowest && lowest.rate < 85) {
    out.push({ key: 'low', tone: 'bad', icon: 'review', text: i.lowAccept(kindName(t, lowest.k.key), lowest.rate) });
  }
  if (highest && highest !== lowest && highest.rate >= 85) {
    out.push({ key: 'high', tone: 'good', icon: 'review', text: i.highAccept(kindName(t, highest.k.key), highest.rate) });
  }

  if (totals.pending > 0) out.push({ key: 'pending', tone: 'info', icon: 'calendar', text: i.pending(totals.pending) });

  for (const s of u.schools) {
    if (s.capReached) out.push({ key: `cap-${s.id}`, tone: 'bad', icon: 'risk', text: i.capReached(s.name) });
    else if (s.monthlyCapUsd && s.spentThisMonthUsd / s.monthlyCapUsd >= 0.75) {
      out.push({
        key: `cap-${s.id}`,
        tone: 'warn',
        icon: 'risk',
        text: i.nearCap(s.name, pctOf(s.spentThisMonthUsd, s.monthlyCapUsd), usd(s.monthlyCapUsd)),
      });
    }
  }

  const idle = u.schools.filter((s) => s.enabled && s.proposals === 0).length;
  if (idle > 0) out.push({ key: 'idle', tone: 'warn', icon: 'admissions', text: i.idle(idle, u.days) });

  const top = u.schools[0];
  if (top && u.schools.filter((s) => s.costUsd > 0).length > 1 && pctOf(top.costUsd, totals.costUsd) >= 50) {
    out.push({ key: 'top', tone: 'info', icon: 'students', text: i.topSchool(top.name, pctOf(top.costUsd, totals.costUsd)) });
  }
  return out;
}

// --------------------------------------------------------------- the page

function Loaded({ usage, t }: { usage: ClaudeUsage; t: Strings }) {
  const locale = useLanguage()?.locale ?? 'en';
  const c = t.claudeUsage;
  const { totals } = usage;
  const decided = totals.accepted + totals.rejected;
  const insights = usageInsights(usage, t);

  return (
    <motion.div
      className="flex min-w-0 flex-col gap-4"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          part="kpi-spend"
          label={c.spend}
          value={usd(totals.costUsd)}
          sub={c.approxInr(approxInr(totals.costUsd))}
          delta={change(totals.costUsd, totals.previousCostUsd)}
          days={usage.days}
          t={t}
          icon="ledger"
          tone="from-[#8B5CF6] to-[#4F46E5]"
        />
        <Kpi
          part="kpi-proposals"
          label={c.proposals}
          value={totals.proposals.toLocaleString()}
          sub={c.acceptedOfDecided(totals.accepted, decided)}
          delta={change(totals.proposals, totals.previousProposals)}
          days={usage.days}
          t={t}
          icon="sparkle"
          tone="from-[#38BDF8] to-[#0A66FF]"
        />
        <Kpi
          part="kpi-accepted"
          label={c.acceptance}
          value={`${pctOf(totals.accepted, decided)}%`}
          sub={c.acceptedOfDecided(totals.accepted, decided)}
          meter={decided > 0 ? totals.accepted / decided : 0}
          t={t}
          icon="review"
          tone="from-[#22C55E] to-[#15803D]"
        />
        <Kpi
          part="kpi-tokens"
          label={c.tokens}
          value={tokensShort(totals.inputTokens + totals.outputTokens)}
          sub={c.tokensSplit(tokensShort(totals.inputTokens), tokensShort(totals.outputTokens))}
          t={t}
          icon="analytics"
          tone="from-[#F59E0B] to-[#EA580C]"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title={c.dailyTitle} className="xl:col-span-2" part="daily">
          <DailyChart days={usage.daily} t={t} locale={locale} />
        </Panel>
        <Panel title={c.insightsTitle} part="insights">
          {insights.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground">{c.noInsights}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {insights.map((x) => (
                <li
                  key={x.key}
                  data-insight={x.key}
                  className={cn(
                    'flex items-start gap-3 rounded-2xl border p-3 text-body',
                    x.tone === 'good' && 'border-[#BBF7D0] bg-[#F0FDF4]',
                    x.tone === 'warn' && 'border-[#FDE68A] bg-[#FFFBEB]',
                    x.tone === 'bad' && 'border-[#FECDD3] bg-[#FFF1F2]',
                    x.tone === 'info' && 'border-[#C7D2FE] bg-[#EEF2FF]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-8 flex-none items-center justify-center rounded-xl text-white [&_svg]:size-4',
                      x.tone === 'good' && 'bg-[#16A34A]',
                      x.tone === 'warn' && 'bg-[#D97706]',
                      x.tone === 'bad' && 'bg-[#E11D48]',
                      x.tone === 'info' && 'bg-[#4F46E5]',
                    )}
                  >
                    <Icon name={x.icon} />
                  </span>
                  <span className="leading-snug text-foreground">{x.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title={c.byKindTitle} part="by-kind">
          <ByKind usage={usage} t={t} />
        </Panel>
        <Panel title={c.byModelTitle} part="by-model">
          <ByModel usage={usage} t={t} />
        </Panel>
      </div>

      <Panel title={c.schoolsTitle} part="schools">
        <Schools usage={usage} t={t} locale={locale} />
      </Panel>
    </motion.div>
  );
}

function Panel({
  title,
  children,
  className,
  part,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  part: string;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]',
        className,
      )}
      data-part={part}
    >
      <h2 className="m-0 text-[17px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Kpi({
  label,
  value,
  sub,
  delta,
  days,
  meter,
  t,
  icon,
  tone,
  part,
}: {
  label: string;
  value: string;
  sub: string;
  delta?: number | null;
  days?: number;
  meter?: number;
  t: Strings;
  icon: IconName;
  tone: string;
  part: string;
}) {
  return (
    <div
      className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-part={part}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="text-body font-semibold text-muted-foreground">{label}</span>
        <span
          aria-hidden="true"
          className={cn('flex size-10 items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', tone)}
        >
          <Icon name={icon} />
        </span>
      </span>
      <span className="text-[30px] font-extrabold leading-none tabular-nums text-foreground" data-part="value">
        {value}
      </span>
      <span className="text-meta text-muted-foreground">{sub}</span>
      {meter !== undefined ? (
        <span className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
          <span className="block h-full rounded-full bg-gradient-to-r from-[#22C55E] to-[#15803D]" style={{ width: `${meter * 100}%` }} />
        </span>
      ) : null}
      {delta !== undefined && days !== undefined ? (
        <span
          className={cn(
            'w-fit rounded-full px-2.5 py-0.5 text-meta font-semibold',
            delta === null ? 'bg-muted text-muted-foreground' : delta >= 0 ? 'bg-[#EEF2FF] text-[#4338CA]' : 'bg-[#F0FDF4] text-[#15803D]',
          )}
          data-part="delta"
        >
          {delta === null ? t.claudeUsage.noBefore : t.claudeUsage.vsBefore(delta, days)}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Every day of the window: proposals as stacked bars (accepted, rejected,
 * waiting), spend as a line over them on its own scale. Hovering a day says
 * its numbers; every bar also carries them as its title.
 */
function DailyChart({ days, t, locale }: { days: UsageDay[]; t: Strings; locale: string }) {
  const c = t.claudeUsage;
  const [hover, setHover] = useState<number | null>(null);
  const maxN = Math.max(1, ...days.map((d) => d.proposals));
  const maxCost = Math.max(0.0001, ...days.map((d) => d.costUsd));
  const height = 300;
  const points = days
    .map((d, i) => `${((i + 0.5) / days.length) * 100},${100 - (d.costUsd / maxCost) * 92}`)
    .join(' ');
  const shown = hover === null ? null : days[hover];
  const label = (d: UsageDay) => day(`${d.day}T12:00:00Z`, locale);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-meta text-muted-foreground">
        {[
          ['bg-[#22C55E]', c.dailyLegendAccepted],
          ['bg-[#F43F5E]', c.dailyLegendRejected],
          ['bg-[#FBBF24]', c.dailyLegendPending],
        ].map(([color, name]) => (
          <span key={name} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-2.5 rounded-[3px]', color)} />
            {name}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-0.5 w-4 rounded bg-[#7C3AED]" />
          {c.dailyLegendCost}
        </span>
        <span className="ml-auto font-semibold text-foreground tabular-nums" data-part="day-tip">
          {shown ? c.dayTip(label(shown), shown.proposals, usd(shown.costUsd)) : ' '}
        </span>
      </div>
      <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {days.map((d, i) => {
            const pending = Math.max(0, d.proposals - d.accepted - d.rejected);
            const whole = (d.proposals / maxN) * 100;
            return (
              <div
                key={d.day}
                className={cn('flex h-full min-w-0 flex-1 flex-col justify-end rounded-t-[4px]', hover === i && 'bg-[#EEF2FF]')}
                title={c.dayTip(label(d), d.proposals, usd(d.costUsd))}
                onMouseEnter={() => setHover(i)}
                data-day={d.day}
              >
                <motion.div
                  className="flex w-full flex-col overflow-hidden rounded-t-[4px]"
                  style={{ height: `${whole * 0.92}%`, originY: 1 }}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: i * 0.004 }}
                >
                  <span className="w-full bg-[#FBBF24]" style={{ flex: pending }} />
                  <span className="w-full bg-[#F43F5E]" style={{ flex: d.rejected }} />
                  <span className="w-full bg-[#22C55E]" style={{ flex: d.accepted }} />
                </motion.div>
              </div>
            );
          })}
        </div>
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline
            points={points}
            fill="none"
            stroke="#7C3AED"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div className="flex justify-between text-meta text-muted-foreground tabular-nums">
        <span>{days[0] ? label(days[0]) : ''}</span>
        <span>{days.length > 2 ? label(days[Math.floor(days.length / 2)]!) : ''}</span>
        <span>{days.length > 1 ? label(days[days.length - 1]!) : ''}</span>
      </div>
    </div>
  );
}

const KIND_TINTS: Tint[] = ['purple', 'blue', 'teal', 'green', 'amber', 'rose'];

function ByKind({ usage, t }: { usage: ClaudeUsage; t: Strings }) {
  const c = t.claudeUsage;
  const kinds = usage.byKind;
  const segments: Segment[] = kinds.map((k, i) => ({
    label: kindName(t, k.key),
    value: k.proposals,
    tint: KIND_TINTS[i % KIND_TINTS.length]!,
  }));
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <div className="flex justify-center lg:w-[200px]">
        <DonutChart segments={segments} centreLabel={c.proposals} />
      </div>
      <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-2.5 p-0">
        {kinds.map((k, i) => {
          const decided = k.accepted + k.rejected;
          return (
            <li key={k.key} className="flex flex-col gap-1" data-kind={k.key}>
              <span className="flex items-center justify-between gap-2 text-body">
                <span className="flex min-w-0 items-center gap-2 font-semibold text-foreground">
                  <span
                    aria-hidden="true"
                    className={cn('size-2.5 flex-none rounded-[3px]', tintSolid({ tint: KIND_TINTS[i % KIND_TINTS.length]! }))}
                  />
                  <span className="truncate">{kindName(t, k.key)}</span>
                </span>
                <span className="tabular-nums text-foreground">{usd(k.costUsd)}</span>
              </span>
              <span className="flex items-center justify-between gap-2 text-meta text-muted-foreground">
                <span>{c.proposalsCount(k.proposals)}</span>
                <span>{c.acceptedPct(pctOf(k.accepted, decided))}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MODEL_TONES = ['from-[#8B5CF6] to-[#4F46E5]', 'from-[#38BDF8] to-[#0A66FF]', 'from-[#F59E0B] to-[#EA580C]', 'from-[#22C55E] to-[#15803D]'];

function ByModel({ usage, t }: { usage: ClaudeUsage; t: Strings }) {
  const c = t.claudeUsage;
  const total = usage.totals.costUsd;
  return (
    <ul className="m-0 flex list-none flex-col gap-4 p-0">
      {usage.byModel.map((m, i) => (
        <li key={m.key} className="flex flex-col gap-1.5" data-model={m.key}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-body font-semibold text-foreground">{m.key}</span>
            <span className="text-body font-bold tabular-nums text-foreground">{usd(m.costUsd)}</span>
          </span>
          <span className="h-3 overflow-hidden rounded-full bg-[#EEF2FF]" aria-hidden="true">
            <motion.span
              className={cn('block h-full rounded-full bg-gradient-to-r', MODEL_TONES[i % MODEL_TONES.length])}
              style={{ width: `${Math.max(2, pctOf(m.costUsd, total))}%`, originX: 0 }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            />
          </span>
          <span className="flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
            <span>
              {c.proposalsCount(m.proposals)}, {c.tokensSplit(tokensShort(m.inputTokens), tokensShort(m.outputTokens))}
            </span>
            <span>{c.shareOfSpend(pctOf(m.costUsd, total))}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Schools({ usage, t, locale }: { usage: ClaudeUsage; t: Strings; locale: string }) {
  const c = t.claudeUsage;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] border-separate border-spacing-y-2 text-body">
        <thead>
          <tr className="text-left text-label font-bold uppercase tracking-label text-muted-foreground">
            <th className="px-3 py-1 font-bold">{c.colSchool}</th>
            <th className="px-3 py-1 font-bold">{c.colState}</th>
            <th className="px-3 py-1 font-bold">{c.colTier}</th>
            <th className="px-3 py-1 text-right font-bold">{c.colProposals}</th>
            <th className="px-3 py-1 text-right font-bold">{c.colAccepted}</th>
            <th className="px-3 py-1 text-right font-bold">{c.colSpend}</th>
            <th className="px-3 py-1 font-bold">{c.colMonth}</th>
            <th className="px-3 py-1 font-bold">{c.colLastUsed}</th>
          </tr>
        </thead>
        <tbody>
          {usage.schools.map((s) => {
            const decided = s.accepted + s.rejected;
            const share = s.monthlyCapUsd ? Math.min(1, s.spentThisMonthUsd / s.monthlyCapUsd) : null;
            return (
              <tr key={s.id} className="bg-background" data-school={s.id}>
                <td className="rounded-l-2xl px-3 py-3">
                  <span className="flex flex-col">
                    <span className="font-semibold text-foreground">{s.name}</span>
                    <span className="text-meta text-muted-foreground">{s.slug}</span>
                  </span>
                </td>
                <td className="px-3 py-3">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-meta font-semibold',
                      s.enabled ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <span aria-hidden="true" className={cn('size-1.5 rounded-full', s.enabled ? 'bg-[#16A34A]' : 'bg-[#94A3B8]')} />
                    {s.enabled ? c.on : c.off}
                  </span>
                </td>
                <td className="px-3 py-3 capitalize">{s.tier}</td>
                <td className="px-3 py-3 text-right tabular-nums">{s.proposals.toLocaleString()}</td>
                <td className="px-3 py-3 text-right tabular-nums">{decided > 0 ? `${pctOf(s.accepted, decided)}%` : '0%'}</td>
                <td className="px-3 py-3 text-right font-semibold tabular-nums">{usd(s.costUsd)}</td>
                <td className="px-3 py-3">
                  {share === null ? (
                    <span className="text-meta text-muted-foreground">
                      {usd(s.spentThisMonthUsd)}, {c.noCap}
                    </span>
                  ) : (
                    <span className="flex min-w-[140px] flex-col gap-1">
                      <span className="text-meta tabular-nums text-foreground">
                        {c.capOf(usd(s.spentThisMonthUsd), usd(s.monthlyCapUsd ?? 0))}
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
                        <span
                          className={cn(
                            'block h-full rounded-full',
                            share >= 1 ? 'bg-[#E11D48]' : share >= 0.75 ? 'bg-[#F59E0B]' : 'bg-[#22C55E]',
                          )}
                          style={{ width: `${share * 100}%` }}
                        />
                      </span>
                    </span>
                  )}
                </td>
                <td className="rounded-r-2xl px-3 py-3 tabular-nums">
                  {s.lastUsedAt ? day(s.lastUsedAt, locale) : c.never}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** All five states, from what the load produced. */
export function usageStatus({
  t,
  usage,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  usage: ClaudeUsage | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.claudeUsage.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.claudeUsage.offline : t.claudeUsage.failed,
      wrote: 'nothing',
      traceId: `claude-usage-${failure}`,
      onRetry,
    };
  }
  if (usage === null) return { kind: 'loading' };
  if (usage.schools.length === 0) return { kind: 'empty', what: t.claudeUsage.empty, action: t.claudeUsage.emptyAction };
  return { kind: 'ready' };
}
