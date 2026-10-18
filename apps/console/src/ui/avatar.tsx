import { useState } from 'react';
import { cn } from '../lib/cn.js';

/**
 * A face, or the initials standing in for one.
 *
 * Not a grey silhouette. Nineteen hundred identical placeholder heads is a
 * roster nobody can scan, whereas two letters in a tinted circle are different
 * for almost every row - so the list stays scannable in a school that has not
 * taken photographs yet, which is every school on the day it moves in.
 *
 * The tint is derived from the name rather than stored. It is decoration and
 * must not be read as meaning: nothing about a student is encoded in it, and
 * two children can share one.
 */
const TINTS = [
  'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
  'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
  'bg-[var(--ais-module-finance-bg)] text-[var(--ais-module-finance-ink)]',
  'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
  'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
  'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]',
];

/**
 * The same six hues as the avatar, as a background only.
 *
 * Used for the wash on a card, which has to be the tint of the face above it -
 * two unrelated colours on one card read as two pieces of information rather
 * than one decoration.
 */
const WASHES = [
  'bg-[var(--ais-module-academics-bg)]',
  'bg-[var(--ais-module-exams-bg)]',
  'bg-[var(--ais-module-finance-bg)]',
  'bg-[var(--ais-module-operations-bg)]',
  'bg-[var(--ais-pill-paid-bg)]',
  'bg-[var(--ais-pill-pending-bg)]',
];

function indexFor(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % TINTS.length;
}

function tintFor(seed: string): string {
  // The modulo is in range by construction, but the type cannot know that and
  // an assertion would be a claim rather than a check. The fallback costs
  // nothing and is the same string the first branch would have produced.
  return TINTS[indexFor(seed)] ?? 'bg-muted text-muted-foreground';
}

/** The card wash matching this name's avatar. */
export function washFor(seed: string): string {
  return WASHES[indexFor(seed)] ?? 'bg-muted';
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '·';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function Avatar({
  name,
  src,
  size = 'default',
  className,
}: {
  name: string;
  /** Absent for a record with no photograph, which is most of them at first. */
  src?: string | undefined;
  size?: 'sm' | 'default' | 'lg';
  className?: string;
}): React.ReactElement {
  // A photograph that 404s falls back to the initials rather than to a broken
  // image icon. The row was readable before the photograph existed and stays
  // readable if the object is missing.
  const [failed, setFailed] = useState(false);

  const box = {
    sm: 'size-7 text-[10px]',
    default: 'size-9 text-[11px]',
    lg: 'size-12 text-[15px]',
  }[size];

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold',
        box,
        src && !failed ? 'bg-muted' : tintFor(name),
        className,
      )}
      aria-hidden="true"
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

/**
 * A status, as a dot and a word.
 *
 * The design system's rule is that only an unusual status gets a badge -
 * nineteen hundred rows each saying "enrolled" in a filled pill hides the one
 * that says "suspended". A dot carries the colour at a tenth of the weight, so
 * every row can show its status without the column becoming a wall of tints,
 * and the eye still finds the red one.
 */
const DOT: Record<string, string> = {
  enrolled: 'bg-[var(--ais-color-semantic-success)]',
  suspended: 'bg-[var(--ais-color-semantic-warning)]',
  withdrawn: 'bg-[var(--ais-color-text-disabled)]',
  alumni: 'bg-[var(--ais-color-accent-indigo)]',
};

export function StatusDot({
  status,
  label,
  className,
}: {
  status: string;
  label: string;
  className?: string;
}): React.ReactElement {
  return (
    <span className={cn('inline-flex items-center gap-2 text-[12.5px]', className)}>
      <span
        className={cn('size-1.5 shrink-0 rounded-full', DOT[status] ?? DOT['withdrawn'])}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
