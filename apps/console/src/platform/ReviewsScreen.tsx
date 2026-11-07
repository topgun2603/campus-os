import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Label, Skeleton, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { NOTE_MIN, PREVIEW_MINUTES, ReviewError } from './reviews.source.js';
import type { NetworkReview, ReviewDecision, ReviewSource, SellerKind } from './reviews.source.js';
import { KYC_TONE, kycByCreator } from './creators.source.js';
import type { CreatorKycReview, CreatorKycSource } from './creators.source.js';
import type { NetworkPreview } from './preview.source.js';

/**
 * The platform's course review queue (S3-WEB-14, ADR-0014 C5).
 *
 * Our team reviews every course before it is listed. The screen is a queue of
 * what is waiting, and three things a reviewer can do with a row:
 *
 *   Preview  - opens a read-only preview of that course's lessons alone
 *              (S3-API-53), time-boxed, with a reason the school reads in its
 *              own audit trail, and goes to the lesson player. The reviewer
 *              sees what a learner sees, the school sees that they looked, and
 *              nothing else of the school is opened. Only while the review is
 *              waiting: a decided one is not previewed.
 *   Approve  - with a note if the reviewer wants the school to have one.
 *   Reject   - the note is required, because a rejection with no reason is a
 *              school guessing what to change.
 *
 * A 409 means the review is stale: the school changed the course after
 * offering it, or someone else decided it first. The screen refreshes the
 * queue rather than retrying, because the retry would decide something the
 * reviewer never saw.
 */
export interface ReviewsScreenProps {
  source: ReviewSource;
  /** Goes to the preview's player. Separate so a test can watch it. */
  onPreview: (preview: NetworkPreview, review: NetworkReview) => void;
  /**
   * The creator KYC queue (S4-WEB-14): a creator's KYC state beside their
   * course. Absent, or refused for want of the creator_kyc cell, the row shows
   * the seller kind alone.
   */
  kyc?: CreatorKycSource | undefined;
  /** Goes to the creator's profile from their course. */
  onCreator?: ((entry: CreatorKycReview) => void) | undefined;
}

type Open =
  | { kind: 'preview'; review: NetworkReview }
  | { kind: 'approve'; review: NetworkReview }
  | { kind: 'reject'; review: NetworkReview };

type Tab = 'pending' | 'approved' | 'rejected';
const TABS: readonly Tab[] = ['pending', 'approved', 'rejected'];

type Seller = 'all' | SellerKind;
const SELLERS: readonly Seller[] = ['all', 'school', 'creator'];

export function ReviewsScreen({ source, onPreview, kyc, onCreator }: ReviewsScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [decision, setDecision] = useState<Tab>('pending');
  const [seller, setSeller] = useState<Seller>('all');
  // Undefined until asked; null when the caller may not read creator KYC.
  const [kycOf, setKycOf] = useState<Map<string, CreatorKycReview> | null | undefined>(undefined);
  const [reviews, setReviews] = useState<NetworkReview[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(
    (which: Tab, kind: Seller) => {
      const mine = ++token.current;
      setFailure(null);
      setReviews(null);
      source
        .queue(which, kind === 'all' ? undefined : kind)
        .then((rows) => {
          if (mine === token.current) setReviews(rows);
        })
        .catch((error: unknown) => {
          if (mine === token.current) setFailure(error instanceof ReviewError ? error.status : 0);
        });
    },
    [source],
  );

  useEffect(() => load(decision, seller), [load, decision, seller]);

  // The KYC states, once, and only when a creator's course is on screen.
  const hasCreator = (reviews ?? []).some((r) => r.sellerKind === 'creator');
  useEffect(() => {
    if (!kyc || !hasCreator || kycOf !== undefined) return;
    let live = true;
    kycByCreator(kyc)
      .then((map) => {
        if (live) setKycOf(map);
      })
      .catch(() => {
        if (live) setKycOf(null);
      });
    return () => {
      live = false;
    };
  }, [kyc, hasCreator, kycOf]);

  const status = reviewsStatus({
    t,
    decision,
    reviews,
    failure,
    roles: user.roles,
    onRetry: () => load(decision, seller),
  });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="reviews">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.reviews.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.reviews.lead}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t.reviews.filterLabel} className="flex flex-wrap gap-2">
          {TABS.map((tab) => (
            <Button
              key={tab}
              role="tab"
              aria-selected={decision === tab}
              variant={decision === tab ? 'default' : 'secondary'}
              size="sm"
              data-tab={tab}
              onClick={() => {
                setOpen(null);
                setMessage(null);
                setDecision(tab);
              }}
            >
              {t.reviews.tabs[tab]}
            </Button>
          ))}
        </div>
        {/* Who is selling (S4-WEB-14): a school, an independent creator, or both. */}
        <div
          role="tablist"
          aria-label={t.reviews.sellerFilterLabel}
          className="flex rounded-pill border border-border bg-card p-0.5"
        >
          {SELLERS.map((kind) => (
            <Button
              key={kind}
              role="tab"
              aria-selected={seller === kind}
              variant={seller === kind ? 'default' : 'ghost'}
              size="sm"
              data-seller={kind}
              onClick={() => {
                setOpen(null);
                setMessage(null);
                setSeller(kind);
              }}
            >
              {t.reviews.sellerTabs[kind]}
            </Button>
          ))}
        </div>
      </div>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="review-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="reviews">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i}>
                <Card pad="default" className="flex flex-col gap-2">
                  <Skeleton style={{ width: '45%', height: 18 }} />
                  <Skeleton style={{ width: '30%', height: 14 }} />
                  <span className="flex justify-end gap-2">
                    <Skeleton style={{ width: 110, height: 32 }} />
                    <Skeleton style={{ width: 90, height: 32 }} />
                  </span>
                </Card>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.reviews.title}>
          {(reviews ?? []).map((review, index) => (
            <motion.li
              key={review.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
              data-review={review.id}
            >
              <ReviewRow
                review={review}
                t={t}
                canDecide={review.decision === 'pending'}
                kyc={review.sellerKind === 'creator' && kycOf ? kycOf.get(review.sellerTenantId) : undefined}
                onCreator={onCreator}
                onOpen={(kind) => {
                  setMessage(null);
                  setOpen({ kind, review });
                }}
              />
              <AnimatePresence initial={false}>
                {open && open.review.id === review.id ? (
                  <motion.div
                    key={open.kind}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    {open.kind === 'preview' ? (
                      <PreviewForm
                        review={review}
                        source={source}
                        t={t}
                        onCancel={() => setOpen(null)}
                        onOpened={(preview) => {
                          setOpen(null);
                          onPreview(preview, review);
                        }}
                        onStale={() => {
                          setOpen(null);
                          setMessage(t.reviews.previewClosed);
                          load(decision, seller);
                        }}
                      />
                    ) : (
                      <DecisionForm
                        kind={open.kind}
                        review={review}
                        source={source}
                        t={t}
                        onCancel={() => setOpen(null)}
                        onDecided={(outcome) => {
                          setOpen(null);
                          setMessage(outcome === 'stale' ? t.reviews.stale : t.reviews.decided[outcome]);
                          load(decision, seller);
                        }}
                      />
                    )}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.li>
          ))}
        </ul>
      </Screen>
    </div>
  );
}

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

function ReviewRow({
  review,
  t,
  canDecide,
  kyc,
  onCreator,
  onOpen,
}: {
  review: NetworkReview;
  t: Strings;
  canDecide: boolean;
  kyc?: CreatorKycReview | undefined;
  onCreator?: ((entry: CreatorKycReview) => void) | undefined;
  onOpen: (kind: Open['kind']) => void;
}) {
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-2">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <CardTitle>{review.courseTitle}</CardTitle>
          <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
            {t.reviews.seller(review.sellerName)}
            {review.sellerKind === 'creator' ? (
              <Badge tone="read" data-part="seller-kind">
                {t.reviews.creatorBadge}
              </Badge>
            ) : null}
            {kyc ? (
              <Badge tone={KYC_TONE[kyc.state]} data-part="creator-kyc" title={t.reviews.kycHint}>
                {t.reviews.kyc(t.creators.states[kyc.state])}
              </Badge>
            ) : null}
            {kyc && onCreator ? (
              <Button variant="link" size="sm" className="h-auto px-0" data-part="open-creator" onClick={() => onCreator(kyc)}>
                {t.reviews.openCreator}
              </Button>
            ) : null}
          </span>
        </span>
        <Badge tone={TONE[review.decision]} data-part="decision">
          {t.reviews.tabs[review.decision === 'superseded' ? 'rejected' : review.decision]}
        </Badge>
      </header>
      <p className="m-0 text-meta tabular-nums text-muted-foreground">
        {t.reviews.meta(review.lessonCount, review.revision)} ·{' '}
        {t.reviews.submitted(review.submittedBy, day(review.submittedAt))}
      </p>
      {review.decidedAt ? (
        <p className="m-0 text-meta tabular-nums text-muted-foreground">
          {t.reviews.decidedBy(review.decidedBy ?? '', day(review.decidedAt))}
        </p>
      ) : null}
      {review.note ? (
        <blockquote
          className="m-0 rounded-chip border border-border bg-muted p-3 text-body text-foreground"
          data-part="review-note"
        >
          <span className="block text-meta font-semibold text-muted-foreground">{t.reviews.noteIs}</span>
          {review.note}
        </blockquote>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        {canDecide ? (
          <>
            <Button variant="secondary" size="sm" data-part="preview" onClick={() => onOpen('preview')}>
              {t.reviews.preview}
            </Button>
            <Button variant="destructive" size="sm" data-part="reject" onClick={() => onOpen('reject')}>
              {t.reviews.reject}
            </Button>
            <Button size="sm" data-part="approve" onClick={() => onOpen('approve')}>
              {t.reviews.approve}
            </Button>
          </>
        ) : null}
      </span>
    </Card>
  );
}

const TONE: Record<ReviewDecision, 'paid' | 'pending' | 'highRisk' | 'skipped'> = {
  pending: 'pending',
  approved: 'paid',
  rejected: 'highRisk',
  superseded: 'skipped',
};

/**
 * The reason, and a time box.
 *
 * The reason is pre-filled with what is true (which course, which revision)
 * and stays editable, because it is a sentence the school reads. Eight
 * characters is the API's own floor, checked here so the refusal is plain. A
 * 409 is a review no longer waiting - decided, withdrawn or changed - and the
 * queue is refreshed rather than the preview retried.
 */
export function PreviewForm({
  review,
  source,
  t,
  onCancel,
  onOpened,
  onStale,
}: {
  review: NetworkReview;
  source: ReviewSource;
  t: Strings;
  onCancel: () => void;
  onOpened: (preview: NetworkPreview) => void;
  onStale: () => void;
}) {
  const [reason, setReason] = useState(t.reviews.previewReason(review.courseTitle, review.revision));
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    if (reason.trim().length < 8) {
      setRefused(t.reviews.previewReasonShort);
      return;
    }
    if (isOffline()) {
      setRefused(t.reviews.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onOpened(await source.preview(review.id, reason.trim(), PREVIEW_MINUTES));
    } catch (error) {
      if (error instanceof ReviewError && error.status === 409) {
        onStale();
        return;
      }
      setRefused(
        error instanceof ReviewError && error.status === 0 ? t.reviews.offlineAction : t.reviews.previewFailed,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-2 flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form="preview">
      <h2 className="cos-type-section-label m-0">{t.reviews.previewTitle(review.courseTitle)}</h2>
      <p className="cos-type-body m-0">{t.reviews.previewLead(PREVIEW_MINUTES)}</p>
      <Label htmlFor={`reason-${review.id}`}>{t.reviews.previewReasonLabel}</Label>
      <Textarea
        id={`reason-${review.id}`}
        rows={2}
        value={reason}
        maxLength={500}
        data-field="reason"
        onChange={(e) => setReason(e.target.value)}
      />
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.reviews.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="open-preview" onClick={() => void submit()}>
          {busy ? t.reviews.previewOpening : t.reviews.previewOpen}
        </Button>
      </span>
    </section>
  );
}

/**
 * Approve (note optional) or reject (note required).
 *
 * The rejection's note is checked here before anything is sent, and the API
 * checks it again: the first is so nobody waits for a round trip to be told,
 * the second is so nobody can skip the first.
 */
export function DecisionForm({
  kind,
  review,
  source,
  t,
  onCancel,
  onDecided,
}: {
  kind: 'approve' | 'reject';
  review: NetworkReview;
  source: ReviewSource;
  t: Strings;
  onCancel: () => void;
  onDecided: (outcome: 'approved' | 'rejected' | 'stale') => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const rejecting = kind === 'reject';

  const submit = async () => {
    const text = note.trim();
    if (rejecting && text.length < NOTE_MIN) {
      setRefused(t.reviews.noteRequired);
      return;
    }
    if (isOffline()) {
      setRefused(t.reviews.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      if (rejecting) await source.reject(review.id, text);
      else await source.approve(review.id, text || undefined);
      onDecided(rejecting ? 'rejected' : 'approved');
    } catch (error) {
      if (error instanceof ReviewError && error.status === 409) {
        onDecided('stale');
      } else if (error instanceof ReviewError && error.status === 0) {
        setRefused(t.reviews.offlineAction);
      } else if (error instanceof ReviewError && error.status === 422 && rejecting) {
        setRefused(t.reviews.noteRequired);
      } else {
        setRefused(t.reviews.decideFailed);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-2 flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form={kind}>
      <h2 className="cos-type-section-label m-0">
        {rejecting ? t.reviews.rejectTitle(review.courseTitle) : t.reviews.approveTitle(review.courseTitle)}
      </h2>
      <Label htmlFor={`note-${review.id}`}>
        {rejecting ? t.reviews.rejectNoteLabel : t.reviews.approveNoteLabel}
      </Label>
      <Textarea
        id={`note-${review.id}`}
        rows={3}
        value={note}
        maxLength={1000}
        required={rejecting}
        aria-invalid={refused && rejecting ? true : undefined}
        data-field="note"
        onChange={(e) => setNote(e.target.value)}
      />
      <span className="text-meta text-muted-foreground">
        {rejecting ? t.reviews.rejectNoteHint : t.reviews.approveNoteHint}
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.reviews.cancel}
        </Button>
        <Button
          size="sm"
          variant={rejecting ? 'destructive' : 'default'}
          disabled={busy}
          data-part="confirm"
          onClick={() => void submit()}
        >
          {rejecting
            ? busy
              ? t.reviews.rejecting
              : t.reviews.confirmReject
            : busy
              ? t.reviews.approving
              : t.reviews.confirmApprove}
        </Button>
      </span>
    </section>
  );
}

/** All five states, from what the load produced. */
export function reviewsStatus({
  t,
  decision,
  reviews,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  decision: Tab;
  reviews: NetworkReview[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.reviews.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.reviews.offline : t.reviews.failed,
      wrote: 'nothing',
      traceId: `reviews-${failure}`,
      onRetry,
    };
  }
  if (reviews === null) return { kind: 'loading' };
  if (reviews.length === 0) {
    return {
      kind: 'empty',
      what: t.reviews.emptyWhat[decision],
      action: t.reviews.emptyAction,
    };
  }
  return { kind: 'ready' };
}
