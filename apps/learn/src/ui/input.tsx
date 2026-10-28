import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/** shadcn/ui Input: pill corners, a green focus ring. */
export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-11 w-full min-w-0 rounded-button border border-input bg-card px-4 text-[15px] text-foreground shadow-none transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55 [&::-webkit-search-cancel-button]:appearance-none',
        className,
      )}
      {...props}
    />
  );
}
