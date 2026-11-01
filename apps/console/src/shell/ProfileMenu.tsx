import { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useTenant } from './tenant-context.js';
import { useModules } from './modules-context.js';
import { useStrings } from '../i18n/context.js';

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
                  <span className="profile-who-role ais-type-section-label">{roles}</span>
                  <span className="profile-who-school" title={school.slug}>
                    {school.slug}
                  </span>
                </div>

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
