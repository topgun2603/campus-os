'use client';

/**
 * Writing a text lesson (S4-PUB-14): Markdown on the left, the lesson as a
 * learner will read it on the right (a Write / Preview switch on a phone).
 * A toolbar inserts headings, emphasis, lists, quotes, links, tables,
 * formulas, code and the lesson's own pictures, so nobody has to know
 * Markdown to use it.
 *
 * The draft is kept on this device as the teacher types, so a closed tab, a
 * dropped connection or a failed save loses nothing; Save sends it to the
 * API, which sanitises it and says what it removed.
 */
import {
  ArrowLeft,
  Bold,
  Check,
  Code2,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Save,
  Sigma,
  Table2,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { postForm, postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { LessonText } from '../learning/lesson-text.tsx';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { getJson } from './client.ts';
import type { AssignmentSettings, StudioText } from './courses-bff.ts';
import { MAX_TEXT_CHARS, MAX_TEXT_IMAGE_BYTES, TEXT_IMAGE_TYPES } from './courses-bff.ts';
import { studioStrings } from './strings.ts';
import type { TextStrings } from './text-strings.ts';
import { textStrings } from './text-strings.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

type Load = { kind: 'loading' } | { kind: 'ok'; text: StudioText; settings: AssignmentSettings | null } | { kind: 'state'; state: StudioStateKind | 'notFound' };

/**
 * An assignment's brief is written in the same editor (S4-PUB-16), with a
 * strip for what the assignment takes; its words are the brief.
 */
type Mode = 'text' | 'assignment';
type Removed = { html: number; images: number; links: number };

const draftKey = (id: string) => `learn.textDraft.${id}`;
const readDraft = (id: string): string | null => {
  try {
    return window.localStorage.getItem(draftKey(id));
  } catch {
    return null;
  }
};
const writeDraft = (id: string, body: string | null) => {
  try {
    if (body === null) window.localStorage.removeItem(draftKey(id));
    else window.localStorage.setItem(draftKey(id), body);
  } catch {
    // Private mode or a full disk: the draft lives only in this tab.
  }
};

export function TextEditorApp({ courseId, lessonId, mode = 'text' }: { courseId: string; lessonId: string; mode?: Mode }) {
  const t = textStrings();
  const studio = studioStrings('en');
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const fetchText = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const r = await getJson<{ text: StudioText; settings?: AssignmentSettings }>(`/api/studio/lessons/${lessonId}/${mode === 'assignment' ? 'assignment' : 'text'}`);
    if (r.ok) return setLoad({ kind: 'ok', text: r.data.text, settings: r.data.settings ?? null });
    if (r.error === 'expired') {
      window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    setLoad({
      kind: 'state',
      state: r.error === 'forbidden' ? 'learner' : r.error === 'offline' ? 'offline' : r.error === 'missing' ? 'notFound' : r.error === 'busy' ? 'busy' : 'error',
    });
  }, [lessonId, mode]);

  useEffect(() => {
    void fetchText();
  }, [fetchText]);

  if (load.kind === 'loading') return <EditorSkeleton />;
  if (load.kind === 'state') {
    if (load.state === 'notFound') {
      return (
        <div data-state="notFound" className="rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center">
          <p className="text-lg font-extrabold">{t.notText}</p>
          <Button asChild variant="outline" className="mt-6">
            <a href={`/studio/courses/${courseId}`}>{t.back}</a>
          </Button>
        </div>
      );
    }
    return <StudioState s={studio} kind={!online ? 'offline' : load.state} onRetry={() => void fetchText()} />;
  }
  return <Editor t={t} courseId={courseId} initial={load.text} initialSettings={load.settings} mode={mode} online={online} />;
}

// ------------------------------------------------------------------ editor

type Status = { kind: 'clean'; at: Date | null } | { kind: 'dirty' } | { kind: 'saving' } | { kind: 'failed'; offline: boolean };

function Editor({
  t,
  courseId,
  initial,
  initialSettings,
  mode,
  online,
}: {
  t: TextStrings;
  courseId: string;
  initial: StudioText;
  initialSettings: AssignmentSettings | null;
  mode: Mode;
  online: boolean;
}) {
  const id = initial.contentItemId;
  const [settings, setSettings] = useState<AssignmentSettings>(initialSettings ?? { acceptsText: true, acceptsFiles: true, suggestedDays: null });
  const [savedSettings, setSavedSettings] = useState(JSON.stringify(initialSettings ?? settings));
  const [body, setBody] = useState(initial.body);
  const [saved, setSaved] = useState(initial.body);
  const [images, setImages] = useState(initial.images);
  const [status, setStatus] = useState<Status>({ kind: 'clean', at: null });
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [pane, setPane] = useState<'write' | 'preview'>('write');
  const [imageState, setImageState] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  // A draft from before, different from what was saved: offered, never forced.
  useEffect(() => {
    const kept = readDraft(id);
    if (kept !== null && kept !== initial.body) setDraft(kept);
  }, [id, initial.body]);

  // Kept on this device as it is typed, half a second after the last key.
  useEffect(() => {
    if (body === saved) return;
    const timer = setTimeout(() => writeDraft(id, body), 500);
    return () => clearTimeout(timer);
  }, [id, body, saved]);

  const dirty = body !== saved || (mode === 'assignment' && JSON.stringify(settings) !== savedSettings);
  const empty = !body.trim();
  const tooLong = body.length > MAX_TEXT_CHARS;

  const save = useCallback(async () => {
    if (empty || tooLong || status.kind === 'saving') return;
    setStatus({ kind: 'saving' });
    writeDraft(id, body);
    const r = await postJson<{ text: StudioText; removed: Removed }>(
      `/api/studio/lessons/${id}/${mode === 'assignment' ? 'assignment' : 'text'}`,
      mode === 'assignment' ? { body, ...settings } : { body },
    );
    if (!r.ok) {
      if (r.error === 'expired') {
        window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
        return;
      }
      setStatus({ kind: 'failed', offline: r.error === 'offline' });
      return;
    }
    const kept = r.data.text.body;
    setBody(kept);
    setSaved(kept);
    setSavedSettings(JSON.stringify(settings));
    setImages(r.data.text.images);
    writeDraft(id, null);
    const lost = r.data.removed;
    setRemoved(lost.html + lost.images + lost.links > 0 ? lost : null);
    setStatus({ kind: 'clean', at: new Date() });
  }, [body, empty, id, status.kind, tooLong, mode, settings]);

  // Ctrl/Cmd + S saves, as every editor does.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // Leaving with unsaved words asks first; the draft is on the device either way.
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  /** Wraps the selection, or inserts a block on its own line, and keeps the cursor sensible. */
  const insert = (kind: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const picked = body.slice(start, end);
    const lineStart = body.lastIndexOf('\n', start - 1) + 1;
    const block = (text: string) => {
      const before = body.slice(0, start);
      const lead = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      return { text: `${lead}${text}\n\n`, from: start, to: end };
    };
    const wrap = (left: string, right: string, fallback: string) => ({ text: `${left}${picked || fallback}${right}`, from: start, to: end });
    const op =
      kind === 'h2'
        ? { text: `## ${body.slice(lineStart, end).replace(/^#+\s*/, '') || 'Heading'}`, from: lineStart, to: end }
        : kind === 'h3'
          ? { text: `### ${body.slice(lineStart, end).replace(/^#+\s*/, '') || 'Subheading'}`, from: lineStart, to: end }
          : kind === 'bold'
            ? wrap('**', '**', 'bold words')
            : kind === 'italic'
              ? wrap('*', '*', 'words')
              : kind === 'ul'
                ? block((picked || 'First point\nSecond point').split('\n').map((l) => `- ${l}`).join('\n'))
                : kind === 'ol'
                  ? block((picked || 'First step\nSecond step').split('\n').map((l, i) => `${i + 1}. ${l}`).join('\n'))
                  : kind === 'quote'
                    ? block((picked || 'A line worth remembering').split('\n').map((l) => `> ${l}`).join('\n'))
                    : kind === 'link'
                      ? wrap('[', '](https://)', 'link text')
                      : kind === 'table'
                        ? block('| Column | Column |\n| --- | --- |\n| Value | Value |')
                        : kind === 'formula'
                          ? wrap('$', '$', 'x^2 + y^2 = r^2')
                          : kind === 'code'
                            ? picked.includes('\n')
                              ? block(`\`\`\`\n${picked}\n\`\`\``)
                              : wrap('`', '`', 'code')
                            : null;
    if (!op) return;
    const next = body.slice(0, op.from) + op.text + body.slice(op.to);
    setBody(next);
    if (status.kind === 'clean' || status.kind === 'failed') setStatus({ kind: 'dirty' });
    requestAnimationFrame(() => {
      el?.focus();
      const caret = op.from + op.text.length;
      el?.setSelectionRange(caret, caret);
    });
  };

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    if (!TEXT_IMAGE_TYPES.includes(file.type)) return setImageState({ busy: false, problem: t.imageProblem['type']! });
    if (file.size > MAX_TEXT_IMAGE_BYTES) return setImageState({ busy: false, problem: t.imageProblem['size']! });
    setImageState({ busy: true, problem: null });
    const form = new FormData();
    form.append('image', file, file.name);
    const r = await postForm<{ id: string; url: string; markdown: string }>(`/api/studio/lessons/${id}/text/images`, form);
    if (!r.ok) {
      const why = r.detail?.['fields'] as Record<string, string> | undefined;
      return setImageState({ busy: false, problem: (why?.['image'] && t.imageProblem[why['image']]) || t.imageFailed });
    }
    setImages((m) => ({ ...m, [r.data.id]: r.data.url }));
    setImageState({ busy: false, problem: null });
    const el = area.current;
    const at = el?.selectionStart ?? body.length;
    const alt = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const md = `![${alt}](image:${r.data.id})`;
    const before = body.slice(0, at);
    const lead = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    setBody(`${before}${lead}${md}\n\n${body.slice(at)}`);
    setStatus({ kind: 'dirty' });
  };

  const words = (body.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).length;
  const statusLine =
    status.kind === 'saving'
      ? t.saving
      : status.kind === 'failed'
        ? null
        : dirty
          ? t.unsaved
          : status.kind === 'clean' && status.at
            ? t.savedAt(status.at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))
            : saved
              ? t.saved
              : null;

  const TOOLS: [string, LucideIcon][] = [
    ['h2', Heading2],
    ['h3', Heading3],
    ['bold', Bold],
    ['italic', Italic],
    ['ul', List],
    ['ol', ListOrdered],
    ['quote', Quote],
    ['link', Link2],
    ['table', Table2],
    ['formula', Sigma],
    ['code', Code2],
  ];

  return (
    <div data-view="text-editor">
      <a href={`/studio/courses/${courseId}`} className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t.back}
      </a>
      <header className="mb-5 mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{mode === 'assignment' ? t.assignmentKicker : t.kicker}</p>
          <h1 className="mt-1 text-balance text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">{initial.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t.words(words)} · {t.readTime(Math.max(1, Math.round(words / 200)))}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {statusLine ? (
            <span data-save={status.kind} className={cn('flex items-center gap-1.5 text-sm font-semibold', dirty ? 'text-foreground/70' : 'text-primary')}>
              {status.kind === 'saving' ? <Spinner className="[&_svg]:size-4" /> : !dirty ? <Check className="size-4" aria-hidden="true" /> : null}
              {statusLine}
            </span>
          ) : null}
          <Button onClick={() => void save()} disabled={!dirty || empty || tooLong || status.kind === 'saving'} title={t.shortcut}>
            <Save aria-hidden="true" />
            {t.save}
          </Button>
        </div>
      </header>

      {mode === 'assignment' ? (
        <section aria-label={t.takes} className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-card border bg-card px-5 py-4 shadow-soft" data-part="assignment-settings">
          <span className="text-sm font-bold">{t.takes}</span>
          {(['acceptsText', 'acceptsFiles'] as const).map((k) => (
            <label key={k} className="flex items-center gap-2 text-[15px] font-semibold">
              <Checkbox
                checked={settings[k]}
                onCheckedChange={(c) => {
                  const next = { ...settings, [k]: c === true };
                  if (!next.acceptsText && !next.acceptsFiles) return;
                  setSettings(next);
                  if (status.kind !== 'saving') setStatus({ kind: 'dirty' });
                }}
              />
              {k === 'acceptsText' ? t.takesWords : t.takesFiles}
            </label>
          ))}
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <span id="assignment-days">{t.suggestedDays}</span>
            <Select
              value={String(settings.suggestedDays ?? 0)}
              onValueChange={(v) => {
                setSettings({ ...settings, suggestedDays: Number(v) || null });
                if (status.kind !== 'saving') setStatus({ kind: 'dirty' });
              }}
            >
              <SelectTrigger aria-labelledby="assignment-days" className="min-w-[9rem]" data-field="suggested-days">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">{t.noSuggestion}</SelectItem>
                {[1, 2, 3, 5, 7, 14, 30].map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {t.days(d)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>
      ) : null}
      {draft !== null ? (
        <Alert tone="info" title={t.restoreTitle} className="mb-4">
          <span className="flex flex-wrap items-center justify-between gap-3">
            {t.restoreBody}
            <span className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setBody(draft);
                  setDraft(null);
                  setStatus({ kind: 'dirty' });
                }}
              >
                {t.restore}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  writeDraft(id, null);
                  setDraft(null);
                }}
              >
                {t.discard}
              </Button>
            </span>
          </span>
        </Alert>
      ) : null}
      {status.kind === 'failed' ? (
        <div data-state={status.offline || !online ? 'offline' : 'error'}>
          <Alert tone={status.offline || !online ? 'offline' : 'error'} className="mb-4">
            {status.offline || !online ? t.saveOffline : t.saveFailed}
          </Alert>
        </div>
      ) : null}
      {removed ? (
        <Alert tone="info" title={t.removedTitle} className="mb-4">
          {t.removed(removed)}
        </Alert>
      ) : null}

      {/* Write / Preview on a phone; side by side from a wide screen. */}
      <div role="tablist" aria-label={t.tools} className="mb-3 grid grid-cols-2 gap-2 lg:hidden">
        {(['write', 'preview'] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={pane === p}
            onClick={() => setPane(p)}
            className={cn('h-10 rounded-button border text-sm font-semibold', pane === p ? 'border-ink bg-ink text-white' : 'bg-card text-muted-foreground')}
          >
            {p === 'write' ? t.write : t.preview}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className={cn('min-w-0 flex-col overflow-hidden rounded-card border bg-card shadow-soft', pane === 'write' ? 'flex' : 'hidden lg:flex')}>
          <div role="toolbar" aria-label={t.tools} className="flex flex-wrap items-center gap-1 border-b bg-muted/50 px-2 py-1.5">
            {TOOLS.map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                data-tool={key}
                title={t.tool[key]}
                aria-label={t.tool[key]}
                onClick={() => insert(key)}
                className="inline-flex size-9 items-center justify-center rounded-[10px] text-foreground/75 transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
              >
                <Icon className="size-[18px]" aria-hidden="true" />
              </button>
            ))}
            <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
            <button
              type="button"
              data-tool="image"
              onClick={() => picker.current?.click()}
              disabled={imageState.busy}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 text-sm font-semibold text-foreground/75 hover:bg-card hover:text-foreground disabled:opacity-60"
            >
              {imageState.busy ? <Spinner className="[&_svg]:size-4" /> : <ImagePlus className="size-[18px]" aria-hidden="true" />}
              {imageState.busy ? t.uploadingImage : t.tool['image']}
            </button>
            <input
              ref={picker}
              type="file"
              accept={TEXT_IMAGE_TYPES.join(',')}
              className="sr-only"
              tabIndex={-1}
              aria-label={t.tool['image']}
              onChange={(e) => {
                void addImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
          {imageState.problem ? (
            <p role="alert" className="flex items-center gap-2 border-b bg-destructive/[0.05] px-4 py-2 text-[13px] font-medium text-destructive">
              <TriangleAlert className="size-4" aria-hidden="true" />
              {imageState.problem}
            </p>
          ) : null}
          <textarea
            ref={area}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              if (status.kind !== 'saving') setStatus({ kind: 'dirty' });
            }}
            placeholder={t.placeholder}
            spellCheck
            aria-label={t.write}
            className="min-h-[60dvh] w-full flex-1 resize-none bg-card px-5 py-4 font-mono text-[15px] leading-7 outline-none placeholder:text-muted-foreground/70"
          />
          <p className="border-t bg-muted/40 px-4 py-2 text-[12px] text-muted-foreground">
            {empty ? t.emptyHint : tooLong ? <span className="font-semibold text-destructive">{t.tooLong}</span> : `${t.draftKept} ${t.shortcut}.`}
          </p>
        </section>

        <section className={cn('min-w-0 rounded-card border bg-card px-5 py-6 shadow-soft sm:px-8 sm:py-8', pane === 'preview' ? 'block' : 'hidden lg:block')} aria-label={t.preview}>
          <p className="mb-5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{t.preview}</p>
          {body.trim() ? <LessonText body={body} images={images} /> : <p className="text-muted-foreground">{t.previewEmpty}</p>}
        </section>
      </div>
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div aria-busy="true" data-state="loading">
      <Skeleton className="h-4 w-36" />
      <Skeleton className="mt-6 h-9" width="48%" />
      <Skeleton className="mt-2 h-4 w-40" />
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-[60dvh] w-full rounded-card" />
        <Skeleton className="hidden h-[60dvh] w-full rounded-card lg:block" />
      </div>
    </div>
  );
}
