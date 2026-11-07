import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Clapperboard, Flag, Play, XCircle } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { ShortsReviewStrings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { canPlayHls, loadHlsJs, type HlsInstance, type HlsLoader } from '../lms/hls.js';
import { REASON_MIN, ShortsError } from './shorts.source.js';
import type { PlatformShort, ShortStatus, ShortsSource } from './shorts.source.js';

/**
 * The platform's shorts queue (S4-WEB-21, ADR-0024).
 *
 * Every short is watched before it reaches the feed, because children watch
 * the feed. A reviewer sees the clip as a learner will - vertical, with its
 * thumbnail and caption - and approves it, or rejects it with a reason the
 * creator reads. A live short with reports can be taken down, which closes
 * them. A 409 is a short that moved under the reviewer (decided by someone
 * else, or withdrawn); the list is refreshed rather than the action retried.
 */
export interface ShortsReviewScreenProps {
  source: ShortsSource;
  /** For a test: how HLS reaches the element. */
  loadHls?: HlsLoader;
}

type Tab = 'pending' | 'listed' | 'rejected' | 'delisted';
const TABS: readonly Tab[] = ['pending', 'listed', 'rejected', 'delisted'];
type Open = { kind: 'reject' | 'delist'; short: PlatformShort };
type Counts = Partial<Record<Tab, number>> & { reports?: number };

export function ShortsReviewScreen({ source, loadHls = loadHlsJs }: ShortsReviewScreenProps) {
  const t = useStrings().shorts;
  const { user } = useTenant();
  const [tab, setTab] = useState<Tab>('pending');
  const [shorts, setShorts] = useState<PlatformShort[] | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [watching, setWatching] = useState<PlatformShort | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(
    (which: Tab) => {
      const mine = ++token.current;
      setFailure(null);
      setShorts(null);
      source
        .queue(which)
        .then((rows) => {
          if (mine === token.current) setShorts(rows);
        })
        .catch((error: unknown) => {
          if (mine === token.current) setFailure(error instanceof ShortsError ? error.status : 0);
        });
      // The headline numbers, each its own read; a failed one reads "Unavailable".
      void Promise.all(
        (['pending', 'listed', 'rejected'] as const).map((s) =>
          source.queue(s).then(
            (rows) => [s, rows] as const,
            () => [s, null] as const,
          ),
        ),
      ).then((all) => {
        if (mine !== token.current) return;
        const next: Counts = {};
        for (const [s, rows] of all) {
          if (rows) next[s] = rows.length;
          if (s === 'listed' && rows) next.reports = rows.reduce((n, r) => n + r.openReports, 0);
        }
        setCounts(next);
      });
    },
    [source],
  );

  useEffect(() => load(tab), [load, tab]);

  const approve = async (short: PlatformShort) => {
    if (isOffline()) return setMessage(t.offlineAction);
    setBusy(short.id);
    try {
      await source.approve(short.id);
      setMessage(t.done.approved);
    } catch (error) {
      setMessage(error instanceof ShortsError && error.status === 409 ? t.stale : error instanceof ShortsError && error.status === 0 ? t.offlineAction : t.decideFailed);
    } finally {
      setBusy(null);
      load(tab);
    }
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `shorts-${failure}`, onRetry: () => load(tab) }
        : shorts === null
          ? { kind: 'loading' }
          : shorts.length === 0
            ? { kind: 'empty', what: t.emptyWhat[tab], action: t.emptyAction }
            : { kind: 'ready' };

  const count = (n: number | undefined) => (n === undefined ? null : String(n));

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="shorts-review">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
      </header>

      {failure === 403 ? null : (
        <StatRow>
          <StatCard label={t.stats.pending} value={count(counts.pending)} icon={<Clapperboard />} tint="amber" />
          <StatCard label={t.stats.live} value={count(counts.listed)} icon={<CheckCircle2 />} tint="green" />
          <StatCard label={t.stats.reports} value={count(counts.reports)} icon={<Flag />} tint="rose" />
          <StatCard label={t.stats.rejected} value={count(counts.rejected)} icon={<XCircle />} tint="purple" />
        </StatRow>
      )}

      <div role="tablist" aria-label={t.filterLabel} className="flex flex-wrap gap-2">
        {TABS.map((x) => (
          <Button
            key={x}
            role="tab"
            aria-selected={tab === x}
            variant={tab === x ? 'default' : 'secondary'}
            size="sm"
            data-tab={x}
            onClick={() => {
              setOpen(null);
              setMessage(null);
              setTab(x);
            }}
          >
            {t.tabs[x]}
          </Button>
        ))}
      </div>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="shorts-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className="m-0 grid list-none gap-[var(--cos-space-base)] p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]" aria-hidden="true">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i}>
                <Card pad="default" className="flex gap-4">
                  <Skeleton width={110} height={196} />
                  <span className="flex flex-1 flex-col gap-2">
                    <Skeleton width="80%" height={18} />
                    <Skeleton width="50%" height={14} />
                    <Skeleton width="60%" height={14} />
                  </span>
                </Card>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="m-0 grid list-none gap-[var(--cos-space-base)] p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]" aria-label={t.title}>
          {(shorts ?? []).map((short, index) => (
            <motion.li
              key={short.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
              data-short={short.id}
            >
              <ShortCard
                short={short}
                t={t}
                source={source}
                busy={busy === short.id}
                onWatch={() => setWatching(short)}
                onApprove={() => void approve(short)}
                onOpen={(kind) => {
                  setMessage(null);
                  setOpen({ kind, short });
                }}
              />
              <AnimatePresence initial={false}>
                {open && open.short.id === short.id ? (
                  <motion.div
                    key={open.kind}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <ReasonForm
                      kind={open.kind}
                      short={short}
                      source={source}
                      t={t}
                      onCancel={() => setOpen(null)}
                      onDone={(outcome) => {
                        setOpen(null);
                        setMessage(outcome === 'stale' ? t.stale : t.done[outcome]);
                        load(tab);
                      }}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.li>
          ))}
        </ul>
      </Screen>

      <Dialog open={watching !== null} onOpenChange={(o) => (o ? undefined : setWatching(null))}>
        <DialogContent className="max-w-sm">
          {watching ? (
            <>
              <DialogHeader>
                <DialogTitle>{watching.caption}</DialogTitle>
                <DialogDescription>{t.by(watching.sellerName)}</DialogDescription>
              </DialogHeader>
              <Watch short={watching} source={source} t={t} loadHls={loadHls} />
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

const TONE: Record<ShortStatus, 'paid' | 'pending' | 'highRisk' | 'skipped'> = {
  pending: 'pending',
  listed: 'paid',
  rejected: 'highRisk',
  delisted: 'highRisk',
  withdrawn: 'skipped',
};

function Thumb({ short, source, t }: { short: PlatformShort; source: ShortsSource; t: ShortsReviewStrings }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    source
      .thumbnail(short.id)
      .then((u) => {
        made = u;
        if (alive) setUrl(u);
        else if (u) URL.revokeObjectURL(u);
      })
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [short.id, source]);
  return (
    <span className="relative block aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-inner bg-muted" data-part="thumb">
      {url ? (
        <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
      ) : url === null ? (
        <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-meta text-muted-foreground">{t.noThumb}</span>
      ) : (
        <span className="absolute inset-0 animate-pulse bg-muted" />
      )}
      <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
        {t.length(short.durationSeconds)}
      </span>
    </span>
  );
}

function ShortCard({
  short,
  t,
  source,
  busy,
  onWatch,
  onApprove,
  onOpen,
}: {
  short: PlatformShort;
  t: ShortsReviewStrings;
  source: ShortsSource;
  busy: boolean;
  onWatch: () => void;
  onApprove: () => void;
  onOpen: (kind: 'reject' | 'delist') => void;
}) {
  return (
    <Card pad="default" className="flex min-w-0 gap-4" data-status={short.status}>
      <button type="button" onClick={onWatch} className="group relative shrink-0 rounded-inner focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40" aria-label={`${t.watch}: ${short.caption}`}>
        <Thumb short={short} source={source} t={t} />
        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex size-11 items-center justify-center rounded-full bg-white/90 text-foreground shadow-raised">
            <Play className="size-5" aria-hidden="true" />
          </span>
        </span>
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-start justify-between gap-2">
          <CardTitle className="line-clamp-3">{short.caption}</CardTitle>
          <Badge tone={TONE[short.status]} data-part="status">
            {t.tabs[short.status]}
          </Badge>
        </span>
        <span className="text-meta text-muted-foreground">{t.by(short.sellerName)}</span>
        <span className="text-meta text-muted-foreground">{short.courseTitle ? t.course(short.courseTitle) : t.noCourse}</span>
        {short.openReports > 0 ? (
          <span>
            <Badge tone="highRisk" data-part="reports">
              <Flag className="size-3.5" aria-hidden="true" /> {t.reports(short.openReports)}
            </Badge>
          </span>
        ) : null}
        <span className="text-meta tabular-nums text-muted-foreground">{t.submitted(short.submittedByLabel, day(short.submittedAt))}</span>
        {short.decidedAt ? (
          <span className="text-meta tabular-nums text-muted-foreground">{t.decided(short.decidedByLabel ?? '', day(short.decidedAt))}</span>
        ) : null}
        {short.reviewNote ? (
          <blockquote className="m-0 rounded-chip border border-border bg-muted p-2.5 text-body" data-part="reason">
            <span className="block text-meta font-semibold text-muted-foreground">{t.reasonIs}</span>
            {short.reviewNote}
          </blockquote>
        ) : null}
        <span className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" onClick={onWatch} data-part="watch">
            <Play className="size-4" aria-hidden="true" /> {t.watch}
          </Button>
          {short.status === 'pending' ? (
            <>
              <Button variant="destructive" size="sm" onClick={() => onOpen('reject')} data-part="reject">
                {t.reject}
              </Button>
              <Button size="sm" onClick={onApprove} disabled={busy} data-part="approve">
                {busy ? t.approving : t.approve}
              </Button>
            </>
          ) : null}
          {short.status === 'listed' ? (
            <Button variant="destructive" size="sm" onClick={() => onOpen('delist')} data-part="delist">
              {t.delist}
            </Button>
          ) : null}
        </span>
      </span>
    </Card>
  );
}

function ReasonForm({
  kind,
  short,
  source,
  t,
  onCancel,
  onDone,
}: {
  kind: 'reject' | 'delist';
  short: PlatformShort;
  source: ShortsSource;
  t: ShortsReviewStrings;
  onCancel: () => void;
  onDone: (outcome: 'rejected' | 'delisted' | 'stale') => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const rejecting = kind === 'reject';

  const submit = async () => {
    const text = reason.trim();
    if (text.length < REASON_MIN) return setRefused(t.reasonShort);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      if (rejecting) await source.reject(short.id, text);
      else await source.delist(short.id, text);
      onDone(rejecting ? 'rejected' : 'delisted');
    } catch (error) {
      if (error instanceof ShortsError && error.status === 409) onDone('stale');
      else if (error instanceof ShortsError && error.status === 0) setRefused(t.offlineAction);
      else if (error instanceof ShortsError && error.status === 400) setRefused(t.reasonShort);
      else setRefused(t.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-2 flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form={kind}>
      <h2 className="cos-type-section-label m-0">{rejecting ? t.rejectTitle(short.caption) : t.delistTitle(short.caption)}</h2>
      <Label htmlFor={`reason-${short.id}`}>{t.reasonLabel}</Label>
      <Textarea
        id={`reason-${short.id}`}
        rows={3}
        value={reason}
        maxLength={500}
        required
        aria-invalid={refused ? true : undefined}
        data-field="reason"
        onChange={(e) => setReason(e.target.value)}
      />
      <span className="text-meta text-muted-foreground">{t.reasonHint}</span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button size="sm" variant="destructive" disabled={busy} data-part="confirm" onClick={() => void submit()}>
          {rejecting ? (busy ? t.rejecting : t.confirmReject) : busy ? t.delisting : t.confirmDelist}
        </Button>
      </span>
    </section>
  );
}

/** The clip, vertical, from a signed URL: natively where the browser plays HLS, through hls.js elsewhere. */
function Watch({ short, source, t, loadHls }: { short: PlatformShort; source: ShortsSource; t: ShortsReviewStrings; loadHls: HlsLoader }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let hls: HlsInstance | null = null;
    let alive = true;
    void source
      .playback(short.id)
      .then(async (url) => {
        const el = video.current;
        if (!alive || !el) return;
        // hls.js wherever Media Source Extensions exist: newer Chrome answers
        // canPlayType for HLS yet fails some signed streams natively. The
        // browser's own player only where hls.js cannot run (iOS Safari).
        const Hls = await loadHls().catch(() => null);
        if (!alive) return;
        if (!Hls || !Hls.isSupported()) {
          if (canPlayHls()) el.src = url;
          else setFailed(true);
          return;
        }
        hls = new Hls();
        hls.loadSource(url);
        hls.attachMedia(el);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      hls?.destroy();
    };
  }, [short.id, source, loadHls]);
  return failed ? (
    <p className="m-0 text-body text-destructive" role="alert">
      {t.watchFailed}
    </p>
  ) : (
    <video ref={video} controls autoPlay playsInline className="mx-auto aspect-[9/16] max-h-[70vh] w-full rounded-inner bg-black" data-part="player" />
  );
}
