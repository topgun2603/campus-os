import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Field, Input, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableWrapper, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { AddonError } from '../settings/addon.source.js';
import type { ClaudeAddon, PlatformAddonSource, School, SwitchClaudeAddon } from '../settings/addon.source.js';
import { usd, when } from '../settings/addon.js';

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
}

type Loaded = ClaudeAddon | 'failed';

export function PlatformAddonScreen({ source }: PlatformAddonScreenProps) {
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
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="platform-addon">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.platformAddon.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.platformAddon.lead}</p>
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
            className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <TableWrapper>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.platformAddon.colSchool}</TableHead>
                    <TableHead>{t.platformAddon.colState}</TableHead>
                    <TableHead>{t.platformAddon.colSince}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.platformAddon.manage}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {schools.map((school) => (
                    <SchoolRow
                      key={school.id}
                      school={school}
                      loaded={addons[school.id]}
                      t={t}
                      active={school.id === selected}
                      onManage={() => setSelected(school.id === selected ? null : school.id)}
                    />
                  ))}
                </TableBody>
              </Table>
            </TableWrapper>

            <AnimatePresence initial={false} mode="wait">
              {chosen && typeof addons[chosen.id] === 'object' ? (
                <motion.div
                  key={chosen.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <Detail
                    school={chosen}
                    addon={addons[chosen.id] as ClaudeAddon}
                    source={source}
                    t={t}
                    onDone={(said, reload) => {
                      setMessage(said);
                      if (reload) loadOne(chosen.id, token.current);
                    }}
                    onChanged={(next) => setAddons((a) => ({ ...a, [chosen.id]: next }))}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function SchoolRow({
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
  return (
    <TableRow data-school={school.id}>
      <TableCell>{school.name}</TableCell>
      <TableCell data-part="state">
        {loaded === undefined ? (
          <Skeleton style={{ width: 56, height: 18 }} />
        ) : loaded === 'failed' ? (
          <span className="text-meta text-destructive">{t.platformAddon.rowFailed}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={loaded.enabled ? 'paid' : 'skipped'}>
              {loaded.enabled ? t.platformAddon.on : t.platformAddon.off}
            </Badge>
            {loaded.scheduled ? (
              <span className="text-meta text-muted-foreground tabular-nums">
                {t.platformAddon.scheduledAt(loaded.scheduled.enabled, when(loaded.scheduled.effectiveFrom))}
              </span>
            ) : null}
          </span>
        )}
      </TableCell>
      <TableCell className="tabular-nums">
        {loaded && loaded !== 'failed' && loaded.since ? when(loaded.since) : t.platformAddon.neverSwitched}
      </TableCell>
      <TableCell>
        <Button
          variant="secondary"
          size="sm"
          disabled={loaded === undefined || loaded === 'failed'}
          aria-pressed={active}
          data-part="manage"
          onClick={onManage}
        >
          {t.platformAddon.manage}
        </Button>
      </TableCell>
    </TableRow>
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
}: {
  school: School;
  addon: ClaudeAddon;
  source: PlatformAddonSource;
  t: Strings;
  onDone: (message: string, reload: boolean) => void;
  onChanged: (next: ClaudeAddon) => void;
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

  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="detail" data-school={school.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle>{school.name}</CardTitle>
        <Badge tone={addon.enabled ? 'paid' : 'skipped'}>{addon.enabled ? t.platformAddon.on : t.platformAddon.off}</Badge>
      </header>
      <p className="m-0 text-meta tabular-nums text-muted-foreground" data-part="spend-line">
        {addon.monthlyCapUsd == null
          ? t.platformAddon.spendNoCap(usd(addon.spentThisMonthUsd))
          : t.platformAddon.spendOfCap(usd(addon.spentThisMonthUsd), usd(addon.monthlyCapUsd))}
        {addon.capReached ? ` ${t.platformAddon.capReached}` : ''}
      </p>

      <h2 className="ais-type-section-label m-0">{t.platformAddon.historyTitle}</h2>
      {addon.switches.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-history">
          {t.platformAddon.noHistory}
        </p>
      ) : (
        <TableWrapper>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.platformAddon.colFrom}</TableHead>
                <TableHead>{t.platformAddon.colSwitch}</TableHead>
                <TableHead>{t.platformAddon.colReason}</TableHead>
                <TableHead>{t.platformAddon.colBy}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {addon.switches.map((s) => (
                <TableRow key={s.id} data-switch={s.id}>
                  <TableCell className="tabular-nums">{when(s.effectiveFrom)}</TableCell>
                  <TableCell>
                    <Badge tone={s.enabled ? 'paid' : 'skipped'}>{s.enabled ? t.platformAddon.on : t.platformAddon.off}</Badge>{' '}
                    {s.inForce ? null : <Badge tone="pending">{t.platformAddon.scheduledBadge}</Badge>}
                  </TableCell>
                  <TableCell>{s.reason}</TableCell>
                  <TableCell>{s.switchedBy}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrapper>
      )}

      <h2 className="ais-type-section-label m-0">{t.platformAddon.formTitle}</h2>
      <p className="m-0 text-meta text-muted-foreground">{t.platformAddon.formLead}</p>
      <div role="radiogroup" aria-label={t.platformAddon.formTitle} className="flex flex-wrap gap-4">
        {[true, false].map((value) => (
          <label key={String(value)} className="flex items-center gap-2 text-body">
            <input
              type="radio"
              name={`switch-${school.id}`}
              checked={draft.enabled === value}
              data-field={value ? 'switch-on' : 'switch-off'}
              onChange={() => setDraft((d) => ({ ...d, enabled: value }))}
            />
            {value ? t.platformAddon.optOn : t.platformAddon.optOff}
          </label>
        ))}
      </div>
      <Field label={t.platformAddon.fromLabel} hint={t.platformAddon.fromHint}>
        <Input
          type="datetime-local"
          value={draft.effectiveFrom}
          data-field="from"
          onChange={(e) => setDraft((d) => ({ ...d, effectiveFrom: e.target.value }))}
        />
      </Field>
      <Field label={t.platformAddon.reasonLabel}>
        <Textarea
          rows={2}
          maxLength={500}
          value={draft.reason}
          data-field="reason"
          onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
        />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end">
        <Button size="sm" disabled={busy} data-part="apply" onClick={() => void submit()}>
          {busy ? t.platformAddon.working : t.platformAddon.apply}
        </Button>
      </span>
    </Card>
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
