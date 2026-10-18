import { motion } from 'framer-motion';
import {
  BadgePercent,
  Copy,
  Layers,
  Pencil,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Badge, Button, StatTile, TableCell, TableHead, TableRow } from '../ui/index.js';
import type { BadgeProps } from '../ui/index.js';
import { rupees } from '../money.js';
import type { Strings } from '../i18n/strings.js';
import type { ConcessionScheme, FeeHead, FeeStructure } from './fees.source.js';

/**
 * The pieces the fee structure screen is drawn from.
 *
 * Split out for the same reason the admissions screen split its own: the
 * screen file is the state machine - what is loaded, what is being asked, what
 * failed - and mixing four hundred lines of table markup into it makes both
 * halves harder to read than either is alone.
 */

// ------------------------------------------------------------- the figures

/**
 * Four numbers, and each one answers a question somebody actually asks.
 *
 * How much of the register is priced at all, what the year comes to, what a
 * class costs on average, and how much is being given away. Deliberately not
 * "structures: 14" - a count of rows is a number about the software rather
 * than about the school.
 *
 * The average divides by priced classes, not by the register. Dividing by
 * classes nobody has priced yet produces a figure that falls every time a
 * school adds a class, which is the opposite of what it looks like it means.
 */
export function FeeStats({
  t,
  structures,
  classCount,
  schemes,
  academicYear,
}: {
  t: Strings;
  structures: readonly FeeStructure[];
  classCount: number;
  schemes: readonly ConcessionScheme[];
  academicYear: string;
}) {
  const inForce = structures.filter((s) => s.status === 'active');
  const priced = new Set(inForce.filter((s) => s.classId !== null).map((s) => s.classId)).size;
  const yearTotal = inForce.reduce((sum, s) => sum + s.totalPaise, 0);
  const average = inForce.length === 0 ? 0 : Math.round(yearTotal / inForce.length);
  const offered = schemes.filter((s) => s.active);
  const granted = schemes.reduce((sum, s) => sum + s.granted, 0);

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
      <StatTile
        label={t.fees.statPriced}
        value={String(priced)}
        note={t.fees.statPricedNote(priced, classCount)}
        icon={<Layers className="size-5" />}
        tint="academics"
        // Nothing in force is not "zero rupees a year"; it is a school that
        // has not decided yet, and a confident 0 would read as a decision.
        muted={inForce.length === 0}
      />
      <StatTile
        label={t.fees.statYear}
        value={inForce.length === 0 ? '—' : rupees(yearTotal)}
        note={t.fees.statYearNote(academicYear)}
        icon={<Wallet className="size-5" />}
        tint="finance"
        muted={inForce.length === 0}
      />
      <StatTile
        label={t.fees.statAverage}
        value={inForce.length === 0 ? '—' : rupees(average)}
        note={t.fees.statAverageNote(inForce.length)}
        icon={<Receipt className="size-5" />}
        tint="operations"
        muted={inForce.length === 0}
      />
      <StatTile
        label={t.fees.statSchemes}
        value={String(offered.length)}
        note={t.fees.statSchemesNote(granted)}
        icon={<BadgePercent className="size-5" />}
        tint="exams"
        muted={offered.length === 0}
      />
    </div>
  );
}

// ---------------------------------------------------------------- the tabs

export type FeesTab = 'classes' | 'heads' | 'schemes';

/**
 * Three tabs, with the underline sliding between them.
 *
 * Framer Motion's shared layout id rather than a transition on `left`: the
 * console's animation rule is that anything that moves moves through Framer,
 * so `prefers-reduced-motion` is honoured in one place rather than in every
 * component that happened to animate something.
 */
export function FeesTabs({
  tab,
  onTab,
  label,
  tabs,
}: {
  tab: FeesTab;
  onTab: (next: FeesTab) => void;
  label: string;
  tabs: readonly { key: FeesTab; label: string; count?: number | undefined }[];
}) {
  return (
    // Scrolls within itself on a phone. Three tabs whose longest is
    // "Discounts & scholarships" do not fit in 390px, and a strip that
    // widens the document puts a horizontal scrollbar under the whole page.
    <div
      className="flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label={label}
    >
      {tabs.map((entry) => {
        const on = entry.key === tab;
        return (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onTab(entry.key)}
            className={[
              'relative flex shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2.5',
              'text-[12.5px] font-semibold',
              'outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-inner',
              on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            ].join(' ')}
          >
            {entry.label}
            {entry.count === undefined ? null : (
              <span className="rounded-pill bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {entry.count}
              </span>
            )}
            {on ? (
              <motion.span
                layoutId="fees-tab-underline"
                className="absolute inset-x-2 -bottom-px h-0.5 rounded-pill bg-primary"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------- the classes

/**
 * The heads a structure charges, as chips, with the rest counted.
 *
 * Four is where a cell stops being scannable and starts being a paragraph.
 * The overflow is a count rather than an ellipsis because "+3" is a fact -
 * somebody can decide whether to open the row on it.
 */
export function HeadChips({ heads, t }: { heads: readonly string[]; t: Strings }) {
  if (heads.length === 0) {
    return <span className="text-[11px] text-muted-foreground">{t.fees.unpriced}</span>;
  }
  const shown = heads.slice(0, 3);
  const rest = heads.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {shown.map((head) => (
        <span
          key={head}
          className="rounded-chip bg-muted px-2 py-0.5 text-[11px] text-[var(--ais-color-text-secondary)]"
        >
          {head}
        </span>
      ))}
      {rest > 0 ? (
        <span
          className="rounded-chip border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
          title={heads.slice(shown.length).join(', ')}
        >
          {t.fees.moreHeads(rest)}
        </span>
      ) : null}
    </span>
  );
}

/*
 * The three statuses in the vocabulary the badge already has.
 *
 * `paid` for active is not a pun: the tones are a settled set the design
 * system uses everywhere, and active means "this is the one in force" exactly
 * as paid means "this is done".
 */
export const toneOf = (status: string): NonNullable<BadgeProps['tone']> =>
  status === 'active' ? 'paid' : status === 'draft' ? 'pending' : 'skipped';

/** A status in words, falling back to the API's own value. */
export const statusWord = (t: Strings, status: string): string => t.fees.statusOf[status] ?? status;

export function StructureRow({
  index,
  structure,
  t,
  canWrite,
  onOpen,
  onDuplicate,
  onDelete,
}: {
  index: number;
  structure: FeeStructure;
  t: Strings;
  canWrite: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow data-clickable="true" onClick={onOpen}>
      <TableCell className="w-10 font-mono text-[11px] text-muted-foreground">{index}</TableCell>

      <TableCell>
        <span className="flex flex-col gap-0.5">
          <span className="text-[12.5px] font-bold leading-tight">
            {structure.className ?? t.fees.campusDefault}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {t.fees.plan(structure.name, structure.academicYear)}
          </span>
        </span>
      </TableCell>

      <TableCell className="text-right font-semibold tabular-nums">
        {structure.totalPaise === 0 ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          structure.total
        )}
      </TableCell>

      <TableCell className="tabular-nums">{t.fees.instalmentCount(structure.instalments)}</TableCell>

      <TableCell>
        <HeadChips heads={structure.heads} t={t} />
      </TableCell>

      <TableCell>
        <Badge tone={toneOf(structure.status)}>{statusWord(t, structure.status)}</Badge>
      </TableCell>

      <TableCell className="w-28">
        {/*
          The row itself opens the structure, so these must not open it twice.
          Stopping propagation here rather than dropping the row handler: a
          whole data row being the hit target is the mobile rule, and losing
          it would cost every reader the easy target to keep three buttons
          from needing one.
        */}
        <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" onClick={onOpen} aria-label={t.fees.edit} title={t.fees.edit}>
            <Pencil />
          </Button>
          {canWrite ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onDuplicate}
                aria-label={t.fees.duplicate}
                title={t.fees.duplicate}
              >
                <Copy />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive hover:bg-destructive/10"
                onClick={onDelete}
                aria-label={t.fees.remove}
                title={t.fees.remove}
              >
                <Trash2 />
              </Button>
            </>
          ) : null}
        </span>
      </TableCell>
    </TableRow>
  );
}

export function StructureColumns({ t }: { t: Strings }) {
  return (
    <TableRow>
      <TableHead className="w-10">{t.fees.colNo}</TableHead>
      <TableHead>{t.fees.colClass}</TableHead>
      <TableHead className="text-right">{t.fees.colTotalFee}</TableHead>
      <TableHead>{t.fees.colInstalments}</TableHead>
      <TableHead>{t.fees.colHeads}</TableHead>
      <TableHead>{t.fees.colStatus}</TableHead>
      <TableHead className="text-right">{t.fees.colActions}</TableHead>
    </TableRow>
  );
}

// --------------------------------------------------------------- the heads

export function HeadRow({ head, t }: { head: FeeHead; t: Strings }) {
  return (
    <TableRow>
      <TableCell className="text-[12.5px] font-bold">{head.name}</TableCell>
      <TableCell className="font-mono text-[11px] text-muted-foreground">{head.key}</TableCell>
      <TableCell>
        {head.concessionable ? (
          <span className="text-[11px] text-muted-foreground">{t.fees.mayBeWaived}</span>
        ) : (
          <Badge tone="selected">{t.fees.mayNotBeWaived}</Badge>
        )}
      </TableCell>
      <TableCell className="text-[11px] text-muted-foreground">
        {head.inUse ? t.fees.colInUse : t.fees.chargedByNothing}
      </TableCell>
    </TableRow>
  );
}

// ------------------------------------------------------------ the discounts

export function SchemeRow({
  scheme,
  t,
  canWrite,
  onEdit,
  onDelete,
}: {
  scheme: ConcessionScheme;
  t: Strings;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="flex flex-col gap-0.5">
          <span className="text-[12.5px] font-bold leading-tight">{scheme.name}</span>
          {scheme.description ? (
            <span className="text-[11px] text-muted-foreground">{scheme.description}</span>
          ) : null}
        </span>
      </TableCell>
      <TableCell className="text-[11px] text-muted-foreground">{scheme.kind}</TableCell>
      <TableCell className="font-semibold tabular-nums">{scheme.value}</TableCell>
      <TableCell className="text-[11px] text-muted-foreground">
        {scheme.head ?? t.fees.wholeBill}
      </TableCell>
      <TableCell className="text-[11px] text-muted-foreground">
        {scheme.granted === 0 ? t.fees.grantedToNobody : t.fees.grantedTo(scheme.granted)}
      </TableCell>
      <TableCell>
        {/* Only the unusual state gets a badge. Nineteen rows saying "Offered"
            would hide the one that says "Retired". */}
        {scheme.active ? (
          <span className="text-[11px] text-muted-foreground">{t.fees.offered}</span>
        ) : (
          <Badge tone="skipped">{t.fees.retired}</Badge>
        )}
      </TableCell>
      <TableCell className="w-20">
        <span className="flex justify-end gap-0.5">
          {canWrite ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={onEdit}
                aria-label={t.fees.editScheme}
                title={t.fees.editScheme}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive hover:bg-destructive/10"
                onClick={onDelete}
                aria-label={t.fees.remove}
                // A scheme somebody has been given cannot be deleted, and the
                // API says so in a sentence. Saying it here too, as the
                // button's own tooltip, saves a round trip to be refused.
                title={scheme.granted > 0 ? t.fees.retireInstead : t.fees.remove}
              >
                <Trash2 />
              </Button>
            </>
          ) : null}
        </span>
      </TableCell>
    </TableRow>
  );
}
