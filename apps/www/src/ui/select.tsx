'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';

/**
 * shadcn/ui Select (Radix), as the other sites have it. The list renders in
 * place rather than in a portal: each world's colours are set on its own
 * [data-world] section, and a list portalled to <body> would lose them.
 */
export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export const SelectTrigger = SelectPrimitive.Trigger;

export function SelectContent({ className, children, position = 'popper', ...props }: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Content
      data-slot="select-content"
      position={position}
      className={`relative z-50 max-h-(--radix-select-content-available-height) min-w-[12rem] overflow-hidden rounded-2xl border border-ink/10 bg-[var(--card,white)] p-1.5 text-[var(--foreground)] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.35)] data-[side=bottom]:translate-y-2 data-[side=top]:-translate-y-2 ${className ?? ''}`}
      {...props}
    >
      <SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  );
}

export function SelectItem({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={`relative flex w-full cursor-default select-none items-center gap-2 rounded-xl py-2.5 pl-3 pr-9 text-[15px] font-medium not-italic outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-[var(--highlight)] data-[highlighted]:text-[var(--highlight-ink)] data-[state=checked]:text-[var(--primary)] data-[disabled]:opacity-50 ${className ?? ''}`}
      {...props}
    >
      <span className="absolute right-3 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check className="size-4" aria-hidden="true" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}
