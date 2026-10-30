import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { forwardRef } from 'react';
import { cn } from '../lib/cn.js';

/**
 * The dropdown, on Radix.
 *
 * A native <select> cannot be styled to match anything and cannot carry a hint
 * line under an option, and the console already depends on
 * @radix-ui/react-select - this is the shadcn treatment of what was already
 * there rather than a new dependency.
 */
export const SelectRoot = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export const SelectGroup = SelectPrimitive.Group;

export const SelectTrigger = forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    data-slot="select-trigger"
    className={cn(
      'flex h-9 w-full items-center justify-between gap-2 rounded-chip border border-input',
      'bg-card px-3 text-body text-foreground shadow-card',
      'data-[placeholder]:text-[var(--ais-color-text-faint)]',
      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="size-4 opacity-60" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = 'SelectTrigger';

export const SelectContent = forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      position={position}
      className={cn(
        'relative z-50 max-h-80 min-w-32 overflow-hidden rounded-inner border border-border',
        'bg-popover text-popover-foreground shadow-modal',
        position === 'popper' && 'translate-y-1 w-[var(--radix-select-trigger-width)]',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = 'SelectContent';

export const SelectItem = forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> & { hint?: string }
>(({ className, children, hint, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center gap-2 rounded-chip',
      'py-1.5 pl-2 pr-8 text-body outline-none',
      'focus:bg-accent focus:text-accent-foreground',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className,
    )}
    {...props}
  >
    <span className="flex flex-col">
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      {/* The campus, when two classes share a label. Only where it is needed. */}
      {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
    </span>
    <span className="absolute right-2 flex size-4 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
  </SelectPrimitive.Item>
));
SelectItem.displayName = 'SelectItem';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

/**
 * The whole dropdown in one element, for the common case.
 *
 * Most callers want a label, a list and a value; only the ones that need
 * groups or custom items reach for the primitives above.
 *
 * `clearable` adds an explicit "any" row rather than relying on somebody
 * knowing they can clear it, and it is a real option with the placeholder's
 * own words - Radix cannot hold the empty string as a value.
 */
export function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
  clearable = false,
  disabled = false,
  emptyLabel,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string | undefined;
  clearable?: boolean;
  disabled?: boolean;
  /** Said when there is nothing to choose, which is not the same as choosing nothing. */
  emptyLabel?: string | undefined;
  className?: string;
}): React.ReactElement {
  const CLEARED = '__any__';
  const nothing = options.length === 0 && emptyLabel !== undefined;
  /*
   * What the closed control says, decided here rather than left to Radix.
   *
   * Radix takes the value's text from the matching item, and the items live in
   * a portal that does not exist until the menu opens - so a closed control
   * can render as an empty pill. The shell's campus and term pickers were
   * blank until clicked for exactly that reason (S1-WEB-25), so the label is
   * passed in as the value's children.
   */
  const chosen = options.find((option) => option.value === value);
  const shown = nothing ? emptyLabel : (chosen?.label ?? placeholder ?? label);
  return (
    <SelectRoot
      // Spread rather than `value={undefined}`: exactOptionalPropertyTypes is
      // on, and Radix's prop is `value?: string`, which means "may be absent"
      // and not "may be undefined". Absent is what leaves it uncontrolled and
      // shows the placeholder.
      {...(value === '' ? {} : { value })}
      onValueChange={(next) => onChange(next === CLEARED ? '' : next)}
      disabled={disabled || nothing}
    >
      <SelectTrigger className={className} aria-label={label}>
        {/* With no value Radix draws the placeholder and ignores the children. */}
        <SelectValue placeholder={nothing ? emptyLabel : (placeholder ?? label)}>{shown}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {clearable && placeholder ? <SelectItem value={CLEARED}>{placeholder}</SelectItem> : null}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} {...(option.hint ? { hint: option.hint } : {})}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </SelectRoot>
  );
}
