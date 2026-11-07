'use client';

/**
 * The course screens' client half (S4-PUB-06): the course list with its "new
 * course" dialog, and the builder - details, curriculum, pricing, and review
 * and submit. They read and write through this site's /api/studio routes
 * (the access token never reaches the browser), and every load ends in a
 * drawn state: the skeleton, the page, offline, an error with a retry, the
 * no-permission state, or a course that is not this creator's.
 */
import { addLesson } from '@campus-os/authoring';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, CheckCircle2, CloudOff, Film, Globe2, Layers, Plus, Rocket, Send, ShieldCheck, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Locale } from '../i18n.ts';
import { csrfToken, postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { getJson } from './client.ts';
import { useQuery } from '@tanstack/react-query';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import { fetchPage } from '../data/use-list.ts';
import type { BuilderTab, Category, Check, StudioCourse, StudioCourseCard, StudioLesson, StudioReview } from './course.ts';
import { badgeOf, canSubmitFrom, canWithdrawFrom, checkPrice, LANGUAGES, languageName, MIN_PRICE_PAISE, MIN_SUMMARY, priceText, readiness } from './course.ts';
import type { CourseStrings } from './course-strings.ts';
import { courseStrings } from './course-strings.ts';
import { BuilderSkeleton, ChecklistCard, CourseBadgeChip, CoursesEmpty, CoursesHead, FeePreviewCard, ReviewerNote, ReviewStatusCard, StudioCover } from './course-views.tsx';
import type { NewLesson, UploadItem } from './curriculum.tsx';
import { Curriculum } from './curriculum.tsx';
import { studioStrings } from './strings.ts';
import { sendFile, sendForm } from './upload.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

type Load<T> = { kind: 'loading' } | { kind: 'ok'; data: T } | { kind: 'state'; state: StudioStateKind | 'missing' };

const toSignIn = () => window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname + location.search)}`);

/** One GET, drawn as a state when it does not come back. Reloads by itself when the connection returns. */
function useStudioLoad<T>(path: string) {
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
      switch (r.error) {
        case 'expired':
          toSignIn();
          return null;
        case 'forbidden':
          setLoad({ kind: 'state', state: 'learner' });
          return null;
        case 'missing':
          setLoad({ kind: 'state', state: 'missing' });
          return null;
        case 'offline':
          setLoad({ kind: 'state', state: 'offline' });
          return null;
        case 'busy':
          setLoad({ kind: 'state', state: 'busy' });
          return null;
        default:
          setLoad({ kind: 'state', state: 'error' });
          return null;
      }
    },
    [path],
  );
  useEffect(() => {
    void fetchIt();
  }, [fetchIt]);
  useEffect(() => {
    if (online && load.kind === 'state' && load.state === 'offline') void fetchIt();
  }, [online, load, fetchIt]);
  return { load, online, refetch: fetchIt };
}

function MissingCourse({ cs }: { cs: CourseStrings }) {
  return (
    <div role="status" data-state="noPermission" className="mx-auto flex w-full max-w-2xl flex-col items-center rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center sm:px-12 sm:py-16">
      <span className="mb-6 flex size-16 items-center justify-center rounded-[22px] bg-secondary text-secondary-foreground">
        <Layers className="size-7" aria-hidden="true" />
      </span>
      <h1 className="text-balance text-2xl font-extrabold tracking-tight">{cs.missingTitle}</h1>
      <p className="mt-2.5 max-w-md text-pretty text-muted-foreground">{cs.missingBody}</p>
      <Button asChild className="mt-8">
        <a href="/studio/courses">
          <ArrowLeft aria-hidden="true" />
          {cs.backToCourses}
        </a>
      </Button>
    </div>
  );
}

/** A short confirmation that rises from the bottom and leaves by itself. */
function Toast({ text, onDone }: { text: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4" aria-live="polite">
      <AnimatePresence>
        {text ? (
          <motion.div
            key={text}
            role="status"
            className="flex items-center gap-2.5 rounded-button bg-ink px-5 py-3 text-sm font-semibold text-white shadow-card"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
          >
            <CheckCircle2 className="size-[18px] text-cta" aria-hidden="true" />
            {text}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// ================================================================ the list

interface CoursePage {
  items: StudioCourseCard[];
  total: number;
  page: number;
  pageSize: number;
  facets: { status: Record<'draft' | 'published' | 'archived', number> };
}

export const COURSES_SPEC: ListSpec = {
  pageSizes: [10, 20, 50],
  defaultPageSize: 20,
  defaultSort: null,
  sorts: { title: { asc: 'title_asc', desc: 'title_desc' } },
  filters: ['statuses', 'language', 'categorySlug'],
  single: ['language', 'categorySlug'],
};

/**
 * The studio's courses as a table (S4-PUB-22): searched, filtered by status,
 * language and category, sorted by title or lessons, and paged by the
 * server. Each row carries the course's face, its marketplace state and its
 * price; on a phone the rows are the course cards they were.
 */
export function CoursesApp({ locale }: { locale: Locale }) {
  const cs = courseStrings(locale);
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const cats = useQuery<{ categories: Category[] }>({
    queryKey: ['studio-categories'],
    queryFn: ({ signal }) => fetchPage<{ categories: Category[] }>('/api/studio/categories', new URLSearchParams(), signal),
    staleTime: 5 * 60_000,
  });
  const categories = cats.data?.categories ?? [];
  const categoryName = (slug: string | null) => categories.find((c) => c.slug === slug)?.name ?? null;

  const newButton = (big = false) => (
    <Button variant="cta" size={big ? 'lg' : 'default'} onClick={() => setOpen(true)} disabled={!online}>
      <Plus aria-hidden="true" />
      {big ? cs.emptyCta : cs.newCourse}
    </Button>
  );

  const columns: Column<StudioCourseCard>[] = [
    {
      id: 'title',
      header: cs.colCourse,
      accessorFn: (c) => c.title,
      enableHiding: false,
      className: 'min-w-[240px]',
      cell: (x) => {
        const c = x.row.original;
        return (
          <span className="flex items-center gap-3">
            <StudioCover id={c.id} title={c.title} className="h-11 w-16 flex-none rounded-[12px]" />
            <span className="grid min-w-0">
              <span className="line-clamp-2 font-semibold leading-snug">{c.title}</span>
              {categoryName(c.categorySlug) ? <span className="truncate text-xs text-muted-foreground">{categoryName(c.categorySlug)}</span> : null}
            </span>
          </span>
        );
      },
    },
    {
      id: 'marketplace',
      header: cs.colMarketplace,
      accessorFn: (c) => c.review,
      cell: (x) => <CourseBadgeChip cs={cs} badge={badgeOf(x.row.original.review)} className="px-2.5 py-0.5 text-[12px]" />,
    },
    {
      id: 'status',
      header: cs.colStatus,
      accessorFn: (c) => c.status,
      hiddenByDefault: true,
      cell: (x) => <span className="text-sm text-muted-foreground">{cs.courseStatus[x.row.original.status] ?? x.row.original.status}</span>,
    },
    {
      id: 'lessons',
      header: cs.colLessons,
      accessorFn: (c) => c.lessonCount,
      className: 'whitespace-nowrap',
      cell: (x) => (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <Film className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {x.row.original.lessonCount}
        </span>
      ),
    },
    {
      id: 'language',
      header: cs.colLanguage,
      accessorFn: (c) => c.language,
      cell: (x) => <span className="text-sm">{languageName(x.row.original.language)}</span>,
    },
    {
      id: 'price',
      header: cs.colPrice,
      accessorFn: (c) => c.pricePaise,
      className: 'whitespace-nowrap',
      cell: (x) =>
        x.row.original.pricePaise !== null ? (
          <span className="font-bold tabular-nums">{priceText(x.row.original.pricePaise)}</span>
        ) : (
          <span className="text-sm text-muted-foreground">{cs.noPriceYet}</span>
        ),
    },
    {
      id: 'open',
      header: '',
      enableHiding: false,
      className: 'w-[1%] text-right',
      cell: (x) => (
        <Button asChild size="sm" variant="ghost" onClick={(e) => e.stopPropagation()}>
          <a href={`/studio/courses/${x.row.original.id}`}>
            {cs.open}
            <ArrowRight aria-hidden="true" />
          </a>
        </Button>
      ),
    },
  ];

  return (
    <div data-view="courses">
      <CoursesHead cs={cs} action={newButton()} />
      <DataTable<StudioCourseCard, CoursePage>
        id="studio-courses"
        url="/api/studio/courses"
        label={cs.colCourse}
        spec={COURSES_SPEC}
        columns={columns}
        rowId={(c) => c.id}
        onRow={(c) => window.location.assign(`/studio/courses/${c.id}`)}
        searchPlaceholder={cs.searchCourses}
        facets={[
          {
            name: 'statuses',
            title: cs.colStatus,
            options: (['published', 'draft', 'archived'] as const).map((k) => ({ value: k, label: cs.courseStatus[k] ?? k })),
            counts: (p) => p.facets.status,
          },
          { name: 'language', title: cs.colLanguage, options: LANGUAGES.map((l) => ({ value: l.code, label: l.name })) },
          ...(categories.length ? [{ name: 'categorySlug', title: cs.colCategory, options: categories.map((c) => ({ value: c.slug, label: c.name })) }] : []),
        ]}
        empty={{ title: cs.emptyTitle, body: cs.emptyBody, view: <CoursesEmpty cs={cs} action={newButton(true)} /> }}
        signInHref="/sign-in?as=teacher&next=%2Fstudio%2Fcourses"
        card={(c) => (
          <a href={`/studio/courses/${c.id}`} className="flex items-center gap-3" data-course={c.id}>
            <StudioCover id={c.id} title={c.title} className="h-14 w-20 flex-none rounded-[14px]" />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="line-clamp-2 font-semibold leading-snug">{c.title}</span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <CourseBadgeChip cs={cs} badge={badgeOf(c.review)} className="px-2 py-0 text-[11px]" />
                <span>{cs.lessons(c.lessonCount)}</span>
                <span>· {languageName(c.language)}</span>
              </span>
              <span className="text-sm font-bold tabular-nums">{c.pricePaise !== null ? priceText(c.pricePaise) : <span className="font-medium text-muted-foreground">{cs.noPriceYet}</span>}</span>
            </span>
          </a>
        )}
      />
      <NewCourseDialog cs={cs} open={open} onOpenChange={setOpen} categories={categories} />
    </div>
  );
}

function CategorySelect({ id, cs, value, categories, onChange, invalid }: { id: string; cs: CourseStrings; value: string | null; categories: Category[]; onChange: (slug: string) => void; invalid?: boolean }) {
  return (
    <Select value={value ?? ''} onValueChange={onChange}>
      <SelectTrigger id={id} className="h-11 w-full text-[15px]" aria-invalid={invalid || undefined}>
        <SelectValue placeholder={cs.categoryPlaceholder} />
      </SelectTrigger>
      <SelectContent>
        {categories.map((c) => (
          <SelectItem key={c.slug} value={c.slug}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LanguageSelect({ id, value, onChange }: { id: string; value: string; onChange: (code: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="h-11 w-full text-[15px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LANGUAGES.map((l) => (
          <SelectItem key={l.code} value={l.code}>
            {l.name}
            {l.native !== l.name ? <span className="ml-2 text-muted-foreground">{l.native}</span> : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function NewCourseDialog({ cs, open, onOpenChange, categories }: { cs: CourseStrings; open: boolean; onOpenChange: (open: boolean) => void; categories: Category[] }) {
  const id = useId();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const create = async () => {
    if (!title.trim()) {
      setFields({ title: 'required' });
      return;
    }
    setBusy(true);
    setError(null);
    const r = await postJson<{ id: string }>('/api/studio/courses', { title, categorySlug: category, language });
    if (r.ok) {
      window.location.assign(`/studio/courses/${r.data.id}?tab=curriculum`);
      return;
    }
    setBusy(false);
    if (r.error === 'expired') return toSignIn();
    const f = (r.detail?.['fields'] ?? {}) as Record<string, string>;
    setFields(f);
    if (Object.keys(f).length === 0) setError(cs.err[r.error] ?? cs.err['server']!);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={cs.newTitle}
      description={cs.newBody}
      closeLabel={cs.close}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {cs.cancel}
          </Button>
          <Button form={`${id}-f`} type="submit" variant="cta" disabled={busy}>
            {busy ? <Spinner className="[&_svg]:size-[18px]" /> : <ArrowRight aria-hidden="true" />}
            {busy ? cs.creating : cs.create}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-f`}
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        {error ? <Alert>{error}</Alert> : null}
        <Field id={`${id}-t`} label={cs.titleLabel} hint={cs.titleHint} error={fields['title'] ? cs.field[fields['title']] : null}>
          <Input id={`${id}-t`} autoFocus value={title} maxLength={200} placeholder={cs.titlePlaceholder} onChange={(e) => setTitle(e.target.value)} aria-invalid={fields['title'] ? true : undefined} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id={`${id}-c`} label={cs.categoryLabel} hint={cs.categoryHint} error={fields['categorySlug'] ? cs.field['category'] : null}>
            <CategorySelect id={`${id}-c`} cs={cs} value={category} categories={categories} onChange={setCategory} invalid={Boolean(fields['categorySlug'])} />
          </Field>
          <Field id={`${id}-l`} label={cs.languageLabel} hint={cs.languageHint}>
            <LanguageSelect id={`${id}-l`} value={language} onChange={setLanguage} />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}

// ============================================================= the builder

interface CourseLoad {
  course: StudioCourse;
  categories: Category[];
}

const TABS: BuilderTab[] = ['details', 'curriculum', 'pricing', 'submit'];
const tabOf = (v: string | null): BuilderTab => (TABS.includes(v as BuilderTab) ? (v as BuilderTab) : 'details');

export function CourseBuilderApp({ locale, id }: { locale: Locale; id: string }) {
  const s = studioStrings(locale);
  const cs = courseStrings(locale);
  const { load, online, refetch } = useStudioLoad<CourseLoad>(`/api/studio/courses/${id}`);
  if (load.kind === 'loading') return <BuilderSkeleton cs={cs} />;
  if (load.kind === 'state') {
    if (load.state === 'missing') return <MissingCourse cs={cs} />;
    return <StudioState s={s} kind={!online ? 'offline' : load.state} onRetry={() => void refetch()} />;
  }
  return <Builder cs={cs} initial={load.data.course} categories={load.data.categories} online={online} refetch={refetch} />;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

function Builder({ cs, initial, categories, online, refetch }: { cs: CourseStrings; initial: StudioCourse; categories: Category[]; online: boolean; refetch: (quiet?: boolean) => Promise<CourseLoad | null> }) {
  const [course, setCourse] = useState(initial);
  const [tab, setTabState] = useState<BuilderTab>(() => (typeof window === 'undefined' ? 'details' : tabOf(new URLSearchParams(location.search).get('tab'))));
  const [drafts, setDrafts] = useState<string[]>([]);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const lessonsRef = useRef(course.lessons);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aborts = useRef(new Map<string, () => void>());
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;

  const setTab = (next: BuilderTab | 'kyc') => {
    if (next === 'kyc') {
      window.location.assign('/studio/kyc');
      return;
    }
    setTabState(next);
    setActionError(null);
    const url = new URL(location.href);
    url.searchParams.set('tab', next);
    history.replaceState(null, '', url);
  };

  const { checks, ready } = useMemo(() => readiness(course), [course]);
  const left = checks.filter((c) => !c.done).length;
  const review = course.review?.state ?? null;
  const locked = !online;

  const fail = (error: string) => {
    if (error === 'expired') return toSignIn();
    setActionError(cs.err[error] ?? cs.err['server']!);
  };

  // ------------------------------------------------------------ playlist

  const savePlaylist = useCallback(async () => {
    setSaveState('saving');
    const lessons = lessonsRef.current;
    const r = await postJson(`/api/studio/courses/${course.id}/playlist`, {
      lessons: lessons.map((l) => ({ contentItemId: l.contentItemId, isRequired: l.isRequired, lockedUntilPreviousComplete: l.lockedUntilPreviousComplete, sectionTitle: l.sectionTitle })),
    });
    if (lessonsRef.current !== lessons) return; // a newer change will save itself
    if (r.ok) {
      setSaveState('saved');
      // A change after approval takes it off the shelf; the review state says so.
      if (review === 'pending' || review === 'approved') void refetch(true).then((d) => d && setCourse((c) => ({ ...c, review: d.course.review })));
    } else {
      setSaveState('failed');
      if (r.error === 'expired') toSignIn();
    }
  }, [course.id, refetch, review]);

  const changeLessons = (next: StudioLesson[]) => {
    lessonsRef.current = next;
    setCourse((c) => ({ ...c, lessons: next }));
    // A section that now has lessons is no longer a draft.
    setDrafts((d) => d.filter((t) => !next.some((l) => l.sectionTitle === t)));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState('saving');
    saveTimer.current = setTimeout(() => void savePlaylist(), 450);
  };

  // While a film is processing, look again now and then: only the film states are taken.
  const processing = course.lessons.some((l) => l.videoStatus === 'processing' || l.videoStatus === 'awaiting_upload');
  useEffect(() => {
    if (!processing || !online) return;
    const t = setInterval(() => {
      void refetch(true).then((d) => {
        if (!d) return;
        const states = new Map(d.course.lessons.map((l) => [l.contentItemId, l]));
        const merged = lessonsRef.current.map((l) => {
          const fresh = states.get(l.contentItemId);
          return fresh ? { ...l, videoStatus: fresh.videoStatus, videoFailure: fresh.videoFailure } : l;
        });
        lessonsRef.current = merged;
        setCourse((c) => ({ ...c, lessons: merged }));
      });
    }, 8000);
    return () => clearInterval(t);
  }, [processing, online, refetch]);

  // ------------------------------------------------------------- uploads

  const patchUpload = (key: string, patch: Partial<UploadItem>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));

  const runUpload = useCallback(
    async (item: UploadItem) => {
      let current = item;
      const patch = (p: Partial<UploadItem>) => {
        current = { ...current, ...p };
        patchUpload(item.key, p);
      };
      const stopped = (error: string, stage: UploadItem['stage']) => {
        if (error === 'expired') return toSignIn();
        patch({ phase: error === 'offline' ? 'offline' : 'failed', stage, error: error === 'offline' ? null : (cs.err[error] ?? cs.uploadFailed) });
      };

      // 1-2 for a file (S4-PUB-13): the lesson and its file in one request
      // through this site to the API, which keeps it. A failed one starts again.
      // 1-2 for a text lesson (S4-PUB-14): made with its title; written after.
      if ((current.kind === 'text' || current.kind === 'quiz' || current.kind === 'assignment') && !current.contentItemId) {
        patch({ phase: 'working', error: null, pct: 0, stage: 'start' });
        const made = await postJson<{ contentItemId: string }>(`/api/studio/courses/${course.id}/${current.kind === 'quiz' ? 'quizzes' : current.kind === 'assignment' ? 'assignments' : 'texts'}`, { title: current.title });
        if (!made.ok) return stopped(made.error, 'start');
        patch({ contentItemId: made.data.contentItemId });
      }
      if (current.kind === 'file' && current.file && (current.stage === 'start' || current.stage === 'send')) {
        patch({ phase: 'working', error: null, pct: 0, stage: 'send', contentItemId: null });
        const token = await csrfToken();
        if (!token) return stopped('csrf', 'start');
        const form = new FormData();
        form.append('title', current.title);
        form.append('file', current.file, current.file.name);
        const sending = sendForm(`/api/studio/courses/${course.id}/files`, form, token, (pct) => patch({ pct }));
        aborts.current.set(item.key, sending.abort);
        const end = await sending.done;
        aborts.current.delete(item.key);
        if (end.end === 'aborted') return;
        if (end.end === 'offline') return stopped('offline', 'start');
        if (end.end === 'failed') {
          const fields = end.body['fields'] as Record<string, string> | undefined;
          const why = fields?.['file'];
          if (why) {
            patch({ phase: 'failed', stage: 'start', error: cs.documentProblem[why] ?? cs.uploadFailed });
            return;
          }
          const error = end.body['error'];
          return stopped(typeof error === 'string' ? error : 'upload', 'start');
        }
        const made = end.body['contentItemId'];
        if (typeof made !== 'string') return stopped('server', 'start');
        patch({ contentItemId: made });
      }

      // 1. The lesson, and an address to send its film to.
      let uploadUrl: string | null = null;
      if (current.kind === 'video' && (current.stage === 'start' || current.stage === 'send')) {
        patch({ phase: 'working', error: null, pct: 0 });
        const r = current.contentItemId
          ? await postJson<{ uploadUrl: string }>(`/api/studio/lessons/${current.contentItemId}/upload`, {})
          : await postJson<{ contentItemId: string; uploadUrl: string }>(`/api/studio/courses/${course.id}/lessons`, { title: current.title, durationSeconds: current.durationSeconds });
        if (!r.ok) {
          const made = r.detail?.['contentItemId'];
          if (typeof made === 'string') patch({ contentItemId: made });
          return stopped(r.error, current.contentItemId || typeof made === 'string' ? 'send' : 'start');
        }
        const made = (r.data as { contentItemId?: unknown }).contentItemId;
        if (typeof made === 'string') patch({ contentItemId: made });
        uploadUrl = r.data.uploadUrl;

        // 2. The film, straight to the video service.
        patch({ stage: 'send' });
        if (!current.file) return stopped('upload', 'start');
        const sending = sendFile(uploadUrl, current.file, (pct) => patch({ pct }));
        aborts.current.set(item.key, sending.abort);
        const end = await sending.done;
        aborts.current.delete(item.key);
        if (end === 'aborted') return;
        if (end !== 'sent') return stopped(end === 'offline' ? 'offline' : 'upload', 'send');
      }

      // 3. Into the course, at the end of its section.
      patch({ stage: 'attach', phase: 'working', error: null });
      const lesson: StudioLesson = {
        contentItemId: current.contentItemId!,
        title: current.title,
        kind: current.kind === 'file' ? 'notes' : current.kind === 'text' || current.kind === 'quiz' || current.kind === 'assignment' ? current.kind : 'video',
        durationSeconds: current.kind === 'video' ? Math.round(current.durationSeconds) : null,
        isRequired: true,
        lockedUntilPreviousComplete: false,
        sectionTitle: current.section,
        videoStatus: current.kind === 'video' ? 'processing' : null,
        videoFailure: null,
        orientation: null,
      };
      const next = addLesson(lessonsRef.current, lesson) as StudioLesson[];
      const r = await postJson(`/api/studio/courses/${course.id}/lessons/${lesson.contentItemId}/attach`, {
        lessons: next.map((l) => ({ contentItemId: l.contentItemId, isRequired: l.isRequired, lockedUntilPreviousComplete: l.lockedUntilPreviousComplete, sectionTitle: l.sectionTitle })),
      });
      if (!r.ok) return stopped(r.error, 'attach');
      lessonsRef.current = addLesson(lessonsRef.current, lesson) as StudioLesson[];
      setCourse((c) => ({ ...c, lessons: lessonsRef.current }));
      setDrafts((d) => d.filter((t) => t !== current.section));
      setUploads((list) => list.filter((u) => u.key !== item.key));
      // A text lesson is written next, on its own page.
      if (current.kind === 'text') window.location.assign(`/studio/courses/${course.id}/lessons/${lesson.contentItemId}`);
      if (current.kind === 'quiz') window.location.assign(`/studio/courses/${course.id}/quizzes/${lesson.contentItemId}`);
      if (current.kind === 'assignment') window.location.assign(`/studio/courses/${course.id}/assignments/${lesson.contentItemId}`);
    },
    [course.id, cs],
  );

  const addUpload = (lesson: NewLesson) => {
    const item: UploadItem = {
      key: `u${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
      kind: lesson.kind,
      title: lesson.title,
      section: lesson.section,
      file: lesson.file,
      durationSeconds: lesson.durationSeconds,
      contentItemId: null,
      pct: 0,
      stage: 'start',
      phase: 'working',
      error: null,
    };
    setUploads((list) => [...list, item]);
    void runUpload(item);
  };

  // Back online: uploads that stopped for the connection start again by themselves.
  useEffect(() => {
    if (!online) return;
    for (const u of uploadsRef.current) if (u.phase === 'offline') void runUpload(u);
  }, [online, runUpload]);

  // ------------------------------------------------------------- submit

  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    setSubmitting(true);
    setActionError(null);
    const r = await postJson<{ review: StudioReview | null }>(`/api/studio/courses/${course.id}/submit`, {});
    setSubmitting(false);
    if (r.ok) {
      setCourse((c) => ({ ...c, review: r.data.review, status: 'published' }));
      setToast(cs.submitted);
      setTab('submit');
      return;
    }
    if ((r.error as string) === 'already') void refetch(true).then((d) => d && setCourse(d.course));
    setTab('submit');
    fail(r.error);
  };

  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const withdraw = async () => {
    setSubmitting(true);
    setActionError(null);
    const r = await postJson<{ review: StudioReview | null }>(`/api/studio/courses/${course.id}/withdraw`, {});
    setSubmitting(false);
    setConfirmWithdraw(false);
    if (r.ok) {
      setCourse((c) => ({ ...c, review: r.data.review }));
      setToast(cs.withdrawn);
      return;
    }
    if ((r.error as string) === 'already') void refetch(true).then((d) => d && setCourse(d.course));
    fail(r.error);
  };

  const submitButton = (size: 'default' | 'lg' = 'default') =>
    ready ? (
      <Button variant="cta" size={size} onClick={() => void submit()} disabled={submitting || locked} data-action="submit">
        {submitting ? <Spinner className="[&_svg]:size-[18px]" /> : <Send aria-hidden="true" />}
        {submitting ? cs.submitting : review === 'rejected' || review === 'changed' || review === 'withdrawn' ? cs.resubmit : cs.submit}
      </Button>
    ) : (
      <Button variant="outline" size={size} onClick={() => setTab('submit')} data-action="finish">
        <Rocket aria-hidden="true" />
        {cs.finishSteps(left)}
      </Button>
    );

  const tabDone: Record<BuilderTab, boolean> = {
    details: checks.find((c) => c.key === 'details')!.done && checks.find((c) => c.key === 'category')!.done,
    curriculum: checks.find((c) => c.key === 'lessons')!.done && checks.find((c) => c.key === 'videos')!.done,
    pricing: checks.find((c) => c.key === 'price')!.done,
    submit: review === 'pending' || review === 'approved',
  };
  const tabLabel: Record<BuilderTab, string> = { details: cs.tabDetails, curriculum: cs.tabCurriculum, pricing: cs.tabPricing, submit: cs.tabSubmit };

  const saveNote =
    saveState === 'idle' ? null : (
      <span
        className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-button px-3 py-1.5 text-[13px] font-semibold', saveState === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}
        role="status"
        data-save={saveState}
      >
        {saveState === 'saving' ? <Spinner className="[&_svg]:size-3.5" /> : saveState === 'saved' ? <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" /> : <CloudOff className="size-3.5" aria-hidden="true" />}
        {saveState === 'saving' ? cs.saving : saveState === 'saved' ? cs.saved : cs.saveFailed}
        {saveState === 'failed' ? (
          <button type="button" className="ml-1 underline underline-offset-2" onClick={() => void savePlaylist()}>
            {cs.retry}
          </button>
        ) : null}
      </span>
    );

  const category = categories.find((c) => c.slug === course.categorySlug)?.name;

  return (
    <div data-view="course" data-course={course.id}>
      <a href="/studio/courses" className="inline-flex items-center gap-1.5 rounded-button py-1 text-sm font-bold text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {cs.allCourses}
      </a>

      <header className="mt-4 flex flex-wrap items-center gap-4 sm:gap-5">
        <StudioCover id={course.id} title={course.title} className="size-16 flex-none rounded-[18px] shadow-soft sm:size-[72px]" />
        <div className="min-w-0 flex-1 basis-56">
          <h1 className="text-balance text-[24px] font-extrabold leading-tight tracking-tight sm:text-[30px]">{course.title}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold text-muted-foreground">
            <CourseBadgeChip cs={cs} badge={badgeOf(review)} />
            <span className="inline-flex items-center gap-1.5">
              <Globe2 className="size-3.5" aria-hidden="true" />
              {languageName(course.language)}
            </span>
            {category ? (
              <span className="inline-flex items-center gap-1.5">
                <Layers className="size-3.5" aria-hidden="true" />
                {category}
              </span>
            ) : null}
            {course.pricePaise !== null ? <span className="tabular-nums text-foreground">{priceText(course.pricePaise)}</span> : null}
          </p>
        </div>
        {canSubmitFrom(review) && tab !== 'submit' ? <div className="w-full sm:w-auto [&>button]:w-full">{submitButton()}</div> : null}
      </header>

      <div className="mt-6 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={checks.length} aria-valuenow={checks.length - left} aria-label={cs.checklistTitle}>
          <motion.div className="h-full rounded-full bg-primary" initial={false} animate={{ width: `${((checks.length - left) / checks.length) * 100}%` }} />
        </div>
        <span className="flex-none text-[13px] font-semibold tabular-nums text-muted-foreground">{cs.stepsDone(checks.length - left, checks.length)}</span>
      </div>

      {!online ? (
        <Alert tone="offline" className="mt-5">
          {cs.err['offline']}
        </Alert>
      ) : null}
      {review === 'rejected' && course.review?.note && tab !== 'submit' ? <ReviewerNote cs={cs} note={course.review.note} className="mt-5" /> : null}

      <Tabs value={tab} onValueChange={(v) => setTab(tabOf(v))} className="mt-6">
        <TabsList aria-label={cs.tabSubmit}>
          {TABS.map((t, i) => (
            <TabsTrigger key={t} value={t} className="h-11 gap-2.5 px-4 sm:px-5" data-done={tabDone[t]}>
              <span
                className={cn(
                  'flex size-5 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums',
                  tabDone[t] ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70',
                )}
                aria-hidden="true"
              >
                {tabDone[t] ? '✓' : i + 1}
              </span>
              {tabLabel[t]}
            </TabsTrigger>
          ))}
        </TabsList>

        {actionError ? <Alert>{actionError}</Alert> : null}

        <TabsContent value="details">
          {tab === 'details' ? (
            <DetailsForm
              cs={cs}
              course={course}
              categories={categories}
              locked={locked}
              onSaved={(next) => {
                setCourse((c) => ({ ...c, ...next }));
                setToast(cs.detailsSaved);
                if (review === 'pending' || review === 'approved') void refetch(true).then((d) => d && setCourse((c) => ({ ...c, review: d.course.review })));
              }}
              onError={fail}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="curriculum">
          {tab === 'curriculum' ? (
            <Curriculum
              courseId={course.id}
              cs={cs}
              lessons={course.lessons}
              drafts={drafts}
              uploads={uploads}
              disabled={locked}
              saveNote={saveNote}
              onLessons={changeLessons}
              onDrafts={setDrafts}
              onAddLesson={addUpload}
              onRetryUpload={(key) => {
                const u = uploadsRef.current.find((x) => x.key === key);
                if (u) void runUpload(u);
              }}
              onCancelUpload={(key) => {
                aborts.current.get(key)?.();
                setUploads((list) => list.filter((u) => u.key !== key));
              }}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="pricing">
          {tab === 'pricing' ? (
            <PricingForm
              cs={cs}
              course={course}
              locked={locked}
              onSaved={(pricePaise) => {
                setCourse((c) => ({ ...c, pricePaise }));
                setToast(cs.priceSaved);
                if (review === 'pending' || review === 'approved') void refetch(true).then((d) => d && setCourse((c) => ({ ...c, review: d.course.review })));
              }}
              onError={fail}
            />
          ) : null}
        </TabsContent>

        <TabsContent value="submit">
          {tab === 'submit' ? (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
              <ReviewStatusCard
                cs={cs}
                review={course.review}
                action={
                  canSubmitFrom(review) ? (
                    submitButton('lg')
                  ) : canWithdrawFrom(review) ? (
                    confirmWithdraw ? (
                      <div className="flex w-full flex-col gap-3 rounded-[18px] bg-muted p-4">
                        <p className="text-sm font-semibold">{cs.withdrawConfirm}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => void withdraw()} disabled={submitting || locked}>
                            {submitting ? <Spinner className="[&_svg]:size-[18px]" /> : <Undo2 aria-hidden="true" />}
                            {cs.withdrawYes}
                          </Button>
                          <Button variant="ghost" onClick={() => setConfirmWithdraw(false)}>
                            {cs.cancel}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button variant="outline" onClick={() => setConfirmWithdraw(true)} disabled={locked}>
                        <Undo2 aria-hidden="true" />
                        {review === 'approved' ? cs.withdrawLive : cs.withdraw}
                      </Button>
                    )
                  ) : null
                }
              />
              <ChecklistCard
                cs={cs}
                checks={checks}
                fix={(c: Check) => (
                  <Button size="sm" variant={c.key === 'kyc' ? 'default' : 'outline'} onClick={() => setTab(c.tab)}>
                    {c.key === 'kyc' ? <ShieldCheck aria-hidden="true" /> : null}
                    {c.key === 'kyc' ? cs.verify : cs.fix}
                  </Button>
                )}
              />
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      <Toast text={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// --------------------------------------------------------------- details

function DetailsForm({
  cs,
  course,
  categories,
  locked,
  onSaved,
  onError,
}: {
  cs: CourseStrings;
  course: StudioCourse;
  categories: Category[];
  locked: boolean;
  onSaved: (next: Pick<StudioCourse, 'title' | 'summary' | 'language' | 'categorySlug'>) => void;
  onError: (error: string) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(course.title);
  const [summary, setSummary] = useState(course.summary ?? '');
  const [category, setCategory] = useState<string | null>(course.categorySlug);
  const [language, setLanguage] = useState(course.language);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const dirty = title !== course.title || summary !== (course.summary ?? '') || category !== course.categorySlug || language !== course.language;
  const live = course.review?.state === 'pending' || course.review?.state === 'approved';

  const save = async () => {
    if (!title.trim()) {
      setFields({ title: 'required' });
      return;
    }
    setBusy(true);
    setFields({});
    const r = await postJson(`/api/studio/courses/${course.id}/details`, { title, summary, categorySlug: category, language });
    setBusy(false);
    if (r.ok) {
      onSaved({ title: title.trim(), summary: summary.trim() || null, language, categorySlug: category });
      return;
    }
    const f = (r.detail?.['fields'] ?? {}) as Record<string, string>;
    if (Object.keys(f).length > 0) setFields(f);
    else onError(r.error);
  };

  const summaryShort = summary.trim().length > 0 && summary.trim().length < MIN_SUMMARY;

  return (
    <section aria-labelledby="details-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7" data-tab="details">
      <h2 id="details-h" className="text-xl font-extrabold tracking-tight">
        {cs.detailsTitle}
      </h2>
      <p className="mt-1 text-pretty text-[15px] text-muted-foreground">{cs.detailsBody}</p>
      {live ? (
        <Alert tone="info" className="mt-5">
          {cs.reviewAgainNote}
        </Alert>
      ) : null}
      <form
        className="mt-6 grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field id={`${id}-t`} label={cs.titleLabel} hint={cs.titleHint} error={fields['title'] ? cs.field[fields['title']] : null}>
          <Input id={`${id}-t`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} aria-invalid={fields['title'] ? true : undefined} />
        </Field>
        <Field
          id={`${id}-s`}
          label={
            <span className="flex w-full items-baseline justify-between gap-3">
              {cs.summaryLabel}
              <span className={cn('text-[12px] font-semibold tabular-nums', summaryShort ? 'text-highlight-foreground' : 'text-muted-foreground')}>{cs.chars(summary.length, 2000)}</span>
            </span>
          }
          hint={cs.summaryHint(MIN_SUMMARY)}
          error={fields['summary'] ? cs.field[fields['summary']] : null}
        >
          <Textarea id={`${id}-s`} value={summary} rows={5} maxLength={2000} placeholder={cs.summaryPlaceholder} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field id={`${id}-c`} label={cs.categoryLabel} hint={cs.categoryHint} error={fields['categorySlug'] ? cs.field['category'] : null}>
            <CategorySelect id={`${id}-c`} cs={cs} value={category} categories={categories} onChange={setCategory} invalid={Boolean(fields['categorySlug'])} />
          </Field>
          <Field id={`${id}-l`} label={cs.languageLabel} hint={cs.languageHint}>
            <LanguageSelect id={`${id}-l`} value={language} onChange={setLanguage} />
          </Field>
        </div>
        <div className="flex justify-end border-t pt-5">
          <Button type="submit" disabled={!dirty || busy || locked} className="w-full sm:w-auto">
            {busy ? <Spinner className="[&_svg]:size-[18px]" /> : <CheckCircle2 aria-hidden="true" />}
            {busy ? cs.saving : cs.save}
          </Button>
        </div>
      </form>
    </section>
  );
}

// --------------------------------------------------------------- pricing

const QUICK_PRICES = [9900, 29900, 49900, 99900, 199900];

function PricingForm({ cs, course, locked, onSaved, onError }: { cs: CourseStrings; course: StudioCourse; locked: boolean; onSaved: (paise: number) => void; onError: (error: string) => void }) {
  const id = useId();
  const [text, setText] = useState(course.pricePaise !== null ? String(course.pricePaise / 100) : '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const checked = checkPrice(text);
  const preview = checked.ok ? checked.paise : (course.pricePaise ?? null);
  const unchanged = checked.ok && checked.paise === course.pricePaise;
  const problem = !checked.ok && (tried || (text.trim() !== '' && checked.problem !== 'empty')) ? cs.priceProblem[checked.problem] : null;

  const save = async () => {
    setTried(true);
    if (!checked.ok) return;
    setBusy(true);
    const r = await postJson<{ pricePaise: number }>(`/api/studio/courses/${course.id}/price`, { price: text });
    setBusy(false);
    if (r.ok) onSaved(r.data.pricePaise);
    else onError(r.error);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start" data-tab="pricing">
      <section aria-labelledby="pricing-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7">
        <h2 id="pricing-h" className="text-xl font-extrabold tracking-tight">
          {cs.pricingTitle}
        </h2>
        <p className="mt-1 text-pretty text-[15px] text-muted-foreground">{cs.pricingBody}</p>
        <form
          className="mt-6 grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field id={`${id}-p`} label={cs.priceLabel} hint={cs.priceHint(priceText(MIN_PRICE_PAISE))} error={problem}>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-5 flex items-center text-2xl font-extrabold text-muted-foreground" aria-hidden="true">
                ₹
              </span>
              <Input
                id={`${id}-p`}
                inputMode="decimal"
                autoComplete="off"
                value={text}
                placeholder={cs.pricePlaceholder}
                onChange={(e) => setText(e.target.value)}
                aria-invalid={problem ? true : undefined}
                className="h-16 pl-11 text-[28px] font-extrabold tabular-nums tracking-tight"
              />
            </div>
          </Field>
          <div className="flex flex-wrap gap-2" role="group" aria-label={cs.priceLabel}>
            {QUICK_PRICES.map((p) => {
              const on = checked.ok && checked.paise === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setText(String(p / 100))}
                  aria-pressed={on}
                  className={cn(
                    'h-9 rounded-button border px-4 text-sm font-bold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:border-primary/40 hover:bg-accent',
                  )}
                >
                  {priceText(p)}
                </button>
              );
            })}
          </div>
          {!course.canSell ? (
            <Alert
              tone="info"
              action={
                <Button asChild size="sm" variant="outline" className="bg-card">
                  <a href="/studio/kyc">
                    <ShieldCheck aria-hidden="true" />
                    {cs.verifyNow}
                  </a>
                </Button>
              }
            >
              {cs.kycForSale}
            </Alert>
          ) : null}
          <div className="flex justify-end border-t pt-5">
            <Button type="submit" disabled={busy || locked || unchanged} className="w-full sm:w-auto">
              {busy ? <Spinner className="[&_svg]:size-[18px]" /> : <CheckCircle2 aria-hidden="true" />}
              {busy ? cs.saving : cs.savePrice}
            </Button>
          </div>
        </form>
      </section>
      <FeePreviewCard cs={cs} pricePaise={preview} />
    </div>
  );
}
