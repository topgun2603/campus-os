import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  FileQuestion,
  GraduationCap,
  GripVertical,
  Layers,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Button, Input, Select } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';
import type { AcademicClass, AcademicSection, AcademicSubject } from './academic.source.js';

type Strings = ReturnType<typeof useStrings>;

/**
 * Academic settings' own furniture.
 *
 * Kept apart from the screen because the screen is about what is loaded and
 * who may write it, and these are about what a class looks like on a row. The
 * only thing they share with the rest of the console is the tokens.
 */

/**
 * Six tints, taken in turn down the list.
 *
 * Keyed by position rather than by name or id: a school's classes are Grade 1
 * to Grade 12 and any hash of the name would put two greens together as often
 * as not. Going round a fixed ring means no two neighbours ever match, which
 * is the entire job the colour is doing here - it is a place-holder for a face,
 * so the eye can come back to the row it was on.
 */
const TINTS = [
  'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
  'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]',
  'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
  'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
  'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
  'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]',
] as const;

export const tintAt = (index: number): string => TINTS[index % TINTS.length] as string;

/**
 * One of the two big pickers above the panels.
 *
 * Deliberately larger than a form control. The year is the single thing on this
 * screen that can be got wrong invisibly - a class is a class IN a year, and
 * editing 2026-27 while believing it is 2027-28 leaves nothing behind to notice
 * - so it is stated at the size of a decision rather than tucked into a corner.
 */
export function PickerCard({
  icon,
  label,
  value,
  options,
  onChange,
  clearable = false,
  placeholder,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (next: string) => void;
  /**
   * Whether `''` is a real answer here, shown as `placeholder`.
   *
   * It has to go through the Select's own clearable path rather than being an
   * option with `value=""`. Radix refuses an empty item value outright - it
   * uses the empty string internally to mean "nothing is chosen" - so an
   * "All campuses" row written the obvious way throws the moment the list
   * opens.
   */
  clearable?: boolean;
  placeholder?: string | undefined;
}) {
  return (
    <div className="flex min-w-[220px] flex-1 items-center gap-3 rounded-section border border-border bg-card px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-inner bg-accent text-accent-foreground">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
          {label}
        </span>
        {/*
          The card is the control, so the trigger inside it drops its own
          border, padding and height. Two nested boxes for one choice reads as
          a control that has gone wrong rather than as emphasis.
        */}
        <Select
          label={label}
          value={value}
          onChange={onChange}
          options={options}
          clearable={clearable}
          {...(placeholder ? { placeholder } : {})}
          className="h-auto border-0 bg-transparent px-0 py-0 text-[13.5px] font-bold shadow-none hover:bg-transparent focus:ring-0"
        />
      </span>
    </div>
  );
}

export function YearIcon() {
  return <Calendar className="size-4" />;
}
export function CampusIcon() {
  return <MapPin className="size-4" />;
}
export function ClassesIcon() {
  return <Layers className="size-4" />;
}
export function SubjectsIcon() {
  return <BookOpen className="size-4" />;
}

// ------------------------------------------------------------- the class rail

export function ClassRail({
  classes,
  campusOf,
  showCampus,
  oneCampus,
  selectedId,
  onSelect,
  canWrite,
  busy,
  onAdd,
  onReorder,
}: {
  classes: readonly AcademicClass[];
  campusOf: (branchId: string) => string;
  /**
   * Whether each row should name its campus.
   *
   * True only when the list actually mixes them. Filtered to one campus the
   * picker above already says which, and repeating it on fifteen rows is
   * fifteen copies of a word that distinguishes nothing.
   */
  showCampus: boolean;
  /**
   * Whether the list on screen is one campus's worth.
   *
   * Dragging is only offered then, and the reason is not squeamishness. An
   * ordinal is per campus and per year, so with two campuses interleaved there
   * is no single sequence to drop into - "above Grade 7" means one thing on
   * Anna Nagar's list and something else on Mogappair's, and whichever we
   * picked would be a guess made silently on the school's behalf.
   */
  oneCampus: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  canWrite: boolean;
  busy: boolean;
  onAdd: () => void;
  onReorder: (ids: string[]) => void;
}) {
  const t = useStrings();
  const [query, setQuery] = useState('');

  /*
   * Filtered here rather than at the server.
   *
   * A school has fourteen classes, or ninety at a large one. That is a list
   * the browser already holds, and a round trip per keystroke would make the
   * box feel slower than scrolling past the thing you were looking for.
   */
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return classes;
    return classes.filter(
      (c) =>
        c.name.toLocaleLowerCase().includes(needle) ||
        campusOf(c.branchId).toLocaleLowerCase().includes(needle),
    );
  }, [classes, query, campusOf]);

  /*
   * And not while a search is narrowing the list.
   *
   * The server wants every class of the year in its new order, and a filtered
   * list cannot say what that order is: dropping "Grade 9" above "Grade 2"
   * says nothing about where the four classes the search hid should go. The
   * refusal is the server's too - a partial order is a 409 - so hiding the
   * handles is the screen agreeing with it rather than finding out the hard
   * way.
   */
  const draggable = canWrite && oneCampus && !query.trim() && shown.length > 1;

  const sensors = useSensors(
    // A few pixels of travel before a drag starts, so a click that wobbles is
    // still a click - these rows select a class as well as move it.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Held, not brushed: a list this long is scrolled with a thumb on a
    // tablet, and a scroll that reorders the school is a bad afternoon.
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = shown.map((c) => c.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  };

  return (
    <nav
      className="flex flex-col gap-3 rounded-section border border-border bg-card p-4"
      aria-label={t.academic.classes}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <h2 className="m-0 text-[15px] font-bold">{t.academic.classes}</h2>
          <Badge tone="skipped">{t.academic.classCount(classes.length)}</Badge>
        </span>
        {canWrite ? (
          <Button size="sm" onClick={onAdd}>
            <Plus />
            {t.academic.addClass}
          </Button>
        ) : null}
      </div>

      <label className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-3.5 text-[var(--ais-color-text-faint)]" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.academic.searchClasses}
          aria-label={t.academic.searchClasses}
          className="pl-9"
        />
      </label>

      {classes.length === 0 ? (
        <div className="px-2 py-8 text-center">
          <p className="m-0 text-[13px] font-semibold">{t.academic.noClasses}</p>
          <p className="m-0 mt-1 text-[11.5px] text-muted-foreground">{t.academic.noClassesLead}</p>
        </div>
      ) : shown.length === 0 ? (
        // A search that matches nothing is not the same as a school with no
        // classes, and telling somebody to add one here would be answering a
        // question they did not ask.
        <p className="m-0 px-2 py-8 text-center text-[12px] text-muted-foreground">
          {t.academic.noMatch(query.trim())}
        </p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          // Vertical only, and inside the rail: a class dragged sideways out
          // over the panel beside it is a gesture with no meaning here.
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={shown.map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {shown.map((c) => (
                <ClassRow
                  key={c.id}
                  klass={c}
                  tint={tintAt(classes.indexOf(c))}
                  campus={showCampus ? campusOf(c.branchId) : ''}
                  selected={c.id === selectedId}
                  draggable={draggable}
                  busy={busy}
                  onSelect={() => onSelect(c.id)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {/*
        Said once, under the list, rather than as a tooltip on a handle that is
        not there. Somebody looking for how to reorder needs to know why they
        cannot, and "pick a campus" is a thing they can act on.
      */}
      {canWrite && !oneCampus && classes.length > 1 ? (
        <p className="m-0 px-1 text-[11px] text-muted-foreground">{t.academic.dragNeedsCampus}</p>
      ) : null}
    </nav>
  );
}

/**
 * One class, draggable by its handle.
 *
 * The handle is a separate control rather than the whole row being draggable,
 * because the row is already a button that selects the class. A row that both
 * selects on click and moves on drag makes every click a small gamble, and the
 * cost of guessing wrong is the school's own ordering.
 */
function ClassRow({
  klass,
  tint,
  campus,
  selected,
  draggable,
  busy,
  onSelect,
}: {
  klass: AcademicClass;
  tint: string;
  campus: string;
  selected: boolean;
  draggable: boolean;
  busy: boolean;
  onSelect: () => void;
}) {
  const t = useStrings();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: klass.id, disabled: !draggable || busy });

  const roll = klass.sections.reduce((n, s) => n + s.studentCount, 0);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex items-center gap-1 rounded-inner transition-colors',
        selected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
        // Lifted while it moves, so the row being carried is distinguishable
        // from the ones shuffling under it.
        isDragging && 'z-10 shadow-[0_8px_24px_rgb(15_18_24/12%)]',
      )}
    >
      {draggable ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-[6px] text-[var(--ais-color-text-faint)] hover:text-foreground active:cursor-grabbing"
          // The keyboard path, spelled out: an icon cannot say "space to lift".
          aria-label={t.academic.dragClass(klass.name)}
        >
          <GripVertical className="size-3.5" />
        </button>
      ) : (
        // Holds the column so rows do not shift sideways when a search hides
        // the handles.
        <span className="size-7 shrink-0" aria-hidden="true" />
      )}

      <button
        type="button"
        onClick={onSelect}
        aria-current={selected}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-inner py-2 pr-2.5 text-left"
      >
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-inner', tint)}>
          <GraduationCap className="size-4" />
        </span>

        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              'truncate text-[13.5px] font-semibold',
              // Struck through rather than hidden: this is the screen where
              // turning it back on happens, so it has to stay findable and has
              // to read as switched off at a glance.
              !klass.active && 'line-through opacity-60',
            )}
          >
            {klass.name}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {campus ? `${campus} · ` : ''}
            {t.academic.sectionCount(klass.sections.length)}
          </span>
        </span>

        <span className="shrink-0 text-right text-[11px] leading-tight text-muted-foreground">
          <span className="block font-semibold tabular-nums text-foreground">{roll}</span>
          {t.academic.studentsWord}
        </span>
      </button>
    </li>
  );
}

// ---------------------------------------------------------- the class detail

export type DetailTab = 'sections' | 'details';

export function ClassDetail({
  klass,
  index,
  campus,
  canWrite,
  busy,
  tab,
  onTab,
  onRename,
  onToggle,
  onDelete,
  onAddSection,
  onRenameSection,
  onToggleSection,
  onDeleteSection,
}: {
  klass: AcademicClass | null;
  index: number;
  campus: string;
  canWrite: boolean;
  busy: boolean;
  tab: DetailTab;
  onTab: (next: DetailTab) => void;
  onRename: (name: string) => void;
  onToggle: () => void;
  onDelete: () => void;
  onAddSection: () => void;
  onRenameSection: (section: AcademicSection, name: string) => void;
  onToggleSection: (section: AcademicSection) => void;
  onDeleteSection: (section: AcademicSection) => void;
}) {
  const t = useStrings();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');

  if (!klass) {
    return (
      <section className="flex min-h-[280px] items-center justify-center rounded-section border border-dashed border-border bg-card p-6">
        <p className="m-0 text-[12.5px] text-muted-foreground">{t.academic.pickClass}</p>
      </section>
    );
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
      aria-label={klass.name}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              'flex size-12 shrink-0 items-center justify-center rounded-inner',
              tintAt(index),
            )}
          >
            <GraduationCap className="size-5" />
          </span>
          <div className="min-w-0">
            {renaming ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const next = draft.trim();
                  if (next && next !== klass.name) onRename(next);
                  setRenaming(false);
                }}
              >
                <Input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={60}
                  aria-label={t.academic.className}
                />
                <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                  <Check />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setRenaming(false)}
                  title={t.academic.cancel}
                >
                  <X />
                </Button>
              </form>
            ) : (
              <h2
                className={cn(
                  'm-0 text-[21px] font-extrabold leading-tight tracking-[-0.3px]',
                  !klass.active && 'line-through opacity-60',
                )}
              >
                {klass.name}
              </h2>
            )}
            <p className="m-0 mt-0.5 text-[11.5px] text-muted-foreground">
              {t.academic.year} {klass.academicYear} • {campus}
              {klass.active ? '' : ` • ${t.academic.retired}`}
            </p>
          </div>
        </div>

        {canWrite ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDraft(klass.name);
                setRenaming(true);
              }}
            >
              <Pencil /> {t.academic.rename}
            </Button>
            <Button variant="secondary" size="sm" onClick={onToggle}>
              {klass.active ? <RotateCcw /> : <Check />}
              {klass.active ? t.academic.retire : t.academic.restore}
            </Button>
            {/*
              Destructive, and styled as such, but it is not the usual way to
              take a class out of circulation - Retire is, and it sits to the
              left of this for that reason. This one refuses while the class
              has sections.
            */}
            <Button variant="destructive" size="sm" onClick={onDelete}>
              <Trash2 /> {t.academic.deleteWord}
            </Button>
          </div>
        ) : null}
      </header>

      <div className="flex gap-1" role="tablist" aria-label={klass.name}>
        {(
          [
            ['sections', t.academic.sections],
            ['details', t.academic.classDetails],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => onTab(key)}
            className={cn(
              'rounded-pill px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors',
              tab === key
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'sections' ? (
        <SectionsTable
          klass={klass}
          canWrite={canWrite}
          busy={busy}
          onAdd={onAddSection}
          onRename={onRenameSection}
          onToggle={onToggleSection}
          onDelete={onDeleteSection}
        />
      ) : (
        <ClassFacts klass={klass} campus={campus} />
      )}
    </section>
  );
}

function SectionsTable({
  klass,
  canWrite,
  busy,
  onAdd,
  onRename,
  onToggle,
  onDelete,
}: {
  klass: AcademicClass;
  canWrite: boolean;
  busy: boolean;
  onAdd: () => void;
  onRename: (section: AcademicSection, name: string) => void;
  onToggle: (section: AcademicSection) => void;
  onDelete: (section: AcademicSection) => void;
}) {
  const t = useStrings();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="m-0 text-[15px] font-bold">{t.academic.sections}</h3>
          <p className="m-0 mt-0.5 text-[11.5px] text-muted-foreground">
            {t.academic.sectionsLead}
          </p>
        </div>
        {canWrite ? (
          <Button size="sm" onClick={onAdd} disabled={busy}>
            <Plus />
            {t.academic.addSection}
          </Button>
        ) : null}
      </div>

      {klass.sections.length === 0 ? (
        <p className="m-0 rounded-inner border border-dashed border-border px-3 py-8 text-center text-[12.5px] text-muted-foreground">
          {t.academic.noSections}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border">
                {[
                  '#',
                  t.academic.sectionName,
                  t.academic.room,
                  t.academic.capacity,
                  t.academic.actions,
                ].map((head, i) => (
                  <th
                    key={head}
                    scope="col"
                    className={cn(
                      'pb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]',
                      i === 4 && 'text-right',
                      i === 0 && 'w-10',
                    )}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {klass.sections.map((section, i) => (
                <tr key={section.id} className="border-b border-border last:border-0">
                  <td className="py-3 text-[12px] tabular-nums text-muted-foreground">{i + 1}</td>

                  <td className="py-3">
                    {renaming === section.id ? (
                      <form
                        className="flex items-center gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const next = draft.trim();
                          if (next && next !== section.name) onRename(section, next);
                          setRenaming(null);
                        }}
                      >
                        <Input
                          autoFocus
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          maxLength={40}
                          aria-label={t.academic.sectionName}
                          className="h-8 w-24"
                        />
                        <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                          <Check />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setRenaming(null)}
                          title={t.academic.cancel}
                        >
                          <X />
                        </Button>
                      </form>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex min-w-[2.5rem] justify-center rounded-pill px-2.5 py-1 text-[12px] font-semibold',
                            tintAt(i),
                            !section.active && 'line-through opacity-60',
                          )}
                        >
                          {section.name}
                        </span>
                        {!section.active ? (
                          <Badge tone="skipped">{t.academic.retired}</Badge>
                        ) : null}
                      </span>
                    )}
                  </td>

                  <td className="py-3 text-[12.5px] text-muted-foreground">
                    {section.room || '—'}
                  </td>

                  <td className="py-3 text-[12.5px] tabular-nums text-muted-foreground">
                    {/*
                      Seats, with how many are taken when there is a cap. "40"
                      alone does not say whether the room is full, and the
                      number a school acts on is the gap between the two.
                    */}
                    {section.capacity
                      ? `${section.studentCount} / ${section.capacity}`
                      : t.academic.studentCount(section.studentCount)}
                  </td>

                  <td className="py-3 text-right">
                    {canWrite ? (
                      <span className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          title={t.academic.rename}
                          onClick={() => {
                            setDraft(section.name);
                            setRenaming(section.id);
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          title={section.active ? t.academic.retire : t.academic.restore}
                          onClick={() => onToggle(section)}
                        >
                          {section.active ? (
                            <RotateCcw className="size-3.5" />
                          ) : (
                            <Check className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive"
                          title={t.academic.deleteSection(section.name)}
                          onClick={() => onDelete(section)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The class itself, for the second tab. Facts rather than a second form. */
function ClassFacts({ klass, campus }: { klass: AcademicClass; campus: string }) {
  const t = useStrings();
  const roll = klass.sections.reduce((n, s) => n + s.studentCount, 0);
  const seats = klass.sections.reduce((n, s) => n + (s.capacity ?? 0), 0);

  const facts: [string, string][] = [
    [t.academic.className, klass.name],
    [t.academic.year, klass.academicYear],
    [t.academic.campus, campus],
    [t.academic.sortOrder, String(klass.ordinal)],
    [t.academic.status, klass.active ? t.academic.active : t.academic.retired],
    [t.academic.sections, t.academic.sectionCount(klass.sections.length)],
    [t.academic.onRoll, t.academic.studentCount(roll)],
    // Only where the school has actually said. A "0 seats" line on a class
    // whose sections are uncapped would read as a class with no room in it.
    ...(seats > 0 ? ([[t.academic.capacity, t.academic.seats(roll, seats)]] as [string, string][]) : []),
  ];

  return (
    <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-col border-b border-border pb-2">
          <dt className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ais-color-text-faint)]">
            {label}
          </dt>
          <dd className="m-0 mt-0.5 text-[13px] font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------- the subjects

export function SubjectsPanel({
  subjects,
  classes,
  branches,
  campusOf,
  showCampus,
  canWrite,
  busy,
  onAdd,
  onManage,
  onRename,
  onToggle,
  onDelete,
}: {
  subjects: readonly AcademicSubject[];
  classes: readonly AcademicClass[];
  /**
   * The campuses this form may create into - already narrowed by the page's
   * campus filter, so when one campus is being looked at, it is the only one
   * offered and the only one a new subject can land in.
   *
   * This cost somebody a real subject. The picker used to default to the
   * school's first campus whatever the page was filtered to, so adding
   * "English" while looking at Mogappair created it at Anna Nagar - saved
   * correctly, then hidden by the very filter that was on screen. It read
   * exactly like a save that had failed, which is the worst way for a write
   * to go wrong.
   */
  branches: readonly { id: string; name: string }[];
  campusOf: (branchId: string) => string;
  /** As on the rail: only where the list actually mixes campuses. */
  showCampus: boolean;
  canWrite: boolean;
  busy: boolean;
  onAdd: (code: string, name: string, branchId?: string) => void;
  onManage: () => void;
  onRename: (subject: AcademicSubject, name: string) => void;
  onToggle: (subject: AcademicSubject) => void;
  onDelete: (subject: AcademicSubject) => void;
}) {
  const t = useStrings();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  /*
   * Whether this form has a choice to offer, and what it sends when it does
   * not. Derived rather than held in state: a useState initialiser runs once,
   * so a picker seeded from the first render keeps whatever the campus filter
   * was at mount and quietly disagrees with the screen afterwards - which is
   * the bug described above, in its original form.
   */
  const choosable = branches.length > 1;
  const only = branches[0]?.id ?? '';
  const [chosen, setChosen] = useState('');
  const branchId = choosable ? chosen || only : only;

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-section border border-border bg-card p-5"
      aria-label={t.academic.subjects}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]">
            <BookOpen className="size-4" />
          </span>
          <div className="min-w-0">
            <h3 className="m-0 text-[15px] font-bold">{t.academic.subjects}</h3>
            <p className="m-0 mt-0.5 max-w-[64ch] text-[11.5px] text-muted-foreground">
              {t.academic.subjectsLead}
            </p>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <Badge tone="skipped">
            {t.academic.subjectCount(subjects.filter((s) => s.active).length)}
          </Badge>
          {canWrite && subjects.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={onManage}>
              <Layers />
              {t.academic.manageSubjects}
            </Button>
          ) : null}
        </span>
      </header>

      {subjects.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-inner border border-dashed border-border px-3 py-10 text-center">
          <FileQuestion className="size-6 text-[var(--ais-color-text-faint)]" />
          <p className="m-0 text-[13px] font-semibold">{t.academic.noSubjects}</p>
          <p className="m-0 text-[11.5px] text-muted-foreground">{t.academic.noSubjectsLead}</p>
        </div>
      ) : (
        /*
         * A subject taught to fourteen classes is two lines of chips, so these
         * rows are nothing like the single-line rows elsewhere in the console
         * and should not be packed like them. The air is what lets the eye
         * find where one subject ends and the next begins.
         */
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {subjects.map((subject) => {
            const taking = classes.filter((c) => subject.classIds.includes(c.id));
            return (
              <li
                key={subject.id}
                className="flex flex-wrap items-center gap-4 rounded-inner border border-border px-4 py-3.5"
              >
                {/* Monospace, because a code is an identifier rather than a
                    word: MATH and MATHS differ by one character, and a
                    proportional font hides exactly that difference. */}
                <span className="shrink-0 rounded-[6px] bg-[var(--ais-state-loading-bg)] px-2 py-1 font-mono text-[11.5px] font-semibold tracking-[0.02em]">
                  {subject.code}
                </span>

                {renaming === subject.id ? (
                  <form
                    className="flex flex-1 items-center gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const next = draft.trim();
                      if (next && next !== subject.name) onRename(subject, next);
                      setRenaming(null);
                    }}
                  >
                    <Input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={80}
                      aria-label={t.academic.subjectName}
                      className="h-8"
                    />
                    <Button type="submit" size="icon" variant="ghost" title={t.academic.save}>
                      <Check />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => setRenaming(null)}
                      title={t.academic.cancel}
                    >
                      <X />
                    </Button>
                  </form>
                ) : (
                  <>
                    <span className="flex min-w-0 flex-1 flex-col gap-2">
                      <span
                        className={cn(
                          'truncate text-[13px] font-semibold',
                          !subject.active && 'line-through opacity-60',
                        )}
                      >
                        {subject.name}
                      </span>

                      {/*
                        Two different kinds of fact, so two different colours.
                        The campus is where the subject lives - one value, and
                        the same on every row of a single-campus school. The
                        classes are what the row is actually about, and they
                        are a set: run together as "Pre.KG, LKG, UKG, Class 1"
                        they read as one long string and the eye has to parse
                        commas to count them. As chips they are countable at a
                        glance, which is the question being asked.
                      */}
                      {/*
                        gap-y smaller than gap-x: when the chips wrap, the rows
                        of them belong to one another and should read as a
                        block, while side by side they need enough space not to
                        run together into one long pill.
                      */}
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        {showCampus ? (
                          <Badge tone="read">{campusOf(subject.branchId)}</Badge>
                        ) : null}

                        {taking.length ? (
                          <>
                            <span className="mr-0.5 text-[11px] text-muted-foreground">
                              {t.academic.taughtTo}
                            </span>
                            {taking.map((c) => (
                              <Badge key={c.id} tone="selected">
                                {c.name}
                              </Badge>
                            ))}
                          </>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            {t.academic.taughtToNobody}
                          </span>
                        )}
                      </span>
                    </span>

                    {canWrite ? (
                      <span className="flex shrink-0 items-center gap-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          title={t.academic.rename}
                          onClick={() => {
                            setDraft(subject.name);
                            setRenaming(subject.id);
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          title={subject.active ? t.academic.retire : t.academic.restore}
                          onClick={() => onToggle(subject)}
                        >
                          {subject.active ? (
                            <RotateCcw className="size-3.5" />
                          ) : (
                            <Check className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive"
                          title={t.academic.deleteSubject(subject.name)}
                          onClick={() => onDelete(subject)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </span>
                    ) : null}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canWrite ? (
        <form
          className={cn(
            // Set apart from the list above it: this is where a new subject is
            // typed, not another row of the list, and a rule with air on both
            // sides is what says so.
            'mt-1 grid gap-2.5 border-t border-border pt-5',
            choosable ? 'sm:grid-cols-[10rem_1fr_12rem_auto]' : 'sm:grid-cols-[10rem_1fr_auto]',
          )}
          onSubmit={(event) => {
            event.preventDefault();
            if (!code.trim() || !name.trim() || busy) return;
            // Always named, even when there was no choice: the one campus on
            // offer is the one being looked at, and letting the server fall
            // back to "the school's first" is how this went wrong before.
            onAdd(code.trim(), name.trim(), branchId || undefined);
            setCode('');
            setName('');
          }}
        >
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t.academic.subjectCodePlaceholder}
            aria-label={t.academic.subjectCode}
            maxLength={20}
            className="font-mono uppercase"
          />
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.academic.subjectName}
            aria-label={t.academic.subjectName}
            maxLength={80}
          />
          {/*
            Only where there is a choice. With the page filtered to one campus
            there is exactly one, and a dropdown holding a single option is a
            control that can only be got wrong.
          */}
          {choosable ? (
            <Select
              label={t.academic.campus}
              value={branchId}
              onChange={setChosen}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : null}
          <Button type="submit" disabled={busy || !code.trim() || !name.trim()}>
            <Plus />
            {t.academic.addSubject}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

export type { Strings as AcademicStrings };
