'use client';

/**
 * Small pieces My learning and the player share: the progress bar, the ring,
 * a course's cover, a learner's initial, and the state panel every
 * non-happy screen uses. Motion through Framer, like the rest of the site.
 */
import { motion } from 'framer-motion';
import { BookOpen, Library, Lock, LogIn, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { coverIndex, monogram } from '../market.ts';
import { Button } from '../ui/button.tsx';

const EASE = [0.22, 1, 0.36, 1] as const;

export function ProgressBar({ value, className, label, tone = 'primary' }: { value: number; className?: string; label?: string; tone?: 'primary' | 'cta' }) {
  const v = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <motion.div
        className={cn('h-full rounded-full', tone === 'cta' ? 'bg-cta' : 'bg-primary')}
        initial={{ width: 0 }}
        animate={{ width: `${v}%` }}
        transition={{ duration: 0.8, ease: EASE }}
      />
    </div>
  );
}

/** A ring for "how much of the course": the number in the middle, the arc around it. */
export function Ring({ value, size = 44, stroke = 4, className, children }: { value: number; size?: number; stroke?: number; className?: string; children?: ReactNode }) {
  const v = Math.min(100, Math.max(0, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className={cn('relative inline-flex flex-none items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * v) / 100 }}
          transition={{ duration: 0.9, ease: EASE }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}

/** A bought course's face: the same six palettes as the catalogue, keyed by the course. */
export function CourseCover({ id, title, className, children }: { id: string; title: string; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('relative isolate overflow-hidden text-white', `cover-${coverIndex(id || title)}`, className)} aria-hidden="true">
      <svg className="absolute inset-0 -z-10 size-full" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
        <circle cx="172" cy="16" r="48" fill="rgba(255,255,255,0.10)" />
        <circle cx="18" cy="122" r="56" fill="rgba(255,255,255,0.08)" />
        <path d="M0 88 Q50 62 100 84 T200 76" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
        <path d="M0 100 Q50 74 100 96 T200 88" stroke="rgba(255,255,255,0.10)" strokeWidth="2" fill="none" />
      </svg>
      <span className="absolute bottom-3 left-4 text-4xl font-extrabold tracking-tight text-white/95">{monogram(title)}</span>
      {children}
    </div>
  );
}

export function Initial({ name, active = false, className }: { name: string; active?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-7 flex-none items-center justify-center rounded-full text-[13px] font-extrabold',
        active ? 'bg-white/20 text-primary-foreground' : 'bg-secondary text-secondary-foreground',
        className,
      )}
    >
      {name.trim().charAt(0).toUpperCase() || '·'}
    </span>
  );
}

export type PanelKind = 'empty' | 'error' | 'offline' | 'noPermission' | 'expired' | 'notFound';

const glyphs: Record<PanelKind, { Glyph: LucideIcon; warn: boolean }> = {
  empty: { Glyph: Library, warn: false },
  error: { Glyph: TriangleAlert, warn: true },
  offline: { Glyph: WifiOff, warn: false },
  noPermission: { Glyph: Lock, warn: false },
  expired: { Glyph: LogIn, warn: false },
  notFound: { Glyph: BookOpen, warn: false },
};

/**
 * Every non-happy screen in one shape, as the catalogue's StateView: an
 * icon, what happened, what to do, and one or two ways forward.
 */
export function Panel({
  kind,
  title,
  body,
  action,
  secondary,
  className,
}: {
  kind: PanelKind;
  title: string;
  body: string;
  action?: { label: string; href?: string; onClick?: () => void } | undefined;
  secondary?: { label: string; href: string } | undefined;
  className?: string;
}) {
  const { Glyph, warn } = glyphs[kind];
  const role = kind === 'error' ? 'alert' : 'status';
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('mx-auto w-full max-w-2xl py-8 sm:py-12', className)}
    >
      <div role={role} data-state={kind} className="flex flex-col items-center rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center sm:px-12 sm:py-16">
        <span className={cn('mb-6 flex size-16 items-center justify-center rounded-[22px]', warn ? 'bg-highlight text-highlight-foreground' : 'bg-secondary text-secondary-foreground')}>
          <Glyph className="size-7" aria-hidden="true" />
        </span>
        <h2 className="text-balance text-2xl font-extrabold tracking-tight">{title}</h2>
        <p className="mt-2.5 max-w-md text-pretty text-muted-foreground">{body}</p>
        {action || secondary ? (
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {action ? (
              action.href ? (
                <Button asChild>
                  <a href={action.href}>{action.label}</a>
                </Button>
              ) : (
                <Button type="button" onClick={action.onClick}>
                  {action.label}
                </Button>
              )
            ) : null}
            {secondary ? (
              <Button asChild variant="outline">
                <a href={secondary.href}>{secondary.label}</a>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}
