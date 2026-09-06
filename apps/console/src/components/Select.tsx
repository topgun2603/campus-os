import * as RadixSelect from '@radix-ui/react-select';
import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';

/**
 * A dropdown that is ours rather than the browser's.
 *
 * Every picker in the console was a native `<select>`. A native select cannot
 * be styled past its border: the list it opens is drawn by the operating
 * system, in its own font, at its own size, with its own highlight - so the
 * campus picker looked like Windows on one machine and like macOS on another,
 * and like neither of them like the rest of this product.
 *
 * The primitives are Radix, which is what shadcn/ui is built on. shadcn itself
 * is Radix plus Tailwind plus files copied into your repository, and the
 * Tailwind half would put a second set of design values beside
 * `packages/tokens` - "the only place a design value is written down". So this
 * is the same components underneath, styled from the tokens we already have.
 *
 * What Radix is carrying, and what makes it worth a dependency rather than a
 * div with a click handler: typeahead, arrow keys, Home and End, Escape,
 * focus returning to the trigger on close, the listbox roles a screen reader
 * needs, and positioning that flips a menu upward when it would fall off the
 * bottom of a laptop screen. Every one of those is a day of work and a week of
 * bugs, and none of them is this product's problem to solve.
 */
export interface SelectOption {
  value: string;
  label: string;
  /** A second line, quieter: an academic year under a term, a code under a campus. */
  hint?: string;
}

export interface SelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  /** Shown when nothing is chosen, and used as the empty value's own label. */
  placeholder?: string;
  /**
   * Whether the empty value is offered as a choice.
   *
   * "All campuses" is not a fourth campus - it is the absence of one, which is
   * what a school-wide grant actually is - so it belongs in the list rather
   * than only as placeholder text.
   */
  clearable?: boolean;
  disabled?: boolean;
  /** Said when there is nothing to choose, which is not the same as choosing nothing. */
  emptyLabel?: string;
}

export function Select({
  label,
  value,
  onChange,
  options,
  placeholder = 'Choose',
  clearable = false,
  disabled = false,
  emptyLabel = 'Nothing to choose',
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const nothing = options.length === 0;

  /*
   * The label for what is chosen, rendered here rather than left to Radix.
   *
   * Radix takes Select.Value's text from the matching Item, and the Items live
   * in a portal that does not exist until the menu opens - so a closed select
   * showed an empty pill. Every picker in the console was blank until you
   * clicked it, which is exactly the sort of thing that renders fine in a test
   * and is obviously broken on screen.
   */
  const chosen = options.find((option) => option.value === value);
  const shown = nothing ? emptyLabel : (chosen?.label ?? placeholder);

  return (
    <RadixSelect.Root
      // Radix has no concept of an empty value, and giving it one would make
      // the placeholder unselectable. The sentinel never leaves this file.
      value={value === '' ? ALL : value}
      onValueChange={(next) => onChange(next === ALL ? '' : next)}
      disabled={disabled || nothing}
      open={open}
      onOpenChange={setOpen}
    >
      <RadixSelect.Trigger className="select-trigger" aria-label={label}>
        <RadixSelect.Value placeholder={nothing ? emptyLabel : placeholder}>
          {shown}
        </RadixSelect.Value>
        <RadixSelect.Icon className="select-caret" aria-hidden="true">
          <Caret open={open} />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>

      <AnimatePresence>
        {open ? (
          <RadixSelect.Portal forceMount>
            <RadixSelect.Content
              className="select-menu"
              position="popper"
              sideOffset={6}
              asChild
            >
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
              >
                <RadixSelect.Viewport className="select-viewport">
                  {clearable ? (
                    <Option value={ALL} label={placeholder} />
                  ) : null}
                  {options.map((option) => (
                    <Option
                      key={option.value}
                      value={option.value}
                      label={option.label}
                      {...(option.hint ? { hint: option.hint } : {})}
                    />
                  ))}
                </RadixSelect.Viewport>
              </motion.div>
            </RadixSelect.Content>
          </RadixSelect.Portal>
        ) : null}
      </AnimatePresence>
    </RadixSelect.Root>
  );
}

/**
 * The value that means "none of them".
 *
 * A string nobody would ever use as an id, because Radix treats the empty
 * string as "no value" and would then never let it be chosen.
 */
const ALL = '__all__';

function Option({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <RadixSelect.Item className="select-option" value={value}>
      <span className="select-option-text">
        <RadixSelect.ItemText>{label}</RadixSelect.ItemText>
        {hint ? <span className="select-option-hint ais-type-meta">{hint}</span> : null}
      </span>
      {/* The tick is the only mark of the current choice. A highlighted row is
          where the keyboard is, which is a different thing and moves. */}
      <RadixSelect.ItemIndicator className="select-tick" aria-hidden="true">
        ✓
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  );
}

/** Rotates rather than swapping, so the control does not blink as it opens. */
function Caret({ open }: { open: boolean }) {
  return (
    <motion.svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      animate={{ rotate: open ? 180 : 0 }}
      transition={{ duration: 0.14 }}
    >
      <path
        d="M2 4L5 7L8 4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </motion.svg>
  );
}
