import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * Frames for product scenes. A page shows the product as live, drawn UI inside
 * these, never a screenshot, so it stays sharp and follows the tokens.
 */
export function Phone({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      className={cn('relative aspect-[9/19] w-[280px] rounded-[42px] bg-[#0b0d12] p-[9px] shadow-[0_40px_90px_-30px_rgb(0_0_0/0.65)] ring-1 ring-white/15', className)}
    >
      <div className="relative h-full w-full overflow-hidden rounded-[34px] bg-card">
        <div aria-hidden="true" className="absolute left-1/2 top-2 z-20 h-[18px] w-[76px] -translate-x-1/2 rounded-full bg-[#0b0d12]" />
        {children}
      </div>
    </div>
  );
}

export function Browser({ children, className, address, label }: { children: ReactNode; className?: string; address?: string; label?: string }) {
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      className={cn('overflow-hidden rounded-[20px] bg-card shadow-[0_50px_100px_-40px_rgb(0_0_0/0.55)] ring-1 ring-black/10', className)}
    >
      <div className="flex h-10 items-center gap-1.5 border-b border-black/5 bg-black/[0.02] px-4">
        <span className="size-2.5 rounded-full bg-black/15" />
        <span className="size-2.5 rounded-full bg-black/15" />
        <span className="size-2.5 rounded-full bg-black/15" />
        {address ? <span className="mx-auto rounded-full bg-black/[0.04] px-4 py-0.5 font-mono text-[11px] text-black/50">{address}</span> : null}
      </div>
      {children}
    </div>
  );
}
