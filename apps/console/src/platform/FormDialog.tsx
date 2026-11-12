import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/index.js';

/**
 * The platform console's forms open in a dialog, never under the list that
 * holds their button (S4-PLT-65, the rule in CLAUDE.md). One layout for all of
 * them, the package dialog's: a header, a body that scrolls inside, and a
 * footer that stays put with the refusal on the left and the buttons on the
 * right.
 */
export function FormDialog({
  open,
  onClose,
  name,
  width = 640,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The `data-dialog` value tests and the screen map find it by. */
  name: string;
  /** Widest the dialog grows, in px. */
  width?: number;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[min(90vh,820px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0"
        style={{ maxWidth: width }}
        data-dialog={name}
      >
        {open ? children : null}
      </DialogContent>
    </Dialog>
  );
}

/** The inside of a {@link FormDialog}: header, scrolling body, fixed footer. */
export function FormFrame({
  form,
  attrs,
  title,
  description,
  refused,
  actions,
  children,
}: {
  /** The `data-form` value. */
  form: string;
  /** More data attributes the form already carried (`data-school`, ...). */
  attrs?: Record<string, string | undefined>;
  title: ReactNode;
  description?: ReactNode;
  refused?: string | null;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-form={form} {...attrs}>
      <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
        <DialogTitle className="text-[20px] font-extrabold tracking-tight">{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6">{children}</div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
        <span className="min-w-0 flex-1">
          {refused ? (
            <p className="m-0 text-meta font-medium text-destructive" role="alert" data-part="refused">
              {refused}
            </p>
          ) : null}
        </span>
        <span className="flex gap-2">{actions}</span>
      </footer>
    </div>
  );
}

/**
 * A pick from a list, inside a dialog. The console's own Select is a popover
 * on a popover when it sits in a dialog (and cannot be driven in a test
 * browser at all); the browser's own list is one layer, reads well on a phone,
 * and copes with a long list.
 */
export function NativeSelect({
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled,
  className,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={
        'h-9 w-full rounded-chip border border-input bg-card px-3 text-body text-foreground shadow-card ' +
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ' +
        (className ?? '')
      }
    >
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * A few choices side by side, for a form in a dialog. A dropdown opened inside
 * a dialog is a second layer to find and dismiss; a handful of options reads
 * better laid out.
 */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
  part,
}: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
  part?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2" data-part={part}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-option={o.value}
          onClick={() => onChange(o.value)}
          className={
            o.value === value
              ? 'min-h-9 rounded-xl border border-primary bg-primary px-3 text-meta font-bold text-primary-foreground'
              : 'min-h-9 rounded-xl border border-border bg-card px-3 text-meta font-medium text-foreground hover:bg-muted'
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
