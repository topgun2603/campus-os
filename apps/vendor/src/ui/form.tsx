/**
 * Form pieces for the sign-in and sign-up screens, on the shadcn/ui shapes
 * (Label, Alert, Checkbox) without new dependencies: the checkbox is a native
 * input drawn over, so the browser keeps its keyboard and form behaviour.
 */
import { AlertCircle, Check, CheckCircle2, Info, WifiOff, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label data-slot="label" className={cn('text-sm font-semibold leading-none text-foreground', className)} {...props} />;
}

/** A label, the control, and either a hint or the error that replaced it. */
export function Field({ id, label, hint, error, children, className }: { id: string; label: ReactNode; hint?: ReactNode; error?: string | null | undefined; children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid gap-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-[13px] font-medium text-destructive">
          <AlertCircle className="mt-px size-3.5 flex-none" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const alertTone: Record<'error' | 'info' | 'success' | 'offline', { box: string; Glyph: LucideIcon }> = {
  error: { box: 'border-destructive/25 bg-destructive/[0.06] text-destructive', Glyph: AlertCircle },
  offline: { box: 'border-warning/25 bg-[color-mix(in_oklab,var(--warning)_10%,white)] text-[color-mix(in_oklab,var(--warning)_75%,black)]', Glyph: WifiOff },
  info: { box: 'border-primary/20 bg-secondary text-secondary-foreground', Glyph: Info },
  success: { box: 'border-highlight-foreground/20 bg-highlight/70 text-highlight-foreground', Glyph: CheckCircle2 },
};

/** shadcn/ui Alert. Errors are announced (role=alert); the rest are polite. */
export function Alert({ tone = 'error', title, children, action, className }: { tone?: keyof typeof alertTone; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const { box, Glyph } = alertTone[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-tone={tone}
      className={cn('flex items-start gap-3 rounded-[14px] border px-4 py-3.5 text-sm', box, className)}
    >
      <Glyph className="mt-0.5 size-[18px] flex-none" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-relaxed">
        {title ? <p className="font-bold">{title}</p> : null}
        {children ? <div className={cn(title ? 'mt-0.5' : '', 'text-foreground/80')}>{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** A checkbox with its label as one big target. */
export function CheckboxField({ id, checked, onChange, children, invalid, describedBy, name }: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  invalid?: boolean | undefined;
  describedBy?: string | undefined;
  name?: string | undefined;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'group flex cursor-pointer items-start gap-3 rounded-[14px] border bg-card p-4 transition-[border-color,background-color,box-shadow] hover:border-primary/40',
        checked && 'border-primary/50 bg-secondary/60',
        invalid && !checked && 'border-destructive/60 bg-destructive/[0.04]',
      )}
    >
      <span className="relative mt-0.5 flex size-5 flex-none items-center justify-center">
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="peer absolute inset-0 size-5 cursor-pointer appearance-none rounded-[6px] border-2 border-input bg-card transition-colors checked:border-primary checked:bg-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 aria-[invalid]:border-destructive"
        />
        <Check className="pointer-events-none relative size-3.5 text-primary-foreground opacity-0 peer-checked:opacity-100" strokeWidth={3.5} aria-hidden="true" />
      </span>
      <span className="text-[15px] font-medium leading-snug text-foreground">{children}</span>
    </label>
  );
}

