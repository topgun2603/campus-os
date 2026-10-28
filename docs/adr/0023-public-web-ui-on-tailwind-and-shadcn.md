# 23. The public web UI is built on Tailwind CSS and shadcn/ui, light by default

Date: 2026-10-28 · Status: accepted · Item: S4-PUB-08

## Context

`S4-PUB-01` shipped the marketplace site, `apps/learn`, with one hand-written
stylesheet of about 650 lines: its own buttons, cards, chips, facets and
skeletons, each a bespoke class. The owner looked at it and said it did not
look finished, and asked for it to be rebuilt "with shadcn components, with
tailwind", without making any feature ugly. A marketplace competes with sites
like Udemy on how it looks; a public page that reads as unfinished costs sales
in a way a console screen does not.

The console already uses Tailwind v4 and shadcn-style components mapped onto
the design tokens (`apps/console/src/theme.css`, `src/ui`), so the pattern is
proven in this repository.

The same review set a second rule: the site renders **light**, whatever the
visitor's operating system prefers. `S4-PUB-01` switched to the dark tokens
under `prefers-color-scheme: dark`.

## Decision

1. **Public web UI is Tailwind CSS v4 plus shadcn/ui.** Components are the
   shadcn primitives (Button, Card, Badge, Input, Select, Sheet, Tabs,
   Skeleton) copied into the app (`apps/learn/src/ui`) on Radix, with
   `class-variance-authority`, `clsx`, `tailwind-merge` and `lucide-react`.
   Pages compose them with utilities; there is no page-level stylesheet.
2. **Colour still comes from `@ai-school/tokens`.** `app/globals.css` maps
   `brand.learn` onto the shadcn variables (`--primary`, `--cta`, `--ring`...)
   and those into the Tailwind theme with `@theme inline`. Nothing holds a hex
   value; a shade the tokens do not name is `color-mix`ed from the brand ink.
3. **Light always.** `<html data-theme="light">` pins the light tokens, the
   dark values sit under `[data-theme='dark']` for a future explicit toggle,
   and Tailwind's `dark:` variant is bound to that attribute. Nothing reacts
   to `prefers-color-scheme`; a test fails if it comes back.
4. **Motion stays Framer Motion.** shadcn's CSS keyframes are not used: the
   Sheet slides through Framer, the Skeleton breathes through Framer, and CSS
   only fades colours and shadows (with a reduced-motion block for those).

`apps/sites` (the school sites) moves to the same stack when it is next
reworked; it is not rebuilt by this decision.

## Rejected: keep hand-written CSS

One stylesheet per app, every component a bespoke class, is what `S4-PUB-01`
did. It works, and it has no dependencies, but every component is drawn from
scratch: focus rings, hover states, a select, a dialog with focus trapping,
spacing scales - each one done once, by hand, under time pressure, and it
showed. shadcn gives accessible, tested primitives (Radix handles focus, keys
and ARIA) whose source we still own and can restyle to the brand; Tailwind
gives one spacing and type scale instead of numbers chosen per rule. The cost
is a set of small, widely used dependencies and longer class lists in markup,
which is acceptable for a public surface where finish matters.
