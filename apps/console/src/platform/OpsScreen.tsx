import { useCallback, useEffect, useState } from 'react';
import { Button, Field, Screen, Skeleton, Textarea } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { PlatformError } from './platform.source.js';
import type { PlatformSource, School, SupportSession } from './platform.source.js';

/**
 * The ops console.
 *
 * A list of schools and a way into one. Support does not get its own
 * CRUD: there are eleven screens in this console already, each one
 * enforcing the school's own permissions and writing the school's own
 * audit events, and a second set built for support would be a second
 * implementation of every rule in the product. The copy is always the
 * one that drifts.
 *
 * So this screen is deliberately small, and the most prominent thing
 * on it is the box where somebody types why they are opening a
 * school - because that sentence is what the school reads afterwards.
 *
 * Deliberately plain, too. This is the one screen in the product whose
 * job is to be used carefully rather than quickly, and a list of
 * schools that looks inviting is a list somebody clicks through.
 */

/** One school's row, and its skeleton, so nothing shifts when the list lands. */
const ITEM =
  'flex flex-wrap items-center justify-between gap-[var(--ais-space-base)] ' +
  'rounded-card border border-border bg-card p-[var(--ais-space-base)]';
const LIST = 'm-0 flex list-none flex-col gap-[var(--ais-space-tight)] p-0';

export interface OpsScreenProps {
  source: PlatformSource;
  /** Hands the console a support token. Separate so a test can watch it. */
  onOpened: (session: SupportSession) => void;
}

export function OpsScreen({ source, onOpened }: OpsScreenProps) {
  const t = useStrings();
  const [schools, setSchools] = useState<School[] | null>(null);
  const [failure, setFailure] = useState<PlatformError | null>(null);
  const [chosen, setChosen] = useState<School | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .schools()
      .then(setSchools)
      .catch((error: unknown) => {
        setSchools(null);
        setFailure(error instanceof PlatformError ? error : new PlatformError(0));
      });
  }, [source]);

  useEffect(load, [load]);

  return (
    <div className="flex min-w-0 max-w-[54rem] flex-col gap-[var(--ais-space-section)]">
      <header className="flex flex-col gap-[var(--ais-space-tight)]">
        <h1 className="ais-type-page-title m-0">{t.ops.title}</h1>
        <p className="ais-type-body m-0 max-w-[62ch] text-muted-foreground">{t.ops.lead}</p>
      </header>

      <Screen
        status={opsStatus({ t, schools, failure, onRetry: load })}
        skeleton={
          <ul className={LIST} data-skeleton="ops">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className={ITEM}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Skeleton width="42%" height={12} />
                  <Skeleton width="24%" height={12} />
                </span>
                {/* The button's own footprint, so the row keeps its height. */}
                <Skeleton className="h-9 w-20 shrink-0 rounded-pill" />
              </li>
            ))}
          </ul>
        }
      >
        <ul className={LIST}>
          {(schools ?? []).map((school) => (
            <li key={school.id} className={ITEM}>
              <span className="flex min-w-0 flex-col gap-0.5 break-words">
                {school.name}
                <span className="font-mono text-meta text-[var(--ais-color-text-faint)]">
                  {school.slug}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-[var(--ais-space-base)]">
                {school.open ? <span className="ais-type-meta text-warning">{t.ops.alreadyOpen}</span> : null}
                {/* Secondary: the one filled control here is the form's confirm. */}
                <Button variant="secondary" onClick={() => setChosen(school)}>
                  {school.open ? t.ops.resume : t.ops.open}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </Screen>

      {chosen ? (
        <OpsForm
          school={chosen}
          source={source}
          t={t}
          onCancel={() => setChosen(null)}
          onOpened={(session) => {
            setChosen(null);
            load();
            onOpened(session);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The reason, and nothing else.
 *
 * One field, because there is one thing worth asking and padding it
 * with a category dropdown would produce "Other" on every row. The
 * button says whose school is about to be opened rather than "Open",
 * so that the last thing read before pressing it is the name.
 */
export function OpsForm({
  school,
  source,
  t,
  onCancel,
  onOpened,
}: {
  school: School;
  source: PlatformSource;
  t: Strings;
  onCancel: () => void;
  onOpened: (session: SupportSession) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setRefused(null);
    try {
      onOpened(await source.open(school.id, reason));
    } catch (error) {
      setRefused(
        error instanceof PlatformError && error.status === 400
          ? t.ops.reasonTooShort
          : t.ops.openFailed,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    // The form is the serious half of the screen, so it is the only thing
    // here with a border that draws the eye.
    <section
      className="flex flex-col gap-[var(--ais-space-base)] rounded-card border border-border-strong bg-card p-[var(--ais-space-loose)]"
      aria-labelledby="ops-form-title"
    >
      <h2 id="ops-form-title" className="ais-type-section-label m-0">
        {t.ops.openTitle(school.name)}
      </h2>
      <p className="ais-type-body m-0 max-w-[62ch] text-muted-foreground">{t.ops.openLead}</p>

      <Field label={t.ops.reasonLabel}>
        <Textarea
          rows={3}
          value={reason}
          placeholder={t.ops.reasonPlaceholder}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>

      {refused ? (
        <p
          className="ais-type-body m-0 rounded-inner bg-[var(--ais-state-error-bg)] p-[var(--ais-space-base)] text-[var(--ais-state-error-ink)]"
          role="status"
          data-state="refused"
        >
          {refused}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-[var(--ais-space-tight)]">
        <Button variant="secondary" onClick={onCancel}>
          {t.ops.cancel}
        </Button>
        <Button
          variant="default"
          // Eight characters is the API's own floor. Checked here so the
          // button is plainly unavailable rather than pressable and refused.
          disabled={busy || reason.trim().length < 8}
          onClick={() => void submit()}
        >
          {busy ? t.ops.opening : t.ops.confirm(school.name)}
        </Button>
      </div>
    </section>
  );
}

/** All five states, from what the load produced. */
export function opsStatus({
  t,
  schools,
  failure,
  onRetry,
}: {
  t: Strings;
  schools: School[] | null;
  failure: PlatformError | null;
  onRetry: () => void;
}): ScreenStatus {
  if (failure?.status === 403) {
    return {
      kind: 'noPermission',
      module: 'platform operations',
      roles: [],
      onRefused: () => {
        // The API recorded the refusal when the call was made.
      },
    };
  }
  if (failure) {
    return {
      kind: 'error',
      what: t.ops.failed,
      wrote: 'nothing',
      traceId: `ops-${failure.status}`,
      onRetry,
    };
  }
  if (schools === null) return { kind: 'loading' };
  if (schools.length === 0) {
    return { kind: 'empty', what: t.ops.noSchools, action: t.ops.noSchoolsAction };
  }
  return { kind: 'ready' };
}
