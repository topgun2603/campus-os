import { Check, Palette } from 'lucide-react';
import { Card } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { ACCENTS, DEFAULT_ACCENT, useAccent } from '../shell/accent.js';
import type { Accent } from '../shell/accent.js';

/**
 * The school's colour.
 *
 * A fixed set, not a colour field. A free hex input is a school choosing a colour that
 * fails contrast against the white text on its own nav rail, and there is
 * nobody here to catch it - every one of these is checked at 4.5:1 for the
 * text that sits on it, in both themes, which is the whole reason they are a
 * fixed set. If a school needs a seventh, it goes in `packages/tokens` where
 * it can be checked, and the Flutter apps get it too.
 *
 * The swatch is drawn from the accent's OWN variables rather than from
 * whichever is currently applied - otherwise six swatches would all be the
 * colour already chosen, which is the one thing a picker must not do.
 */
export function AccentPicker() {
  const t = useStrings();
  const accent = useAccent();

  // No provider - a test rendering this screen alone. The setting is simply
  // not offered rather than the screen failing over a preference.
  if (!accent) return null;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-6">
      <header className="flex min-w-0 items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-pill-selected-bg)] text-[var(--ais-pill-selected-ink)]">
          <Palette className="size-5" />
        </span>
        <span className="min-w-0">
          <h2 className="m-0 text-[15px] font-bold leading-tight">{t.settings.accentTitle}</h2>
          <p className="m-0 mt-0.5 max-w-[52ch] text-[11.5px] text-muted-foreground">
            {t.settings.accentLead}
          </p>
        </span>
      </header>

      <div
        className="flex flex-wrap items-start gap-5"
        role="radiogroup"
        aria-label={t.settings.accentTitle}
      >
        {ACCENTS.map((option) => (
          <Swatch
            key={option}
            accent={option}
            // The school's choice, not what is on screen: a person with their
            // own colour still sees which one the school picked.
            selected={(accent.school ?? DEFAULT_ACCENT) === option}
            onSelect={() => accent.setSchoolAccent(option)}
          />
        ))}
      </div>
    </Card>
  );
}

function Swatch({
  accent,
  selected,
  onSelect,
}: {
  accent: Accent;
  selected: boolean;
  onSelect: () => void;
}) {
  const name = useStrings().look.accents[accent];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="group flex w-16 flex-col items-center gap-2 focus-visible:outline-none"
    >
      {/*
        A ring around the dot rather than a border on it.

        The ring sits OUTSIDE the circle with a gap, so the swatch stays a
        clean disc of the colour - a border would eat two pixels of the only
        thing this control has to show. `data-accent` on the element itself is
        what makes each one paint its own palette rather than the one in force;
        scoped to :root it showed six copies of whatever was already chosen.
      */}
      <span
        data-accent={accent}
        className={cn(
          'relative flex size-11 items-center justify-center rounded-full transition-all',
          'bg-[var(--ais-color-accent-indigo)]',
          'ring-offset-2 ring-offset-[var(--ais-color-surface-card)]',
          selected
            ? 'ring-2 ring-[var(--ais-color-accent-indigo)]'
            : 'ring-0 group-hover:ring-2 group-hover:ring-border-strong',
          'group-focus-visible:ring-2 group-focus-visible:ring-[var(--ais-color-accent-indigo)]',
        )}
        aria-hidden="true"
      >
        {selected ? (
          <Check className="size-5 text-[var(--ais-color-text-on-accent)]" strokeWidth={3} />
        ) : null}
      </span>
      <span
        className={cn(
          'text-[11.5px] leading-tight',
          selected ? 'font-bold text-foreground' : 'font-medium text-muted-foreground',
        )}
      >
        {name}
      </span>
    </button>
  );
}
