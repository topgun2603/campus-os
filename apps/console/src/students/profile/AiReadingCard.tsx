import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, RotateCw, Sparkles, WifiOff } from 'lucide-react';
import { Badge, Button, Card, Skeleton } from '../../ui/index.js';
import { useLanguage, useStrings } from '../../i18n/context.js';
import { statusOf } from './profile.source.js';
import { ReadingActions } from '../../readings/ReadingDecisions.js';
import type { AiReadingSource, PupilReadingView, PupilReadings } from './ai-reading.source.js';

/**
 * The AI reading of a pupil, on their profile (S4-AI-11).
 *
 * Always marked "Written with AI", with the day its figures were read and its
 * status - a draft until a teacher approves it (S4-WEB-96). Each strength and
 * concern carries the figures it cites, as the school's own rows gave them, so
 * a reader can check the reading against the record rather than take it on
 * trust.
 *
 * Its own five states - loading, empty, offline, failed, no permission - and
 * calm ones for a pupil with no consent on record (or consent withdrawn) and
 * a school without the Claude add-on: not errors, just why there is none.
 * Read again appears only when the server says it would be taken.
 *
 * S4-WEB-96: the status is the teacher's decision - draft, approved, edited
 * and approved, or dropped - with who decided and when. Edited, the card
 * shows what the family sees beside the AI draft. To a person the server says
 * may decide (`canDecide`), a draft carries Approve, Edit then approve and
 * Drop, the same as the review queue.
 */
type State =
  | { kind: 'loading' }
  | { kind: 'ready'; value: PupilReadings }
  | { kind: 'denied' }
  | { kind: 'offline' }
  | { kind: 'failed' };

export function AiReadingCard({ studentId, source }: { studentId: string; source: AiReadingSource }) {
  const t = useStrings();
  const c = t.profile.aiReading;
  const locale = useLanguage()?.locale ?? 'en';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    source
      .list(studentId)
      .then((value) => live && setState({ kind: 'ready', value }))
      .catch((error: unknown) => {
        if (!live) return;
        const status = statusOf(error);
        const offline = status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
        setState({ kind: status === 403 ? 'denied' : offline ? 'offline' : 'failed' });
      });
    return () => {
      live = false;
    };
  }, [source, studentId, attempt]);

  const readAgain = useCallback(async () => {
    if (state.kind !== 'ready') return;
    setBusy(true);
    setReadError(null);
    try {
      const fresh = await source.readNow(studentId);
      // The new draft replaces the undecided one; a decided reading stays below it.
      const kept = state.value.items.filter((r) => r.id !== fresh.id && r.status !== 'draft');
      setState({ kind: 'ready', value: { ...state.value, items: [fresh, ...kept] } });
    } catch {
      setReadError(c.readFailed);
    } finally {
      setBusy(false);
    }
  }, [state, source, studentId, c.readFailed]);

  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  const shownCalm = state.kind === 'ready' ? calm(state.value) : null;
  const shown =
    state.kind !== 'ready' ? state.kind : state.value.items.length > 0 ? 'ready' : (shownCalm ?? 'empty');

  return (
    <Card
      className="flex flex-col gap-3"
      data-part="ai-reading"
      data-state={shown}
      aria-busy={state.kind === 'loading' || busy}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 flex items-center gap-2 text-card-title font-bold">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {c.title}
        </h2>
        <Badge tone="selected" data-part="written-with-ai">
          {c.writtenWithAi}
        </Badge>
        {state.kind === 'ready' && state.value.canRead ? (
          <Button
            variant="secondary"
            size="sm"
            className="ml-auto"
            onClick={() => void readAgain()}
            disabled={busy}
            data-action="read-again"
          >
            <RotateCw className="size-3.5" aria-hidden="true" />
            {busy ? c.reading : c.readAgain}
          </Button>
        ) : null}
      </div>

      {state.kind === 'loading' ? (
        <div className="flex flex-col gap-2" aria-label={c.loading}>
          <Skeleton height={14} width="35%" />
          <Skeleton height={16} width="90%" />
          <Skeleton height={16} width="75%" />
          <Skeleton height={16} width="60%" />
        </div>
      ) : state.kind === 'denied' ? (
        <p className="m-0 flex items-center gap-2 text-body text-muted-foreground" data-state="no-permission">
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          {c.denied}
        </p>
      ) : state.kind === 'offline' || state.kind === 'failed' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p
            role={state.kind === 'failed' ? 'alert' : 'status'}
            className={
              state.kind === 'failed'
                ? 'm-0 text-body text-destructive'
                : 'm-0 flex items-center gap-2 text-body text-[var(--cos-state-offline-ink)]'
            }
          >
            {state.kind === 'offline' ? <WifiOff className="size-4 shrink-0" aria-hidden="true" /> : null}
            {state.kind === 'offline' ? c.offline : c.failed}
          </p>
          <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)} data-action="retry">
            <RotateCw className="size-3.5" aria-hidden="true" />
            {t.profile.retry}
          </Button>
        </div>
      ) : (
        <>
          {shownCalm ? (
            <p className="m-0 text-body text-muted-foreground" data-calm={shownCalm}>
              {c[shownCalm]}
            </p>
          ) : state.value.items.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground">{c.none}</p>
          ) : null}
          {state.value.items[0] ? (
            <Reading
              reading={state.value.items[0]}
              when={when}
              decide={
                state.value.canDecide && state.value.items[0].status === 'draft'
                  ? {
                      source,
                      onDecided: (next) =>
                        setState({
                          kind: 'ready',
                          value: { ...state.value, items: state.value.items.map((r) => (r.id === next.id ? next : r)) },
                        }),
                      onStale: () => setAttempt((n) => n + 1),
                    }
                  : null
              }
            />
          ) : null}
        </>
      )}

      {readError ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="read-error">
          {readError}
        </p>
      ) : null}
    </Card>
  );
}

/** Why no reading can be written now, when that is so: said calmly, not as an error. */
function calm(value: PupilReadings): 'noConsent' | 'consentWithdrawn' | 'addonOff' | 'capReached' | null {
  if (!value.addon.enabled) return 'addonOff';
  if (value.consent === 'withdrawn') return 'consentWithdrawn';
  if (value.consent === 'none') return 'noConsent';
  if (value.addon.capReached) return 'capReached';
  return null;
}

function Reading({
  reading,
  when,
  decide,
}: {
  reading: PupilReadingView;
  when: (iso: string) => string;
  decide: { source: AiReadingSource; onDecided: (next: PupilReadingView) => void; onStale: () => void } | null;
}) {
  const t = useStrings();
  const c = t.profile.aiReading;
  const r = t.readingReview;
  const tone = reading.status === 'draft' ? 'pending' : reading.status === 'dropped' ? 'skipped' : 'paid';
  return (
    <motion.div
      key={reading.id}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-3"
      data-reading={reading.id}
      data-status={reading.status}
    >
      <p className="m-0 flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
        <span data-part="as-of">{c.asOf(when(reading.asOf))}</span>
        <Badge tone={tone} data-part="status">
          {c.status[reading.status]}
        </Badge>
      </p>
      {reading.status === 'draft' ? <p className="m-0 text-meta text-muted-foreground">{c.draftNote}</p> : null}
      {reading.decidedBy && reading.decidedAt ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="decided-by">
          {r.decidedBy(reading.decidedBy, when(reading.decidedAt))}
        </p>
      ) : null}
      {reading.status === 'dropped' && reading.decisionReason ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="dropped-because">
          {r.droppedBecause(reading.decisionReason)}
        </p>
      ) : null}
      {reading.approved?.edited ? (
        <section className="flex flex-col gap-2 rounded-card bg-muted p-3" data-part="family-sees">
          <h3 className="m-0 text-body font-semibold">{r.familiesSee}</h3>
          <p className="m-0 text-meta text-muted-foreground">{r.editedNote}</p>
          <p className="m-0 text-body text-foreground" data-part="approved-summary">
            {reading.approved.summary}
          </p>
          <Points id="approved-strengths" title={c.strengths} points={reading.approved.strengths} />
          <Points id="approved-concerns" title={c.concerns} points={reading.approved.concerns} />
          {reading.approved.nextSteps.length ? (
            <section className="flex flex-col gap-1" data-part="approved-next-steps">
              <h3 className="m-0 text-body font-semibold">{c.nextSteps}</h3>
              <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
                {reading.approved.nextSteps.map((s, i) => (
                  <li key={i} className="text-body">
                    {s.step}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </section>
      ) : null}
      <p className="m-0 text-body text-foreground" data-part="summary">
        {reading.summary}
      </p>
      <Points id="strengths" title={c.strengths} points={reading.strengths} />
      <Points id="concerns" title={c.concerns} points={reading.concerns} />
      {reading.nextSteps.length ? (
        <section className="flex flex-col gap-1" data-part="next-steps">
          <h3 className="m-0 text-body font-semibold">{c.nextSteps}</h3>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
            {reading.nextSteps.map((s, i) => (
              <li key={i} className="text-body">
                {s.step}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {decide ? (
        <ReadingActions
          reading={reading}
          name={c.thisPupil}
          decider={decide.source}
          onDecided={decide.onDecided}
          onStale={decide.onStale}
        />
      ) : null}
    </motion.div>
  );
}

function Points({ id, title, points }: { id: string; title: string; points: PupilReadingView['strengths'] }) {
  if (!points.length) return null;
  return (
    <section className="flex flex-col gap-1" data-part={id}>
      <h3 className="m-0 text-body font-semibold">{title}</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {points.map((p, i) => (
          <li key={i} className="flex flex-col gap-1">
            <span className="text-body">{p.point}</span>
            <span className="flex flex-wrap gap-1.5">
              {p.figures.map((f) => (
                <span
                  key={f.key}
                  className="rounded-pill bg-muted px-2 py-0.5 text-meta text-muted-foreground"
                  data-figure={f.key}
                >
                  {f.label}: <span className="font-semibold text-foreground">{f.value}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
