'use client';

/**
 * shadcn/ui Switch: a pill that slides a knob. A button with role="switch",
 * so it works from the keyboard and reads right to a screen reader; the knob
 * slides through Framer Motion.
 */
import { motion } from 'framer-motion';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'onChange' | 'role' | 'type'> & { checked: boolean; onCheckedChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      data-state={checked ? 'checked' : 'unchecked'}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'inline-flex h-7 w-12 flex-none items-center rounded-full border border-transparent p-0.5 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-55',
        checked ? 'justify-end bg-primary' : 'justify-start bg-input',
        className,
      )}
      {...props}
    >
      <motion.span layout transition={{ type: 'spring', stiffness: 520, damping: 34 }} className="block size-6 rounded-full bg-card shadow-soft" />
    </button>
  );
}
