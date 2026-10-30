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
        'flex h-9 w-full rounded-chip border border-input bg-card px-3 py-1 text-body',
        'text-foreground shadow-card transition-colors',
        'placeholder:text-[var(--ais-color-text-faint)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
        // The date and file pickers bring their own chrome, and without this
        // the native button inside them keeps the browser's font.
        'file:border-0 file:bg-transparent file:text-body file:font-medium file:text-foreground',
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
      'flex min-h-16 w-full rounded-chip border border-input bg-card px-3 py-2 text-body',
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
 * A field label. Sentence case, body size, medium.
 *
 * NOT the section-label type. `type.sectionLabel` is small, bold and upper case
 * with wide tracking, and the system means it for the heading above a GROUP of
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
      className={cn('text-body font-medium text-[var(--ais-color-text-secondary)]', className)}
      {...props}
    />
  );
}

/** One line under a field, saying what it is for rather than what went wrong. */
export function Hint({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return <p className={cn('text-meta text-muted-foreground', className)} {...props} />;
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
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: string | undefined;
  /**
   * For a control that is not an input - a date picker, a Select - which a
   * wrapping <label> would re-click on every tap inside its popover: the
   * label then points at the control by id instead of wrapping it.
   */
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}): React.ReactElement {
  if (htmlFor) {
    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={htmlFor} className="text-body font-medium text-[var(--ais-color-text-secondary)]">
          {label}
        </label>
        {children}
        {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
      </div>
    );
  }
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-body font-medium text-[var(--ais-color-text-secondary)]">
        {label}
      </span>
      {children}
      {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
