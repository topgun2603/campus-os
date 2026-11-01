import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Skeleton } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { dayName, todayIso, weekdayOf } from './timetable.js';
import { ease, failureText } from './shared.js';
import type { Substitution, SubstituteRanking, TimetableSource } from './timetable.source.js';
import { DateInput } from '../ui/index.js';

type Tone = 'highRisk' | 'paid' | 'skipped';
const STATUS_TONE: Record<Substitution['status'], Tone> = {
  unassigned: 'highRisk',
  assigned: 'paid',
  cancelled: 'skipped',
};

/**
 * A day's covers, and who could take each one.
 *
 * The ranking is the API's: free at that time and not away, then subject fit,
 * then the lightest load. It is a list to choose from; nothing is assigned by
 * asking, and the person who presses Assign is the one recorded.
 */
export function CoversPanel({
  source,
  branchId,
  mayWrite,
  mayRank,
  offline,
  gridVersion,
  t,
  locale,
}: {
  source: TimetableSource;
  branchId: string;
  /** Assign and cancel: roles_audit W, and online. */
  mayWrite: boolean;
  /** Ranking: roles_audit R, and online. */
  mayRank: boolean;
  offline: boolean;
  gridVersion: number;
  t: Strings;
  locale: string;
}) {
  const [day, setDay] = useState(todayIso);
  const [covers, setCovers] = useState<Substitution[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const valid = weekdayOf(day) !== null;

  const token = useRef(0);
  const load = useCallback(
    (quiet: boolean) => {
      if (!valid) return;
      const mine = ++token.current;
      if (!quiet) {
        setCovers(null);
        setFailed(null);
      }
      source
        .covers(branchId, day)
        .then((items) => {
          if (mine === token.current) setCovers(items);
        })
        .catch((e: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailed(failureText(t, e, t.timetable.failed));
        });
    },
    [source, branchId, day, valid, t],
  );
  // `gridVersion` is a dependency on purpose: a committed week can remove the lesson a cover was for.
  useEffect(() => load(false), [load, gridVersion]);

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="covers">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <CardTitle>{t.timetable.coversTitle}</CardTitle>
          <CardDescription>{t.timetable.coversLead}</CardDescription>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tt-cover-day">{t.timetable.coversDate}</Label>
          <DateInput
            id="tt-cover-day"
            value={day}
            aria-invalid={valid ? undefined : true}
            onChange={(v) => setDay(v)}
          />
        </div>
      </div>

      {!valid ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="bad-day">
          {t.timetable.coverBadDate}
        </p>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-3" data-part="covers-error">
          <p role="alert" className="m-0 text-body text-destructive">
            {offline ? t.timetable.offline : failed}
          </p>
          <Button variant="secondary" size="sm" onClick={() => load(false)} data-action="retry-covers">
            {t.timetable.refresh}
          </Button>
        </div>
      ) : covers === null ? (
        <div className="flex flex-col gap-2" data-part="covers-skeleton">
          <Skeleton height={56} />
          <Skeleton height={56} />
        </div>
      ) : covers.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-covers">
          {t.timetable.noCovers}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.timetable.coversTitle}>
          {covers.map((c, index) => (
            <motion.li
              key={c.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
              data-cover={c.id}
            >
              <CoverRow
                cover={c}
                source={source}
                mayWrite={mayWrite}
                mayRank={mayRank}
                t={t}
                locale={locale}
                onChanged={() => load(true)}
              />
            </motion.li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CoverRow({
  cover,
  source,
  mayWrite,
  mayRank,
  t,
  locale,
  onChanged,
}: {
  cover: Substitution;
  source: TimetableSource;
  mayWrite: boolean;
  mayRank: boolean;
  t: Strings;
  locale: string;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [ranking, setRanking] = useState<SubstituteRanking | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const weekday = weekdayOf(cover.onDate);
  const unassigned = cover.status === 'unassigned';

  const find = () => {
    setOpen(true);
    setRanking(null);
    setError(null);
    source
      .rank(cover.id)
      .then((r) => {
        if (mounted.current) setRanking(r);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failureText(t, e, t.timetable.rankFailed));
      });
  };

  const act = (key: string, run: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    run()
      .then(() => {
        if (!mounted.current) return;
        setOpen(false);
        onChanged();
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(failureText(t, e, t.timetable.coverFailed));
      })
      .finally(() => {
        if (mounted.current) setBusy(null);
      });
  };

  return (
    <div className="rounded-inner border border-border bg-card p-3" data-part="cover" data-status={cover.status}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[140px]">
          <p className="m-0 text-body font-semibold">
            {cover.sectionLabel} · {cover.subjectName ?? t.timetable.noSubject}
          </p>
          <p className="m-0 text-meta text-muted-foreground">
            {weekday ? `${dayName(weekday, locale)}, ` : ''}
            {cover.periodName} · {cover.startsAt}
          </p>
        </div>
        <p className="m-0 min-w-0 flex-1 text-body text-muted-foreground">
          {cover.substituteName && cover.status === 'assigned'
            ? t.timetable.coveredBy(cover.substituteName)
            : t.timetable.coverOf(cover.absentName)}
        </p>
        <Badge tone={STATUS_TONE[cover.status]} data-part="status">
          {t.timetable.status[cover.status]}
        </Badge>
        {unassigned && mayRank && !open ? (
          <Button variant="secondary" size="sm" onClick={find} data-action="find-cover">
            {t.timetable.findCover}
          </Button>
        ) : null}
        {unassigned && mayWrite ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy !== null}
            onClick={() => act('cancel', () => source.cancel(cover.id))}
            data-action="cancel-cover"
          >
            {busy === 'cancel' ? t.timetable.cancelling : t.timetable.cancelCover}
          </Button>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="ranking"
            className="mt-3 flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="ranking"
          >
            {ranking === null && !error ? (
              <div className="flex flex-col gap-2" aria-label={t.timetable.ranking}>
                <Skeleton height={44} />
                <Skeleton height={44} />
              </div>
            ) : null}
            {ranking ? (
              <>
                <p className="m-0 text-meta text-muted-foreground">{t.timetable.rankedNote}</p>
                {ranking.candidates.length === 0 ? (
                  <p className="m-0 text-body" data-part="no-candidates">
                    {t.timetable.noCandidates}
                  </p>
                ) : (
                  <ol className="m-0 flex list-none flex-col gap-2 p-0">
                    {ranking.candidates.map((c) => (
                      <li
                        key={c.staffId}
                        className="flex flex-wrap items-center gap-3 rounded-inner border border-border px-3 py-2"
                        data-candidate={c.staffId}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-body font-semibold">{c.fullName}</p>
                          <p className="m-0 text-meta text-muted-foreground">
                            {c.reason} · {t.timetable.load(c.weeklyPeriods, c.coversThisWeek)}
                          </p>
                        </div>
                        <Badge tone={c.subjectFit === 'subject' ? 'paid' : c.subjectFit === 'section' ? 'selected' : 'skipped'}>
                          {t.timetable.fit[c.subjectFit]}
                        </Badge>
                        {mayWrite ? (
                          <Button
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => act(c.staffId, () => source.assign(cover.id, c.staffId))}
                            data-action="assign-cover"
                          >
                            {busy === c.staffId ? t.timetable.assigning : t.timetable.assign}
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </>
            ) : null}
            <div>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)} data-action="hide-cover">
                {t.timetable.hideCover}
              </Button>
            </div>
          </motion.div>
        ) : null}
        {error ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="cover-error"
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
