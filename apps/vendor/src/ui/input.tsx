import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/** shadcn/ui Input: the control's 14px corners and a violet focus ring. */
export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-11 w-full min-w-0 rounded-control border border-input bg-card px-3.5 text-[15px] text-foreground shadow-[0_1px_2px_rgb(23_12_51/0.05)] transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground/55 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55 [&::-webkit-search-cancel-button]:appearance-none',
        className,
      )}
      {...props}
    />
  );
}

/** shadcn/ui Textarea, on the same field look; the control's own corners, not a pill. */
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex min-h-28 w-full min-w-0 rounded-control border border-input bg-card px-4 py-3 text-[15px] leading-relaxed text-foreground transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground/55 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55',
        className,
      )}
      {...props}
    />
  );
}
