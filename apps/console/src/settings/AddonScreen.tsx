import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Field, Input } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { AddonError } from './addon.source.js';
import type { AddonSource, AddonTier, ClaudeAddon } from './addon.source.js';
import { APPROX_INR_PER_USD, COST_PER_STUDENT_YEAR_INR, TIERS, approxInr, capFromInput, usd } from './addon.js';

/**
 * Settings, /settings/claude: the school's Claude add-on (S4-WEB-12).
 *
 * The platform switches the add-on on; the school only chooses a model and an
 * optional monthly cap in US dollars. Each model carries ADR-0017's rough cost
 * per student per year, labelled as an estimate; the cap carries an
 * approximate rupee figure at a fixed rate, labelled "approx.". This month's
 * spend is drawn against the cap, and the cap-reached state says so in words.
 *
 * With the add-on off (a 403 `addon_disabled`, or `enabled: false`) the screen
 * says to ask the platform. A 409 on save means it was switched off between
 * the check and the write: the screen reloads rather than retrying.
 */
export interface AddonScreenProps {
  source: AddonSource;
}

export function AddonScreen({ source }: AddonScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [addon, setAddon] = useState<ClaudeAddon | null>(null);
  const [failure, setFailure] = useState<{ status: number; code: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setAddon(null);
    source
      .get()
      .then((data) => {
        if (mine === token.current) setAddon(data);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof AddonError ? { status: error.status, code: error.code } : { status: 0, code: null });
      });
  }, [source]);

  useEffect(() => load(), [load]);

  // The school-level flag from /me (S4-API-11) already knows the platform has it off; the
  // settings read stays the source of truth for everything else on this screen.
  const flagOff = useModules()?.claudeAddon?.enabled === false;
  const status: ScreenStatus = flagOff
    ? { kind: 'ready' }
    : addonStatus({ t, addon, failure, roles: user.roles, onRetry: load });
  const off = flagOff || failure?.code === 'addon_disabled' || (addon !== null && !addon.enabled);

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="claude-addon">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.claudeAddon.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.claudeAddon.lead}</p>
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="addon-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="claude-addon">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton width="30%" height={18} />
              <Skeleton width="100%" height={72} />
              <Skeleton width="100%" height={72} />
            </Card>
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton width="40%" height={18} />
              <Skeleton width="60%" height={28} />
            </Card>
          </div>
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          {off ? (
            <motion.div
              key="off"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <AskPlatform t={t} />
            </motion.div>
          ) : addon ? (
            <motion.div
              key="on"
              className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <Spend addon={addon} t={t} />
              <Choose
                key={`${addon.tier}-${addon.monthlyCapUsd ?? 'none'}`}
                addon={addon}
                source={source}
                t={t}
                onSaved={(next) => {
                  setMessage(t.claudeAddon.saved);
                  setAddon(next);
                }}
                onStale={() => {
                  setMessage(t.claudeAddon.stale);
                  load();
                }}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </Screen>
    </div>
  );
}

function AskPlatform({ t }: { t: Strings }) {
  return (
    <Card pad="default" className="flex flex-col gap-2" data-part="ask-platform">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle>{t.claudeAddon.askTitle}</CardTitle>
        <Badge tone="skipped">{t.claudeAddon.off}</Badge>
      </header>
      <p className="m-0 text-body text-muted-foreground">{t.claudeAddon.askBody}</p>
    </Card>
  );
}

/** This month's spend against the cap, drawn as a bar and said in words. */
function Spend({ addon, t }: { addon: ClaudeAddon; t: Strings }) {
  const cap = addon.monthlyCapUsd;
  const share = cap && cap > 0 ? Math.min(1, addon.spentThisMonthUsd / cap) : 0;
  return (
    <Card pad="default" className="flex flex-col gap-2" data-part="spend">
      <CardTitle>{t.claudeAddon.spendTitle(addon.monthStartsAt.slice(0, 10))}</CardTitle>
      <span className="ais-type-page-title tabular-nums" data-part="spent">
        {usd(addon.spentThisMonthUsd)}
      </span>
      <span className="text-meta text-muted-foreground tabular-nums" data-part="spend-line">
        {cap === null || cap === undefined
          ? t.claudeAddon.spendNoCap(approxInr(addon.spentThisMonthUsd))
          : t.claudeAddon.spendOfCap(usd(cap), approxInr(addon.spentThisMonthUsd))}
      </span>
      {cap !== null && cap !== undefined ? (
        <div
          className="h-2 w-full overflow-hidden rounded-pill bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          data-part="spend-bar"
        >
          <motion.div
            className="h-full rounded-pill bg-primary"
            initial={{ width: 0 }}
            animate={{ width: `${share * 100}%` }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      ) : null}
      {addon.capReached ? (
        <p className="m-0 text-body text-destructive" role="alert" data-part="cap-reached">
          {t.claudeAddon.capReached}
        </p>
      ) : null}
    </Card>
  );
}

function Choose({
  addon,
  source,
  t,
  onSaved,
  onStale,
}: {
  addon: ClaudeAddon;
  source: AddonSource;
  t: Strings;
  onSaved: (next: ClaudeAddon) => void;
  onStale: () => void;
}) {
  const [tier, setTier] = useState<AddonTier>(addon.tier);
  const [cap, setCap] = useState(addon.monthlyCapUsd == null ? '' : String(addon.monthlyCapUsd));
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const modelOf = (key: AddonTier): string | null => addon.tiers.find((o) => o.key === key)?.model ?? null;

  const parsed = capFromInput(cap);
  const capText = 'problem' in parsed ? null : parsed.cap;

  const save = async () => {
    const made = capFromInput(cap);
    if ('problem' in made) {
      setRefused(t.claudeAddon.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.claudeAddon.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onSaved(await source.choose({ tier, monthlyCapUsd: made.cap }));
    } catch (error) {
      if (error instanceof AddonError && error.status === 409) onStale();
      else if (error instanceof AddonError && error.status === 0) setRefused(t.claudeAddon.offlineAction);
      else if (error instanceof AddonError && error.status === 403) setRefused(t.claudeAddon.mayNotChange);
      else setRefused(error instanceof AddonError && error.said ? error.said : t.claudeAddon.actFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-form="choose">
      <CardTitle>{t.claudeAddon.chooseTitle}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground" data-part="estimate-note">
        {t.claudeAddon.estimateNote}
      </p>
      {addon.tierChosen ? null : (
        <p className="m-0 text-meta text-muted-foreground" data-part="default-note">
          {t.claudeAddon.defaultNote}
        </p>
      )}
      <div role="radiogroup" aria-label={t.claudeAddon.chooseTitle} className="flex flex-col gap-2">
        {TIERS.map((key) => {
          const model = modelOf(key);
          return (
            <motion.label
              key={key}
              whileTap={{ scale: 0.99 }}
              className={`flex cursor-pointer flex-col gap-1 rounded-chip border p-3 ${
                tier === key ? 'border-primary bg-muted' : 'border-border'
              }`}
              data-tier={key}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="claude-tier"
                    value={key}
                    checked={tier === key}
                    onChange={() => setTier(key)}
                  />
                  <span className="text-body font-semibold text-foreground">{t.claudeAddon.tierName[key]}</span>
                </span>
                <span className="text-meta tabular-nums text-muted-foreground" data-part="estimate">
                  {t.claudeAddon.perStudent(COST_PER_STUDENT_YEAR_INR[key])}
                </span>
              </span>
              <span className="text-meta text-muted-foreground">{t.claudeAddon.tierBlurb[key]}</span>
              <span className="text-meta text-muted-foreground" data-part="model">
                {model ? t.claudeAddon.modelIs(model) : t.claudeAddon.autoModel}
              </span>
            </motion.label>
          );
        })}
      </div>

      <Field label={t.claudeAddon.capLabel} hint={t.claudeAddon.capHint}>
        <Input
          inputMode="decimal"
          value={cap}
          data-field="cap"
          onChange={(e) => {
            setCap(e.target.value);
            setRefused(null);
          }}
        />
      </Field>
      <p className="m-0 text-meta tabular-nums text-muted-foreground" data-part="cap-approx">
        {capText === null
          ? t.claudeAddon.noCap
          : t.claudeAddon.capApprox(approxInr(capText), String(APPROX_INR_PER_USD))}
      </p>

      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end">
        <Button size="sm" disabled={busy} data-part="save" onClick={() => void save()}>
          {busy ? t.claudeAddon.working : t.claudeAddon.save}
        </Button>
      </span>
    </Card>
  );
}

/** All five states, plus the add-on being off, from what the load produced. */
export function addonStatus({
  t,
  addon,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  addon: ClaudeAddon | null;
  failure: { status: number; code: string | null } | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure) {
    // Not bought is a state the screen explains itself, not a missing cell.
    if (failure.status === 403 && failure.code === 'addon_disabled') return { kind: 'ready' };
    if (failure.status === 403) {
      return { kind: 'noPermission', module: t.claudeAddon.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: failure.status === 0 || isOffline() ? t.claudeAddon.offline : t.claudeAddon.failed,
      wrote: 'nothing',
      traceId: `claude-addon-${failure.status}`,
      onRetry,
    };
  }
  if (addon === null) return { kind: 'loading' };
  if (addon.enabled && addon.tiers.length === 0) {
    return { kind: 'empty', what: t.claudeAddon.emptyWhat, action: t.claudeAddon.emptyAction };
  }
  return { kind: 'ready' };
}
