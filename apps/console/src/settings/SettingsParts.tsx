import type { ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Briefcase,
  ChevronRight,
  Droplet,
  FileText,
  GripVertical,
  Info,
  LayoutGrid,
  Landmark,
  List,
  User,
  Users,
} from 'lucide-react';
import { cn } from '../lib/cn.js';

/**
 * Settings' own furniture.
 *
 * The list rail and the option row are this screen's shapes. What they have in
 * common with the rest of the console is only the tokens.
 */

/**
 * An icon per list, and a tint to go with it.
 *
 * Keyed by the list's own key, which is the stable name the application knows
 * it by - a school that relabels "Gender" to "Sex" keeps its icon, because the
 * label is theirs and the key is not. A list we have never heard of gets the
 * generic one rather than no icon: the rail must not have a hole in it.
 */
const LIST_STYLE: Record<string, { icon: ReactNode; bg: string; fg: string }> = {
  blood_group: {
    icon: <Droplet className="size-4" />,
    bg: 'bg-[var(--ais-pill-high-risk-bg)]',
    fg: 'text-[var(--ais-pill-high-risk-ink)]',
  },
  student_category: {
    icon: <LayoutGrid className="size-4" />,
    bg: 'bg-[var(--ais-module-operations-bg)]',
    fg: 'text-[var(--ais-module-operations-ink)]',
  },
  gender: {
    icon: <User className="size-4" />,
    bg: 'bg-[var(--ais-module-academics-bg)]',
    fg: 'text-[var(--ais-module-academics-ink)]',
  },
  relationship: {
    icon: <Users className="size-4" />,
    bg: 'bg-[var(--ais-pill-paid-bg)]',
    fg: 'text-[var(--ais-pill-paid-ink)]',
  },
  leaving_reason: {
    icon: <FileText className="size-4" />,
    bg: 'bg-[var(--ais-pill-pending-bg)]',
    fg: 'text-[var(--ais-pill-pending-ink)]',
  },
  religion: {
    icon: <Landmark className="size-4" />,
    bg: 'bg-[var(--ais-module-exams-bg)]',
    fg: 'text-[var(--ais-module-exams-ink)]',
  },
  staff_designation: {
    icon: <Briefcase className="size-4" />,
    bg: 'bg-[var(--ais-pill-read-bg)]',
    fg: 'text-[var(--ais-pill-read-ink)]',
  },
};

const GENERIC = {
  icon: <List className="size-4" />,
  bg: 'bg-[var(--ais-pill-skipped-bg)]',
  fg: 'text-[var(--ais-pill-skipped-ink)]',
};

export function listStyle(key: string): { icon: ReactNode; bg: string; fg: string } {
  return LIST_STYLE[key] ?? GENERIC;
}

/** One list in the rail on the left. */
export function ListRow({
  listKey,
  name,
  count,
  selected,
  onSelect,
}: {
  listKey: string;
  name: string;
  count: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const style = listStyle(listKey);

  return (
    <button
      type="button"
      aria-current={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-3 rounded-inner px-3 py-2.5 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'bg-[var(--ais-pill-selected-bg)]' : 'hover:bg-muted',
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-chip',
          style.bg,
          style.fg,
        )}
      >
        {style.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-[12.5px] font-bold leading-tight',
            selected && 'text-[var(--ais-pill-selected-ink)]',
          )}
        >
          {name}
        </span>
        <span
          className={cn(
            'block text-[11px]',
            selected ? 'text-[var(--ais-pill-selected-ink)] opacity-80' : 'text-muted-foreground',
          )}
        >
          {count}
        </span>
      </span>
      {/* The chevron only on the chosen one: six of them would be six arrows
          pointing at a panel that is already there. */}
      {selected ? (
        <ChevronRight className="size-4 shrink-0 text-[var(--ais-pill-selected-ink)]" />
      ) : null}
    </button>
  );
}

/**
 * The line that explains what the bin actually does.
 *
 * Retiring is not deleting, and the icon for it is a bin - so the difference
 * has to be said somewhere the reader sees before they press it, not in a
 * confirmation afterwards.
 */
export function RetireNotice({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2.5 rounded-inner bg-[var(--ais-module-operations-bg)] px-3.5 py-2.5 text-[11.5px] text-[var(--ais-module-operations-ink)]">
      <Info className="mt-px size-4 shrink-0" />
      {children}
    </p>
  );
}

/**
 * The tint an option's own pill wears.
 *
 * Derived from its value, so O+ and O− are not the same colour and a list is
 * scannable. Decoration: nothing is encoded in which tint an option gets, and
 * two options may share one.
 */
const PILLS = [
  'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]',
  'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
  'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
  'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
  'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]',
  'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
];

export function optionPill(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return PILLS[hash % PILLS.length] ?? GENERIC.bg;
}

/**
 * A row you can pick up.
 *
 * On dnd-kit rather than the HTML5 drag API, and rather than the two arrows
 * this replaces. The native API has no touch support at all - the thing this
 * list most needs reordering on is a tablet at the office counter - and it
 * cannot be driven from a keyboard.
 *
 * dnd-kit gives all three from one component: pointer, touch, and keyboard
 * (tab to the handle, space to lift, arrows to move, space to drop). So the
 * arrows can go without the accessibility going with them, which was the only
 * reason they were there.
 */
export function SortableRow({
  id,
  children,
  handleLabel,
}: {
  id: string;
  /** Rendered with the handle, so the row decides where the grip sits. */
  children: (handle: ReactNode) => ReactNode;
  handleLabel: string;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id });

  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={handleLabel}
      className={cn(
        'flex cursor-grab touch-none items-center justify-center rounded text-muted-foreground',
        'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isDragging && 'cursor-grabbing',
      )}
    >
      <GripVertical className="size-4" />
    </button>
  );

  return (
    <tr
      ref={setNodeRef}
      style={{
        // The library's own transform, applied as a style rather than a class:
        // it changes every frame of a drag and Tailwind has no class for "the
        // number dnd-kit just worked out".
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        'border-b border-border last:border-0',
        // Lifted: shadow, a surface of its own, and above the rows it passes.
        isDragging && 'relative z-10 bg-card shadow-raised',
      )}
    >
      {children(handle)}
    </tr>
  );
}
