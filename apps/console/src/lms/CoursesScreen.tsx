import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessagesSquare, UserRoundCheck } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useGo } from '../lib/go.js';
import { useStrings } from '../i18n/context.js';
import { GoLink } from '../lib/go.js';
import type { Strings } from '../i18n/strings.js';
import { useLmsLevel } from './ChannelPanel.js';
import { isOffline } from './LibraryPanel.js';
import { moderatorChoices, seatsOf, waitingOf } from './discussion.js';
import { LmsError, LmsWriteError, type ChatChannelDetail, type ChatMember } from './lms.source.js';
import type {
  Colleague,
  CourseDetail,
  CourseDiscussion,
  CourseLearner,
  CoursePage,
  CourseSummary,
  CoursesSource,
} from './courses.source.js';

/**
 * Courses, /lms/courses: a course and its moderated discussion (S3-WEB-08).
 *
 * The handoff draws no course screen - courses arrived with the owner's LMS
 * vision after it was written - so this is the smallest one the discussion
 * needs: the courses on this campus on the left, one course on the right, and
 * under it the discussion S3-API-17 built. Authoring the course itself is
 * S3-WEB-06 and is not here.
 *
 * The discussion is opened by a member of staff holding W on smart_lms, who
 * names its moderator in the same act; the server seats every child on the
 * course with a login of their own, and their guardians as observers. A
 * reader at R sees all of it and is offered nothing that writes. The API is
 * the boundary either way - this only decides what to offer.
 */
export const COURSE_PAGE_SIZE = 50;

export function CoursesScreen({ source }: { source: CoursesSource }) {
  const t = useStrings();
  const { user, branch } = useTenant();
  const level = useLmsLevel();
  /** Whether to offer "open the discussion" at all. No modules context shows it and lets the API decide. */
  const mayOpen = level === undefined || level === 'W' || level === 'A';

  const [listed, setListed] = useState<CoursePage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setListed(null);
    source
      .courses({ branchId: branch?.id, pageSize: COURSE_PAGE_SIZE })
      .then((page) => {
        if (mine !== token.current) return;
        setListed(page);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, branch?.id]);

  useEffect(load, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (failure !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [failure, load]);

  const status = coursesStatus({ t, listed, failure, offline, roles: user.roles, onRetry: load });
  const current = listed ? (listed.items.find((c) => c.id === chosen) ?? listed.items[0] ?? null) : null;

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="courses">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.courses.title}</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground">{t.courses.lead}</p>
      </header>

      <div className="grid items-start gap-[var(--ais-space-base)] xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.5fr)]">
        <Card pad="default" className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-panel="courses">
          <CardTitle>{t.courses.listTitle}</CardTitle>
          <Screen
            status={status}
            {...(offline && listed && loadedAt ? { offline: { since: loadedAt } } : {})}
            skeleton={<CourseListSkeleton />}
          >
            {listed ? (
              <>
                <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.courses.listTitle}>
                  {listed.items.map((course, index) => (
                    <motion.li
                      key={course.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <CourseRow
                        course={course}
                        on={course.id === current?.id}
                        t={t}
                        onClick={() => setChosen(course.id)}
                      />
                    </motion.li>
                  ))}
                </ul>
                {listed.total > listed.items.length ? (
                  <p className="m-0 text-meta text-muted-foreground tabular-nums" data-part="more">
                    {t.courses.more(listed.items.length, listed.total)}
                  </p>
                ) : null}
              </>
            ) : null}
          </Screen>
        </Card>

        {status.kind === 'ready' && current ? (
          <CoursePane
            key={current.id}
            source={source}
            courseId={current.id}
            mayOpen={mayOpen}
            me={{ userId: user.id, name: user.name }}
            roles={user.roles}
            t={t}
          />
        ) : null}
      </div>
    </div>
  );
}

const ROW =
  'flex w-full cursor-pointer flex-col gap-1 rounded-inner border p-3 text-left transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const COURSE_TONE = { published: 'paid', draft: 'pending', archived: 'skipped' } as const;

export function CourseRow({
  course,
  on,
  t,
  onClick,
}: {
  course: CourseSummary;
  on: boolean;
  t: Strings;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? 'true' : undefined}
      data-course={course.id}
      className={cn(ROW, on ? 'border-primary bg-[var(--ais-pill-selected-bg)]' : 'border-border bg-card hover:bg-muted')}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-row-title font-semibold text-foreground">{course.title}</span>
        <Badge tone={COURSE_TONE[course.status]}>{t.courses.status[course.status]}</Badge>
      </span>
      <span className="text-meta text-muted-foreground tabular-nums">
        {[course.academicYear, t.courses.learners(course.activeEnrolments), t.courses.items(course.itemCount)].join(' · ')}
      </span>
    </button>
  );
}

/** One course: what it is, and its discussion beneath it. */
function CoursePane({
  source,
  courseId,
  mayOpen,
  me,
  roles,
  t,
}: {
  source: CoursesSource;
  courseId: string;
  mayOpen: boolean;
  me: Colleague;
  roles: readonly string[];
  t: Strings;
}) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [learners, setLearners] = useState<CourseLearner[] | null>(null);
  const [learnersFailed, setLearnersFailed] = useState(false);
  /** The roster the server answered the open with, so it is drawn without asking again. */
  const [opened, setOpened] = useState<ChatChannelDetail | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setCourse(null);
    setLearners(null);
    setLearnersFailed(false);
    source
      .course(courseId)
      .then((next) => {
        if (mine === token.current) setCourse(next);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof LmsError ? error.status : 0);
      });
    // Who is on the course is read separately: a report that cannot be read
    // costs the "waiting" list, not the course.
    source
      .learners(courseId)
      .then((list) => {
        if (mine === token.current) setLearners(list);
      })
      .catch(() => {
        if (mine !== token.current) return;
        setLearners([]);
        setLearnersFailed(true);
      });
  }, [source, courseId]);

  useEffect(load, [load]);

  const status = courseStatus({ t, course, failure, offline: isOffline(), roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]">
      <Card pad="default" className="flex min-w-0 flex-col gap-[var(--ais-space-tight)]" data-panel="course">
        <Screen status={status} skeleton={<CourseSkeleton />}>
          {course ? <CourseHeader course={course} t={t} /> : null}
        </Screen>
      </Card>
      {course ? (
        <DiscussionPanel
          source={source}
          course={course}
          learners={learners}
          learnersFailed={learnersFailed}
          mayOpen={mayOpen}
          me={me}
          opened={opened}
          t={t}
          onOpened={(detail) => {
            setOpened(detail);
            setCourse((c) => (c ? { ...c, discussion: discussionFrom(detail, me.userId) } : c));
          }}
          onStale={load}
        />
      ) : null}
    </div>
  );
}

function CourseHeader({ course, t }: { course: CourseDetail; t: Strings }) {
  const go = useGo();
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{course.title}</CardTitle>
        <Badge tone={COURSE_TONE[course.status]}>{t.courses.status[course.status]}</Badge>
      </header>
      {course.summary ? <p className="m-0 text-body text-foreground">{course.summary}</p> : null}
      <p className="m-0 text-meta text-muted-foreground tabular-nums" data-part="course-meta">
        {[
          course.academicYear,
          course.ownerName ? t.courses.by(course.ownerName) : null,
          t.courses.learners(course.activeEnrolments),
          t.courses.items(course.itemCount),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {course.itemCount > 0 ? (
        <a
          href={`/lms/courses/${course.id}/play`}
          onClick={(e) => {
            e.preventDefault();
            go(`/lms/courses/${course.id}/play`);
          }}
          className="w-fit text-body font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          data-part="open-player"
        >
          {t.player.title}
        </a>
      ) : null}
      <GoLink
        to={`/lms/author?course=${course.id}`}
        className="text-meta font-semibold text-primary underline-offset-4 hover:underline"
        data-part="edit-link"
      >
        {t.authoring.editLink}
      </GoLink>
    </>
  );
}

/**
 * The CourseDiscussion the course would now report, from the channel the
 * open answered with - so the panel moves to "open" without a second read.
 */
export function discussionFrom(detail: ChatChannelDetail, userId: string): CourseDiscussion {
  const moderator = detail.members.find((m) => m.userId === detail.moderatorUserId);
  const mine = detail.members.find((m) => m.userId === userId && !m.leftAt);
  return {
    channelId: detail.id,
    name: detail.name,
    status: detail.status === 'archived' ? 'archived' : 'open',
    moderatorUserId: detail.moderatorUserId ?? '',
    moderatorName: moderator?.label ?? null,
    mySeat: mine?.memberRole ?? null,
  };
}

const DISCUSSION_TONE = { open: 'paid', archived: 'skipped' } as const;

/** The course's discussion: not opened yet, or opened, with who is seated and who is waiting. */
export function DiscussionPanel({
  source,
  course,
  learners,
  learnersFailed,
  mayOpen,
  me,
  opened,
  t,
  onOpened,
  onStale,
}: {
  source: CoursesSource;
  course: CourseDetail;
  learners: CourseLearner[] | null;
  learnersFailed: boolean;
  mayOpen: boolean;
  me: Colleague;
  opened: ChatChannelDetail | null;
  t: Strings;
  onOpened: (detail: ChatChannelDetail) => void;
  onStale: () => void;
}) {
  const [opening, setOpening] = useState(false);
  const discussion = course.discussion ?? null;

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-panel="discussion">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-inner bg-primary text-primary-foreground"
            aria-hidden="true"
          >
            <MessagesSquare className="size-5" />
          </span>
          <span className="flex min-w-0 flex-col">
            <CardTitle className="truncate">{discussion ? discussion.name : t.courses.discussion}</CardTitle>
            <span className="text-meta text-muted-foreground" data-part="discussion-meta">
              {discussion
                ? [
                    discussion.moderatorName ? t.courses.moderatedBy(discussion.moderatorName) : t.courses.moderatorUnnamed,
                    t.courses.yourSeat(discussion.mySeat ? t.courses.seats[discussion.mySeat] : t.courses.noSeat),
                  ].join(' · ')
                : t.courses.discussionLead}
            </span>
          </span>
        </span>
        {discussion ? (
          <Badge tone={DISCUSSION_TONE[discussion.status]} data-part="discussion-status">
            {t.courses.discussionStatus[discussion.status]}
          </Badge>
        ) : (
          <Badge tone="pending" data-part="discussion-status">
            {t.courses.notOpened}
          </Badge>
        )}
      </header>

      {discussion ? (
        <Roster
          key={discussion.channelId}
          source={source}
          channelId={discussion.channelId}
          seeded={opened && opened.id === discussion.channelId ? opened : null}
          learners={learners}
          learnersFailed={learnersFailed}
          t={t}
        />
      ) : (
        <>
          <p className="m-0 text-body text-foreground" data-part="no-discussion">
            {mayOpen ? t.courses.noDiscussion : t.courses.noDiscussionReader}
          </p>
          <CardDescription data-part="seating-rule">{t.courses.seatingRule}</CardDescription>
          {mayOpen && !opening ? (
            <span>
              <Button data-part="open-discussion" onClick={() => setOpening(true)}>
                <MessagesSquare />
                {t.courses.open}
              </Button>
            </span>
          ) : null}
          <AnimatePresence initial={false}>
            {mayOpen && opening ? (
              <motion.div
                key="open-form"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <OpenDiscussionForm
                  source={source}
                  course={course}
                  me={me}
                  t={t}
                  onCancel={() => setOpening(false)}
                  onOpened={(detail) => {
                    setOpening(false);
                    onOpened(detail);
                  }}
                  onStale={onStale}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </>
      )}
    </Card>
  );
}

/** Pick the moderator, name it if the default will not do, and open it. */
export function OpenDiscussionForm({
  source,
  course,
  me,
  t,
  onCancel,
  onOpened,
  onStale,
}: {
  source: CoursesSource;
  course: CourseDetail;
  me: Colleague;
  t: Strings;
  onCancel: () => void;
  onOpened: (detail: ChatChannelDetail) => void;
  onStale: () => void;
}) {
  const [colleagues, setColleagues] = useState<Colleague[] | null>(null);
  const [colleaguesFailed, setColleaguesFailed] = useState(false);
  const [moderator, setModerator] = useState(me.userId);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    source
      .colleagues()
      .then((list) => {
        if (live) setColleagues(list);
      })
      .catch(() => {
        if (!live) return;
        // Not a failure of the form: the person opening it can always moderate.
        setColleagues([]);
        setColleaguesFailed(true);
      });
    return () => {
      live = false;
    };
  }, [source]);

  const choices = moderatorChoices(me, colleagues ?? []);
  const fallbackName = t.courses.defaultName(course.title);

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-background p-3"
      data-part="open-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setSaid(null);
        source
          .openDiscussion(course.id, {
            moderatorUserId: moderator,
            name: name.trim() || undefined,
            topic: topic.trim() || undefined,
          })
          .then(onOpened)
          .catch((error: unknown) => {
            setBusy(false);
            setSaid(refusal(error, t));
            // Somebody else opened it first: the course is read again, and
            // shows the discussion that exists.
            if (error instanceof LmsError && error.status === 409) onStale();
          });
      }}
    >
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 p-0 text-meta font-semibold text-foreground">{t.courses.moderator}</legend>
        <div role="radiogroup" aria-label={t.courses.moderator} className="flex flex-wrap gap-2" data-part="moderators">
          {choices.map((c) => {
            const on = c.userId === moderator;
            return (
              <button
                key={c.userId}
                type="button"
                role="radio"
                aria-checked={on}
                data-moderator={c.userId}
                onClick={() => setModerator(c.userId)}
                className={cn(
                  'relative flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-meta font-semibold',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  on ? 'border-transparent text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted',
                )}
              >
                {on ? (
                  <motion.span
                    layoutId="discussion-moderator-marker"
                    className="absolute inset-0 rounded-pill bg-primary"
                    transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative flex items-center gap-1.5">
                  {on ? <UserRoundCheck className="size-3.5" aria-hidden="true" /> : null}
                  {c.userId === me.userId ? t.courses.you(c.name) : c.name}
                </span>
              </button>
            );
          })}
          {colleagues === null ? <Skeleton width={120} height={32} /> : null}
        </div>
        <span className="text-meta text-muted-foreground" data-part="moderator-note">
          {colleaguesFailed ? t.courses.colleaguesFailed : t.courses.colleaguesNote}
        </span>
      </fieldset>

      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.courses.name}
        <Input value={name} maxLength={120} placeholder={fallbackName} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.courses.topic}
        <Input value={topic} maxLength={200} placeholder={t.courses.topicPlaceholder} onChange={(e) => setTopic(e.target.value)} />
      </label>

      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {said}
        </p>
      ) : null}

      <span className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t.courses.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={busy} data-part="confirm-open">
          {busy ? t.courses.opening : t.courses.confirmOpen}
        </Button>
      </span>
    </form>
  );
}

/** What to say when the open was refused: the server's own sentence where it gave one. */
export function refusal(error: unknown, t: Strings): string {
  if (error instanceof LmsError && error.status === 0) return t.courses.notSentOffline;
  if (error instanceof LmsWriteError && error.said) return t.courses.refused(error.said);
  return t.courses.refusedPlain;
}

/** Who is seated, and who is on the course without a seat of their own. */
function Roster({
  source,
  channelId,
  seeded,
  learners,
  learnersFailed,
  t,
}: {
  source: CoursesSource;
  channelId: string;
  seeded: ChatChannelDetail | null;
  learners: CourseLearner[] | null;
  learnersFailed: boolean;
  t: Strings;
}) {
  const [channel, setChannel] = useState<ChatChannelDetail | null>(seeded);
  const [failure, setFailure] = useState<number | null>(null);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setChannel(null);
    source
      .roster(channelId)
      .then((next) => {
        if (mine === token.current) setChannel(next);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof LmsError ? error.status : 0);
      });
  }, [source, channelId]);

  useEffect(() => {
    if (!seeded) load();
  }, [load, seeded]);

  const status = rosterStatus({ t, channel, failure, offline: isOffline(), onRetry: load });

  if (failure === 404) {
    // Not a fault: the chat API shows a roster to the people in it, its
    // moderator, and a role holding A - and says 404 to anybody else, so it
    // cannot be used to ask who talks to whom.
    return (
      <p className="m-0 rounded-inner border border-dashed border-border p-3 text-meta text-muted-foreground" data-part="not-seated">
        {t.courses.notSeated}
      </p>
    );
  }

  return (
    <Screen status={status} skeleton={<RosterSkeleton />}>
      {channel ? <RosterBody members={channel.members} learners={learners} learnersFailed={learnersFailed} t={t} /> : null}
    </Screen>
  );
}

export function RosterBody({
  members,
  learners,
  learnersFailed,
  t,
}: {
  members: readonly ChatMember[];
  learners: CourseLearner[] | null;
  learnersFailed: boolean;
  t: Strings;
}) {
  const seats = seatsOf(members);
  const waiting = learners ? waitingOf(learners, members) : null;
  const groups = [
    { key: 'moderators', people: seats.moderators },
    { key: 'staff', people: seats.staff },
    { key: 'learners', people: seats.learners },
    { key: 'guardians', people: seats.guardians },
  ] as const;

  return (
    <div className="grid gap-[var(--ais-space-base)] lg:grid-cols-2">
      <section className="flex min-w-0 flex-col gap-2" data-part="seated" aria-label={t.courses.seated}>
        <h3 className="m-0 text-label font-bold uppercase tracking-label text-muted-foreground">
          {t.courses.seated} <span className="tabular-nums">{t.courses.count(members.filter((m) => !m.leftAt).length)}</span>
        </h3>
        {groups.map(({ key, people }) =>
          people.length ? (
            <div key={key} className="flex flex-col gap-1" data-seats={key}>
              <span className="text-meta font-semibold text-foreground">
                {t.courses.seatGroups[key]} <span className="tabular-nums text-muted-foreground">{people.length}</span>
              </span>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {people.map((m, i) => (
                  <motion.li
                    key={m.userId}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.16, delay: i * 0.015 }}
                  >
                    <Badge tone={key === 'moderators' ? 'selected' : key === 'guardians' ? 'read' : 'skipped'}>
                      {m.label ?? t.courses.unnamed}
                    </Badge>
                  </motion.li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
        {seats.learners.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="no-learners">
            {t.courses.noLearnersSeated}
          </p>
        ) : null}
      </section>

      <section className="flex min-w-0 flex-col gap-2" data-part="waiting" aria-label={t.courses.waiting}>
        <h3 className="m-0 text-label font-bold uppercase tracking-label text-muted-foreground">
          {t.courses.waiting}{' '}
          {waiting ? <span className="tabular-nums">{t.courses.count(waiting.length)}</span> : null}
        </h3>
        {learnersFailed ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="learners-unavailable">
            {t.courses.learnersUnavailable}
          </p>
        ) : waiting === null ? (
          <Skeleton width="60%" height={12} />
        ) : waiting.length === 0 ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="none-waiting">
            {t.courses.noneWaiting}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {waiting.map(({ learner, guardianSeated }, i) => (
              <motion.li
                key={learner.studentId}
                className="flex flex-col rounded-inner border border-border px-3 py-2"
                data-waiting={learner.studentId}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, delay: i * 0.015 }}
              >
                <span className="text-body font-semibold text-foreground">{learner.studentName}</span>
                <span className="text-meta text-muted-foreground">
                  {t.courses.noLogin} · {guardianSeated ? t.courses.guardianReads : t.courses.noGuardian}
                </span>
              </motion.li>
            ))}
          </ul>
        )}
        <span className="text-meta text-muted-foreground" data-part="waiting-note">
          {t.courses.waitingNote}
        </span>
      </section>
    </div>
  );
}

/** The list it stands in for: the same rows, title and badge, one meta line. */
export function CourseListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="courses">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={cn(ROW, 'cursor-default border-border bg-card')}>
          <span className="flex items-center justify-between">
            <Skeleton width={`${70 - (i % 3) * 12}%`} height={14} />
            <Skeleton width={64} height={18} />
          </span>
          <Skeleton width="48%" height={11} />
        </li>
      ))}
    </ul>
  );
}

function CourseSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-tight)]" aria-hidden="true" data-skeleton="course">
      <span className="flex items-center justify-between">
        <Skeleton width={220} height={18} />
        <Skeleton width={64} height={18} />
      </span>
      <Skeleton width="80%" height={13} />
      <Skeleton width="45%" height={11} />
    </div>
  );
}

function RosterSkeleton() {
  return (
    <div className="grid gap-[var(--ais-space-base)] lg:grid-cols-2" aria-hidden="true" data-skeleton="roster">
      {[0, 1].map((col) => (
        <div key={col} className="flex flex-col gap-2">
          <Skeleton width={90} height={10} />
          <span className="flex flex-wrap gap-1.5">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} width={72 + (i % 2) * 18} height={18} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Which of the five states the course list is in. */
export function coursesStatus({
  t,
  listed,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  listed: CoursePage | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.courses.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.courses.offline : t.courses.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!listed) return { kind: 'loading' };
  if (listed.items.length === 0) {
    return { kind: 'empty', what: t.courses.empty, action: t.courses.refresh, onAction: onRetry, note: t.courses.emptyLead };
  }
  return { kind: 'ready' };
}

/** Which of the states one course is in. 404 is a course gone from this school, said as such. */
export function courseStatus({
  t,
  course,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  course: CourseDetail | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.courses.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.courses.offline : failure === 404 ? t.courses.gone : t.courses.courseFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!course) return { kind: 'loading' };
  return { kind: 'ready' };
}

/** Which of the states the roster is in. A 404 is drawn by the caller as "not seated", not here. */
export function rosterStatus({
  t,
  channel,
  failure,
  offline,
  onRetry,
}: {
  t: Strings;
  channel: ChatChannelDetail | null;
  failure: number | null;
  offline: boolean;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.courses.rosterOffline : t.courses.rosterFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!channel) return { kind: 'loading' };
  return { kind: 'ready' };
}
