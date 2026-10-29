import { cn } from '../lib/cn.ts';

/** A period chip on the Sales page, ready-made or custom. Plain, so the server-drawn skeleton can call it too. */
export const chipClass = (on: boolean): string =>
  cn(
    'inline-flex h-10 shrink-0 items-center gap-2 rounded-button border px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60',
    on ? 'border-ink bg-ink text-white' : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
  );
