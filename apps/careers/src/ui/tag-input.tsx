'use client';

/**
 * A list of short words the candidate types: subjects, languages, skills,
 * cities. Enter or a comma turns what is typed into a chip, Backspace on an
 * empty box takes the last chip back, and tapping a suggestion adds it. Chips
 * arrive and leave through Framer Motion, so reduced motion is honoured in
 * the one place the rest of the site honours it.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn.ts';

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function TagInput({
  id,
  label,
  value,
  onChange,
  max,
  maxLength = 60,
  suggestions = [],
  placeholder,
  invalid,
}: {
  id: string;
  /** What a screen reader calls the box, and each chip's remove button. */
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  max: number;
  maxLength?: number;
  suggestions?: readonly string[];
  placeholder?: string;
  invalid?: boolean | undefined;
}) {
  const [draft, setDraft] = useState('');
  const full = value.length >= max;

  const add = (raw: string) => {
    const word = raw.trim().replace(/\s+/g, ' ').slice(0, maxLength);
    setDraft('');
    if (!word || full || value.some((v) => same(v, word))) return;
    onChange([...value, word]);
  };
  const remove = (word: string) => onChange(value.filter((v) => v !== word));

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const open = suggestions.filter((s) => !value.some((v) => same(v, s)));

  return (
    <div>
      <div
        className={cn(
          'flex min-h-11 flex-wrap items-center gap-2 rounded-control border border-input bg-card px-3 py-2 transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring/25',
          invalid && 'border-destructive',
        )}
      >
        <AnimatePresence initial={false}>
          {value.map((word) => (
            <motion.span
              key={word}
              layout="position"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.18 }}
              className="inline-flex max-w-full items-center gap-1 rounded-button bg-accent py-1 pl-3 pr-1 text-sm font-semibold text-accent-foreground"
            >
              <span className="truncate">{word}</span>
              <button
                type="button"
                onClick={() => remove(word)}
                aria-label={`Remove ${word} from ${label}`}
                className="grid size-6 flex-none place-items-center rounded-full text-accent-foreground/70 transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/,/g, ''))}
          onKeyDown={onKey}
          onBlur={() => add(draft)}
          disabled={full}
          maxLength={maxLength}
          placeholder={full ? `Up to ${max}` : value.length ? 'Add another' : placeholder}
          aria-label={label}
          aria-invalid={invalid || undefined}
          enterKeyHint="done"
          className="min-w-[8rem] flex-1 bg-transparent py-1 text-[15px] text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
      </div>
      {open.length > 0 && !full ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label={`Suggested ${label}`}>
          {open.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="inline-flex items-center gap-1 rounded-button border border-dashed px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
            >
              <Plus className="size-3" aria-hidden="true" /> {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
