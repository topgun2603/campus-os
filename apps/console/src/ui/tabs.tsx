import { motion } from 'framer-motion';
import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/**
 * Tabs (shadcn's Tabs): a segmented list that switches one panel.
 *
 * The same contract as Radix Tabs - a tablist, roving focus on the arrow keys,
 * Home and End, the panel labelled by its tab - written here because
 * @radix-ui/react-tabs is not a dependency of the console and a few lines do
 * not justify one. The moving pill is Framer's layout animation, so reduced
 * motion is honoured where the rest of the console's motion is.
 */
export interface TabItem<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
}

export function Tabs<V extends string>({
  label,
  value,
  onChange,
  items,
  children,
  className,
}: {
  /** The tablist's accessible name. */
  label: string;
  value: V;
  onChange: (value: V) => void;
  items: readonly TabItem<V>[];
  /** The chosen tab's panel. */
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    items.findIndex((i) => i.value === value),
  );

  const move = (to: number) => {
    const next = items[(to + items.length) % items.length];
    if (!next) return;
    onChange(next.value);
    list.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.value}"]`)?.focus();
  };

  return (
    <div className={cn('flex flex-col gap-3', className)} data-part="tabs">
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        className="inline-flex w-fit flex-wrap items-center gap-1 rounded-inner bg-muted p-1"
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            ArrowRight: index + 1,
            ArrowLeft: index - 1,
            Home: 0,
            End: items.length - 1,
          };
          const to = keys[e.key];
          if (to === undefined) return;
          e.preventDefault();
          move(to);
        }}
      >
        {items.map((item) => {
          const on = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              id={`${id}-tab-${item.value}`}
              aria-selected={on}
              aria-controls={`${id}-panel`}
              tabIndex={on ? 0 : -1}
              data-tab={item.value}
              data-state={on ? 'active' : 'inactive'}
              onClick={() => onChange(item.value)}
              // The shell paints an active tab in the page's colour; here the
              // moving pill carries that colour, so the button itself stays clear.
              className={cn(
                'relative inline-flex h-8 items-center gap-1.5 rounded-chip px-3 text-body font-semibold',
                '!bg-transparent !shadow-none outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4',
                on ? 'text-[var(--ais-color-text-on-ink)]' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {on ? (
                <motion.span
                  layoutId={`${id}-pill`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-chip bg-[var(--page-hue-solid,var(--ais-color-accent-indigo))] shadow-card"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                />
              ) : null}
              <span className="relative inline-flex items-center gap-1.5">
                {item.icon}
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
      {children !== undefined ? (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`} data-panel-for={value}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
