import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Search } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Card, DatePicker, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day } from './PlatformTenantsScreen.js';
import type { PlatformAuditEntry, SchoolsSource } from './schools.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The platform's audit trail (owner, 2026-11-01, S4-PLT-14).
 *
 * Every plan change, school opened or suspended, Claude switch, act-as
 * session and role change, by whom, when and why - from the platform's own
 * trail and from each school's - as a timeline by day, searchable and
 * filterable by kind.
 */
export interface PlatformAuditScreenProps {
  schools: SchoolsSource;
  onSchool?: (id: string) => void;
}

export type AuditKind = 'schools' | 'plans' | 'claude' | 'access' | 'team' | 'signins' | 'other';

/** Which kind an action is, by its name and whether an operator acted as someone. */
export function auditKind(entry: Pick<PlatformAuditEntry, 'action' | 'actor'>): AuditKind {
  const a = entry.action;
  if (a.startsWith('auth.')) return 'signins';
  if (a.startsWith('school.') || a.startsWith('tenant.status')) return 'schools';
  if (a.startsWith('plan.') || a.startsWith('tenant.plan')) return 'plans';
  if (a.startsWith('claude_addon.') || a.startsWith('ai_addon')) return 'claude';
  if (a.startsWith('impersonation') || a.startsWith('support_session') || a.startsWith('acting') || / as /.test(entry.actor)) return 'access';
  if (a.startsWith('role') || a.startsWith('platform_preset') || a.startsWith('user.')) return 'team';
  return 'other';
}

const KIND_LOOK: Record<AuditKind, { icon: IconName; tone: string }> = {
  schools: { icon: 'admissions', tone: 'from-[#38BDF8] to-[#0A66FF]' },
  plans: { icon: 'plans', tone: 'from-[#A855F7] to-[#6D28D9]' },
  claude: { icon: 'sparkle', tone: 'from-[#8B5CF6] to-[#4F46E5]' },
  access: { icon: 'consent', tone: 'from-[#F43F5E] to-[#BE123C]' },
  team: { icon: 'governance', tone: 'from-[#14B8A6] to-[#0F766E]' },
  signins: { icon: 'staff', tone: 'from-[#94A3B8] to-[#475569]' },
  other: { icon: 'settings', tone: 'from-[#F59E0B] to-[#C2410C]' },
};

const WINDOWS = [7, 30, 90] as const;

export function PlatformAuditScreen({ schools, onSchool }: PlatformAuditScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const locale = useLanguage()?.locale ?? 'en';
  // A preset span, or 'custom' with both days picked (owner, 2026-11-01: "always give custom date filter").
  const [days, setDays] = useState<(typeof WINDOWS)[number] | 'custom'>(30);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [signIns, setSignIns] = useState(false);
  const rangeKey = days !== 'custom' ? JSON.stringify({ days }) : from && to ? JSON.stringify({ from, to }) : null;
  const [entries, setEntries] = useState<PlatformAuditEntry[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    if (rangeKey === null) return;
    const mine = ++token.current;
    setFailure(null);
    setEntries(null);
    if (!schools.audit) {
      setEntries([]);
      return;
    }
    schools
      .audit(JSON.parse(rangeKey) as { days: number } | { from: string; to: string }, signIns)
      .then((list) => {
        if (mine === token.current) setEntries(list);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure((error as { status?: number }).status ?? 0);
      });
  }, [schools, rangeKey, signIns]);

  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.platformAudit.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? {
            kind: 'error',
            what: failure === 0 || isOffline() ? t.platformAudit.offline : t.platformAudit.failed,
            wrote: 'nothing',
            traceId: `platform-audit-${failure}`,
            onRetry: load,
          }
        : entries === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="platform-audit">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{t.platformAudit.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.platformAudit.lead}</p>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-meta font-semibold text-muted-foreground">
            <input type="checkbox" checked={signIns} data-field="sign-ins" onChange={() => setSignIns((v) => !v)} />
            {t.platformAudit.signIns}
          </label>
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
          <span className="flex rounded-full border border-border bg-card p-1" role="group" aria-label={t.platformAudit.windowLabel} data-part="window">
            {[...WINDOWS, 'custom' as const].map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={days === w}
                data-days={w}
                className={cn(
                  'rounded-full px-4 py-1.5 text-meta font-semibold',
                  days === w ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => {
                  if (w === 'custom' && days !== 'custom') {
                    // Start from the span on screen, so Custom shows something at once.
                    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
                    setTo(today);
                    setFrom(new Date(Date.parse(today) - ((days as number) - 1) * 86_400_000).toISOString().slice(0, 10));
                  }
                  setDays(w);
                }}
              >
                {w === 'custom' ? t.claudeUsage.custom : t.platformAudit.window(w)}
              </button>
            ))}
          </span>
        </span>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-3" aria-hidden="true" data-skeleton="platform-audit">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: `${70 - i * 10}%`, height: 18 }} />
              </Card>
            ))}
          </div>
        }
      >
        {entries ? <Trail entries={entries} t={t} onSchool={onSchool} /> : null}
      </Screen>
    </div>
  );
}

function Trail({
  entries,
  t,
  onSchool,
}: {
  entries: PlatformAuditEntry[];
  t: Strings;
  onSchool?: ((id: string) => void) | undefined;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const a = t.platformAudit;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<AuditKind | 'all'>('all');
  const q = query.trim().toLowerCase();
  const shown = entries.filter(
    (e) =>
      (kind === 'all' || auditKind(e) === kind) &&
      (q === '' ||
        e.summary.toLowerCase().includes(q) ||
        e.actor.toLowerCase().includes(q) ||
        (e.schoolName?.toLowerCase().includes(q) ?? false) ||
        (e.reason?.toLowerCase().includes(q) ?? false)),
  );
  const counts = new Map<AuditKind, number>();
  for (const e of entries) counts.set(auditKind(e), (counts.get(auditKind(e)) ?? 0) + 1);

  const groups = new Map<string, PlatformAuditEntry[]>();
  for (const e of shown) {
    const key = e.at.slice(0, 10);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const todayKey = new Date().toISOString().slice(0, 10);
  const yesterdayKey = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const heading = (key: string) =>
    key === todayKey ? a.today : key === yesterdayKey ? a.yesterday : day(`${key}T12:00:00Z`, locale);

  return (
    <motion.div
      className="flex min-w-0 flex-col gap-4"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.5)]">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            className="pl-9"
            value={query}
            placeholder={a.search}
            aria-label={a.search}
            data-part="search"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="flex flex-wrap items-center gap-2" data-part="kinds">
          {(['all', 'schools', 'plans', 'claude', 'access', 'team', 'signins', 'other'] as const)
            .filter((k) => k === 'all' || (counts.get(k) ?? 0) > 0)
            .map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                data-kind={k}
                className={cn(
                  'rounded-full border px-3 py-1 text-meta font-semibold',
                  kind === k ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
                onClick={() => setKind(k)}
              >
                {a.kinds[k]}
                {k !== 'all' ? <span className="ml-1.5 opacity-75">{counts.get(k)}</span> : null}
              </button>
            ))}
          <span className="ml-auto text-meta text-muted-foreground" data-part="count">
            {a.count(shown.length)}
          </span>
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
          {a.none}
        </p>
      ) : (
        [...groups.entries()].map(([key, list]) => (
          <section key={key} className="flex flex-col gap-2" data-day={key}>
            <h2 className="m-0 text-meta font-bold uppercase tracking-wider text-muted-foreground">{heading(key)}</h2>
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {list.map((e) => {
                const k = auditKind(e);
                const look = KIND_LOOK[k];
                return (
                  <li
                    key={e.id}
                    className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-[0_10px_30px_-26px_rgba(15,23,42,0.6)]"
                    data-entry={e.id}
                    data-action={e.action}
                  >
                    <span
                      aria-hidden="true"
                      className={cn('flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', look.tone)}
                    >
                      <Icon name={look.icon} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-body font-semibold text-foreground">{e.summary}</span>
                      {e.reason ? (
                        <span className="w-fit rounded-xl bg-[#F6F8FC] px-3 py-1.5 text-meta italic text-foreground">“{e.reason}”</span>
                      ) : null}
                      <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
                        <span>{a.by(e.actor)}</span>
                        {e.schoolId && e.schoolName ? (
                          onSchool ? (
                            <button
                              type="button"
                              className="cursor-pointer rounded-full border-0 bg-[#E0EAFF] px-2.5 py-0.5 text-meta font-semibold text-[#1D4ED8]"
                              onClick={() => onSchool(e.schoolId!)}
                            >
                              {e.schoolName}
                            </button>
                          ) : (
                            <span className="rounded-full bg-[#E0EAFF] px-2.5 py-0.5 font-semibold text-[#1D4ED8]">{e.schoolName}</span>
                          )
                        ) : null}
                        <span className="rounded-full bg-muted px-2 py-0.5">{e.trail === 'platform' ? a.platformTrail : a.schoolTrail}</span>
                      </span>
                    </span>
                    <span className="flex-none text-meta tabular-nums text-muted-foreground">
                      {new Date(e.at).toLocaleTimeString(intlTag(locale), { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </motion.div>
  );
}
