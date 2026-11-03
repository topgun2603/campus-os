'use client';

/**
 * The six-digit code, drawn as six boxes over one real input.
 *
 * One input, not six: the phone's SMS autofill (autocomplete="one-time-code"),
 * paste, select-all and delete, and a screen reader's "edit text, 6
 * characters" all work as they do on any field, and there is no focus to hop
 * between boxes. The input sits invisibly over the boxes, which only draw
 * what it holds and where the caret is.
 */
import { motion } from 'framer-motion';
import { useRef, useState } from 'react';
import { cn } from '../lib/cn.ts';
import { codeDigits } from '../auth/phone.ts';

export const CODE_LENGTH = 6;

export function OtpInput({ id, value, onChange, onComplete, disabled = false, invalid = false, describedBy, autoFocus = false, label }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  label: string;
}) {
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = Math.min(value.length, CODE_LENGTH - 1);

  return (
    <div className="relative" onClick={() => input.current?.focus()}>
      <input
        ref={input}
        id={id}
        name="code"
        value={value}
        onChange={(e) => {
          const next = codeDigits(e.target.value);
          onChange(next);
          if (next.length === CODE_LENGTH && value.length !== CODE_LENGTH) onComplete?.(next);
        }}
        onFocus={(e) => {
          setFocused(true);
          // Keep the caret at the end, where the next digit goes.
          const el = e.currentTarget;
          requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
        }}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={CODE_LENGTH}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        spellCheck={false}
        className="absolute inset-0 z-10 size-full cursor-text appearance-none border-0 bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent disabled:cursor-not-allowed"
        style={{ fontSize: 16, letterSpacing: '2em' }}
      />
      <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
        {Array.from({ length: CODE_LENGTH }, (_, i) => {
          const char = value[i] ?? '';
          const isActive = focused && !disabled && i === active;
          return (
            <div
              key={i}
              data-filled={char ? '' : undefined}
              className={cn(
                'relative flex h-14 items-center justify-center rounded-[16px] border-2 bg-card text-[26px] font-extrabold tabular-nums text-foreground transition-[border-color,box-shadow,background-color] sm:h-16',
                char ? 'border-primary/45 bg-secondary/40' : 'border-input',
                isActive && 'border-primary ring-4 ring-ring/15',
                invalid && 'border-destructive/70 bg-destructive/[0.04]',
                disabled && 'opacity-60',
              )}
            >
              {char}
              {isActive && !char ? (
                <motion.span
                  className="absolute h-7 w-[2px] rounded-full bg-primary"
                  animate={{ opacity: [1, 1, 0, 0] }}
                  transition={{ duration: 1.05, repeat: Infinity, times: [0, 0.5, 0.5, 1] }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
