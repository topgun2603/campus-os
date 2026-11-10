import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, BadgeCheck, Hourglass, MessageCircleQuestion } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import {
  CreatorKycError,
  DETAILS_NOT_KEPT,
  KYC_STATES,
  KYC_TONE,
  NOT_SUBMITTED,
  REASON_MIN,
  ROUTE_ACTIVATED,
  mayConnect,
  movesFrom,
  routeNotConfigured,
} from './creators.source.js';
import type {
  CreatorKycDecisionKind,
  CreatorKycDetails,
  CreatorKycReview,
  CreatorKycSource,
  CreatorKycState,
} from './creators.source.js';
import { ReviewError } from './reviews.source.js';
import type { NetworkReview, ReviewSource } from './reviews.source.js';

/**
 * Creators and their KYC (S4-WEB-14, ADR-0020 sections 2, 3 and 6).
 *
 * Two screens on S4-PAY-01's queue, both behind the platform's `creator_kyc`
 * cell:
 *
 *   The list - every creator, one tab per KYC state with its count, waiting
 *              first. A row is the creator, their masked PAN and bank, and
 *              what Route says about their linked account.
 *   A profile - one creator: the facts the API keeps (masked), Route's state,
 *              the reason the creator reads, the decisions the state machine
 *              allows, and the creator's courses in the review queue.
 *
 * Nothing here shows a PAN or an account number beyond what the API returns,
 * and the API returns them masked: `XXXXXX234F` and the last four digits. The
 * full numbers went to Route and are stored nowhere.
 *
 * Approve needs Route to have activated the account; the screen says so up
 * front rather than letting the operator collect a 422. Asking for
 * information, rejecting and suspending need a reason the creator reads,
 * checked here before anything is sent and again by the API. A 409 is a stale
 * revision - the creator resubmitted, or someone else decided - and the
 * profile reloads rather than retrying a decision about a submission nobody
 * looked at.
 */

const EASE = [0.22, 1, 0.36, 1] as const;

const day = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null);

/** Route's own word, readable: under_review is `under review`. */
const routeWord = (status: string | null): string | null => (status ? status.replaceAll('_', ' ') : null);

// ------------------------------------------------------------------ the list

export interface CreatorsScreenProps {
  source: CreatorKycSource;
  /** Goes to one creator's profile. Separate so a test can watch it. */
  onOpen: (creator: CreatorKycReview) => void;
}

type Queues = Record<CreatorKycState, CreatorKycReview[]>;

export function CreatorsScreen({ source, onOpen }: CreatorsScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [state, setState] = useState<CreatorKycState>('submitted');
  const [queues, setQueues] = useState<Queues | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  // Every state at once: the tabs carry counts, and switching tab is instant.
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setQueues(null);
    Promise.all(KYC_STATES.map((s) => source.queue(s)))
      .then((lists) => {
        if (mine !== token.current) return;
        setQueues(Object.fromEntries(KYC_STATES.map((s, i) => [s, lists[i] ?? []])) as Queues);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof CreatorKycError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const rows = queues ? queues[state] : null;
  const status = creatorsStatus({ t, state, rows, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="creators">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.creators.title}</h1>
        <p className="cos-type-body m-0 max-w-[70ch] text-muted-foreground">{t.creators.lead}</p>
      </header>

      {failure === null ? (
        // The four states that need or have had a decision, as the platform's
        // other queues lead: tinted, with a count each, or Unavailable while loading.
        <StatRow>
          <StatCard label={t.creators.states.submitted} value={queues ? String(queues.submitted.length) : null} icon={<Hourglass />} tint="amber" />
          <StatCard label={t.creators.states.needs_info} value={queues ? String(queues.needs_info.length) : null} icon={<MessageCircleQuestion />} tint="blue" />
          <StatCard label={t.creators.states.active} value={queues ? String(queues.active.length) : null} icon={<BadgeCheck />} tint="green" />
          <StatCard label={t.creators.states.suspended} value={queues ? String(queues.suspended.length) : null} icon={<Ban />} tint="rose" />
        </StatRow>
      ) : null}

      {failure === null ? (
        <div role="tablist" aria-label={t.creators.filterLabel} className="flex flex-wrap gap-2">
          {KYC_STATES.map((s) => (
            <Button
              key={s}
              role="tab"
              aria-selected={state === s}
              variant={state === s ? 'default' : 'secondary'}
              size="sm"
              data-tab={s}
              onClick={() => setState(s)}
            >
              {t.creators.states[s]}
              <span className="ml-1.5 tabular-nums opacity-70" data-part="count">
                {queues ? queues[s].length : '·'}
              </span>
            </Button>
          ))}
        </div>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="creators">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i}>
                <Card pad="default" className="flex flex-wrap items-center gap-4">
                  <Skeleton width={40} height={40} />
                  <span className="flex min-w-[12rem] flex-1 flex-col gap-2">
                    <Skeleton width="50%" height={18} />
                    <Skeleton width="35%" height={14} />
                  </span>
                  <Skeleton width={220} height={36} />
                  <Skeleton width={110} height={32} />
                </Card>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.creators.title}>
          {(rows ?? []).map((creator, index) => (
            <motion.li
              key={creator.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: EASE }}
              data-creator={creator.id}
            >
              <CreatorRow creator={creator} t={t} onOpen={() => onOpen(creator)} />
            </motion.li>
          ))}
        </ul>
      </Screen>
    </div>
  );
}

function CreatorRow({ creator, t, onOpen }: { creator: CreatorKycReview; t: Strings; onOpen: () => void }) {
  const when = day(creator.submittedAt);
  return (
    <Card pad="default" className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
      <span className="flex min-w-[14rem] flex-1 items-center gap-3">
        <Avatar name={creator.displayName} />
        <span className="flex min-w-0 flex-col">
          <CardTitle className="truncate">{creator.displayName}</CardTitle>
          <span className="truncate text-meta text-muted-foreground">
            {creator.legalName ?? t.creators.notYet}
            {when ? ` · ${t.creators.submittedOn(when)}` : ''}
          </span>
        </span>
      </span>
      <dl className="m-0 grid w-full grid-cols-2 gap-x-6 gap-y-2 text-meta sm:w-auto sm:grid-cols-3" data-part="masked">
        <Fact label={t.creators.pan} value={creator.panMasked} t={t} mono />
        <Fact
          label={t.creators.bank}
          value={creator.bankAccountLast4 ? t.creators.bankLast4(creator.bankAccountLast4) : null}
          t={t}
          mono
        />
        <Fact label={t.creators.route} value={routeWord(creator.routeStatus) ?? t.creators.routeNone} t={t} />
      </dl>
      <span className="flex items-center gap-3">
        <Badge tone={KYC_TONE[creator.state]} data-part="state">
          {t.creators.states[creator.state]}
        </Badge>
        <Button variant="secondary" size="sm" data-part="open" onClick={onOpen}>
          {t.creators.openProfile}
        </Button>
      </span>
    </Card>
  );
}

function Fact({
  label,
  value,
  t,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  t: Strings;
  mono?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`m-0 break-words text-foreground ${mono ? 'font-mono tabular-nums tracking-wide' : ''}`}>
        {value || t.creators.notYet}
      </dd>
    </span>
  );
}

/** All five states of the list, from what the load produced. */
export function creatorsStatus({
  t,
  state,
  rows,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  state: CreatorKycState;
  rows: CreatorKycReview[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.creators.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.creators.offline : t.creators.failed,
      wrote: 'nothing',
      traceId: `creators-${failure}`,
      onRetry,
    };
  }
  if (rows === null) return { kind: 'loading' };
  if (rows.length === 0) return { kind: 'empty', what: t.creators.emptyWhat[state], action: t.creators.emptyAction };
  return { kind: 'ready' };
}

// --------------------------------------------------------------- one profile

export interface CreatorProfileScreenProps {
  source: CreatorKycSource;
  /** The queue entry's id, from the address. */
  id: string;
  /** The course review queue, for the creator's courses. Absent, the section is not drawn. */
  reviews?: ReviewSource | undefined;
  onBack: () => void;
  onOpenReviews?: (() => void) | undefined;
}

type Courses = { kind: 'loading' } | { kind: 'hidden' } | { kind: 'failed' } | { kind: 'ready'; rows: NetworkReview[] };

export function CreatorProfileScreen({ source, id, reviews, onBack, onOpenReviews }: CreatorProfileScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [creator, setCreator] = useState<CreatorKycReview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<CreatorKycDecisionKind | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [courses, setCourses] = useState<Courses>({ kind: 'loading' });
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setCreator(null);
    source
      .read(id)
      .then((row) => {
        if (mine === token.current) setCreator(row);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof CreatorKycError ? error.status : 0);
      });
  }, [source, id]);

  useEffect(() => load(), [load]);

  // The creator's courses: every decision, creators only, then this creator.
  // A caller without the course review cell is told why the list is absent.
  const tenantId = creator?.creatorTenantId;
  useEffect(() => {
    if (!reviews || !tenantId) return;
    let live = true;
    setCourses({ kind: 'loading' });
    Promise.all((['pending', 'approved', 'rejected'] as const).map((d) => reviews.queue(d, 'creator')))
      .then((lists) => {
        if (!live) return;
        const rows = lists
          .flat()
          .filter((r) => r.sellerTenantId === tenantId)
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        setCourses({ kind: 'ready', rows });
      })
      .catch((error: unknown) => {
        if (live) setCourses({ kind: error instanceof ReviewError && error.status === 403 ? 'hidden' : 'failed' });
      });
    return () => {
      live = false;
    };
  }, [reviews, tenantId]);

  const status = profileStatus({ t, creator, failure, roles: user.roles, onRetry: load, onBack });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="creator-profile">
      <div>
        <Button variant="ghost" size="sm" data-part="back" onClick={onBack}>
          ← {t.creators.back}
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {message ? (
          <motion.p
            key={message}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
            className="m-0 rounded-chip border border-border bg-muted px-3 py-2 text-body text-foreground"
            role="status"
            data-part="creator-message"
          >
            {message}
          </motion.p>
        ) : null}
      </AnimatePresence>

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-[var(--cos-space-base)]" aria-hidden="true" data-skeleton="creator-profile">
            <Card pad="default" className="flex items-center gap-4">
              <Skeleton width={56} height={56} />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton width="40%" height={24} />
                <Skeleton width="25%" height={14} />
              </span>
            </Card>
            <div className="grid gap-[var(--cos-space-base)] md:grid-cols-2">
              <Card pad="default" className="flex flex-col gap-2">
                <Skeleton width="20%" height={18} />
                <Skeleton width="100%" height={120} />
              </Card>
              <Card pad="default" className="flex flex-col gap-2">
                <Skeleton width="30%" height={18} />
                <Skeleton width="100%" height={120} />
              </Card>
            </div>
          </div>
        }
      >
        {creator ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
            data-profile={creator.id}
          >
            <Hero creator={creator} t={t} />

            <div className="grid min-w-0 gap-[var(--cos-space-base)] md:grid-cols-2">
              <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="kyc-facts">
                <CardTitle>{t.creators.factsTitle}</CardTitle>
                <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-body">
                  <Fact label={t.creators.legalName} value={creator.legalName} t={t} />
                  <Fact label={t.creators.stateCode} value={creator.stateCode} t={t} />
                  <Fact label={t.creators.pan} value={creator.panMasked} t={t} mono />
                  <Fact
                    label={t.creators.bank}
                    value={creator.bankAccountLast4 ? t.creators.bankLast4(creator.bankAccountLast4) : null}
                    t={t}
                    mono
                  />
                  <Fact label={t.creators.ifsc} value={creator.bankIfsc} t={t} mono />
                  <Fact label={t.creators.revision} value={String(creator.revision)} t={t} />
                  <Fact label={t.creators.submitted} value={day(creator.submittedAt)} t={t} />
                  <Fact label={t.creators.changed} value={day(creator.stateChangedAt)} t={t} />
                </dl>
                <p className="m-0 text-meta text-muted-foreground">{t.creators.masked}</p>
              </Card>

              <RouteCard creator={creator} t={t} />
            </div>

            {/* Keyed so revealed details are dropped when the reviewer switches creator or the submission changes. */}
            <DetailsCard key={`${creator.id}:${creator.revision}`} creator={creator} source={source} t={t} />

            {mayConnect(creator) ? (
              <ConnectCard
                creator={creator}
                source={source}
                t={t}
                onDone={(row) => {
                  setMessage(t.creators.connected);
                  setCreator(row);
                }}
                onStale={() => {
                  setMessage(t.creators.stale);
                  load();
                }}
              />
            ) : null}

            {creator.reason ? (
              <blockquote
                className="m-0 rounded-chip border border-border bg-muted p-3 text-body text-foreground"
                data-part="kyc-reason"
              >
                <span className="block text-meta font-semibold text-muted-foreground">{t.creators.reasonIs}</span>
                {creator.reason}
              </blockquote>
            ) : null}

            <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="actions">
              <CardTitle>{t.creators.actionsTitle}</CardTitle>
              <Actions
                creator={creator}
                t={t}
                open={open}
                onOpen={(kind) => {
                  setMessage(null);
                  setOpen(kind);
                }}
              />
              <AnimatePresence initial={false}>
                {open ? (
                  <motion.div
                    key={open}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: EASE }}
                    className="overflow-hidden"
                  >
                    <DecisionForm
                      kind={open}
                      creator={creator}
                      source={source}
                      t={t}
                      onCancel={() => setOpen(null)}
                      onDecided={(outcome, row) => {
                        setOpen(null);
                        if (outcome === 'stale') {
                          setMessage(t.creators.stale);
                          load();
                        } else {
                          setMessage(t.creators.decided[outcome]);
                          if (row) setCreator(row);
                        }
                      }}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </Card>

            {reviews ? <CoursesCard courses={courses} t={t} onOpenReviews={onOpenReviews} /> : null}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function Hero({ creator, t }: { creator: CreatorKycReview; t: Strings }) {
  const onSale = creator.state === 'active';
  return (
    <Card pad="default" className="flex min-w-0 flex-wrap items-center gap-4" data-part="hero">
      <Avatar name={creator.displayName} size="lg" />
      <span className="flex min-w-[12rem] flex-1 flex-col gap-1">
        <h1 className="cos-type-page-title m-0 break-words">{creator.displayName}</h1>
        <span className="text-meta text-muted-foreground">{t.creators.profileLead}</span>
      </span>
      <span className="flex flex-col items-start gap-1 sm:items-end">
        <Badge tone={KYC_TONE[creator.state]} data-part="state">
          {t.creators.states[creator.state]}
        </Badge>
        <span
          className={`text-meta font-semibold ${onSale ? 'text-[var(--cos-pill-paid-ink)]' : 'text-muted-foreground'}`}
          data-part="on-sale"
        >
          {onSale ? t.creators.canSell : t.creators.cannotSell}
        </span>
      </span>
    </Card>
  );
}

function RouteCard({ creator, t }: { creator: CreatorKycReview; t: Strings }) {
  const activated = creator.routeStatus === ROUTE_ACTIVATED;
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="route">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.creators.routeTitle}</CardTitle>
        {creator.routeAccountId ? (
          <Badge tone={activated ? 'paid' : 'pending'} data-part="route-ready">
            {activated ? t.creators.routeReady : t.creators.routePending}
          </Badge>
        ) : null}
      </span>
      {creator.routeAccountId ? (
        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-body">
          <Fact label={t.creators.routeAccount} value={creator.routeAccountId} t={t} mono />
          <Fact label={t.creators.routeStatus} value={routeWord(creator.routeStatus)} t={t} />
        </dl>
      ) : (
        <p className="m-0 text-body text-muted-foreground" data-part="route-none">
          {t.creators.routeNotOpened}
        </p>
      )}
      {creator.routeError && routeNotConfigured(creator.routeError) ? (
        <p
          className="m-0 rounded-chip border border-border bg-muted p-3 text-meta text-muted-foreground"
          role="status"
          data-part="route-notice"
        >
          {t.creators.routeNotSetUp}
        </p>
      ) : creator.routeError ? (
        <p
          className="m-0 rounded-chip border border-border bg-[var(--cos-pill-high-risk-bg)] p-3 text-meta text-[var(--cos-pill-high-risk-ink)]"
          role="note"
          data-part="route-error"
        >
          <span className="block font-semibold">{t.creators.routeError}</span>
          {creator.routeError}
        </p>
      ) : null}
    </Card>
  );
}

/** What a refused reveal or connect says, from the status and the API's code. */
export function detailsFailure(error: unknown, t: Strings): string {
  const status = error instanceof CreatorKycError ? error.status : -1;
  const code = error instanceof CreatorKycError ? error.code : '';
  if (status === 409 && code === DETAILS_NOT_KEPT) return t.creators.detailsNotKept;
  if (status === 403) return t.creators.needsAccess;
  if (status === 0) return t.creators.offlineAction;
  return t.creators.revealFailed;
}

/**
 * The full PAN, bank account and address, for a reviewer who asked and was told
 * their name is recorded. The details live in this component's state and
 * nowhere else; Hide, leaving, or another creator drops them.
 */
function DetailsCard({ creator, source, t }: { creator: CreatorKycReview; source: CreatorKycSource; t: Strings }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<CreatorKycDetails | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reveal = async () => {
    if (isOffline()) {
      setAsking(false);
      setRefused(t.creators.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const got = await source.reveal(creator.id);
      if (alive.current) setDetails(got);
    } catch (error) {
      if (alive.current) setRefused(detailsFailure(error, t));
    } finally {
      if (alive.current) {
        setBusy(false);
        setAsking(false);
      }
    }
  };

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="details">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.creators.detailsTitle}</CardTitle>
        {details ? (
          <Button variant="secondary" size="sm" data-part="hide-details" onClick={() => setDetails(null)}>
            {t.creators.hideDetails}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" data-part="reveal" onClick={() => setAsking(true)}>
            {t.creators.revealDetails}
          </Button>
        )}
      </span>
      {details ? (
        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-body" data-part="details-values">
          <Fact label={t.creators.legalName} value={details.legalName} t={t} />
          <Fact label={t.creators.email} value={details.email} t={t} />
          <Fact label={t.creators.pan} value={details.pan} t={t} mono />
          <Fact label={t.creators.accountNumber} value={details.accountNumber} t={t} mono />
          <Fact label={t.creators.ifsc} value={details.ifsc} t={t} mono />
          <Fact
            label={t.creators.address}
            value={[details.address.street, details.address.city, details.address.postalCode].filter(Boolean).join(', ')}
            t={t}
          />
        </dl>
      ) : (
        <p className="m-0 text-meta text-muted-foreground">{t.creators.detailsLead}</p>
      )}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="details-refused">
          {refused}
        </p>
      ) : null}
      <Dialog open={asking} onOpenChange={(next) => (next || busy ? undefined : setAsking(false))}>
        <DialogContent className="max-w-md" data-part="reveal-confirm">
          <DialogHeader>
            <DialogTitle>{t.creators.revealTitle(creator.displayName)}</DialogTitle>
            <DialogDescription>{t.creators.revealWarning}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setAsking(false)}>
              {t.creators.cancel}
            </Button>
            <Button size="sm" disabled={busy} data-part="reveal-confirm-yes" onClick={() => void reveal()}>
              {busy ? t.creators.revealing : t.creators.revealConfirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** "Send to Razorpay": the creator's kept details go to Route for them. */
function ConnectCard({
  creator,
  source,
  t,
  onDone,
  onStale,
}: {
  creator: CreatorKycReview;
  source: CreatorKycSource;
  t: Strings;
  onDone: (row: CreatorKycReview) => void;
  onStale: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const send = async () => {
    if (isOffline()) {
      setRefused(t.creators.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onDone(await source.connect(creator.id));
    } catch (error) {
      const status = error instanceof CreatorKycError ? error.status : -1;
      const code = error instanceof CreatorKycError ? error.code : '';
      if (status === 409 && code === NOT_SUBMITTED) onStale();
      else if (status === 502) setRefused((error as CreatorKycError).said || t.creators.connectRefused);
      else if (status === 503) setRefused(t.creators.connectSilent);
      else setRefused(detailsFailure(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="connect">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-col">
          <CardTitle>{t.creators.connectTitle}</CardTitle>
          <span className="text-meta text-muted-foreground">{t.creators.connectLead}</span>
        </span>
        <Button size="sm" disabled={busy} data-part="connect-send" onClick={() => void send()}>
          {busy ? t.creators.connecting : t.creators.connectSend}
        </Button>
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="connect-refused">
          {refused}
        </p>
      ) : null}
    </Card>
  );
}

function Actions({
  creator,
  t,
  open,
  onOpen,
}: {
  creator: CreatorKycReview;
  t: Strings;
  open: CreatorKycDecisionKind | null;
  onOpen: (kind: CreatorKycDecisionKind) => void;
}) {
  const moves = movesFrom(creator.state);
  if (moves.length === 0) {
    return (
      <p className="m-0 text-body text-muted-foreground" data-part="no-actions">
        {t.creators.noActions(t.creators.states[creator.state])}
      </p>
    );
  }
  const routeReady = creator.routeStatus === ROUTE_ACTIVATED && !!creator.routeAccountId;
  return (
    <div className="flex flex-col gap-2">
      <span className="flex flex-wrap gap-2">
        {moves.map((kind) => (
          <Button
            key={kind}
            size="sm"
            variant={kind === 'approve' ? 'default' : kind === 'ask_for_info' ? 'secondary' : 'destructive'}
            aria-pressed={open === kind}
            disabled={kind === 'approve' && !routeReady}
            data-part={`decide-${kind}`}
            onClick={() => onOpen(kind)}
          >
            {t.creators.decisions[kind]}
          </Button>
        ))}
      </span>
      {moves.includes('approve') && !routeReady ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="approve-blocked">
          {t.creators.approveNeedsRoute}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One decision. Approve takes no reason; the other three need one the creator
 * reads, refused here before a round trip and by the API after. Approve, ask
 * and reject name the revision the operator is looking at.
 */
export function DecisionForm({
  kind,
  creator,
  source,
  t,
  onCancel,
  onDecided,
}: {
  kind: CreatorKycDecisionKind;
  creator: CreatorKycReview;
  source: CreatorKycSource;
  t: Strings;
  onCancel: () => void;
  onDecided: (outcome: CreatorKycDecisionKind | 'stale', row?: CreatorKycReview) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const needsReason = kind !== 'approve';

  const submit = async () => {
    const text = reason.trim();
    if (needsReason && text.length < REASON_MIN) {
      setRefused(t.creators.reasonRequired);
      return;
    }
    if (isOffline()) {
      setRefused(t.creators.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const row = await source.decide(creator.id, {
        decision: kind,
        ...(kind === 'suspend' ? {} : { revision: creator.revision }),
        ...(needsReason ? { reason: text } : {}),
      });
      onDecided(kind, row);
    } catch (error) {
      const status = error instanceof CreatorKycError ? error.status : -1;
      if (status === 409) onDecided('stale');
      else if (status === 0) setRefused(t.creators.offlineAction);
      else if (status === 422)
        setRefused((error as CreatorKycError).said || (needsReason ? t.creators.reasonRequired : t.creators.approveNeedsRoute));
      else setRefused(t.creators.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-1 flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form={kind}>
      <h2 className="cos-type-section-label m-0">{t.creators.decisionTitle[kind](creator.displayName)}</h2>
      {kind !== 'approve' ? (
        <>
          <Label htmlFor={`reason-${creator.id}`}>{t.creators.reasonLabel[kind]}</Label>
          <Textarea
            id={`reason-${creator.id}`}
            rows={3}
            value={reason}
            maxLength={1000}
            required
            aria-invalid={refused ? true : undefined}
            data-field="reason"
            onChange={(e) => setReason(e.target.value)}
          />
          <span className="text-meta text-muted-foreground">{t.creators.reasonHint}</span>
        </>
      ) : (
        <p className="m-0 text-body text-muted-foreground">{t.creators.approveHint}</p>
      )}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.creators.cancel}
        </Button>
        <Button
          size="sm"
          variant={kind === 'approve' || kind === 'ask_for_info' ? 'default' : 'destructive'}
          disabled={busy}
          data-part="confirm"
          onClick={() => void submit()}
        >
          {busy ? t.creators.deciding : t.creators.confirm[kind]}
        </Button>
      </span>
    </section>
  );
}

const REVIEW_TONE: Record<NetworkReview['decision'], 'paid' | 'pending' | 'highRisk' | 'skipped'> = {
  pending: 'pending',
  approved: 'paid',
  rejected: 'highRisk',
  superseded: 'skipped',
};

function CoursesCard({
  courses,
  t,
  onOpenReviews,
}: {
  courses: Courses;
  t: Strings;
  onOpenReviews?: (() => void) | undefined;
}) {
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="courses">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-col">
          <CardTitle>{t.creators.coursesTitle}</CardTitle>
          <span className="text-meta text-muted-foreground">{t.creators.coursesLead}</span>
        </span>
        {onOpenReviews && courses.kind === 'ready' && courses.rows.length > 0 ? (
          <Button variant="secondary" size="sm" data-part="open-reviews" onClick={onOpenReviews}>
            {t.creators.openReviews}
          </Button>
        ) : null}
      </span>
      {courses.kind === 'loading' ? (
        <span className="flex flex-col gap-2" aria-hidden="true" data-skeleton="creator-courses">
          <Skeleton width="100%" height={44} />
          <Skeleton width="100%" height={44} />
        </span>
      ) : courses.kind === 'hidden' ? (
        <p className="m-0 text-body text-muted-foreground" data-part="courses-hidden">
          {t.creators.coursesHidden}
        </p>
      ) : courses.kind === 'failed' ? (
        <p className="m-0 text-body text-destructive" data-part="courses-failed">
          {t.creators.coursesFailed}
        </p>
      ) : courses.rows.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="courses-empty">
          {t.creators.coursesEmpty}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
          {courses.rows.map((course) => (
            <li
              key={course.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
              data-course={course.id}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body font-semibold">{course.courseTitle}</span>
                <span className="text-meta tabular-nums text-muted-foreground">
                  {t.reviews.meta(course.lessonCount, course.revision)} · {course.submittedAt.slice(0, 10)}
                </span>
              </span>
              <Badge tone={REVIEW_TONE[course.decision]}>
                {t.reviews.tabs[course.decision === 'superseded' ? 'rejected' : course.decision]}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** All five states of a profile. A 404 is the empty state: an old link to nobody. */
export function profileStatus({
  t,
  creator,
  failure,
  roles,
  onRetry,
  onBack,
}: {
  t: Strings;
  creator: CreatorKycReview | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  onBack: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.creators.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure === 404) {
    return { kind: 'empty', what: t.creators.notFound, action: t.creators.notFoundAction, onAction: onBack };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.creators.profileOffline : t.creators.profileFailed,
      wrote: 'nothing',
      traceId: `creator-${failure}`,
      onRetry,
    };
  }
  if (creator === null) return { kind: 'loading' };
  return { kind: 'ready' };
}
