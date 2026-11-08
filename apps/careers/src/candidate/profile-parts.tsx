'use client';

/**
 * The small pieces the profile form is made of: a labelled field, a section
 * with its heading, a toggle chip, a switch with its sentence, and the frame
 * an entry editor (a job, a degree, a training course) sits in.
 */
import { CircleCheck, Pencil, Trash2 } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Appear } from '../ui/motion.tsx';
import { Switch } from '../ui/switch.tsx';

/** A label over a control. Without an `id` the label is plain text, for a control that is a group. */
export function Field({ label, hint, children, id, optional, className }: { label: string; hint?: string; children: ReactNode; id?: string; optional?: boolean; className?: string }) {
  const text = (
    <>
      {label}
      {optional ? <span className="ml-1.5 text-xs font-medium text-muted-foreground">Optional</span> : null}
    </>
  );
  return (
    <div className={className}>
      {id ? (
        <label htmlFor={id} className="mb-2 block text-sm font-semibold">
          {text}
        </label>
      ) : (
        <p className="mb-2 text-sm font-semibold">{text}</p>
      )}
      {children}
      {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Section({ title, body, children, id }: { title: string; body: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="grid grid-cols-1 gap-6 border-b py-8 first:pt-0 last:border-b-0 last:pb-0 md:grid-cols-[220px_minmax(0,1fr)]">
      <div>
        <h2 className="font-bold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-5">{children}</div>
    </section>
  );
}

/** A pill that is on or off: a board, a role, a job type. */
export function ToggleChip({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
        on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:border-primary/40',
      )}
    >
      {on ? <CircleCheck className="size-4" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** One choice out of a few, side by side: gender, regular or distance. Pressing the chosen one again clears it when `clearable`. */
export function Segmented<T extends string>({ label, value, options, onChange, clearable }: { label: string; value: T | null; options: { value: T; label: string }[]; onChange: (next: T | null) => void; clearable?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on && clearable ? null : o.value)}
            className={cn(
              'rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
              on ? 'border-primary bg-accent text-accent-foreground ring-2 ring-primary/20' : 'bg-card hover:border-primary/40',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A switch with the sentence it answers, the whole row tappable. */
export function SwitchRow({ id, checked, onChange, title, hint }: { id: string; checked: boolean; onChange: (next: boolean) => void; title: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-control border bg-muted/50 px-4 py-3">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm font-semibold">{title}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** Edit and remove, on the corner of an entry card. */
export function EntryActions({ what, onEdit, onRemove }: { what: string; onEdit: () => void; onRemove: () => void }) {
  const base =
    'grid size-10 place-items-center rounded-full text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40';
  return (
    <div className="-mr-2 -mt-1 flex flex-none items-center">
      <button type="button" onClick={onEdit} aria-label={`Edit ${what}`} className={cn(base, 'hover:bg-accent hover:text-accent-foreground')}>
        <Pencil className="size-4" aria-hidden="true" />
      </button>
      <button type="button" onClick={onRemove} aria-label={`Remove ${what}`} className={cn(base, 'hover:bg-highlight hover:text-destructive')}>
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * The card an entry is edited in. It is not a <form>: the profile is one, and
 * a form inside a form is invalid. Enter in a text box saves the entry
 * instead of the whole profile.
 */
export function EditorCard({ title, onCancel, onSave, saveLabel, problem, children }: { title: string; onCancel: () => void; onSave: () => void; saveLabel: string; problem: string | null; children: ReactNode }) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && !e.defaultPrevented && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      onSave();
    } else if (e.key === 'Escape') {
      onCancel();
    }
  };
  return (
    <div role="group" aria-label={title} onKeyDown={onKey} className="rounded-card border-2 border-primary/25 bg-accent/30 p-4 sm:p-5">
      <p className="mb-4 text-sm font-bold">{title}</p>
      <div className="grid grid-cols-1 gap-4">{children}</div>
      <Appear show={problem !== null}>
        <p role="alert" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
          {problem}
        </p>
      </Appear>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" onClick={onSave}>
          {saveLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The red note under an entry the API refused, with the reason it gave. */
export function EntryFlag({ text }: { text: string | null }) {
  return (
    <Appear show={text !== null}>
      <p role="alert" className="mt-3 rounded-control bg-highlight px-3 py-2 text-sm font-medium text-highlight-foreground">
        {text}
      </p>
    </Appear>
  );
}

/** The ring an entry card wears while it is the one that needs fixing. */
export const flagRing = (flagged: boolean): string => (flagged ? 'border-destructive ring-2 ring-destructive/25' : '');
