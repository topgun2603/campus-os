import { forwardRef } from 'react';
import { cn } from '../lib/cn.js';

/**
 * Text inputs, and the label and hint that go with them.
 *
 * One file rather than three, because a field is the three of them together and
 * splitting them is how a console ends up with inputs whose labels are styled
 * four different ways.
 */
export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-chip border border-input bg-card px-3 py-1 text-[12.5px]',
        'text-foreground shadow-card transition-colors',
        'placeholder:text-[var(--ais-color-text-faint)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
        // The date and file pickers bring their own chrome, and without this
        // the native button inside them keeps the browser's font.
        'file:border-0 file:bg-transparent file:text-[12.5px] file:font-medium file:text-foreground',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-16 w-full rounded-chip border border-input bg-card px-3 py-2 text-[12.5px]',
      'text-foreground shadow-card transition-colors resize-y',
      'placeholder:text-[var(--ais-color-text-faint)]',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      'disabled:cursor-not-allowed disabled:bg-muted',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

/**
 * A field label. Sentence case, 12.5px, medium.
 *
 * NOT the section-label type. `type.sectionLabel` is 10px, 600, uppercase with
 * 0.08em tracking, and the system means it for the heading above a GROUP of
 * things - "ATTENDANCE", "THIS WEEK". Putting it on every field turns a form
 * into a wall of tiny shouting capitals, which is the single thing that most
 * makes an interface look like an admin panel from 2005. A field label is read
 * as a word, so it is set as one.
 */
export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>): React.ReactElement {
  return (
    <label
      className={cn('text-[12.5px] font-medium text-[var(--ais-color-text-secondary)]', className)}
      {...props}
    />
  );
}

/** One line under a field, saying what it is for rather than what went wrong. */
export function Hint({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return <p className={cn('text-[11px] text-muted-foreground', className)} {...props} />;
}

/**
 * A label, its control and its hint, stacked.
 *
 * The label wraps the control, so clicking the label focuses it without anybody
 * having to remember to wire htmlFor to an id.
 */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string | undefined;
  children: React.ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-[12.5px] font-medium text-[var(--ais-color-text-secondary)]">
        {label}
      </span>
      {children}
      {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
