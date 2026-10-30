import { useCallback, useEffect, useState } from 'react';
import { Screen } from '../components/index.js';
import { Button, Skeleton } from '../ui/index.js';
import type { ScreenStatus } from '../components/index.js';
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
 */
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
    <div className="ops">
      <header className="ops-head">
        <h1 className="ais-type-page-title">{t.ops.title}</h1>
        <p className="ops-lead ais-type-body">{t.ops.lead}</p>
      </header>

      <Screen
        status={opsStatus({ t, schools, failure, onRetry: load })}
        skeleton={
          <ul className="ops-list">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="ops-item">
                <Skeleton style={{ width: '42%', height: 12 }} />
                <Skeleton style={{ width: '18%', height: 12 }} />
              </li>
            ))}
          </ul>
        }
      >
        <ul className="ops-list">
          {(schools ?? []).map((school) => (
            <li key={school.id} className="ops-item">
              <span className="ops-item-name">
                {school.name}
                <span className="ops-item-sub ais-type-meta">{school.slug}</span>
              </span>
              <span className="ops-item-right">
                {school.open ? <span className="ops-open ais-type-meta">{t.ops.alreadyOpen}</span> : null}
                <Button onClick={() => setChosen(school)}>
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
    <section className="ops-form" aria-labelledby="ops-form-title">
      <h2 id="ops-form-title" className="ais-type-section-label">
        {t.ops.openTitle(school.name)}
      </h2>
      <p className="ops-form-lead ais-type-body">{t.ops.openLead}</p>

      <label className="ops-field">
        <span className="ais-type-meta">{t.ops.reasonLabel}</span>
        <textarea
          className="ops-reason"
          rows={3}
          value={reason}
          placeholder={t.ops.reasonPlaceholder}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>

      {refused ? (
        <p className="ops-refused ais-type-body" role="status">
          {refused}
        </p>
      ) : null}

      <div className="ops-form-actions">
        <Button onClick={onCancel}>{t.ops.cancel}</Button>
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
