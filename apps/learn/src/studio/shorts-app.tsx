'use client';

/**
 * The studio's Shorts (S4-PUB-10, ADR-0024): the creator's vertical clips,
 * a "New short" dialog that checks the clip in the browser before a byte is
 * sent, and a short's page with its status, thumbnail and details.
 *
 * The clip goes from the browser straight to the video service at a
 * single-use address; nothing here holds it. Everything else goes through
 * /api/studio/shorts, where the creator's token lives.
 */
import { motion } from 'framer-motion';
import { ArrowLeft, Clapperboard, Film, ImageUp, Loader2, Plus, RefreshCw, Send, Smartphone, Undo2, UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { csrfToken, postForm, postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Textarea } from '../ui/input.tsx';
import { Reveal, useOnline } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { getJson } from './client.ts';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { StudioCourseCard } from './course.ts';
import type { ShortState, StudioShort } from './shorts-bff.ts';
import { SHORT_MAX_SECONDS } from './shorts-bff.ts';
import type { ShortsStrings } from './shorts-strings.ts';
import { shortsStrings } from './shorts-strings.ts';
import { studioStrings } from './strings.ts';
import { checkVideoFile, sendFile } from './upload.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

type Load<T> = { kind: 'loading' } | { kind: 'ok'; data: T } | { kind: 'state'; state: StudioStateKind };

const toSignIn = () => window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);

function useLoad<T>(path: string) {
  const online = useOnline();
  const [load, setLoad] = useState<Load<T>>({ kind: 'loading' });
  const fetchIt = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoad({ kind: 'loading' });
      const r = await getJson<T>(path);
      if (r.ok) {
        setLoad({ kind: 'ok', data: r.data });
        return r.data;
      }
      if (quiet) return null;
      if (r.error === 'expired') toSignIn();
      else setLoad({ kind: 'state', state: r.error === 'forbidden' ? 'learner' : r.error === 'offline' ? 'offline' : r.error === 'busy' ? 'busy' : 'error' });
      return null;
    },
    [path],
  );
  useEffect(() => {
    void fetchIt();
  }, [fetchIt]);
  useEffect(() => {
    if (online && load.kind === 'state' && load.state === 'offline') void fetchIt();
  }, [online, load, fetchIt]);
  return { load, setLoad, refetch: fetchIt, online };
}

const TONE: Record<ShortState, string> = {
  awaiting_upload: 'bg-muted text-foreground',
  processing: 'bg-highlight text-highlight-foreground',
  needs_fixing: 'bg-destructive/10 text-destructive',
  ready: 'bg-secondary text-secondary-foreground',
  in_review: 'bg-highlight text-highlight-foreground',
  live: 'bg-primary text-primary-foreground',
  rejected: 'bg-destructive/10 text-destructive',
  withdrawn: 'bg-muted text-foreground',
  delisted: 'bg-destructive/10 text-destructive',
};

export function StateChip({ ss, state, className }: { ss: ShortsStrings; state: ShortState; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-button px-2.5 py-1 text-xs font-bold', TONE[state], className)} data-state-chip={state}>
      {state === 'processing' ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
      {ss.stateLabel[state]}
    </span>
  );
}

const hasThumb = (s: StudioShort) => s.state !== 'awaiting_upload' && s.state !== 'processing' && !(s.state === 'needs_fixing' && s.problem === 'video_failed');

/** A vertical 9:16 frame: the thumbnail when there is one, a placeholder otherwise. */
function Poster({ ss, short, className, big = false, small = false }: { ss: ShortsStrings; short: StudioShort; className?: string; big?: boolean; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const show = hasThumb(short) && !failed;
  return (
    <div className={cn('relative aspect-[9/16] w-full overflow-hidden rounded-[22px] bg-gradient-to-br from-primary to-[var(--learn-deep,#0B5E37)] shadow-soft', className)}>
      {show ? (
        <img
          src={`/api/studio/shorts/${short.id}/thumbnail?v=${encodeURIComponent(short.thumbnailVersion)}`}
          alt=""
          className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white/90">
          {short.state === 'processing' ? <Loader2 className={cn('animate-spin', big ? 'size-10' : 'size-7')} aria-hidden="true" /> : <Film className={big ? 'size-10' : 'size-7'} aria-hidden="true" />}
          {small ? null : <span className={cn('font-semibold', big ? 'text-sm' : 'text-xs')}>{ss.stateLabel[short.state]}</span>}
        </div>
      )}
      {short.durationSeconds && !small ? (
        <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">{ss.seconds(short.durationSeconds)}</span>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ the list

interface ShortsPage {
  items: StudioShort[];
  total: number;
  page: number;
  pageSize: number;
  facets: { state: Record<string, number> };
}

export const SHORTS_SPEC: ListSpec = {
  pageSizes: [12, 24, 48],
  defaultPageSize: 12,
  defaultSort: { id: 'createdAt', desc: true },
  sorts: { createdAt: { asc: 'oldest', desc: 'newest' }, caption: { asc: 'caption_asc', desc: 'caption_desc' } },
  filters: ['states'],
};

/** The order of the state filter: what needs the creator first. */
const STATE_ORDER = ['needs_fixing', 'ready', 'in_review', 'live', 'rejected', 'processing', 'awaiting_upload', 'withdrawn', 'delisted'] as const;

const shortDay = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Asia/Kolkata' });
};

/**
 * The creator's shorts (S4-PUB-23): posters in a grid by default, or a table,
 * searched by caption or course, filtered by state (with counts), sorted by
 * date or caption, and paged by the server. While a clip is still on its way
 * through the video service, the page asks again every few seconds.
 */
export function ShortsApp() {
  const ss = shortsStrings();
  const [open, setOpen] = useState(false);
  const go = (x: StudioShort) => window.location.assign(`/studio/shorts/${x.id}`);

  const columns: Column<StudioShort>[] = [
    {
      id: 'caption',
      header: ss.colShort,
      accessorFn: (x) => x.caption,
      enableHiding: false,
      className: 'min-w-[260px]',
      cell: (c) => (
        <span className="flex items-center gap-3">
          <Poster ss={ss} short={c.row.original} small className="w-12 flex-none rounded-[12px] shadow-none" />
          <span className="line-clamp-2 font-semibold leading-snug">{c.row.original.caption}</span>
        </span>
      ),
    },
    { id: 'state', header: ss.colState, accessorFn: (x) => x.state, cell: (c) => <StateChip ss={ss} state={c.row.original.state} /> },
    {
      id: 'course',
      header: ss.colCourse,
      accessorFn: (x) => x.courseTitle,
      cell: (c) => <span className="text-sm text-muted-foreground">{c.row.original.courseTitle ?? '–'}</span>,
    },
    {
      id: 'length',
      header: ss.colLength,
      accessorFn: (x) => x.durationSeconds,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="tabular-nums">{c.row.original.durationSeconds ? ss.seconds(c.row.original.durationSeconds) : '–'}</span>,
    },
    {
      id: 'createdAt',
      header: ss.colCreated,
      accessorFn: (x) => x.createdAt,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="tabular-nums text-muted-foreground">{shortDay(c.row.original.createdAt)}</span>,
    },
  ];

  const tile = (short: StudioShort) => (
    <a
      href={`/studio/shorts/${short.id}`}
      className="group block rounded-[24px] p-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25"
      data-short={short.id}
    >
      <Poster ss={ss} short={short} className="transition-transform group-hover:scale-[1.01]" />
      <div className="px-1 pb-1 pt-3">
        <StateChip ss={ss} state={short.state} />
        <p className="mt-2 line-clamp-2 text-sm font-bold leading-snug">{short.caption}</p>
        {short.courseTitle ? <p className="mt-1 truncate text-xs text-muted-foreground">{short.courseTitle}</p> : null}
      </div>
    </a>
  );

  return (
    <div data-view="shorts">
      <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] font-extrabold leading-tight tracking-tight">{ss.title}</h1>
          <p className="mt-2 max-w-2xl text-pretty text-muted-foreground">{ss.body}</p>
        </div>
        <Button onClick={() => setOpen(true)} data-action="new-short">
          <Plus aria-hidden="true" />
          {ss.newShort}
        </Button>
      </div>
      <DataTable<StudioShort, ShortsPage>
        id="studio-shorts"
        url="/api/studio/shorts"
        label={ss.title}
        spec={SHORTS_SPEC}
        columns={columns}
        rowId={(x) => x.id}
        onRow={go}
        searchPlaceholder={ss.search}
        facets={[
          {
            name: 'states',
            title: ss.colState,
            options: STATE_ORDER.map((k) => ({ value: k, label: ss.stateLabel[k] ?? k })),
            counts: (p) => p.facets.state,
          },
        ]}
        tile={tile}
        tileGrid="grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
        tileSkeleton={
          <div>
            <Skeleton className="aspect-[9/16] w-full rounded-[22px]" />
            <Skeleton className="mt-3 h-4 w-3/4" />
          </div>
        }
        card={(x) => (
          <span className="flex items-center gap-3">
            <Poster ss={ss} short={x} small className="w-14 flex-none rounded-[12px] shadow-none" />
            <span className="grid min-w-0 gap-1">
              <span className="line-clamp-2 font-semibold leading-snug">{x.caption}</span>
              <StateChip ss={ss} state={x.state} className="w-fit" />
            </span>
          </span>
        )}
        refetchEvery={(p) => (p.items.some((x) => x.state === 'processing' || x.state === 'awaiting_upload') ? 5000 : false)}
        empty={{
          title: ss.emptyTitle,
          body: ss.emptyBody,
          view: (
            <div className="flex flex-col items-center px-6 py-14 text-center" data-state="empty">
              <span className="flex size-16 items-center justify-center rounded-[22px] bg-secondary text-secondary-foreground">
                <Smartphone className="size-8" aria-hidden="true" />
              </span>
              <h2 className="mt-5 text-xl font-extrabold tracking-tight">{ss.emptyTitle}</h2>
              <p className="mt-2 max-w-md text-pretty text-muted-foreground">{ss.emptyBody}</p>
              <Button className="mt-6" onClick={() => setOpen(true)}>
                <Plus aria-hidden="true" />
                {ss.newShort}
              </Button>
            </div>
          ),
        }}
        signInHref="/sign-in?as=teacher&next=%2Fstudio%2Fshorts"
      />
      <NewShortDialog ss={ss} open={open} onOpenChange={setOpen} />
    </div>
  );
}

// -------------------------------------------------------------- new short

interface Probe {
  seconds: number;
  width: number;
  height: number;
}

/** The clip's length and shape, read by the browser's own player. */
function probeVideo(file: File, timeoutMs = 15000): Promise<Probe | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const done = (value: Probe | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    video.preload = 'metadata';
    video.muted = true;
    const answer = () => done(video.videoWidth > 0 ? { seconds: video.duration, width: video.videoWidth, height: video.videoHeight } : null);
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) return answer();
      // A recording that never wrote its length (a browser's own WebM, some
      // screen recorders) reports Infinity until the player reaches the end:
      // seek far past it, and the real length arrives with the seek.
      video.ondurationchange = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.ondurationchange = null;
          answer();
        }
      };
      video.currentTime = 1e7;
    };
    video.onerror = () => done(null);
    video.src = url;
  });
}

function NewShortDialog({ ss, open, onOpenChange }: { ss: ShortsStrings; open: boolean; onOpenChange: (open: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [caption, setCaption] = useState('');
  const [courseId, setCourseId] = useState('none');
  const [courses, setCourses] = useState<StudioCourseCard[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const abort = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    void getJson<{ items: StudioCourseCard[] }>('/api/studio/courses?pageSize=100&sort=title_asc').then((r) => {
      if (r.ok) setCourses(r.data.items);
    });
  }, [open]);
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const reset = () => {
    abort.current?.();
    setFile(null);
    setPreview(null);
    setProbe(null);
    setFileError(null);
    setCaption('');
    setCourseId('none');
    setProgress(null);
    setError(null);
    setCaptionError(null);
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    setFileError(null);
    setProbe(null);
    setFile(null);
    if (checkVideoFile(f)) {
      setFileError(ss.notVideo);
      return;
    }
    setReading(true);
    const p = await probeVideo(f);
    setReading(false);
    if (!p) return setFileError(ss.notVideo);
    if (p.height <= p.width) return setFileError(ss.notVertical);
    if (p.seconds > SHORT_MAX_SECONDS + 0.5) return setFileError(ss.tooLong(ss.seconds(p.seconds)));
    setFile(f);
    setProbe(p);
    setPreview(URL.createObjectURL(f));
  };

  const upload = async () => {
    if (!file || !probe) return;
    if (!caption.trim()) {
      setCaptionError(ss.required);
      return;
    }
    setCaptionError(null);
    setError(null);
    setProgress(0);
    const r = await postJson<{ short: StudioShort; uploadUrl: string }>('/api/studio/shorts', {
      caption: caption.trim(),
      durationSeconds: probe.seconds,
      courseId: courseId === 'none' ? null : courseId,
    });
    if (!r.ok) {
      setProgress(null);
      if (r.error === 'expired') return toSignIn();
      setError(ss.err[r.error === ('videoDown' as string) ? 'videoDown' : r.error] ?? ss.err['server'] ?? '');
      return;
    }
    const send = sendFile(r.data.uploadUrl, file, setProgress);
    abort.current = send.abort;
    const end = await send.done;
    abort.current = null;
    if (end === 'sent') {
      window.location.assign(`/studio/shorts/${r.data.short.id}`);
      return;
    }
    setProgress(null);
    if (end !== 'aborted') setError(end === 'offline' ? ss.err['offline'] ?? '' : ss.uploadFailed);
  };

  const sending = progress !== null;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title={ss.newTitle}
      description={ss.newBody}
      closeLabel={ss.cancel}
      className="sm:max-w-2xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={sending}>
            {ss.cancel}
          </Button>
          <Button onClick={() => void upload()} disabled={!file || sending} data-action="upload-short">
            {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
            {sending ? ss.uploading(progress ?? 0) : ss.upload}
          </Button>
        </div>
      }
    >
      <div className="grid gap-6 sm:grid-cols-[180px_minmax(0,1fr)]">
        <div>
          <input ref={input} type="file" accept="video/*" className="sr-only" id="short-file" onChange={(e) => void pick(e.target.files?.[0])} />
          {preview ? (
            <div className="relative">
              <video src={preview} className="aspect-[9/16] w-full rounded-[22px] bg-black object-cover shadow-soft" muted playsInline controls />
              {probe ? (
                <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">{ss.seconds(probe.seconds)}</span>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex aspect-[9/16] w-full flex-col items-center justify-center gap-3 rounded-[22px] border-2 border-dashed border-primary/30 bg-secondary/40 p-4 text-center transition-colors hover:border-primary hover:bg-secondary"
              data-action="pick-video"
            >
              {reading ? <Loader2 className="size-8 animate-spin text-primary" aria-hidden="true" /> : <Clapperboard className="size-8 text-primary" aria-hidden="true" />}
              <span className="text-sm font-bold">{reading ? ss.reading : ss.pick}</span>
              <span className="text-xs text-muted-foreground">{ss.pickHint}</span>
            </button>
          )}
          {preview && !sending ? (
            <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => input.current?.click()}>
              <RefreshCw aria-hidden="true" />
              {ss.change}
            </Button>
          ) : null}
        </div>
        <div className="grid content-start gap-5">
          {fileError ? <Alert>{fileError}</Alert> : null}
          {error ? <Alert>{error}</Alert> : null}
          <Field id="short-caption" label={ss.caption} hint={ss.captionHint} error={captionError}>
            <Textarea id="short-caption" rows={3} maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={ss.captionPlaceholder} disabled={sending} />
          </Field>
          <Field id="short-course" label={ss.course} hint={ss.courseHint}>
            <Select value={courseId} onValueChange={setCourseId} disabled={sending}>
              <SelectTrigger id="short-course" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{ss.noCourse}</SelectItem>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {sending ? (
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
              <motion.div className="h-full rounded-full bg-primary" animate={{ width: `${progress ?? 0}%` }} transition={{ ease: 'linear' }} />
            </div>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------- one short

const EDITABLE: ShortState[] = ['awaiting_upload', 'processing', 'needs_fixing', 'ready', 'rejected', 'withdrawn'];

async function deleteJson<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const token = await csrfToken();
  if (!token) return { ok: false, error: 'unreachable' };
  try {
    const r = await fetch(path, { method: 'DELETE', credentials: 'same-origin', headers: { 'x-csrf-token': token } });
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return r.ok ? { ok: true, data: body as T } : { ok: false, error: typeof body['error'] === 'string' ? body['error'] : 'server' };
  } catch {
    return { ok: false, error: 'unreachable' };
  }
}

export function ShortDetailApp({ id }: { id: string }) {
  const ss = shortsStrings();
  const s = studioStrings('en');
  const { load, setLoad, refetch } = useLoad<{ short: StudioShort }>(`/api/studio/shorts/${id}`);
  const [courses, setCourses] = useState<StudioCourseCard[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getJson<{ items: StudioCourseCard[] }>('/api/studio/courses?pageSize=100&sort=title_asc').then((r) => {
      if (r.ok) setCourses(r.data.items);
    });
  }, []);

  const short = load.kind === 'ok' ? load.data.short : null;
  const waiting = short?.state === 'processing' || short?.state === 'awaiting_upload';
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void refetch(true), 4000);
    return () => clearInterval(t);
  }, [waiting, refetch]);

  const apply = (next: StudioShort) => setLoad({ kind: 'ok', data: { short: next } });
  const act = async (name: string, path: string, body: unknown = {}) => {
    setBusy(name);
    setError(null);
    const r = await postJson<{ short: StudioShort }>(path, body);
    setBusy(null);
    if (r.ok) return apply(r.data.short);
    if (r.error === 'expired') return toSignIn();
    const message = typeof r.detail?.['message'] === 'string' ? r.detail['message'] : null;
    setError(message ?? ss.err[r.error] ?? ss.err['server'] ?? '');
  };

  if (load.kind === 'loading') {
    return (
      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)]" data-state="loading">
        <Skeleton className="aspect-[9/16] w-full rounded-[28px]" />
        <div className="grid content-start gap-6">
          <Skeleton className="h-36 rounded-card" />
          <Skeleton className="h-56 rounded-card" />
        </div>
      </div>
    );
  }
  if (load.kind === 'state' || !short) return <StudioState s={s} kind={load.kind === 'state' ? load.state : 'error'} onRetry={() => void refetch()} />;

  const editable = EDITABLE.includes(short.state);
  const hint: Record<ShortState, string> = {
    awaiting_upload: ss.awaitingHint,
    processing: ss.processingHint,
    needs_fixing: ss.problem[short.problem ?? 'video_failed'] ?? '',
    ready: ss.readyHint,
    in_review: ss.reviewHint,
    live: ss.liveHint,
    rejected: ss.rejectedHint,
    withdrawn: ss.withdrawHint,
    delisted: ss.delistedHint,
  };

  return (
    <div data-view="short">
      <a href="/studio/shorts" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> {ss.back}
      </a>
      <h1 className="mb-6 mt-3 line-clamp-2 text-[clamp(1.5rem,1.1rem+1.6vw,2.25rem)] font-extrabold leading-tight tracking-tight sm:mb-8">{short.caption}</h1>
      {error ? <Alert className="mb-6">{error}</Alert> : null}
      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
        <div className="mx-auto w-full max-w-[300px] lg:sticky lg:top-24">
          <div className="rounded-[34px] bg-ink p-2.5 shadow-card">
            <Poster ss={ss} short={short} big className="rounded-[26px]" />
          </div>
        </div>
        <div className="grid min-w-0 gap-6">
          <Reveal>
            <Card className="p-6 sm:p-8" data-view="short-status">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-extrabold tracking-tight">{ss.statusTitle}</h2>
                <StateChip ss={ss} state={short.state} />
              </div>
              <p className="mt-3 text-pretty text-muted-foreground">{hint[short.state]}</p>
              {short.reviewNote && (short.state === 'rejected' || short.state === 'delisted') ? (
                <div className="mt-4 rounded-[16px] border border-destructive/20 bg-destructive/[0.05] p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-destructive">{ss.reason}</p>
                  <p className="mt-1">{short.reviewNote}</p>
                </div>
              ) : null}
              <div className="mt-5 flex flex-wrap gap-3">
                {['ready', 'rejected', 'withdrawn'].includes(short.state) ? (
                  <Button onClick={() => void act('submit', `/api/studio/shorts/${short.id}/submit`)} disabled={busy !== null} data-action="submit-short">
                    {busy === 'submit' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                    {busy === 'submit' ? ss.sending : ss.sendForReview}
                  </Button>
                ) : null}
                {short.state === 'in_review' || short.state === 'live' ? (
                  <Button variant="outline" onClick={() => void act('withdraw', `/api/studio/shorts/${short.id}/withdraw`)} disabled={busy !== null} data-action="withdraw-short">
                    {busy === 'withdraw' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
                    {ss.withdraw}
                  </Button>
                ) : null}
                {editable && (short.state === 'needs_fixing' || short.state === 'awaiting_upload') ? <ReplaceClip ss={ss} short={short} onDone={() => void refetch(true)} /> : null}
              </div>
            </Card>
          </Reveal>

          <Reveal delay={0.04}>
            <ThumbnailCard ss={ss} short={short} editable={editable} onChange={apply} />
          </Reveal>

          <Reveal delay={0.08}>
            <DetailsCard ss={ss} short={short} editable={editable} courses={courses} onSaved={apply} />
          </Reveal>
        </div>
      </div>
    </div>
  );
}

function ReplaceClip({ ss, short, onDone }: { ss: ShortsStrings; short: StudioShort; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    const p = await probeVideo(f);
    if (!p) return setError(ss.notVideo);
    if (p.height <= p.width) return setError(ss.notVertical);
    if (p.seconds > SHORT_MAX_SECONDS + 0.5) return setError(ss.tooLong(ss.seconds(p.seconds)));
    setProgress(0);
    const r = await postJson<{ uploadUrl: string }>(`/api/studio/shorts/${short.id}/upload`, {});
    if (!r.ok) {
      setProgress(null);
      return setError(ss.err[r.error] ?? ss.err['server'] ?? '');
    }
    const end = await sendFile(r.data.uploadUrl, f, setProgress).done;
    setProgress(null);
    if (end === 'sent') onDone();
    else setError(ss.uploadFailed);
  };
  return (
    <>
      <input ref={input} type="file" accept="video/*" className="sr-only" onChange={(e) => void go(e.target.files?.[0])} />
      <Button variant="outline" onClick={() => input.current?.click()} disabled={progress !== null}>
        {progress !== null ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
        {progress !== null ? ss.uploading(progress) : ss.replaceClip}
      </Button>
      {error ? <Alert className="basis-full">{error}</Alert> : null}
    </>
  );
}

function ThumbnailCard({ ss, short, editable, onChange }: { ss: ShortsStrings; short: StudioShort; editable: boolean; onChange: (s: StudioShort) => void }) {
  const [at, setAt] = useState(short.thumbnailSeconds);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setAt(short.thumbnailSeconds), [short.thumbnailSeconds]);
  const ready = hasThumb(short);
  const max = Math.max(0, Math.floor((short.durationSeconds ?? 1) * 2) / 2 - 0.5);

  const saveFrame = async (value: number) => {
    setSaving(true);
    setError(null);
    const r = await postJson<{ short: StudioShort }>(`/api/studio/shorts/${short.id}`, { thumbnailSeconds: value });
    setSaving(false);
    if (r.ok) onChange(r.data.short);
    else setError(ss.err[r.error] ?? ss.err['server'] ?? '');
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setError(ss.thumbType);
    if (f.size > 2 * 1024 * 1024) return setError(ss.thumbLarge);
    setSaving(true);
    const form = new FormData();
    form.append('cover', f);
    const r = await postForm<{ short: StudioShort }>(`/api/studio/shorts/${short.id}/cover`, form);
    setSaving(false);
    if (input.current) input.current.value = '';
    if (r.ok) onChange(r.data.short);
    else setError(ss.err[r.error] ?? ss.err['server'] ?? '');
  };
  const remove = async () => {
    setSaving(true);
    const r = await deleteJson<{ short: StudioShort }>(`/api/studio/shorts/${short.id}/cover`);
    setSaving(false);
    if (r.ok) onChange(r.data.short);
    else setError(ss.err[r.error] ?? ss.err['server'] ?? '');
  };

  return (
    <Card className="p-6 sm:p-8" data-view="short-thumbnail">
      <h2 className="text-lg font-extrabold tracking-tight">{ss.thumbTitle}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{ss.thumbBody}</p>
      {!editable ? <p className="mt-4 rounded-[14px] bg-muted px-4 py-3 text-sm">{ss.lockedHint}</p> : null}
      {error ? <Alert className="mt-4">{error}</Alert> : null}
      {!ready ? (
        <p className="mt-4 text-sm text-muted-foreground">{ss.thumbNone}</p>
      ) : (
        <Tabs defaultValue={short.hasCover ? 'image' : 'frame'} className="mt-5">
          <TabsList>
            <TabsTrigger value="frame">{ss.thumbFrame}</TabsTrigger>
            <TabsTrigger value="image">{ss.thumbImage}</TabsTrigger>
          </TabsList>
          <TabsContent value="frame" className="pt-5">
            <label htmlFor="thumb-at" className="flex items-center justify-between text-sm font-semibold">
              <span>{ss.thumbAt(ss.seconds(at))}</span>
              {saving ? <span className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{ss.thumbSaving}</span> : null}
            </label>
            <input
              id="thumb-at"
              type="range"
              min={0}
              max={max}
              step={0.5}
              value={Math.min(at, max)}
              disabled={!editable || saving || short.hasCover}
              onChange={(e) => setAt(Number(e.target.value))}
              onPointerUp={() => void saveFrame(at)}
              onKeyUp={(e) => {
                if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') void saveFrame(at);
              }}
              className="mt-3 w-full accent-[var(--color-primary,#0F7A47)]"
            />
            {short.hasCover ? <p className="mt-2 text-xs text-muted-foreground">{ss.thumbRemove}: {ss.thumbImage}</p> : null}
          </TabsContent>
          <TabsContent value="image" className="pt-5">
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-3">
              <Button variant={short.hasCover ? 'outline' : 'default'} onClick={() => input.current?.click()} disabled={!editable || saving}>
                <ImageUp aria-hidden="true" />
                {short.hasCover ? ss.thumbReplace : ss.thumbUpload}
              </Button>
              {short.hasCover ? (
                <Button variant="ghost" onClick={() => void remove()} disabled={!editable || saving}>
                  {ss.thumbRemove}
                </Button>
              ) : null}
            </div>
            <p className="mt-3 text-[13px] text-muted-foreground">{ss.thumbImageHint}</p>
          </TabsContent>
        </Tabs>
      )}
    </Card>
  );
}

function DetailsCard({
  ss,
  short,
  editable,
  courses,
  onSaved,
}: {
  ss: ShortsStrings;
  short: StudioShort;
  editable: boolean;
  courses: StudioCourseCard[];
  onSaved: (s: StudioShort) => void;
}) {
  const [caption, setCaption] = useState(short.caption);
  const [courseId, setCourseId] = useState(short.courseId ?? 'none');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = caption.trim() !== short.caption || (courseId === 'none' ? null : courseId) !== short.courseId;
  const save = async () => {
    if (!caption.trim()) return setError(ss.required);
    setBusy(true);
    setError(null);
    const r = await postJson<{ short: StudioShort }>(`/api/studio/shorts/${short.id}`, { caption: caption.trim(), courseId: courseId === 'none' ? null : courseId });
    setBusy(false);
    if (r.ok) {
      onSaved(r.data.short);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } else setError(ss.err[r.error] ?? ss.err['server'] ?? '');
  };
  return (
    <Card className="p-6 sm:p-8" data-view="short-details">
      <h2 className="text-lg font-extrabold tracking-tight">{ss.detailsTitle}</h2>
      <div className="mt-5 grid gap-5">
        {error ? <Alert>{error}</Alert> : null}
        <Field id="detail-caption" label={ss.caption} hint={ss.captionHint}>
          <Textarea id="detail-caption" rows={3} maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={!editable || busy} />
        </Field>
        <Field id="detail-course" label={ss.course} hint={ss.courseHint}>
          <Select value={courseId} onValueChange={setCourseId} disabled={!editable || busy}>
            <SelectTrigger id="detail-course" className="h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{ss.noCourse}</SelectItem>
              {courses.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.title}
                </SelectItem>
              ))}
              {short.courseId && !courses.some((c) => c.id === short.courseId) ? (
                <SelectItem value={short.courseId}>{short.courseTitle ?? short.courseId}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={!editable || busy || !changed}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {done ? ss.saved : ss.save}
          </Button>
        </div>
      </div>
      {short.courseTitle ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="secondary">{short.courseTitle}</Badge>
        </p>
      ) : null}
    </Card>
  );
}
