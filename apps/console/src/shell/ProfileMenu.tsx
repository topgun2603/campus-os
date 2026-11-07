import { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useTenant } from './tenant-context.js';
import { useModules } from './modules-context.js';
import { ThemeIcon } from './icons.js';
import { THEMES, useTheme } from './theme.js';
import type { Theme } from './theme.js';
import { ACCENTS, DEFAULT_ACCENT, useAccent } from './accent.js';
import type { Accent } from './accent.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { LOCALES, LOCALE_NAMES } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';

/**
 * Who you are, and how you stop being them - in one control instead of four.
 *
 * The header used to spell the signed-in person out in full: name, roles and
 * school slug as three lines of text, with a bare Sign out button beside
 * them, beside the theme switch, beside the language picker. Four controls
 * competing along one edge, and the widest was the one nobody needs to read
 * twice - you know who you are.
 *
 * What does not move is why Sign out was visible in the first place. The
 * design system's reason is a shared staffroom machine where the next teacher
 * sits down ten seconds later, so this is one press away and visible without
 * scrolling the moment the menu opens, and the avatar is a real button with a
 * hover and a focus ring rather than a decorative circle. A menu that buries
 * the way out would be worse than the crowded header it replaces.
 *
 * Language and theme joined it (owner, 2026-11-05, S4-WEB-55), so the top bar is
 * the search, the campus, the term, the bell and the person. Choosing either
 * keeps the menu open, because the screen changes behind it and that is the
 * answer to whether it was the right choice.
 */

/**
 * "Lakshmi Raghavan" -> "LR". One name -> its first letter.
 *
 * Pure and exported because it is the only part of this component a string
 * render can reach - everything below the trigger is portalled - and because
 * names are the thing that break initials: a single mononym, a leading space,
 * a double space between names.
 */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts.at(0)?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.charAt(0) ?? '') : '';
  // A person with no usable name still needs a button to press.
  return `${first}${last}`.toUpperCase() || '?';
}

/** Words in a role key that are initialisms, written as such: "lms_operator" -> "LMS operator" (S4-PLT-06). */
const INITIALISMS = new Set(['lms']);

/** "class_teacher" -> "Class teacher". The role's key until roles carry a display name of their own. */
export function roleLabel(role: string | undefined): string | null {
  if (!role) return null;
  const words = role
    .split('_')
    .map((w) => (INITIALISMS.has(w) ? w.toUpperCase() : w))
    .join(' ')
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

/** Two halves: the rail it paints and the pill it lights. Both read from the accent's own tokens. */
function AccentSwatch({ accent }: { accent: Accent }) {
  return <span className="accent-swatch" data-accent={accent} aria-hidden="true" />;
}

/*
 * Three positions, not a switch: "System" has to be one, or somebody who pressed
 * the button once has no way back to whatever the machine is doing.
 */
function ThemeChoices() {
  const t = useStrings();
  const theme = useTheme();
  if (!theme) return null;
  const named: Record<Theme, string> = { system: t.shell.themeSystem, light: t.shell.themeLight, dark: t.shell.themeDark };
  return (
    <div className="profile-group" data-part="theme-choices">
      <span className="profile-group-label">{t.shell.theme}</span>
      <DropdownMenu.RadioGroup className="profile-choices" value={theme.theme} onValueChange={(next) => theme.setTheme(next as Theme)}>
        {THEMES.map((option) => (
          <DropdownMenu.RadioItem key={option} value={option} className="profile-choice" onSelect={(e) => e.preventDefault()} data-theme-choice={option}>
            <ThemeIcon name={option} />
            {named[option]}
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </div>
  );
}

function LanguageChoices() {
  const t = useStrings();
  const language = useLanguage();
  if (!language) return null;
  return (
    <div className="profile-group" data-part="language-choices">
      <span className="profile-group-label">{t.shell.language}</span>
      <DropdownMenu.RadioGroup className="profile-choices" value={language.locale} onValueChange={(next) => language.setLocale(next as Locale)}>
        {LOCALES.map((code) => (
          <DropdownMenu.RadioItem key={code} value={code} className="profile-choice" onSelect={(e) => e.preventDefault()} data-language-choice={code}>
            {LOCALE_NAMES[code]}
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </div>
  );
}

/**
 * This person's colour theme (S4-WEB-20).
 *
 * The school picks the console's colour in Settings; this is the override for
 * one login, and its first choice is always "the school's" so an override is
 * never a dead end. Each swatch carries its own data-accent, so it shows its
 * own rail and pill rather than the colours already in force.
 */
function AccentChoices() {
  const t = useStrings();
  const accent = useAccent();
  if (!accent) return null;
  const schoolChoice: Accent = accent.school ?? DEFAULT_ACCENT;
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="profile-item accent-item" data-part="accent-menu">
        <AccentSwatch accent={accent.user ?? schoolChoice} />
        {t.look.colourTheme}
        <ChevronRight className="profile-sub-caret" aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent className="profile-menu accent-menu" sideOffset={6}>
          <div className="profile-who">
            <span className="profile-who-name">{t.look.colourTheme}</span>
            <span className="profile-who-role cos-type-meta">{t.look.colourThemeLead}</span>
          </div>
          <DropdownMenu.Separator className="profile-rule" />
          <DropdownMenu.RadioGroup
            value={accent.user ?? 'school'}
            onValueChange={(next) => accent.setUserAccent(next === 'school' ? null : (next as Accent))}
          >
            <DropdownMenu.RadioItem value="school" className="profile-item accent-item" onSelect={(e) => e.preventDefault()}>
              <AccentSwatch accent={schoolChoice} />
              <span className="flex-1">{t.look.followSchool(t.look.accents[schoolChoice])}</span>
              <DropdownMenu.ItemIndicator>
                <Check className="size-4" aria-hidden="true" />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
            {ACCENTS.map((option) => (
              <DropdownMenu.RadioItem key={option} value={option} className="profile-item accent-item" onSelect={(e) => e.preventDefault()}>
                <AccentSwatch accent={option} />
                <span className="flex-1">{t.look.accents[option]}</span>
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4" aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

export function ProfileMenu() {
  const { school, user } = useTenant();
  const modules = useModules();
  const t = useStrings();
  const [open, setOpen] = useState(false);

  const roles = user.roles.length ? user.roles.join(' · ') : t.shell.noRole;

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <motion.button
          type="button"
          className="profile-trigger"
          /*
           * The name, not "Account". A screen reader user on a shared machine
           * has the same question as everybody else - whose session is this -
           * and Radix adds the rest: aria-haspopup="menu" and the expanded
           * state come from the Trigger.
           */
          aria-label={t.shell.account(user.name)}
          whileTap={{ scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
        >
          <span className="profile-avatar" aria-hidden="true">
            {initialsOf(user.name)}
          </span>
          {/*
            Name and role beside the avatar (S4-WEB-20, the reference's top
            bar). Hidden from a screen reader: the button's own name already
            carries the person, and reading it twice says nothing new. The bar
            hides these on a narrow width and keeps the circle.
          */}
          <span className="profile-trigger-who" aria-hidden="true">
            <span className="profile-trigger-name">{user.name}</span>
            <span className="profile-trigger-role">{roleLabel(user.roles[0]) ?? t.shell.noRole}</span>
          </span>
          <ChevronDown className="profile-trigger-caret" aria-hidden="true" />
        </motion.button>
      </DropdownMenu.Trigger>

      {/* The same shape as Select's menu, so the two open the same way. */}
      <AnimatePresence>
        {open ? (
          <DropdownMenu.Portal forceMount>
            <DropdownMenu.Content className="profile-menu" align="end" sideOffset={8} asChild>
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
              >
                {/*
                  Not a menu item. It is the thing the menu is about, and
                  making it selectable would put a focus stop on a paragraph.
                */}
                <div className="profile-who">
                  <span className="profile-who-name">{user.name}</span>
                  <span className="profile-who-role cos-type-section-label">{roles}</span>
                  <span className="profile-who-school" title={school.slug}>
                    {school.slug}
                  </span>
                </div>

                <DropdownMenu.Separator className="profile-rule" />
                <ThemeChoices />
                <AccentChoices />
                <LanguageChoices />

                {modules ? (
                  <>
                    <DropdownMenu.Separator className="profile-rule" />
                    <DropdownMenu.Item className="profile-item" onSelect={modules.signOut}>
                      {t.shell.signOut}
                    </DropdownMenu.Item>
                  </>
                ) : null}
              </motion.div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        ) : null}
      </AnimatePresence>
    </DropdownMenu.Root>
  );
}
