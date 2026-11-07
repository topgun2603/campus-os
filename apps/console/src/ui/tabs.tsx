import { motion } from 'framer-motion';
import { createContext, useContext, useId } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/**
 * shadcn's Tabs, on the tokens and on Framer (S4-WEB-28).
 *
 * The same compound API - `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` -
 * without `@radix-ui/react-tabs`, because the console's tab strips are always
 * controlled by the screen (the tab is in the URL or decides what loads) and
 * what Radix would add over this is uncontrolled state nobody uses. The
 * keyboard model is the WAI-ARIA one: the arrows move between tabs, Home and
 * End go to the ends, and only the selected tab is in the tab order.
 *
 * The underline slides between tabs through a shared Framer layout id rather
 * than a CSS transition, so the one `MotionConfig reducedMotion="user"` in
 * main.tsx stills it.
 */

interface TabsState {
  value: string;
  onValueChange: (next: string) => void;
  /** Scopes the layout id and the panel ids to this strip. */
  id: string;
}

const TabsContext = createContext<TabsState | null>(null);

function useTabs(part: string): TabsState {
  const state = useContext(TabsContext);
  if (!state) throw new Error(`<${part}> must be inside <Tabs>.`);
  return state;
}

export function Tabs({
  value,
  onValueChange,
  className,
  children,
}: {
  value: string;
  onValueChange: (next: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <TabsContext.Provider value={{ value, onValueChange, id }}>
      <div data-slot="tabs" className={cn('flex flex-col gap-[var(--cos-space-base)]', className)}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export function TabsList({
  className,
  children,
  'aria-label': label,
}: {
  className?: string;
  children: ReactNode;
  'aria-label': string;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      event.key === 'ArrowRight'
        ? tabs[(at + 1) % tabs.length]
        : event.key === 'ArrowLeft'
          ? tabs[(at - 1 + tabs.length) % tabs.length]
          : event.key === 'Home'
            ? tabs[0]
            : event.key === 'End'
              ? tabs[tabs.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  }

  return (
    // Scrolls within itself on a phone: a strip that widens the document puts
    // a horizontal scrollbar under the whole page.
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        'flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({
  value,
  count,
  disabled,
  className,
  children,
}: {
  value: string;
  /** A count beside the label, where the tab holds a list. */
  count?: number | undefined;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const tabs = useTabs('TabsTrigger');
  const on = tabs.value === value;
  return (
    <button
      type="button"
      role="tab"
      id={`${tabs.id}-tab-${value}`}
      aria-selected={on}
      aria-controls={`${tabs.id}-panel-${value}`}
      tabIndex={on ? 0 : -1}
      disabled={disabled}
      data-state={on ? 'active' : 'inactive'}
      onClick={() => tabs.onValueChange(value)}
      className={cn(
        'relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-t-inner px-4 py-2.5',
        'text-meta font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50',
        on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      {children}
      {count === undefined ? null : (
        <span className="rounded-pill bg-muted px-1.5 py-0.5 text-label font-semibold text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
      {on ? (
        <motion.span
          layoutId={`${tabs.id}-underline`}
          aria-hidden="true"
          className="absolute inset-x-2 -bottom-px h-0.5 rounded-pill bg-primary"
        />
      ) : null}
    </button>
  );
}

/** The panel for one tab. Rendered only while its tab is selected. */
export function TabsContent({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const tabs = useTabs('TabsContent');
  if (tabs.value !== value) return null;
  return (
    <div
      role="tabpanel"
      id={`${tabs.id}-panel-${value}`}
      aria-labelledby={`${tabs.id}-tab-${value}`}
      className={cn('outline-none', className)}
    >
      {children}
    </div>
  );
}
