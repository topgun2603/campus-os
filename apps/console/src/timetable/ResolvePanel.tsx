import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Skeleton } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { proposalChange } from './timetable.js';
import { ProposalChanges } from './ProposalChanges.js';
import { ease, failureText } from './shared.js';
import { TimetableError } from './timetable.source.js';
import type { Period, Scope, SolverConflict, TimetableEntry, TimetableProposal, TimetableSource } from './timetable.source.js';

/**
 * Re-solve: the solver proposes a week, a person commits it.
 *
 * Nothing here writes to the grid except Commit, which is the API's own
 * `roles_audit` W route, recorded under the caller's name. Asking for a
 * proposal only stores a proposal.
 */
export function ResolvePanel({
  source,
  scope,
  days,
  current,
  periods,
  locale,
  mayWrite,
  gridVersion,
  onCommitted,
  t,
}: {
  source: TimetableSource;
  scope: Scope;
  /** The ISO weekdays to solve: the days the campus opens. */
  days: number[];
  current: readonly TimetableEntry[];
  /** The bell schedule, to name and order the periods a change moves between. */
  periods: readonly Period[];
  locale: string;
  mayWrite: boolean;
  gridVersion: number;
  onCommitted: () => void;
  t: Strings;
}) {
  const [proposals, setProposals] = useState<TimetableProposal[] | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [solving, setSolving] = useState(false);
  const [problem, setProblem] = useState<{ text: string; conflicts: readonly SolverConflict[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setLoadFailed(null);
    source
      .proposals(scope)
      .then((items) => {
        if (mine === token.current) setProposals(items.filter((p) => p.status === 'proposed'));
      })
      .catch((e: unknown) => {
        if (mine === token.current) setLoadFailed(failureText(t, e, t.timetable.failed));
      });
  }, [source, scope, t]);
  useEffect(load, [load, gridVersion]);

  const solve = () => {
    setSolving(true);
    setProblem(null);
    setNotice(null);
    source
      .solve(scope, days)
      .then((proposal) => setProposals((list) => [proposal, ...(list ?? [])]))
      .catch((e: unknown) => {
        if (e instanceof TimetableError && e.status === 422) {
          setProblem({ text: e.outcome === 'timeout' ? t.timetable.timeout : t.timetable.infeasible, conflicts: e.conflicts });
        } else if (e instanceof TimetableError && e.status === 503) {
          setProblem({ text: t.timetable.solverDown, conflicts: [] });
        } else {
          setProblem({ text: failureText(t, e, t.timetable.resolveFailed), conflicts: [] });
        }
      })
      .finally(() => setSolving(false));
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="resolve">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-[70ch]">
          <CardTitle>{t.timetable.resolveTitle}</CardTitle>
          <CardDescription>{t.timetable.resolveLead}</CardDescription>
        </div>
        {mayWrite ? (
          <Button onClick={solve} disabled={solving || days.length === 0} data-action="resolve">
            {solving ? t.timetable.resolving : t.timetable.resolve}
          </Button>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {problem ? (
          <motion.div
            key="problem"
            role="alert"
            className="flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="solve-problem"
          >
            <p className="m-0 text-body text-destructive">{problem.text}</p>
            {problem.conflicts.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t.timetable.conflicts}>
                {problem.conflicts.map((c, i) => (
                  <li key={`${c.kind}-${i}`} className="text-body" data-conflict={c.kind}>
                    {c.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </motion.div>
        ) : null}
        {notice ? (
          <motion.p
            key="notice"
            role="status"
            className="m-0 text-body text-muted-foreground"
            data-part="solve-notice"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            {notice}
          </motion.p>
        ) : null}
      </AnimatePresence>

      {loadFailed ? (
        <div className="flex flex-wrap items-center gap-3" data-part="proposals-error">
          <p role="alert" className="m-0 text-body text-destructive">
            {loadFailed}
          </p>
          <Button variant="secondary" size="sm" onClick={load} data-action="retry-proposals">
            {t.timetable.refresh}
          </Button>
        </div>
      ) : proposals === null ? (
        <div data-part="proposals-skeleton">
          <Skeleton height={56} />
        </div>
      ) : proposals.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label={t.timetable.waiting}>
          <h2 className="m-0 text-row-title font-bold">{t.timetable.waiting}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {proposals.map((p) => (
              <motion.li
                key={p.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease }}
                data-proposal={p.id}
              >
                <ProposalRow
                  proposal={p}
                  current={current}
                  periods={periods}
                  locale={locale}
                  source={source}
                  mayWrite={mayWrite}
                  t={t}
                  onCommitted={() => {
                    setProposals((list) => (list ?? []).filter((x) => x.id !== p.id));
                    setNotice(t.timetable.committed);
                    onCommitted();
                  }}
                  onDiscarded={() => {
                    setProposals((list) => (list ?? []).filter((x) => x.id !== p.id));
                    setNotice(t.timetable.discarded);
                  }}
                />
              </motion.li>
            ))}
          </ul>
        </section>
      ) : null}
    </Card>
  );
}

function ProposalRow({
  proposal,
  current,
  periods,
  locale,
  source,
  mayWrite,
  t,
  onCommitted,
  onDiscarded,
}: {
  proposal: TimetableProposal;
  current: readonly TimetableEntry[];
  periods: readonly Period[];
  locale: string;
  source: TimetableSource;
  mayWrite: boolean;
  t: Strings;
  onCommitted: () => void;
  onDiscarded: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState<'commit' | 'discard' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const change = proposalChange(proposal, current);

  const run = (which: 'commit' | 'discard') => {
    setBusy(which);
    setError(null);
    (which === 'commit' ? source.commit(proposal.id) : source.discard(proposal.id))
      .then(() => (which === 'commit' ? onCommitted() : onDiscarded()))
      .catch((e: unknown) => {
        if (mounted.current) setError(failureText(t, e, t.timetable.resolveFailed));
      })
      .finally(() => {
        if (mounted.current) setBusy(null);
      });
  };

  return (
    <div className="rounded-inner border border-border bg-card p-3" data-part="proposal">
      <ProposalChanges
        open={reviewing}
        onClose={() => setReviewing(false)}
        proposal={proposal}
        current={current}
        periods={periods}
        locale={locale}
        t={t}
        mayWrite={mayWrite}
        busy={busy}
        refused={reviewing ? error : null}
        onCommit={() => run('commit')}
        onDiscard={() => run('discard')}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body font-semibold" data-part="summary">
            {t.timetable.summary(change.lessons, change.moved, change.gaps)}
          </p>
          <p className="m-0 text-meta text-muted-foreground">
            {change.moved === 0 ? t.timetable.unchanged : new Date(proposal.createdAt).toLocaleString()}
          </p>
        </div>
        <Badge tone={proposal.outcome === 'optimal' ? 'paid' : 'pending'}>{t.timetable.outcome[proposal.outcome]}</Badge>
        <Button variant="secondary" size="sm" onClick={() => setReviewing(true)} data-action="see-changes">
          {t.timetable.seeChanges}
        </Button>
        {mayWrite && !asking ? (
          <div className="flex gap-2">
            <Button size="sm" disabled={busy !== null} onClick={() => setAsking(true)} data-action="commit-proposal">
              {t.timetable.commit}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => run('discard')}
              data-action="discard-proposal"
            >
              {busy === 'discard' ? t.timetable.discarding : t.timetable.discard}
            </Button>
          </div>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {asking && mayWrite ? (
          <motion.div
            key="ask"
            className="mt-3 flex flex-wrap items-center gap-3 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="commit-ask"
          >
            <p className="m-0 text-body">{t.timetable.commitAsk}</p>
            <Button size="sm" disabled={busy !== null} onClick={() => run('commit')} data-action="confirm-commit">
              {busy === 'commit' ? t.timetable.committing : t.timetable.commit}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setAsking(false)} data-action="keep-grid">
              {t.timetable.notYet}
            </Button>
          </motion.div>
        ) : null}
        {error ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="proposal-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
