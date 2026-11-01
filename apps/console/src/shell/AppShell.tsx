import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { NAV, isExactPath } from './nav.js';
import type { NavItem } from './nav.js';
import { Icon, ThemeIcon } from './icons.js';
import { useRail } from './rail-state.js';
import { CampusMark } from '../auth/CampusMark.js';
import { TopLoader } from './AppLoader.js';
import { Bell, CalendarDays, Check, ChevronDown, MapPin, Palette } from 'lucide-react';
import { ACCENTS, DEFAULT_ACCENT, useAccent } from './accent.js';
import { tintRail } from '../ui/tint.js';
import { Select } from '../ui/select.js';
import type { Tint } from '../ui/tint.js';
import { GoLink } from '../lib/go.js';
import type { Accent } from './accent.js';
import { cn } from '../lib/cn.js';
import { THEMES, useTheme } from './theme.js';
import type { Theme } from './theme.js';
import { ProfileMenu } from './ProfileMenu.js';
import { useTenant } from './tenant-context.js';
import { endInsideSchool, leaveSupport } from '../auth/session.js';
import { useModules } from './modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { LOCALES, LOCALE_NAMES } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';

/**
 * One spring, used by everything in the rail.
 *
 * The travelling marker, the width, the chevron and the badge all move at the
 * same rate, so the rail reads as one object changing shape rather than four
 * things animating near each other. A little under-damped, because the rail
 * is the part of the console a person touches most and a dead-flat ease is
 * the thing that makes software feel like a form.
 */
const SPRING = { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 } as const;

/**
 * What a term is called on screen.
 *
 * `name` and `academicYear` are separate fields and a school may use them
 * either way round: this one's term is named "Academic year" with "2026-27"
 * beside it, while another may name its terms "Term 1" within the same year.
 * Both want the year visible in the header, and neither wants it printed
 * twice - so the year is appended only where the name does not already carry
 * it.
 */
function termLabel(term: { name: string; academicYear: string }): string {
  if (!term.academicYear) return term.name;
  return term.name.includes(term.academicYear) ? term.name : `${term.name} ${term.academicYear}`;
}

/** Labels do not spring. Text that overshoots is text that is hard to read. */
const FADE = { duration: 0.16, ease: [0.2, 0, 0, 1] } as const;

/**
 * The frame every console screen sits in.
 *
 * From the design system's layout section, and the numbers are not
 * approximate:
 *
 *   Nav rail        238px fixed, ink
 *   Content         fluid, 24px gutter, minmax(0,1fr) - never a fixed width
 *   Context column  280-330px, drops below main under ~1100px
 *
 * Everything here is spaced with grid and flex `gap`, never with margins
 * between siblings, which is the design system's rule and also the reason
 * spacing here never collapses or doubles.
 */
export function AppShell({
  children,
  context,
  awaiting = {},
  alerts,
}: {
  children: ReactNode;
  /** The live, AI or approval column. Absent on screens that do not need one. */
  context?: ReactNode;
  /**
   * Counts of things needing a human, keyed by nav item label.
   *
   * Empty by default, and the root passes nothing since S4-WEB-20: it used to
   * pass `{ Exams: 3, Invoices: 12 }`, two numbers nobody had counted, on
   * every screen, for every school. A badge is a claim that somebody is
   * waiting; until a per-section count exists in the API, no claim is made.
   */
  awaiting?: Readonly<Record<string, number>>;
  /**
   * The header's bell: approvals waiting on this person, from
   * GET /v1/approvals?waitingOnMe=true, and where pressing it goes. `count`
   * null is "could not be checked", which draws the bell with no badge rather
   * than a zero. Absent, no bell is drawn - a test, or a shell with no API.
   */
  alerts?: { count: number | null; to: string } | undefined;
}) {
  const hue = useSectionHue();
  return (
    <div className="shell" style={hue}>
      <TopLoader />
      <NavRail awaiting={awaiting} />
      <div className="shell-body">
        <SupportBand />
        <Header alerts={alerts} />
        <div className={context ? 'shell-main shell-main--with-context' : 'shell-main'}>
          <main className="shell-content">{children}</main>
          {context ? <aside className="shell-context">{context}</aside> : null}
        </div>
      </div>
    </div>
  );
}

/*
 * Across the whole top of the console, above the header, and it cannot be
 * dismissed. Warning-coloured rather than danger-coloured on purpose: nothing
 * has gone wrong, and a red bar that means "this is normal but be careful" is
 * a red bar people learn to ignore.
 */
const SUPPORT_BAND =
  'flex items-center gap-[var(--ais-space-base)] border-b border-border px-[var(--ais-space-loose)] py-[var(--ais-space-tight)] ' +
  'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]';

/* Outlined in the band's own ink, so it reads as part of the band. */
const SUPPORT_LEAVE =
  'ais-type-meta shrink-0 cursor-pointer rounded-pill border border-current bg-transparent px-[var(--ais-space-base)] py-0.5 text-inherit ' +
  'hover:bg-[color-mix(in_srgb,currentColor_12%,transparent)]';

/**
 * A platform operator is inside this school.
 *
 * Deliberately a band across the top rather than a chip in the header,
 * and deliberately not dismissible. Everything below it belongs to an
 * organisation the person reading it does not work for, and the whole
 * failure this guards against is forgetting that for the ten seconds
 * it takes to edit the wrong record.
 *
 * It names the school rather than saying "you are impersonating",
 * because the useful question at a glance is *whose* data this is.
 */
export function SupportBand() {
  const { impersonatedBy, school, actingAs, user } = useTenant();
  const modules = useModules();
  const t = useStrings();
  if (!impersonatedBy) return null;

  /*
   * Acting as one person (S4-PLT-03): the band names that person as well as
   * the school, says read-only when it is, and when it stops. Stop ends the
   * session at the API - which leaving does not - because an operator who
   * is done with somebody's account should not leave it open for the rest
   * of the half hour.
   */
  if (actingAs) {
    const until = new Date(actingAs.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return (
      <div className={SUPPORT_BAND} role="status" data-band="acting-as">
        <span className="size-2 shrink-0 rounded-pill bg-current" aria-hidden="true" />
        <p className="ais-type-body m-0 min-w-0 flex-1">{t.actingAs.banner(user.name, school.name)}</p>
        {actingAs.readOnly ? (
          <span className="ais-type-meta shrink-0 opacity-85" data-part="read-only">
            {t.actingAs.bannerReadOnly}
          </span>
        ) : null}
        <span className="ais-type-meta shrink-0 opacity-85">
          {actingAs.operator} · {t.actingAs.bannerUntil(until)}
        </span>
        <button
          type="button"
          className={SUPPORT_LEAVE}
          data-part="stop-acting"
          onClick={() => {
            void endInsideSchool().finally(() => modules?.reload?.());
          }}
        >
          {t.actingAs.bannerStop}
        </button>
      </div>
    );
  }

  return (
    <div className={SUPPORT_BAND} role="status">
      <span className="size-2 shrink-0 rounded-pill bg-current" aria-hidden="true" />
      <p className="ais-type-body m-0 min-w-0 flex-1">{t.shell.supportBand(school.name)}</p>
      <span className="ais-type-meta shrink-0 opacity-85">{impersonatedBy}</span>
      <button
        type="button"
        className={SUPPORT_LEAVE}
        onClick={() => {
          /*
           * Leaving puts the operator's own session back and re-reads
           * the context. It does not end the grant - the school's hour
           * is still theirs to close from the ops screen, and ending
           * it by accident on the way out would mean re-opening it
           * with a second reason for the same ticket.
           */
          leaveSupport();
          modules?.reload?.();
        }}
      >
        {t.shell.leaveSupport}
      </button>
    </div>
  );
}

function NavRail({ awaiting }: { awaiting: Readonly<Record<string, number>> }) {
  const { school } = useTenant();
  const modules = useModules();
  const t = useStrings();
  const { collapsed, toggle } = useRail();

  /*
   * A rail that offers Fees to somebody who will be refused is a rail that
   * lies, and the person it lies to concludes the software is broken rather
   * than that they lack a permission.
   *
   * Null means nobody has said - a test rendering the shell alone, or a build
   * before /v1/me/context existed - and then everything shows, which is what
   * the rail did before this. The absence of an answer is not the same as the
   * answer "nothing", and treating it as one would empty the rail on the first
   * request that failed.
   */
  const reachable = modules ? new Set(modules.modules.map((m) => m.key)) : null;
  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !reachable || reachable.has(item.module) || (item.alsoModule !== undefined && reachable.has(item.alsoModule)),
    ),
  })).filter((group) => group.items.length > 0);

  // Search the menu (Campus OS rail): the sections whose name holds what
  // was typed, every group open while searching. Ctrl+K jumps to the box.
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (collapsed) toggle();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [collapsed, toggle]);
  const q = query.trim().toLowerCase();
  const shown = q
    ? groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => (t.nav.items[item.label] ?? item.label).toLowerCase().includes(q)),
        }))
        .filter((group) => group.items.length > 0)
    : groups;

  return (
    <motion.nav
      className={collapsed ? 'rail rail--collapsed' : 'rail'}
      aria-label={t.shell.sections}
      initial={false}
      animate={{ width: collapsed ? 'var(--ais-layout-nav-rail-collapsed)' : 'var(--ais-layout-nav-rail)' }}
      transition={SPRING}
    >
      {/* The product's mark and name (Campus OS, 2026-11-01), and the toggle
          on the edge that moves. */}
      <div className="rail-brand">
        <CampusMark onDark className="rail-brand-mark" />
        <AnimatePresence initial={false}>
          {collapsed ? null : (
            <motion.span
              className="rail-brand-name"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
            >
              Campus <span className="rail-brand-os">OS</span>
            </motion.span>
          )}
        </AnimatePresence>
        <button
          type="button"
          className="rail-toggle"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t.shell.expandRail : t.shell.collapseRail}
          title={collapsed ? t.shell.expandRail : t.shell.collapseRail}
        >
          <motion.svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={SPRING}
          >
            <path d="m14.5 6-6 6 6 6" />
          </motion.svg>
        </button>
      </div>

      {collapsed ? null : (
        <>
          {/* Whose console this is: the school, on a card of its own. */}
          <div className="rail-school" title={school.name}>
            <span className="rail-school-tile" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 12 5 5 9-10" />
              </svg>
            </span>
            <span className="rail-school-name">{school.name}</span>
          </div>
          <label className="rail-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder={t.shell.searchMenu}
              aria-label={t.shell.searchMenu}
            />
            <kbd>Ctrl + K</kbd>
          </label>
        </>
      )}

      <LayoutGroup id="rail">
        {shown.map((group) => {
          const name = t.nav.pillars[group.pillar] ?? group.pillar;
          const open = q !== '' || collapsed || !folded.has(group.pillar);
          return (
            <div className="rail-group" key={group.pillar}>
              <AnimatePresence initial={false}>
                {collapsed ? null : (
                  <motion.button
                    type="button"
                    className="rail-pillar ais-type-section-label"
                    aria-expanded={open}
                    aria-label={t.shell.toggleGroup(name)}
                    onClick={() =>
                      setFolded((was) => {
                        const next = new Set(was);
                        if (next.has(group.pillar)) next.delete(group.pillar);
                        else next.add(group.pillar);
                        return next;
                      })
                    }
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={FADE}
                  >
                    <span>{name}</span>
                    <svg className="rail-pillar-chevron" data-open={open} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </motion.button>
                )}
              </AnimatePresence>
              {open
                ? group.items.map((item) => (
                    <RailItem key={item.to} item={item} collapsed={collapsed} count={awaiting[item.label] ?? 0} />
                  ))
                : null}
            </div>
          );
        })}
        {shown.length === 0 ? <p className="rail-none">{t.shell.searchNone}</p> : null}
      </LayoutGroup>
    </motion.nav>
  );
}

function RailItem({
  item,
  collapsed,
  count,
}: {
  item: NavItem;
  collapsed: boolean;
  count: number;
}) {
  const t = useStrings();
  const label = t.nav.items[item.label] ?? item.label;
  const badge = item.canAwait && count > 0;

  return (
    <Link
      to={item.to}
      // The section's own colour, by tint name (S4-WEB-20). CSS paints the
      // glyph with it; the current section's glyph goes white on the pill.
      className={`rail-item ${tintRail({ tint: item.hue })}`}
      // The router decides what is current, not window.location read
      // once at render: under client navigation the pathname never
      // changed and the highlight stayed on whichever section the
      // browser had last loaded from the server.
      activeProps={{ className: 'rail-item--current', 'aria-current': 'page' }}
      /*
       * Prefix by default, so a sub-page keeps its section lit - a student
       * profile still belongs to Students. Exact where another nav item lives
       * underneath this one, which is what stops /settings claiming the reader
       * who is standing on /settings/academic, and what has always been needed
       * for "/" since every path starts with it. The rule is derived from the
       * nav table; see isExactPath.
       */
      activeOptions={{ exact: isExactPath(item.to) }}
      /*
       * Collapsed, the label is not in the document, so the link would
       * announce as its href. The title is the same string and is what
       * produces the hover tooltip a 68px rail needs to be usable at all.
       */
      {...(collapsed ? { 'aria-label': label, title: label } : {})}
    >
      {({ isActive }) => (
        <motion.span
          className="rail-item-inner"
          initial={false}
          whileHover="lift"
          whileTap="press"
          transition={SPRING}
          /*
           * Explicitly not focusable.
           *
           * Framer adds tabIndex="0" to anything carrying whileTap, so that a
           * div used as a button can be reached by keyboard. Here the element
           * is already inside an anchor, so the default gave every nav item
           * two tab stops - the link, and a span that does nothing when
           * activated. Found by reading the rendered markup, which is not
           * something any assertion in the suite would have caught.
           */
          tabIndex={-1}
        >
          {/*
            The travelling marker.

            One element shared by every item through layoutId, so navigating
            from Students to Invoices moves the highlight down the rail
            instead of switching it off in one place and on in another. It is
            the single detail that makes the rail feel like an object rather
            than a list of states, and it costs one span.
          */}
          {isActive ? (
            <motion.span
              layoutId="rail-current"
              className="rail-item-marker"
              transition={SPRING}
              aria-hidden="true"
            />
          ) : null}

          <motion.span
            className="rail-item-icon"
            variants={{ lift: { scale: 1.14, rotate: -5 }, press: { scale: 0.9 } }}
          >
            <Icon name={item.icon} />
          </motion.span>

          <AnimatePresence initial={false}>
            {collapsed ? null : (
              <motion.span
                className="rail-item-label"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={FADE}
              >
                {label}
              </motion.span>
            )}
          </AnimatePresence>

          {/* Only things needing a human, and only when there are any. */}
          {badge ? (
            <motion.span
              className="rail-badge"
              aria-label={t.shell.awaiting(count)}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={SPRING}
            >
              {/*
                Collapsed there is no room for "12" beside an icon, so the
                badge becomes a dot pinned to the corner. The count is still
                the accessible name above, because "12 awaiting you" is the
                information and the dot is only the prompt to look.
              */}
              {collapsed ? '' : count}
            </motion.span>
          ) : null}
        </motion.span>
      )}
    </Link>
  );
}

/**
 * Three positions, not a switch.
 *
 * A two-state toggle looks tidier right up until somebody's laptop goes dark
 * at sunset and the console does not, because they pressed the button once
 * and there is no longer a way back to "whatever the machine is doing".
 * "System" has to be a position, and it is the one that is selected before
 * anybody has chosen.
 *
 * Nothing is drawn without a provider. Unlike the tenant, a missing theme is
 * not a correctness problem - the stylesheet already renders one - so the
 * control simply is not offered rather than the screen failing.
 */
function ThemeSwitch() {
  const t = useStrings();
  const theme = useTheme();
  if (!theme) return null;

  const named: Record<Theme, string> = {
    system: t.shell.themeSystem,
    light: t.shell.themeLight,
    dark: t.shell.themeDark,
  };

  return (
    // radiogroup rather than three buttons: these are three values of one
    // setting, and a screen reader should say "Theme, Dark, 3 of 3" rather
    // than read three unrelated controls.
    <div className="theme-switch" role="radiogroup" aria-label={t.shell.theme}>
      {THEMES.map((option) => {
        const chosen = theme.theme === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={chosen}
            className={chosen ? 'theme-switch-option theme-switch-option--on' : 'theme-switch-option'}
            onClick={() => theme.setTheme(option)}
            // The glyph is hidden, so this is the whole accessible name. The
            // title is the same string, because a row of three small icons
            // is not self-explanatory to anybody.
            aria-label={named[option]}
            title={named[option]}
          >
            {chosen ? (
              <motion.span
                layoutId="theme-thumb"
                className="theme-switch-thumb"
                transition={SPRING}
                aria-hidden="true"
              />
            ) : null}
            <span className="theme-switch-glyph">
              <ThemeIcon name={option} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The campus and the term pickers, wherever they are drawn.
 *
 * One component for the wide bar and the folded one, so the two cannot drift:
 * the same Select, the same options, the same accessible names. `stacked` only
 * changes the width - each picker takes the row, which is what lets "Academic
 * year 2026-27" sit on a phone without being cut.
 */
function ContextPickers({ stacked = false }: { stacked?: boolean }) {
  const { branches, branch, setBranch, terms, term, setTerm } = useTenant();
  const t = useStrings();
  // At rest each picker is as wide as what it says; stacked, it takes the row.
  const picker = cn('header-picker', stacked && 'w-full');

  return (
    <>
      {/*
        Each with the icon for what it narrows.

        Two identical grey dropdowns side by side are two things a reader has
        to open to tell apart. A pin and a calendar say "where" and "when"
        before either is read, which is the whole job of these two controls.
      */}
      <span className={picker}>
        <MapPin className="header-picker-icon" aria-hidden="true" />
        <Select
          className={stacked ? 'w-full' : 'w-auto'}
          label={t.shell.campus}
          value={branch?.id ?? ''}
          onChange={(next) => setBranch(next || null)}
          // Offered as a choice, not only as placeholder text: "all campuses"
          // is the absence of a branch, which is what a school-wide grant
          // actually is - and somebody who narrowed has to be able to widen.
          clearable
          placeholder={t.shell.allCampuses}
          options={branches.map((b) => ({ value: b.id, label: b.name, hint: b.code }))}
        />
      </span>

      <span className={picker}>
        <CalendarDays className="header-picker-icon" aria-hidden="true" />
        <Select
          className={stacked ? 'w-full' : 'w-auto'}
          label={t.shell.term}
          value={term?.id ?? ''}
          onChange={setTerm}
          placeholder={t.shell.term}
          // "No terms yet" rather than an empty menu: nothing to choose is not
          // the same as choosing nothing, and an empty box reads as a failure
          // to load.
          emptyLabel={t.shell.noTerms}
          /*
           * The year is in the label, not in a hint.
           *
           * A hint is only drawn inside the open menu, and the term this
           * school has is named "Academic year" with the year itself in a
           * separate field - so the header read "Academic year" and the one
           * thing it was there to say, WHICH year, could only be found by
           * opening it. The whole point of this control is to tell somebody
           * which year they are looking at without touching it.
           */
          options={terms.map((term) => ({ value: term.id, label: termLabel(term) }))}
        />
      </span>
    </>
  );
}

/**
 * The two pickers, folded into one control for a bar too narrow to hold them.
 *
 * At phone width the bar has about 270px, and the theme switch, the language
 * and the avatar take most of it. Two pickers squeezed in beside them wrapped
 * "All campuses" onto two lines, broke "Academic year" in the middle and
 * pushed the avatar - the only way to sign out - past the edge of the screen.
 *
 * So below the width the full row needs, the pickers become one button on a
 * row of their own that says both values without being opened, and opens to
 * the same two pickers, each the full width of the bar. A disclosure rather
 * than a dialog: it is two dropdowns, and a modal around two dropdowns is two
 * layers of overlay to reach one choice.
 *
 * Both current values are always on the button. The point of these controls
 * is to say which campus and which year a screen is showing without anybody
 * touching them, and a folded control that hid them behind an icon would keep
 * the room and lose the reason.
 */
function ContextSummary() {
  const { branch, terms, term } = useTenant();
  const t = useStrings();
  const [open, setOpen] = useState(false);
  const panel = useId();
  const still = useReducedMotion();

  // What each Select shows when closed, said the same way here.
  const campus = branch?.name ?? t.shell.allCampuses;
  const when = term ? termLabel(term) : terms.length === 0 ? t.shell.noTerms : t.shell.term;

  return (
    <div className="flex w-full flex-col">
      <button
        type="button"
        data-header-summary=""
        aria-expanded={open}
        aria-controls={panel}
        aria-label={t.shell.changeContext(campus, when)}
        onClick={() => setOpen((was) => !was)}
        className={cn(
          'flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-inner border border-input',
          'bg-card px-3 py-1.5 text-left text-body font-medium text-foreground',
          'hover:border-[var(--ais-color-text-faint)]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          open && 'border-primary',
        )}
      >
        {/*
          Each value is a unit that wraps as a whole: side by side when they
          fit, the term under the campus when they do not, and a name longer
          than the row breaks between words. Never an ellipsis, which on this
          control would hide exactly the year it is there to show.
        */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <MapPin className="size-[15px] shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 break-words">{campus}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <CalendarDays className="size-[15px] shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 break-words">{when}</span>
          </span>
        </span>
        <motion.span
          className="flex shrink-0 text-[var(--ais-color-text-faint)]"
          aria-hidden="true"
          initial={false}
          animate={{ rotate: open ? 180 : 0 }}
          transition={FADE}
        >
          <ChevronDown className="size-4" />
        </motion.span>
      </button>

      {/*
        Mounted only while open, so the folded bar does not carry a second,
        hidden copy of each picker for a screen reader to find.
      */}
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="pickers"
            id={panel}
            className="overflow-hidden"
            /*
             * The panel grows open, pushing the screen down rather than
             * landing on it. Not for a reduced-motion reader: MotionConfig
             * in main.tsx stills transforms, but height is not one, so it is
             * dropped here and only the fade is left.
             */
            initial={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={still ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={FADE}
          >
            {/* The padding is room for the focus outline, which the clip
                above would otherwise cut. */}
            <div className="flex flex-col gap-2 px-0.5 pb-1 pt-2">
              <ContextPickers stacked />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * Where the reader is, in the bar's leading edge (S4-WEB-20).
 *
 * The reference puts a title in the top bar. The screen below has its own h1,
 * so this is the section and its pillar rather than a second copy of the
 * page's heading - the answer to "which part of the console is this" while
 * the rail is collapsed. Not a heading element, for the same reason: one h1
 * per screen, and it belongs to the screen.
 */
function HeaderTitle() {
  const t = useStrings();
  const { school } = useTenant();
  const found = useCurrentSection();

  return (
    <div className="header-title-row" data-part="header-title">
      {found ? (
        <span className="header-title-tile" aria-hidden="true">
          <Icon name={found.item.icon} />
        </span>
      ) : null}
      <div className="header-title">
        <span className="header-title-pillar ais-type-section-label">
          {found ? (t.nav.pillars[found.pillar] ?? found.pillar) : school.slug}
        </span>
        <span className="header-title-name">
          {found ? (t.nav.items[found.item.label] ?? found.item.label) : school.name}
        </span>
      </div>
    </div>
  );
}

/**
 * The nav section the current path sits under: the longest nav path this one
 * sits under, so /lms/author beats /lms. Null off the rail (a profile page).
 */
function useCurrentSection(): { pillar: string; item: NavItem } | null {
  const path = useRouterState({ select: (state) => state.location.pathname });
  let found: { pillar: string; item: NavItem } | null = null;
  let best = -1;
  for (const group of NAV) {
    for (const item of group.items) {
      const under = item.to === '/' ? path === '/' : path === item.to || path.startsWith(`${item.to}/`);
      if (under && item.to.length > best) {
        best = item.to.length;
        found = { pillar: group.pillar, item };
      }
    }
  }
  return found;
}

/**
 * The page takes its section's colour (owner, 2026-10-28): the same tint as
 * the section's icon in the rail, as custom properties the page CSS reads -
 * the wash behind the page head, the title's accent, table heads, the chosen
 * tab. Custom properties pointing at tokens rather than classes, so a screen
 * that draws its own markup is coloured too, and no screen holds a colour.
 */
function useSectionHue(): CSSProperties {
  const found = useCurrentSection();
  return SECTION_HUES[found?.item.hue ?? 'blue'];
}

/**
 * Spelled out per tint, as ui/tint.ts does, rather than assembled from the
 * name: test/tokens-exist.test.mjs can only check a token it can read.
 */
const hueVars = (bg: string, ink: string, solid: string): CSSProperties => ({
  ['--page-hue-bg' as string]: bg,
  ['--page-hue-ink' as string]: ink,
  ['--page-hue-solid' as string]: solid,
});

const SECTION_HUES: Record<Tint, CSSProperties> = {
  blue: hueVars('var(--ais-tint-blue-bg)', 'var(--ais-tint-blue-ink)', 'var(--ais-tint-blue-solid)'),
  green: hueVars('var(--ais-tint-green-bg)', 'var(--ais-tint-green-ink)', 'var(--ais-tint-green-solid)'),
  amber: hueVars('var(--ais-tint-amber-bg)', 'var(--ais-tint-amber-ink)', 'var(--ais-tint-amber-solid)'),
  purple: hueVars('var(--ais-tint-purple-bg)', 'var(--ais-tint-purple-ink)', 'var(--ais-tint-purple-solid)'),
  rose: hueVars('var(--ais-tint-rose-bg)', 'var(--ais-tint-rose-ink)', 'var(--ais-tint-rose-solid)'),
  teal: hueVars('var(--ais-tint-teal-bg)', 'var(--ais-tint-teal-ink)', 'var(--ais-tint-teal-solid)'),
};

/**
 * The bell. Approvals waiting on this person, and nothing invented.
 *
 * A link rather than a menu: the queue already has a home on the dashboard,
 * with the decide buttons beside each request, and a second copy of it in a
 * popover would be two places to approve one thing.
 */
function AlertBell({ alerts }: { alerts: { count: number | null; to: string } }) {
  const t = useStrings();
  const { count, to } = alerts;
  const label =
    count === null ? t.look.notificationsUnknown : count > 0 ? t.look.notificationsWaiting(count) : t.look.notificationsNone;

  return (
    // GoLink, not the router's Link: a Link to "/" is "current" on the
    // dashboard, and the rail's Dashboard item is the one place that says so.
    <GoLink to={to} className="header-bell" aria-label={`${t.look.notifications}: ${label}`} title={label} data-part="bell">
      <Bell aria-hidden="true" />
      <AnimatePresence initial={false}>
        {count !== null && count > 0 ? (
          <motion.span
            key="badge"
            className="header-bell-badge"
            aria-hidden="true"
            initial={{ scale: 0.4 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={SPRING}
          >
            {count > 99 ? '99+' : count}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </GoLink>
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
function AccentMenu() {
  const t = useStrings();
  const accent = useAccent();
  const [open, setOpen] = useState(false);
  if (!accent) return null;

  const schoolChoice: Accent = accent.school ?? DEFAULT_ACCENT;
  const value = accent.user ?? 'school';

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="header-icon-button"
          aria-label={t.look.colourTheme}
          title={t.look.colourTheme}
          data-part="accent-menu"
        >
          <Palette aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <AnimatePresence>
        {open ? (
          <DropdownMenu.Portal forceMount>
            <DropdownMenu.Content className="profile-menu accent-menu" align="end" sideOffset={8} asChild>
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={FADE}
              >
                <div className="profile-who">
                  <span className="profile-who-name">{t.look.colourTheme}</span>
                  <span className="profile-who-role ais-type-meta">{t.look.colourThemeLead}</span>
                </div>
                <DropdownMenu.Separator className="profile-rule" />
                <DropdownMenu.RadioGroup
                  value={value}
                  onValueChange={(next) => accent.setUserAccent(next === 'school' ? null : (next as Accent))}
                >
                  <DropdownMenu.RadioItem value="school" className="profile-item accent-item">
                    <AccentSwatch accent={schoolChoice} />
                    <span className="flex-1">{t.look.followSchool(t.look.accents[schoolChoice])}</span>
                    <DropdownMenu.ItemIndicator>
                      <Check className="size-4" aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                  {ACCENTS.map((option) => (
                    <DropdownMenu.RadioItem key={option} value={option} className="profile-item accent-item">
                      <AccentSwatch accent={option} />
                      <span className="flex-1">{t.look.accents[option]}</span>
                      <DropdownMenu.ItemIndicator>
                        <Check className="size-4" aria-hidden="true" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </motion.div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        ) : null}
      </AnimatePresence>
    </DropdownMenu.Root>
  );
}

/** Two halves: the rail it paints and the pill it lights. Both read from the accent's own tokens. */
export function AccentSwatch({ accent }: { accent: Accent }) {
  return <span className="accent-swatch" data-accent={accent} aria-hidden="true" />;
}

function Header({ alerts }: { alerts?: { count: number | null; to: string } | undefined }) {
  // The school, the person and the session left with S1-WEB-20 - ProfileMenu
  // reads them itself now. What is left here is what qualifies the screen
  // below: which campus, which term, which language.
  const t = useStrings();
  const language = useLanguage();

  return (
    /*
     * A container, so the bar folds on its own width rather than the
     * window's: the rail is 238px or 68px depending on the screen and on
     * whether somebody collapsed it, and the room the pickers have is what
     * is left of the bar, not of the viewport.
     *
     * flex-wrap so that, folded, the pickers take a row of their own under
     * the theme, language and avatar. At full width everything fits on one
     * line and nothing wraps, so the desktop bar is the bar it was.
     *
     * The second row is made by `order`, not by moving the element, so the
     * tab and reading order stay what they are on a desktop - campus and
     * term first - at the cost of the folded control coming first in tab
     * order while sitting on the lower row. Moving it in the document
     * instead would change the desktop bar's focus order to buy a phone's.
     */
    <header className="header @container flex-wrap">
      <div className="hidden @5xl:flex">
        <HeaderTitle />
      </div>
      <div className="header-context order-last basis-full @2xl:order-none @2xl:basis-auto">
        {/*
          The branch and the term are in the header rather than inside each
          screen because they qualify everything below: a roster is a roster of
          a section, at a campus, in a term. Putting them on the screens would
          mean every screen deciding for itself, and two screens disagreeing.

          42rem is the full row - both pickers, the theme switch, the language
          and the avatar - with a campus name of ordinary length. Below it, the
          one folded control; above it, the two pickers as they always were.
          `display: none` on whichever is not in use, so only one of them is
          ever in the accessibility tree.
        */}
        <div className="hidden @2xl:contents">
          <ContextPickers />
        </div>
        <div className="flex w-full @2xl:hidden">
          <ContextSummary />
        </div>
      </div>

      {/*
        Three controls on the right, where there were five things.

        The person used to be spelled out here in full - name, roles and
        school slug - beside a bare Sign out button. That is the widest thing
        in the header and the one nobody needs to read twice, so it is an
        avatar now and the detail moved into the menu behind it. Sign out went
        with it, which S1-WEB-20 only allowed on the condition that it is one
        press away and visible without scrolling: the reason it was ever in
        the open is a shared staffroom machine.

        The language switch stays in the open. Somebody handed a laptop
        mid-morning should not have to find a menu to read the screen.
      */}
      {/* ml-auto keeps it at the right edge when it has the first row to itself. */}
      <div className="header-who ml-auto">
        <ThemeSwitch />
        <AccentMenu />

        {language ? (
          <Select
            className="w-auto"
            label={t.shell.language}
            value={language.locale}
            onChange={(next) => language.setLocale(next as Locale)}
            options={LOCALES.map((code) => ({ value: code, label: LOCALE_NAMES[code] }))}
          />
        ) : null}

        {alerts ? <AlertBell alerts={alerts} /> : null}

        <ProfileMenu />
      </div>
    </header>
  );
}
