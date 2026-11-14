import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCheck, RotateCw, Sparkles } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterPills,
  Screen,
  Skeleton,
  type ScreenStatus,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { ReadingActions, decisionFailure, type Decision } from './ReadingDecisions.js';
import { ReadingReviewError } from './reading-review.source.js';
import type {
  ReadingReviewItem,
  ReadingReviewQueue,
  ReadingReviewSection,
  ReadingReviewSource,
  ReviewedReading,
} from './reading-review.source.js';

/**
 * /ai-readings: last night's AI readings of the pupils in my classes, for a
 * teacher to approve before any family sees one (S4-WEB-96).
 *
 * Each draft shows the pupil, their class, the day its figures were read, its
 * strengths, concerns and next steps with the figures they cite, and what has
 * changed since the pupil's previous reading - then Approve, Edit then approve
 * (a dialog), or Drop (a dialog, with a reason). A class's drafts can be
 * approved at once, after reading them, through a dialog naming the class and
 * how many: only the drafts on the screen are sent.
 *
 * Who: whoever holds write on marks (exams_grading W), for the pupils that
 * grant reaches - the class teacher's own sections, or what the school
 * granted. The API decides it; the screen shows no-permission to a reader.
 */
const MODULE = 'exams_grading';
const ALL = 'all';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Whether the person may decide readings. Without a modules context everything shows, as the other screens do. */
export function useMayDecideReadings(): boolean {
  const modules = useModules();
  if (!modules) return true;
  const level = modules.modules.find((m) => m.key === MODULE)?.level;
  return level === 'W' || level === 'A';
}

export function reviewStatus({
  t,
  queue,
  status,
  offline,
  roles,
  allowed,
  onRetry,
}: {
  t: Strings;
  queue: ReadingReviewQueue | null;
  status: number | null;
  offline: boolean;
  roles: readonly string[];
  allowed: boolean;
  onRetry: () => void;
}): ScreenStatus {
  const r = t.readingReview;
  if (!allowed || status === 403) {
    return { kind: 'noPermission', module: r.module, roles: [...roles], onRefused: () => undefined };
  }
  if (status !== null) {
    return {
      kind: 'error',
      what: offline || status === 0 ? r.offline : r.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!queue) return { kind: 'loading' };
  if (queue.items.length === 0) return { kind: 'empty', what: r.empty, action: r.refresh, onAction: onRetry };
  return { kind: 'ready' };
}

function day(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ReadingReviewScreen({ source }: { source: ReadingReviewSource }) {
  const t = useStrings();
  const r = t.readingReview;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const allowed = useMayDecideReadings();

  const [queue, setQueue] = useState<ReadingReviewQueue | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<string>(ALL);
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState<ReadingReviewSection | null>(null);
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setStatus(null);
        setQueue(null);
      }
      return source
        .queue()
        .then((next) => {
          if (mine !== token.current) return;
          setQueue(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setStatus(error instanceof ReadingReviewError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => {
    if (allowed) void read(false);
  }, [read, allowed]);
  useEffect(load, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (status !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [status, load]);

  /** Take decided readings off the list, and the counts with them. */
  const without = useCallback((ids: readonly string[]) => {
    setQueue((cur) => {
      if (!cur) return cur;
      const gone = new Set(ids);
      const items = cur.items.filter((i) => !gone.has(i.reading.id));
      const sections = cur.sections
        .map((s) => ({ ...s, drafts: items.filter((i) => i.sectionId === s.sectionId).length }))
        .filter((s) => s.drafts > 0);
      return { items, sections };
    });
  }, []);

  const decided = (item: ReadingReviewItem, _next: ReviewedReading, decision: Decision) => {
    setNotice(r[decision](item.studentName));
    without([item.reading.id]);
  };

  const shown = useMemo(
    () => (queue ? queue.items.filter((i) => filter === ALL || i.sectionId === filter) : []),
    [queue, filter],
  );
  useEffect(() => {
    if (filter !== ALL && queue && !queue.sections.some((s) => s.sectionId === filter)) setFilter(ALL);
  }, [queue, filter]);

  const groups = useMemo(() => {
    const out: { section: ReadingReviewSection | null; items: ReadingReviewItem[] }[] = [];
    for (const section of queue?.sections ?? []) {
      const items = shown.filter((i) => i.sectionId === section.sectionId);
      if (items.length) out.push({ section, items });
    }
    const loose = shown.filter((i) => !i.sectionId || !queue?.sections.some((s) => s.sectionId === i.sectionId));
    if (loose.length) out.push({ section: null, items: loose });
    return out;
  }, [queue, shown]);

  const screen = reviewStatus({ t, queue, status, offline, roles: user.roles, allowed, onRetry: load });
  const write = !offline;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="ai-readings">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 flex items-center gap-2 text-page-title font-extrabold tracking-page-title">
            <Sparkles className="size-5 shrink-0 text-primary" aria-hidden="true" />
            {r.title}
          </h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{r.lead}</p>
        </div>
        {allowed && queue ? (
          <Button variant="secondary" onClick={() => void read(true)} data-action="refresh">
            <RotateCw className="size-3.5" aria-hidden="true" />
            {r.refresh}
          </Button>
        ) : null}
      </header>

      {notice ? (
        <p className="m-0 text-body text-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
      ) : null}

      <Screen
        status={screen}
        {...(offline && queue && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<ReviewSkeleton />}
      >
        {queue ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {r.offlineWrite}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="m-0 text-body text-muted-foreground" data-part="count">
                {r.count(queue.items.length)}
              </p>
              {queue.sections.length > 1 ? (
                <FilterPills
                  label={r.classFilter}
                  value={filter}
                  attr="data-class"
                  onChange={setFilter}
                  options={[
                    { key: ALL, label: r.allClasses, count: queue.items.length },
                    ...queue.sections.map((s) => ({
                      key: s.sectionId,
                      label: r.classLabel(s.className, s.sectionName),
                      count: s.drafts,
                    })),
                  ]}
                />
              ) : null}
            </div>

            {groups.map(({ section, items }) => (
              <section
                key={section?.sectionId ?? 'none'}
                className="flex flex-col gap-3"
                data-section={section?.sectionId ?? 'none'}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="m-0 text-section-title font-bold">
                    {section ? r.classLabel(section.className, section.sectionName) : r.noClass}
                  </h2>
                  {section && write ? (
                    <Button size="sm" onClick={() => setConfirming(section)} data-action="approve-all">
                      <CheckCheck className="size-3.5" aria-hidden="true" />
                      {r.approveAll(items.length)}
                    </Button>
                  ) : null}
                </div>
                <ul className="m-0 flex list-none flex-col gap-[var(--cos-space-base)] p-0">
                  <AnimatePresence initial={false}>
                    {items.map((item, index) => (
                      <motion.li
                        key={item.reading.id}
                        layout="position"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease, delay: Math.min(index, 8) * 0.03 } }}
                        exit={{ opacity: 0, height: 0, transition: { duration: 0.18, ease } }}
                        data-reading={item.reading.id}
                      >
                        <DraftCard
                          item={item}
                          locale={locale}
                          write={write}
                          source={source}
                          onDecided={(next, decision) => decided(item, next, decision)}
                          onStale={() => void read(true)}
                        />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </section>
            ))}
          </div>
        ) : null}
      </Screen>

      <ApproveClassDialog
        section={confirming}
        ids={confirming ? shown.filter((i) => i.sectionId === confirming.sectionId).map((i) => i.reading.id) : []}
        source={source}
        onClose={() => setConfirming(null)}
        onDone={(label, approvedIds, skipped) => {
          setConfirming(null);
          setNotice(r.classApproved(label, approvedIds.length, skipped));
          without(approvedIds);
          if (skipped) void read(true);
        }}
      />
    </div>
  );
}

function DraftCard({
  item,
  locale,
  write,
  source,
  onDecided,
  onStale,
}: {
  item: ReadingReviewItem;
  locale: string;
  write: boolean;
  source: ReadingReviewSource;
  onDecided: (next: ReviewedReading, decision: Decision) => void;
  onStale: () => void;
}) {
  const r = useStrings().readingReview;
  const reading = item.reading;
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="draft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle data-part="pupil">{item.studentName}</CardTitle>
          <CardDescription>
            {r.admissionNo(item.admissionNo)}
            {item.className && item.sectionName ? ` · ${r.classLabel(item.className, item.sectionName)}` : ''}
            {' · '}
            <span data-part="as-of">{r.asOf(day(reading.asOf, locale))}</span>
          </CardDescription>
        </div>
        <Badge tone="selected" data-part="written-with-ai">
          {r.writtenWithAi}
        </Badge>
      </div>
      <p className="m-0 text-meta text-muted-foreground">{r.draftNote}</p>
      <p className="m-0 text-body text-foreground" data-part="summary">
        {reading.summary}
      </p>
      <Points id="strengths" title={r.strengths} points={reading.strengths} />
      <Points id="concerns" title={r.concerns} points={reading.concerns} />
      {reading.nextSteps.length ? (
        <section className="flex flex-col gap-1" data-part="next-steps">
          <h3 className="m-0 text-body font-semibold">{r.nextSteps}</h3>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
            {reading.nextSteps.map((s, i) => (
              <li key={i} className="text-body">
                {s.step}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Changes item={item} locale={locale} />
      {write ? (
        <ReadingActions
          reading={reading}
          name={item.studentName}
          decider={source}
          onDecided={onDecided}
          onStale={onStale}
        />
      ) : null}
    </Card>
  );
}

/** What changed since the pupil's previous decided reading: the figures that moved. */
function Changes({ item, locale }: { item: ReadingReviewItem; locale: string }) {
  const r = useStrings().readingReview;
  if (!item.previousAsOf) {
    return (
      <p className="m-0 text-meta text-muted-foreground" data-part="changes" data-first="true">
        {r.firstReading}
      </p>
    );
  }
  return (
    <section className="flex flex-col gap-1 rounded-card bg-muted p-3" data-part="changes">
      <h3 className="m-0 text-body font-semibold">{r.changesSince(day(item.previousAsOf, locale))}</h3>
      {item.changes.length === 0 ? (
        <p className="m-0 text-meta text-muted-foreground">{r.nothingChanged}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {item.changes.map((c) => (
            <li key={c.key} className="text-meta text-foreground" data-change={c.change} data-figure={c.key}>
              {c.change === 'changed'
                ? r.change.changed(c.label, c.was ?? '', c.now ?? '')
                : c.change === 'new'
                  ? r.change.new(c.label, c.now ?? '')
                  : r.change.gone(c.label, c.was ?? '')}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Points({ id, title, points }: { id: string; title: string; points: ReviewedReading['strengths'] }) {
  if (!points.length) return null;
  return (
    <section className="flex flex-col gap-1" data-part={id}>
      <h3 className="m-0 text-body font-semibold">{title}</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {points.map((p, i) => (
          <li key={i} className="flex flex-col gap-1">
            <span className="text-body">{p.point}</span>
            {p.figures.length ? (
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
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Approve a class at once, after reading: names the class and how many, sends only the drafts on the screen. */
function ApproveClassDialog({
  section,
  ids,
  source,
  onClose,
  onDone,
}: {
  section: ReadingReviewSection | null;
  ids: readonly string[];
  source: ReadingReviewSource;
  onClose: () => void;
  onDone: (label: string, approvedIds: string[], skipped: number) => void;
}) {
  const t = useStrings();
  const r = t.readingReview;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = section ? r.classLabel(section.className, section.sectionName) : '';

  useEffect(() => {
    if (section) setProblem(null);
  }, [section]);

  const send = async () => {
    if (!section) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await source.approveClass(section.sectionId, ids);
      onDone(label, done.approvedIds, done.skipped);
    } catch (error) {
      setProblem(decisionFailure(t, error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={section !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-[520px]" data-dialog="approve-class">
        <DialogHeader>
          <DialogTitle>{r.allDialog.title(label)}</DialogTitle>
          <DialogDescription>{r.allDialog.lead(label, ids.length)}</DialogDescription>
        </DialogHeader>
        {problem ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="dialog-problem">
            {problem}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy} data-action="cancel">
            {r.cancel}
          </Button>
          <Button onClick={() => void send()} disabled={busy || ids.length === 0} data-action="confirm-approve-all">
            {busy ? r.saving : r.allDialog.save(ids.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReviewSkeleton() {
  const r = useStrings().readingReview;
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" role="status" aria-label={r.loading} data-part="skeleton">
      <Skeleton width="30%" height={22} />
      {[0, 1, 2].map((i) => (
        <Card key={i} pad="default" className="flex flex-col gap-3">
          <Skeleton width="40%" height={20} />
          <Skeleton height={14} />
          <Skeleton height={14} />
          <Skeleton width="70%" height={14} />
          <Skeleton width="45%" height={32} />
        </Card>
      ))}
    </div>
  );
}
