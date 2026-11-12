'use client';

/**
 * The curriculum: sections and lessons as a tree the creator drags into shape,
 * and the uploads that fill it (S4-PUB-06).
 *
 * A section is a label on a run of lessons (@campus-os/authoring), so every
 * move here is a new order of the one flat playlist, saved whole. An empty
 * section exists only on this page until a lesson lands in it. Uploads are
 * not in the playlist yet - the API refuses a lesson whose film has not been
 * sent and approved - so they are drawn in their section from their own state
 * and join the playlist when `attach` succeeds.
 *
 * Drag is dnd-kit, with a keyboard sensor, so the tree is reorderable without
 * a mouse: focus a handle, Space, arrows, Space.
 */
import type { CollisionDetection, DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, TouchSensor, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { moveLessonTo, renameSection, reorderSections, runningTime } from '@campus-os/authoring';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpenText, Check, ClipboardPen, ListChecks, Clock3, FileText, Film, PencilRuler, Smartphone, FolderPlus, GripVertical, PencilLine, Plus, RotateCcw, Trash2, UploadCloud, WifiOff, X } from 'lucide-react';
import { createContext, useContext, useId, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import type { CourseStrings } from './course-strings.ts';
import type { StudioLesson, TreeSection } from './course.ts';
import { checkSectionName, treeOf } from './course.ts';
import { VideoChip } from './course-views.tsx';
import { checkDocumentFile, checkVideoFile, DOCUMENT_ACCEPT, probeDuration, titleFromFile } from './upload.ts';

/** An upload on its way into the course. */
export interface UploadItem {
  key: string;
  /** A film to the video service, a file through this site to the API (S4-PUB-13), or a lesson to write (S4-PUB-14). */
  kind: 'video' | 'file' | 'text' | 'quiz' | 'assignment';
  title: string;
  section: string | null;
  file: File | null;
  durationSeconds: number;
  contentItemId: string | null;
  pct: number;
  /** Which step it is on, or stopped at: making the lesson, sending the film, adding it to the course. */
  stage: 'start' | 'send' | 'attach';
  phase: 'working' | 'failed' | 'offline';
  error: string | null;
}

export interface NewLesson {
  kind: 'video' | 'file' | 'text' | 'quiz' | 'assignment';
  title: string;
  /** None for a text lesson: it is written after it is made. */
  file: File | null;
  durationSeconds: number;
  section: string | null;
}

const SEC = 'sec|';
const LES = 'les|';
const EMPTY = 'empty|';

const fmtSize = (bytes: number): string =>
  bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const clock = (seconds: number | null): string | null => {
  if (!seconds) return null;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

export function Curriculum({
  cs,
  lessons,
  drafts,
  uploads,
  disabled,
  saveNote,
  onLessons,
  onDrafts,
  onAddLesson,
  onRetryUpload,
  onCancelUpload,
  courseId,
}: {
  courseId?: string | undefined;
  cs: CourseStrings;
  lessons: StudioLesson[];
  drafts: string[];
  uploads: UploadItem[];
  disabled: boolean;
  saveNote: ReactNode;
  onLessons: (next: StudioLesson[]) => void;
  onDrafts: (next: string[]) => void;
  onAddLesson: (lesson: NewLesson) => void;
  onRetryUpload: (key: string) => void;
  onCancelUpload: (key: string) => void;
}) {
  // Sections an upload is heading for are on the page even before the lesson lands.
  const pendingSections = uploads.map((u) => u.section).filter((t): t is string => t !== null);
  const tree = treeOf(lessons, [...drafts, ...pendingSections.filter((t) => !drafts.includes(t))]);
  const titles = tree.map((t) => t.title);
  const [adding, setAdding] = useState<{ section: string | null } | null>(null);
  const [newSection, setNewSection] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const savedRuns = tree.filter((t) => t.lessons.length > 0).length;

  const collision: CollisionDetection = (args) => {
    const kind = String(args.active.id).startsWith(SEC) ? SEC : LES;
    if (kind === LES) {
      const empties = args.droppableContainers.filter((c) => String(c.id).startsWith(EMPTY));
      const inEmpty = pointerWithin({ ...args, droppableContainers: empties });
      if (inEmpty.length) return inEmpty;
    }
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith(kind)) });
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const from = String(e.active.id);
    const to = e.over ? String(e.over.id) : null;
    if (!to || from === to) return;
    if (from.startsWith(SEC) && to.startsWith(SEC)) {
      const a = tree.findIndex((t) => SEC + t.key === from);
      const b = tree.findIndex((t) => SEC + t.key === to);
      if (a < 0 || b < 0) return;
      if (a < savedRuns && b < savedRuns) onLessons(reorderSections(lessons, a, b) as StudioLesson[]);
      else if (a >= savedRuns && b >= savedRuns) {
        const order = tree.slice(savedRuns).map((t) => t.title as string);
        const [moving] = order.splice(a - savedRuns, 1);
        order.splice(b - savedRuns, 0, moving!);
        onDrafts(order);
      }
      return;
    }
    if (from.startsWith(LES)) {
      const id = from.slice(LES.length);
      if (to.startsWith(EMPTY)) {
        const target = tree.find((t) => EMPTY + t.key === to);
        if (target) onLessons(moveLessonTo(lessons, id, target.title, 0) as StudioLesson[]);
        return;
      }
      if (to.startsWith(LES)) {
        const overId = to.slice(LES.length);
        const target = tree.find((t) => t.lessons.some((l) => l.contentItemId === overId));
        if (!target) return;
        const others = target.lessons.filter((l) => l.contentItemId !== id);
        let index = others.findIndex((l) => l.contentItemId === overId);
        // Dropping onto a later neighbour in the same section lands after it, as the list showed.
        const sameRun = target.lessons.some((l) => l.contentItemId === id);
        const fromIndex = target.lessons.findIndex((l) => l.contentItemId === id);
        const overIndex = target.lessons.findIndex((l) => l.contentItemId === overId);
        if (sameRun && fromIndex < overIndex) index += 1;
        onLessons(moveLessonTo(lessons, id, target.title, index) as StudioLesson[]);
      }
    }
  };

  const activeLesson = activeId?.startsWith(LES) ? lessons.find((l) => LES + l.contentItemId === activeId) : null;
  const activeSection = activeId?.startsWith(SEC) ? tree.find((t) => SEC + t.key === activeId) : null;
  const totalSeconds = lessons.reduce((sum, l) => sum + (l.durationSeconds ?? 0), 0);
  const time = runningTime(totalSeconds);

  return (
    <CourseIdContext.Provider value={courseId}>
    <section aria-labelledby="curriculum-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7" data-tab="curriculum">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="curriculum-h" className="text-xl font-extrabold tracking-tight">
            {cs.curriculumTitle}
          </h2>
          <p className="mt-1 max-w-xl text-pretty text-[15px] text-muted-foreground">{cs.curriculumBody}</p>
          {lessons.length > 0 ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold text-muted-foreground">
              <span>{cs.sections(tree.length)}</span>
              <span aria-hidden="true">·</span>
              <span>{cs.lessons(lessons.length)}</span>
              {time ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{cs.totalTime(time)}</span>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">{saveNote}</div>
      </div>

      {tree.length === 0 ? (
        <CurriculumEmpty cs={cs} disabled={disabled} onStart={(title) => onDrafts([title])} />
      ) : (
        <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
          <SortableContext items={tree.map((t) => SEC + t.key)} strategy={verticalListSortingStrategy}>
            <ol className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4">
              {tree.map((section, i) => (
                <SectionCard
                  key={section.key}
                  cs={cs}
                  section={section}
                  index={i}
                  disabled={disabled}
                  titles={titles}
                  uploads={uploads.filter((u) => u.section === section.title)}
                  isDraft={section.lessons.length === 0}
                  onRename={(to) => {
                    if (section.lessons.length === 0) onDrafts(drafts.map((d) => (d === section.title ? to : d)));
                    else if (section.title === null) onLessons(lessons.map((l) => (l.sectionTitle === null ? { ...l, sectionTitle: to } : l)));
                    else onLessons(renameSection(lessons, section.title, to).lessons as StudioLesson[]);
                  }}
                  onRemove={() => onDrafts(drafts.filter((d) => d !== section.title))}
                  onRemoveLesson={(id) => onLessons(lessons.filter((l) => l.contentItemId !== id))}
                  onAddLesson={() => setAdding({ section: section.title })}
                  onRetryUpload={onRetryUpload}
                  onCancelUpload={onCancelUpload}
                />
              ))}
            </ol>
          </SortableContext>
          <DragOverlay>
            {activeLesson ? (
              <div className="rounded-[16px] border bg-card shadow-card ring-2 ring-primary/30">
                <LessonFace cs={cs} lesson={activeLesson} label="" />
              </div>
            ) : activeSection ? (
              <div className="flex items-center gap-3 rounded-[20px] border bg-card px-4 py-3.5 shadow-card ring-2 ring-primary/30">
                <GripVertical className="size-5 text-muted-foreground" aria-hidden="true" />
                <span className="font-extrabold">{activeSection.title ?? cs.noSection}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {tree.length > 0 ? (
        <div className="mt-4">
          {newSection === null ? (
            <Button variant="outline" className="w-full border-dashed sm:w-auto" disabled={disabled} onClick={() => setNewSection('')}>
              <FolderPlus aria-hidden="true" />
              {cs.addSection}
            </Button>
          ) : (
            <SectionNameForm
              cs={cs}
              initial=""
              taken={titles}
              onCancel={() => setNewSection(null)}
              onSave={(title) => {
                onDrafts([...drafts, title]);
                setNewSection(null);
              }}
            />
          )}
        </div>
      ) : null}

      <LessonDialog
        cs={cs}
        open={adding !== null}
        section={adding?.section ?? null}
        onOpenChange={(open) => (open ? null : setAdding(null))}
        onAdd={(lesson) => {
          setAdding(null);
          onAddLesson(lesson);
        }}
      />
    </section>
    </CourseIdContext.Provider>
  );
}

// ---------------------------------------------------------------- empty

function CurriculumEmpty({ cs, disabled, onStart }: { cs: CourseStrings; disabled: boolean; onStart: (title: string) => void }) {
  const [name, setName] = useState(cs.firstSection);
  const id = useId();
  const problem = checkSectionName(name, []);
  return (
    <div data-state="empty" className="mt-6 flex flex-col items-center rounded-[22px] border border-dashed bg-muted/40 px-6 py-12 text-center">
      <span className="mb-5 flex size-16 items-center justify-center rounded-[22px] bg-secondary text-secondary-foreground">
        <FolderPlus className="size-8" aria-hidden="true" />
      </span>
      <h3 className="text-xl font-extrabold tracking-tight">{cs.curriculumEmptyTitle}</h3>
      <p className="mt-2 max-w-md text-pretty text-[15px] text-muted-foreground">{cs.curriculumEmptyBody}</p>
      <form
        className="mt-7 flex w-full max-w-md flex-col gap-2.5 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) onStart(name.trim());
        }}
      >
        <label htmlFor={id} className="sr-only">
          {cs.sectionName}
        </label>
        <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder={cs.sectionPlaceholder} maxLength={120} />
        <Button type="submit" disabled={disabled || problem !== null} className="sm:flex-none">
          <Plus aria-hidden="true" />
          {cs.addSection}
        </Button>
      </form>
    </div>
  );
}

// -------------------------------------------------------------- section

function SectionNameForm({ cs, initial, taken, current, onSave, onCancel }: { cs: CourseStrings; initial: string; taken: (string | null)[]; current?: string | null; onSave: (title: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [tried, setTried] = useState(false);
  const id = useId();
  const problem = checkSectionName(name, taken, current);
  return (
    <form
      className="flex w-full flex-col gap-2 sm:flex-row sm:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!problem) onSave(name.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          {cs.sectionName}
        </label>
        <Input
          id={id}
          autoFocus
          value={name}
          maxLength={120}
          placeholder={cs.sectionPlaceholder}
          aria-invalid={tried && problem ? true : undefined}
          aria-describedby={tried && problem ? `${id}-p` : undefined}
          onChange={(e) => setName(e.target.value)}
          className="h-10"
        />
        {tried && problem ? (
          <p id={`${id}-p`} className="mt-1.5 text-[13px] font-medium text-destructive">
            {cs.sectionProblem[problem]}
          </p>
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" className="h-10 flex-1 sm:flex-none">
          <Check aria-hidden="true" />
          {initial ? cs.rename : cs.addSectionCta}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-10" onClick={onCancel}>
          {cs.cancel}
        </Button>
      </div>
    </form>
  );
}

function SectionCard({
  cs,
  section,
  index,
  disabled,
  titles,
  uploads,
  isDraft,
  onRename,
  onRemove,
  onRemoveLesson,
  onAddLesson,
  onRetryUpload,
  onCancelUpload,
}: {
  cs: CourseStrings;
  section: TreeSection;
  index: number;
  disabled: boolean;
  titles: (string | null)[];
  uploads: UploadItem[];
  isDraft: boolean;
  onRename: (to: string) => void;
  onRemove: () => void;
  onRemoveLesson: (id: string) => void;
  onAddLesson: () => void;
  onRetryUpload: (key: string) => void;
  onCancelUpload: (key: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: SEC + section.key, disabled });
  const { setNodeRef: setEmptyRef, isOver } = useDroppable({ id: EMPTY + section.key, disabled: !isDraft });
  const [renaming, setRenaming] = useState(false);
  const title = section.title ?? cs.noSection;
  const seconds = section.lessons.reduce((sum, l) => sum + (l.durationSeconds ?? 0), 0);
  const time = runningTime(seconds);
  const count = section.lessons.length + uploads.length;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-section={section.title ?? ''}
      className={cn('min-w-0 rounded-[22px] border bg-background/70', isDragging && 'opacity-40')}
    >
      <div className="flex items-center gap-2 border-b px-3 py-3 sm:gap-3 sm:px-4">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          disabled={disabled}
          aria-label={cs.dragSection(title)}
          className="flex size-9 flex-none cursor-grab touch-none items-center justify-center rounded-[12px] text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 active:cursor-grabbing disabled:opacity-40"
        >
          <GripVertical className="size-5" aria-hidden="true" />
        </button>
        {renaming ? (
          <SectionNameForm
            cs={cs}
            initial={section.title ?? ''}
            current={section.title}
            taken={titles}
            onCancel={() => setRenaming(false)}
            onSave={(to) => {
              setRenaming(false);
              onRename(to);
            }}
          />
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">{cs.sectionLabel(index + 1)}</p>
              <h3 className="truncate text-[17px] font-extrabold tracking-tight">{title}</h3>
            </div>
            <span className="hidden flex-none text-[13px] font-semibold text-muted-foreground sm:inline">
              {cs.lessons(count)}
              {time ? ` · ${time}` : ''}
            </span>
            <Button variant="ghost" size="icon" className="size-9 flex-none" disabled={disabled} onClick={() => setRenaming(true)} aria-label={`${cs.rename}: ${title}`}>
              <PencilLine className="size-[18px]" aria-hidden="true" />
            </Button>
            {isDraft && uploads.length === 0 ? (
              <Button variant="ghost" size="icon" className="size-9 flex-none text-muted-foreground hover:text-destructive" disabled={disabled} onClick={onRemove} aria-label={`${cs.removeSection}: ${title}`}>
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </Button>
            ) : null}
          </>
        )}
      </div>

      <div className="p-2.5 sm:p-3">
        {section.lessons.length > 0 ? (
          <SortableContext items={section.lessons.map((l) => LES + l.contentItemId)} strategy={verticalListSortingStrategy}>
            <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">
              {section.lessons.map((lesson, i) => (
                <LessonRow key={lesson.contentItemId} cs={cs} lesson={lesson} label={cs.lessonLabel(index + 1, i + 1)} disabled={disabled} onRemove={() => onRemoveLesson(lesson.contentItemId)} />
              ))}
            </ol>
          </SortableContext>
        ) : uploads.length === 0 ? (
          <div
            ref={setEmptyRef}
            className={cn(
              'flex flex-col items-center justify-center rounded-[16px] border border-dashed px-4 py-6 text-center transition-colors',
              isOver ? 'border-primary bg-secondary' : 'bg-muted/40',
            )}
          >
            <p className="text-sm font-bold">{cs.emptySectionTitle}</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{cs.emptySectionBody}</p>
          </div>
        ) : null}

        {uploads.length > 0 ? (
          <ol className={cn('grid grid-cols-[minmax(0,1fr)] gap-2', section.lessons.length > 0 && 'mt-2')}>
            <AnimatePresence initial={false}>
              {uploads.map((u) => (
                <motion.li key={u.key} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                  <UploadRow cs={cs} upload={u} onRetry={() => onRetryUpload(u.key)} onCancel={() => onCancelUpload(u.key)} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        ) : null}

        <button
          type="button"
          disabled={disabled}
          onClick={onAddLesson}
          className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-[16px] border border-dashed border-primary/35 text-sm font-bold text-primary transition-colors hover:border-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50"
        >
          <Plus className="size-[18px]" aria-hidden="true" />
          {cs.addLesson}
        </button>
      </div>
    </li>
  );
}

// --------------------------------------------------------------- lessons

/** The course a curriculum belongs to, for a text lesson's Write link (S4-PUB-14). */
const CourseIdContext = createContext<string | undefined>(undefined);

function LessonFace({ cs, lesson, label, handle, actions }: { cs: CourseStrings; lesson: StudioLesson; label: string; handle?: ReactNode; actions?: ReactNode }) {
  const courseId = useContext(CourseIdContext);
  const length = clock(lesson.durationSeconds);
  return (
    <div className="flex items-center gap-2 px-2 py-2 sm:gap-3 sm:px-2.5">
      {handle}
      <span
        className={cn(
          'hidden size-10 flex-none items-center justify-center rounded-[12px] sm:flex',
          lesson.kind === 'video' ? 'bg-secondary text-secondary-foreground' : 'bg-highlight text-highlight-foreground',
        )}
      >
        {lesson.kind === 'video' ? (
          <Film className="size-[18px]" aria-hidden="true" />
        ) : lesson.kind === 'text' ? (
          <BookOpenText className="size-[18px]" aria-hidden="true" />
        ) : lesson.kind === 'quiz' ? (
          <ListChecks className="size-[18px]" aria-hidden="true" />
        ) : lesson.kind === 'assignment' ? (
          <ClipboardPen className="size-[18px]" aria-hidden="true" />
        ) : (
          <FileText className="size-[18px]" aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-2">
          {label ? <span className="flex-none text-[12px] font-bold tabular-nums text-muted-foreground">{label}</span> : null}
          <span className="line-clamp-2 min-w-0 text-[15px] font-semibold leading-snug sm:line-clamp-1">{lesson.title}</span>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
          {length ? (
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
              <Clock3 className="size-3" aria-hidden="true" />
              {length}
            </span>
          ) : null}
          {lesson.videoStatus && lesson.videoStatus !== 'ready' ? <VideoChip cs={cs} state={lesson.videoStatus} /> : null}
          {lesson.videoStatus === 'errored' && lesson.videoFailure ? <span className="text-destructive">{lesson.videoFailure}</span> : null}
          {lesson.orientation === 'vertical' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-secondary-foreground" data-part="vertical">
              <Smartphone className="size-3" aria-hidden="true" />
              {cs.vertical}
            </span>
          ) : null}
        </p>
      </div>
      {lesson.kind === 'assignment' ? (
        <a
          href={courseId ? `/studio/courses/${courseId}/assignments/${lesson.contentItemId}` : undefined}
          data-part="edit-brief"
          className="inline-flex flex-none items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-bold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          <ClipboardPen className="size-3.5" aria-hidden="true" />
          {cs.editBrief}
        </a>
      ) : lesson.kind === 'quiz' ? (
        <a
          href={courseId ? `/studio/courses/${courseId}/quizzes/${lesson.contentItemId}` : undefined}
          data-part="edit-quiz"
          className="inline-flex flex-none items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-bold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          <ListChecks className="size-3.5" aria-hidden="true" />
          {cs.editQuiz}
        </a>
      ) : lesson.kind === 'text' ? (
        <a
          href={courseId ? `/studio/courses/${courseId}/lessons/${lesson.contentItemId}` : undefined}
          data-part="write"
          className="inline-flex flex-none items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-bold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          <PencilRuler className="size-3.5" aria-hidden="true" />
          {cs.writeLesson}
        </a>
      ) : lesson.kind !== 'video' ? (
        <span className="hidden flex-none items-center gap-1 rounded-full bg-highlight px-2.5 py-1 text-[12px] font-bold text-highlight-foreground sm:inline-flex" data-part="file">
          <FileText className="size-3.5" aria-hidden="true" />
          {cs.fileLesson}
        </span>
      ) : lesson.videoStatus === 'ready' || lesson.videoStatus === null ? (
        <span className="hidden flex-none sm:inline-flex">
          <VideoChip cs={cs} state="ready" />
        </span>
      ) : null}
      {actions}
    </div>
  );
}

function LessonRow({ cs, lesson, label, disabled, onRemove }: { cs: CourseStrings; lesson: StudioLesson; label: string; disabled: boolean; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: LES + lesson.contentItemId, disabled });
  const [confirming, setConfirming] = useState(false);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-lesson={lesson.contentItemId}
      className={cn('min-w-0 rounded-[16px] border bg-card', isDragging && 'opacity-40')}
    >
      <LessonFace
        cs={cs}
        lesson={lesson}
        label={label}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            disabled={disabled}
            aria-label={cs.dragLesson(lesson.title)}
            className="flex size-8 flex-none cursor-grab touch-none items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 active:cursor-grabbing disabled:opacity-40"
          >
            <GripVertical className="size-[18px]" aria-hidden="true" />
          </button>
        }
        actions={
          confirming ? (
            <span className="flex flex-none items-center gap-1">
              <Button size="sm" variant="ghost" className="h-8 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onRemove}>
                {cs.removeLesson}
              </Button>
              <Button size="icon" variant="ghost" className="size-8" onClick={() => setConfirming(false)} aria-label={cs.cancel}>
                <X className="size-4" aria-hidden="true" />
              </Button>
            </span>
          ) : (
            <Button variant="ghost" size="icon" className="size-9 flex-none text-muted-foreground hover:text-destructive" disabled={disabled} onClick={() => setConfirming(true)} aria-label={`${cs.removeLesson}: ${lesson.title}`}>
              <Trash2 className="size-[18px]" aria-hidden="true" />
            </Button>
          )
        }
      />
    </li>
  );
}

/** An upload in flight, or stopped with a way to try again. */
function UploadRow({ cs, upload, onRetry, onCancel }: { cs: CourseStrings; upload: UploadItem; onRetry: () => void; onCancel: () => void }) {
  const failed = upload.phase !== 'working';
  const status =
    upload.phase === 'offline'
      ? cs.uploadOffline
      : upload.phase === 'failed'
        ? (upload.error ?? cs.uploadFailed)
        : upload.stage === 'attach'
          ? cs.attaching
          : upload.stage === 'send'
            ? cs.uploading(upload.pct)
            : cs.uploading(0);
  return (
    <div data-upload={upload.phase} className={cn('overflow-hidden rounded-[16px] border', failed ? 'border-destructive/30 bg-destructive/[0.04]' : 'border-primary/25 bg-secondary/50')}>
      <div className="flex items-center gap-2 px-2 py-2 sm:gap-3 sm:px-2.5">
        <span className="flex size-8 flex-none items-center justify-center" aria-hidden="true" />
        <span className={cn('flex size-10 flex-none items-center justify-center rounded-[12px]', failed ? 'bg-destructive/10 text-destructive' : 'bg-primary text-primary-foreground')}>
          {upload.phase === 'offline' ? <WifiOff className="size-[18px]" aria-hidden="true" /> : failed ? <UploadCloud className="size-[18px]" aria-hidden="true" /> : <Spinner className="[&_svg]:size-[18px]" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[15px] font-semibold leading-snug sm:line-clamp-1">{upload.title}</p>
          <p className={cn('mt-0.5 truncate text-[12px] font-semibold', failed ? 'text-destructive' : 'text-secondary-foreground')} role={failed ? 'alert' : 'status'}>
            {status}
            {upload.file ? <span className="font-normal text-muted-foreground"> · {fmtSize(upload.file.size)}</span> : null}
          </p>
        </div>
        {failed ? (
          <Button size="sm" variant="outline" className="h-9 flex-none bg-card" onClick={onRetry}>
            <RotateCcw aria-hidden="true" />
            <span className="hidden sm:inline">{cs.uploadRetry}</span>
            <span className="sm:hidden">{cs.retry}</span>
          </Button>
        ) : null}
        {upload.stage !== 'attach' || failed ? (
          <Button size="icon" variant="ghost" className="size-9 flex-none text-muted-foreground" onClick={onCancel} aria-label={`${cs.uploadCancel}: ${upload.title}`}>
            <X className="size-[18px]" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {!failed ? (
        <div className="h-1.5 bg-primary/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.pct} aria-label={upload.title}>
          <motion.div className="h-full bg-primary" initial={false} animate={{ width: `${upload.stage === 'attach' ? 100 : upload.pct}%` }} transition={{ duration: 0.3 }} />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- add a lesson

type Picked = { file: File; seconds: number } | { problem: string } | { reading: true } | null;
type LessonKind = NewLesson['kind'];

function LessonDialog({ cs, open, section, onOpenChange, onAdd }: { cs: CourseStrings; open: boolean; section: string | null; onOpenChange: (open: boolean) => void; onAdd: (lesson: NewLesson) => void }) {
  const [kind, setKind] = useState<LessonKind>('video');
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Picked>(null);
  const [tried, setTried] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const reset = () => {
    setKind('video');
    setTitle('');
    setPicked(null);
    setTried(false);
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    if (kind === 'file') {
      const bad = checkDocumentFile(file);
      if (bad) {
        setPicked({ problem: cs.documentProblem[bad] ?? cs.documentProblem['type']! });
        return;
      }
      if (!title.trim()) setTitle(titleFromFile(file.name));
      setPicked({ file, seconds: 0 });
      return;
    }
    const problem = checkVideoFile(file);
    if (problem) {
      setPicked({ problem: cs.fileProblem[problem] ?? cs.fileProblem['type']! });
      return;
    }
    setPicked({ reading: true });
    if (!title.trim()) setTitle(titleFromFile(file.name));
    const seconds = await probeDuration(file);
    setPicked(seconds ? { file, seconds } : { problem: cs.fileProblem['unreadable']! });
  };

  const onDrop = (e: ReactDragEvent) => {
    e.preventDefault();
    setOver(false);
    void choose(e.dataTransfer.files[0]);
  };

  const ready = picked !== null && 'file' in picked;
  const titleProblem = tried && !title.trim() ? cs.field['required'] : null;
  const problems = kind === 'file' ? cs.documentProblem : cs.fileProblem;
  const fileProblem = picked && 'problem' in picked ? picked.problem : tried && !ready ? problems['required'] : null;
  const KindIcon = kind === 'file' ? FileText : Film;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title={cs.lessonDialogTitle}
      description={cs.lessonDialogBody(section ?? cs.noSection)}
      closeLabel={cs.close}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {cs.cancel}
          </Button>
          <Button
            form={`${id}-form`}
            type="submit"
            disabled={picked !== null && 'reading' in picked}
          >
            {kind === 'text' ? <PencilRuler aria-hidden="true" /> : kind === 'quiz' ? <ListChecks aria-hidden="true" /> : kind === 'assignment' ? <ClipboardPen aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
            {kind === 'text' ? cs.createAndWrite : kind === 'quiz' ? cs.createAndBuild : kind === 'assignment' ? cs.createAndBrief : cs.upload}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        // One column that may shrink, so a long file name truncates instead of widening the dialog.
        className="grid grid-cols-1 gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (kind === 'text' || kind === 'quiz' || kind === 'assignment') {
            if (!title.trim()) return;
            onAdd({ kind, title: title.trim(), file: null, durationSeconds: 0, section });
            reset();
            return;
          }
          if (!title.trim() || !picked || !('file' in picked)) return;
          onAdd({ kind, title: title.trim(), file: picked.file, durationSeconds: picked.seconds, section });
          reset();
        }}
      >
        <div role="radiogroup" aria-label={cs.lessonType} className="grid grid-cols-2 gap-2">
          {(
            [
              ['video', Film, cs.typeVideo, cs.typeVideoHint],
              ['file', FileText, cs.typeFile, cs.typeFileHint],
              ['text', BookOpenText, cs.typeText, cs.typeTextHint],
              ['quiz', ListChecks, cs.typeQuiz, cs.typeQuizHint],
              ['assignment', ClipboardPen, cs.typeAssignment, cs.typeAssignmentHint],
            ] as const
          ).map(([k, Icon, label, hint]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              data-kind={k}
              onClick={() => {
                if (k === kind) return;
                setKind(k);
                setPicked(null);
              }}
              className={cn(
                'flex items-center gap-3 rounded-[16px] border-2 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                kind === k ? 'border-primary bg-secondary' : 'border-border bg-card hover:border-primary/40',
              )}
            >
              <span className={cn('flex size-10 flex-none items-center justify-center rounded-[12px]', kind === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70')}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-bold">{label}</span>
                <span className="block text-[12px] leading-snug text-muted-foreground">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        {kind === 'text' || kind === 'quiz' || kind === 'assignment' ? (
          <p data-part="text-note" className="flex items-start gap-3 rounded-[18px] border bg-secondary/50 px-4 py-3.5 text-sm leading-relaxed text-secondary-foreground">
            <BookOpenText className="mt-0.5 size-[18px] flex-none" aria-hidden="true" />
            {kind === 'quiz' ? cs.quizNote : kind === 'assignment' ? cs.assignmentNote : cs.textNote}
          </p>
        ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'relative flex flex-col items-center justify-center rounded-[22px] border-2 border-dashed px-5 py-8 text-center transition-colors',
            over ? 'border-primary bg-secondary' : fileProblem ? 'border-destructive/50 bg-destructive/[0.04]' : ready ? 'border-primary/40 bg-secondary/50' : 'border-border bg-muted/40',
          )}
        >
          {picked && 'file' in picked ? (
            <div className="flex w-full items-center gap-3 text-left">
              <span className="flex size-12 flex-none items-center justify-center rounded-[14px] bg-primary text-primary-foreground">
                <KindIcon className="size-6" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{picked.file.name}</p>
                <p className="text-[13px] text-muted-foreground">
                  {fmtSize(picked.file.size)}
                  {picked.seconds ? ` · ${clock(picked.seconds)}` : ''}
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" className="bg-card" onClick={() => input.current?.click()}>
                {cs.changeFile}
              </Button>
            </div>
          ) : picked && 'reading' in picked ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground" role="status">
              <Spinner className="[&_svg]:size-4" />
              {cs.reading}
            </p>
          ) : (
            <>
              <span className="mb-3 flex size-14 items-center justify-center rounded-[18px] bg-card text-primary shadow-soft">
                <UploadCloud className="size-7" aria-hidden="true" />
              </span>
              <p className="font-extrabold">{kind === 'file' ? cs.dropFileTitle : cs.dropTitle}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{kind === 'file' ? cs.dropFileBody : cs.dropBody}</p>
              <Button type="button" size="sm" className="mt-4" onClick={() => input.current?.click()}>
                {kind === 'file' ? cs.chooseDocument : cs.chooseFile}
              </Button>
            </>
          )}
          <input
            ref={input}
            type="file"
            accept={kind === 'file' ? DOCUMENT_ACCEPT : 'video/*'}
            className="sr-only"
            tabIndex={-1}
            aria-label={cs.chooseFile}
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        )}
        {kind !== 'text' && kind !== 'quiz' && kind !== 'assignment' && fileProblem ? (
          <p className="-mt-3 text-[13px] font-medium text-destructive" role="alert">
            {fileProblem}
          </p>
        ) : null}
        <Field id={`${id}-title`} label={cs.lessonTitleLabel} error={titleProblem}>
          <Input id={`${id}-title`} value={title} maxLength={200} placeholder={cs.lessonTitlePlaceholder} onChange={(e) => setTitle(e.target.value)} aria-invalid={titleProblem ? true : undefined} />
        </Field>
      </form>
    </Dialog>
  );
}
