'use client';

/**
 * The Shorts feed (S4-PUB-11, ADR-0024): one vertical clip per screen, a swipe
 * or a scroll to the next. The clip on screen plays, muted until the viewer
 * taps; the others show their thumbnail and hold no stream. Each playback URL
 * is short-lived and asked for when its clip comes on screen, so a short taken
 * off the feed stops playing for everybody at once.
 *
 * hls.js wherever Media Source Extensions exist, the browser's own player
 * elsewhere (S4-WEB-22).
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, ChevronUp, Flag, Loader2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { postJson } from '../auth/client.ts';
import type { Locale, Strings } from '../i18n.ts';
import { stringsFor } from '../i18n.ts';
import { loadHls, preferHlsJs, type HlsInstance } from '../learning/hls.ts';
import { cn } from '../lib/cn.ts';
import type { FeedPage, FeedShort } from '../market.ts';
import { rupees } from '../market.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { REPORT_REASONS } from './bff.ts';

const thumbSrc = (s: FeedShort) => `/shorts/${s.id}/thumbnail?v=${encodeURIComponent(s.thumbnailVersion)}`;

export function ShortsFeed({ initial, locale, signedIn, startId }: { initial: FeedPage; locale: Locale; signedIn: boolean; startId?: string | null }) {
  const t = stringsFor(locale);
  const [items, setItems] = useState<FeedShort[]>(initial.items);
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reporting, setReporting] = useState<FeedShort | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const slides = useRef<(HTMLElement | null)[]>([]);

  // Which slide is on screen: the one most in view.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return undefined;
    const seen = new Map<Element, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target, e.intersectionRatio);
        let best = -1;
        let ratio = 0;
        slides.current.forEach((el, i) => {
          const r = el ? (seen.get(el) ?? 0) : 0;
          if (r > ratio) {
            ratio = r;
            best = i;
          }
        });
        if (best >= 0 && ratio >= 0.6) setActive(best);
      },
      { root, threshold: [0, 0.6, 1] },
    );
    slides.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [items.length]);

  // A link to one short opens on it.
  useEffect(() => {
    if (!startId) return;
    const i = items.findIndex((s) => s.id === startId);
    if (i > 0) slides.current[i]?.scrollIntoView({ block: 'start' });
    // Once, on arrival.
  }, []);

  // More, before the viewer reaches the end.
  useEffect(() => {
    if (!cursor || loadingMore || active < items.length - 3) return;
    setLoadingMore(true);
    void fetch(`/api/shorts?cursor=${encodeURIComponent(cursor)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as FeedPage) : null))
      .then((page) => {
        if (page) {
          setItems((now) => [...now, ...page.items.filter((p) => !now.some((n) => n.id === p.id))]);
          setCursor(page.nextCursor);
        }
      })
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  }, [active, cursor, items.length, loadingMore]);

  const go = useCallback((delta: number) => {
    const next = Math.min(Math.max(0, active + delta), items.length - 1);
    slides.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [active, items.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [role="dialog"]')) return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        go(-1);
      } else if (e.key === 'm') setMuted((m) => !m);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  return (
    <div className="relative" data-view="shorts-feed">
      <div
        ref={scroller}
        className="mx-auto h-[calc(100dvh-4.5rem)] snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((s, i) => (
          <section
            key={s.id}
            ref={(el) => {
              slides.current[i] = el;
            }}
            aria-label={s.caption}
            className="flex h-full snap-start snap-always items-center justify-center py-3"
            data-short={s.id}
          >
            <Slide s={s} t={t} active={i === active} near={Math.abs(i - active) <= 1} muted={muted} onMute={setMuted} onReport={() => setReporting(s)} />
          </section>
        ))}
        {loadingMore ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
          </div>
        ) : null}
      </div>
      <div className="pointer-events-none absolute right-6 top-1/2 hidden -translate-y-1/2 flex-col gap-3 lg:flex">
        <Button variant="outline" size="icon" className="pointer-events-auto rounded-full bg-card shadow-soft" onClick={() => go(-1)} disabled={active === 0} aria-label={t.shortsPrevious}>
          <ChevronUp aria-hidden="true" />
        </Button>
        <Button variant="outline" size="icon" className="pointer-events-auto rounded-full bg-card shadow-soft" onClick={() => go(1)} disabled={active >= items.length - 1} aria-label={t.shortsNext}>
          <ChevronDown aria-hidden="true" />
        </Button>
      </div>
      <ReportDialog t={t} short={reporting} signedIn={signedIn} onClose={() => setReporting(null)} />
    </div>
  );
}

function Slide({
  s,
  t,
  active,
  near,
  muted,
  onMute,
  onReport,
}: {
  s: FeedShort;
  t: Strings;
  active: boolean;
  near: boolean;
  muted: boolean;
  onMute: (m: boolean) => void;
  onReport: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const reduce = useReducedMotion();

  // The stream exists only while this clip is on screen.
  useEffect(() => {
    const el = video.current;
    if (!active || !el) return undefined;
    let alive = true;
    let hls: HlsInstance | null = null;
    setReady(false);
    setFailed(false);
    setPaused(false);
    void fetch(`/api/shorts/${s.id}/playback`, { cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()) as { url: string }).url : null))
      .then(async (url) => {
        if (!alive) return;
        if (!url) return setFailed(true);
        if (preferHlsJs()) {
          const Hls = await loadHls().catch(() => null);
          if (!alive) return;
          if (!Hls || !Hls.isSupported()) return setFailed(true);
          hls = new Hls({ enableWorker: true });
          hls.attachMedia(el);
          hls.loadSource(url);
        } else {
          el.src = url;
        }
        el.loop = true;
        void el.play().catch(() => setPaused(true));
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      hls?.destroy();
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  }, [active, s.id]);

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (muted) {
      onMute(false);
      if (el.paused) void el.play();
      return;
    }
    if (el.paused) {
      void el.play();
      setPaused(false);
    } else {
      el.pause();
      setPaused(true);
    }
  };

  const initial = s.seller.name.trim().charAt(0).toUpperCase();
  return (
    <div className="relative h-full max-h-[880px] w-auto max-w-full overflow-hidden rounded-[28px] bg-ink shadow-card [aspect-ratio:9/16]">
      {near ? <img src={thumbSrc(s)} alt="" className={cn('absolute inset-0 size-full object-cover transition-opacity duration-300', ready && 'opacity-0')} /> : null}
      <video
        ref={video}
        className="absolute inset-0 size-full object-cover"
        playsInline
        muted={muted}
        preload="none"
        onPlaying={() => setReady(true)}
        onError={() => active && setFailed(true)}
        onClick={toggle}
      />
      {/* What a tap does, said once. */}
      <AnimatePresence>
        {active && muted && ready ? (
          <motion.button
            type="button"
            onClick={toggle}
            initial={reduce ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/55 px-3.5 py-2 text-sm font-semibold text-white backdrop-blur-sm"
          >
            <VolumeX className="size-4" aria-hidden="true" /> {t.shortsTapUnmute}
          </motion.button>
        ) : null}
      </AnimatePresence>
      {active && paused && !failed ? (
        <button type="button" onClick={toggle} className="absolute inset-0 flex items-center justify-center" aria-label={t.shortsPlay}>
          <span className="flex size-16 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
            <Play className="size-8" aria-hidden="true" />
          </span>
        </button>
      ) : null}
      {active && !ready && !failed && !paused ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-9 animate-spin text-white/85" aria-hidden="true" />
        </span>
      ) : null}
      {failed ? (
        <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-2xl bg-black/60 p-4 text-center text-sm text-white" role="status">
          {t.shortsPlayFailed}
        </p>
      ) : null}

      <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-3">
        <button
          type="button"
          onClick={() => onMute(!muted)}
          className="flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/60"
          aria-label={muted ? t.shortsUnmute : t.shortsMute}
          aria-pressed={!muted}
        >
          {muted ? <VolumeX className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={toggle}
          className="flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/60"
          aria-label={paused ? t.shortsPlay : t.shortsPause}
        >
          {paused ? <Play className="size-5" aria-hidden="true" /> : <Pause className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={onReport}
          className="flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/60"
          aria-label={t.shortsReport}
          data-action="report-short"
        >
          <Flag className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-5 pt-16 text-white">
        <a href={s.seller.slug ? `/creators/${s.seller.slug}` : undefined} className="flex w-fit items-center gap-2.5">
          <span className="relative flex size-10 items-center justify-center overflow-hidden rounded-full bg-cta text-base font-extrabold text-cta-foreground ring-2 ring-white/70">
            {initial}
            {s.seller.slug && s.seller.photoVersion ? (
              <img
                src={`/creators/${s.seller.slug}/photo?v=${encodeURIComponent(s.seller.photoVersion)}`}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            ) : null}
          </span>
          <span className="text-sm font-bold">{s.seller.name}</span>
        </a>
        <p className="mt-3 line-clamp-3 text-[15px] font-semibold leading-snug">{s.caption}</p>
        {s.course ? (
          <a
            href={`/courses/${s.course.slug}`}
            className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white/95 px-4 py-3 text-ink shadow-soft transition hover:bg-white"
            data-action="view-course"
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{s.course.title}</span>
              <span className="text-xs text-muted-foreground">{rupees(s.course.totalPaise)}</span>
            </span>
            <span className="shrink-0 rounded-full bg-cta px-3 py-1.5 text-xs font-bold text-cta-foreground">{t.shortsViewCourse}</span>
          </a>
        ) : null}
      </div>
    </div>
  );
}

function ReportDialog({ t, short, signedIn, onClose }: { t: Strings; short: FeedShort | null; signedIn: boolean; onClose: () => void }) {
  const [reason, setReason] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'sent' | 'already' | 'failed' | null>(null);
  useEffect(() => {
    setReason('');
    setResult(null);
  }, [short?.id]);

  const send = async () => {
    if (!short || !reason) return;
    setBusy(true);
    const r = await postJson(`/api/shorts/${short.id}/report`, { reason });
    setBusy(false);
    if (r.ok) setResult('sent');
    else if (r.error === ('conflict' as string)) setResult('already');
    else if (r.error === 'expired') window.location.assign(`/sign-in?next=${encodeURIComponent(`/shorts?start=${short.id}`)}`);
    else setResult('failed');
  };

  return (
    <Dialog open={short !== null} onOpenChange={(o) => (o ? undefined : onClose())} title={t.shortsReportTitle} description={t.shortsReportBody} closeLabel={t.shortsClose}>
      {!signedIn ? (
        <div className="grid gap-4">
          <p className="text-sm">{t.shortsReportSignIn}</p>
          <Button asChild>
            <a href={`/sign-in?next=${encodeURIComponent(`/shorts?start=${short?.id ?? ''}`)}`}>{t.signIn}</a>
          </Button>
        </div>
      ) : result === 'sent' || result === 'already' ? (
        <Alert tone="success">{result === 'sent' ? t.shortsReportSent : t.shortsReportAlready}</Alert>
      ) : (
        <div className="grid gap-4">
          {result === 'failed' ? <Alert>{t.shortsReportFailed}</Alert> : null}
          <div role="radiogroup" aria-label={t.shortsReportTitle} className="grid gap-2">
            {REPORT_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={reason === r}
                onClick={() => setReason(r)}
                className={cn(
                  'rounded-[14px] border px-4 py-3 text-left text-sm font-semibold transition-colors',
                  reason === r ? 'border-primary bg-secondary' : 'hover:border-primary/40 hover:bg-accent',
                )}
              >
                {t.shortsReasons[r]}
              </button>
            ))}
          </div>
          <Button onClick={() => void send()} disabled={!reason || busy} data-action="send-report">
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Flag aria-hidden="true" />}
            {t.shortsReportSend}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
