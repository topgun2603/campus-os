import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { NAV, isExactPath, reachableNav } from './nav.js';
import type { NavGroup, NavItem } from './nav.js';
import { Icon } from './icons.js';
import { CampusMark } from '../auth/CampusMark.js';
import { TopLoader } from './AppLoader.js';
import { AnnouncementBanner } from './AnnouncementBanner.js';
import { NpsPrompt } from '../platform/NpsPrompt.js';
import { prefetch } from '../app/chunks.js';
import { Bell, CalendarDays, ChevronDown, MapPin, Search } from 'lucide-react';
import { tintRail } from '../ui/tint.js';
import { Select } from '../ui/select.js';
import type { Tint } from '../ui/tint.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { ProfileMenu } from './ProfileMenu.js';
import { useTenant } from './tenant-context.js';
import { endInsideSchool, leaveSupport } from '../auth/session.js';
import { useModules } from './modules-context.js';
import { useStrings } from '../i18n/context.js';

/**
 * One spring, used by everything in the rail and the tabs.
 *
 * The travelling markers and the badge all move at the same rate. A little
 * under-damped, because this is the part of the console a person touches most
 * and a dead-flat ease is the thing that makes software feel like a form.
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
 *   Nav rail        88px fixed, ink, pillars only (S4-WEB-55; the design system's
 *                   238px rail listed every section)
 *   Section tabs    the current pillar's sections, under the top bar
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
        <div className="shell-top">
          <Header alerts={alerts} />
          <SectionTabs awaiting={awaiting} />
        </div>
        <AnnouncementBanner />
        <NpsPrompt />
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

/**
 * The pillars and sections this person may open. A rail that offers Fees to
 * somebody who will be refused is a rail that lies, and the person it lies to
 * concludes the software is broken rather than that they lack a permission.
 */
function useNavGroups(): NavGroup[] {
  const modules = useModules();
  return reachableNav(
    modules ? new Set(modules.modules.map((m) => m.key)) : null,
    modules ? new Set(modules.modules.filter((m) => m.level !== 'R').map((m) => m.key)) : null,
  );
}

/** How many things in these sections are waiting on a human. */
const waitingIn = (items: readonly NavItem[], awaiting: Readonly<Record<string, number>>) =>
  items.reduce((n, item) => n + (item.canAwait ? (awaiting[item.label] ?? 0) : 0), 0);

/**
 * The rail: the pillars and nothing else (owner, 2026-11-05, S4-WEB-55). "Keep
 * the side rail minimum, move the sub section to the right panel and implement
 * as tabs." Pressing a pillar opens its first section this person may open.
 */
function NavRail({ awaiting }: { awaiting: Readonly<Record<string, number>> }) {
  const t = useStrings();
  const groups = useNavGroups();
  const found = useCurrentSection();

  return (
    <nav className="rail" aria-label={t.shell.sections}>
      <div className="rail-brand">
        <CampusMark onDark className="rail-brand-mark" />
        <span className="sr-only">Campus OS</span>
      </div>
      <LayoutGroup id="rail">
        {groups.map((group) => (
          <RailPillar key={group.pillar} group={group} current={found?.pillar === group.pillar} count={waitingIn(group.items, awaiting)} />
        ))}
      </LayoutGroup>
    </nav>
  );
}

function RailPillar({ group, current, count }: { group: NavGroup; current: boolean; count: number }) {
  const t = useStrings();
  const name = t.nav.pillars[group.pillar] ?? group.pillar;

  return (
    // GoLink, not the router's Link: a pillar is lit on every one of its sections,
    // and the tab under the top bar is the one that says which page this is.
    <GoLink
      to={group.items[0]?.to ?? '/'}
      // Where a press would go, fetched before the press (S4-WEB-34).
      onMouseEnter={() => prefetch(group.items[0]?.to ?? '/')}
      onFocus={() => prefetch(group.items[0]?.to ?? '/')}
      // The pillar's own colour, by tint name (S4-WEB-20). CSS paints the glyph
      // with it; the current pillar's glyph goes white on the pill.
      className={cn('rail-item', tintRail({ tint: group.hue }), current && 'rail-item--current')}
      aria-current={current ? (group.items.length > 1 ? 'true' : 'page') : undefined}
      // The name is hidden on a phone, so it is on the link as well.
      aria-label={name}
      title={name}
    >
      <motion.span
        className="rail-item-inner"
        initial={false}
        whileHover="lift"
        whileTap="press"
        transition={SPRING}
        /* Framer adds tabIndex="0" to anything carrying whileTap, which inside an
           anchor gives every entry a second tab stop that does nothing. */
        tabIndex={-1}
      >
        {/* One element shared through layoutId, so the highlight travels. */}
        {current ? <motion.span layoutId="rail-current" className="rail-item-marker" transition={SPRING} aria-hidden="true" /> : null}
        <motion.span className="rail-item-icon" variants={{ lift: { scale: 1.14, rotate: -5 }, press: { scale: 0.9 } }}>
          <Icon name={group.icon} />
        </motion.span>
        <span className="rail-item-label">{name}</span>
        {/* Only things needing a human, and only when there are any. */}
        {count > 0 ? (
          <motion.span
            className="rail-badge"
            aria-label={t.shell.awaiting(count)}
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={SPRING}
          >
            {count}
          </motion.span>
        ) : null}
      </motion.span>
    </GoLink>
  );
}

/**
 * The current pillar's sections, as tabs under the top bar.
 *
 * A pillar with one section the person may open has nothing to choose between,
 * so it draws no strip. Off the rail (a profile page) there is no pillar either.
 */
function SectionTabs({ awaiting }: { awaiting: Readonly<Record<string, number>> }) {
  const t = useStrings();
  const groups = useNavGroups();
  const found = useCurrentSection();
  const strip = useRef<HTMLElement>(null);
  const path = found?.item.to;
  // On a phone the strip scrolls, so the chosen tab is brought into it.
  useEffect(() => {
    strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [path]);

  const group = groups.find((g) => g.pillar === found?.pillar);
  if (!group || group.items.length < 2) return null;

  return (
    <nav ref={strip} className="section-tabs" aria-label={t.nav.pillars[group.pillar] ?? group.pillar} data-part="section-tabs">
      <LayoutGroup id="section-tabs">
        {group.items.map((item) => {
          const count = item.canAwait ? (awaiting[item.label] ?? 0) : 0;
          return (
            <Link
              key={item.to}
              to={item.to}
              onMouseEnter={() => prefetch(item.to)}
              onFocus={() => prefetch(item.to)}
              className="section-tab"
              style={SECTION_HUES[item.hue]}
              // The router decides what is current, not window.location read
              // once at render.
              activeProps={{ className: 'section-tab--current', 'aria-current': 'page' }}
              /*
               * Prefix by default, so a sub-page keeps its section lit - a student
               * profile still belongs to Students. Exact where another section
               * lives underneath this one; see isExactPath.
               */
              activeOptions={{ exact: isExactPath(item.to) }}
            >
              {({ isActive }) => (
                <motion.span className="section-tab-inner" whileTap={{ scale: 0.97 }} transition={SPRING} tabIndex={-1}>
                  {isActive ? <motion.span layoutId="section-tab" className="section-tab-marker" transition={SPRING} aria-hidden="true" /> : null}
                  <span className="section-tab-icon">
                    <Icon name={item.icon} />
                  </span>
                  <span>{t.nav.items[item.label] ?? item.label}</span>
                  {count > 0 ? (
                    <span className="section-tab-badge" aria-label={t.shell.awaiting(count)}>
                      {count}
                    </span>
                  ) : null}
                </motion.span>
              )}
            </Link>
          );
        })}
      </LayoutGroup>
    </nav>
  );
}

/**
 * Search the menu, in the top bar (S4-WEB-55): every section this person may
 * open, whichever pillar it is under. Ctrl+K jumps to the box, the arrows walk
 * the results, Enter opens one and Escape leaves.
 */
function MenuSearch() {
  const t = useStrings();
  const groups = useNavGroups();
  const navigate = useNavigate();
  const box = useRef<HTMLInputElement>(null);
  const list = useId();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const hits = q
    ? groups.flatMap((group) => {
        const pillar = t.nav.pillars[group.pillar] ?? group.pillar;
        return group.items
          .map((item) => ({ item, pillar, name: t.nav.items[item.label] ?? item.label }))
          .filter((hit) => hit.name.toLowerCase().includes(q) || hit.pillar.toLowerCase().includes(q));
      })
    : [];
  const open = focused && q !== '';
  const leave = () => {
    setQuery('');
    setAt(0);
    box.current?.blur();
  };
  const go = (to: string) => {
    leave();
    void navigate({ to });
  };

  return (
    <div className="menu-search" data-part="menu-search">
      <label className="menu-search-box">
        <Search aria-hidden="true" />
        <input
          ref={box}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          aria-activedescendant={open && hits[at] ? `${list}-${at}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') leave();
            if (hits.length === 0) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setAt((was) => (was + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
            }
            const hit = hits[at];
            if (e.key === 'Enter' && hit) go(hit.item.to);
          }}
          placeholder={t.shell.searchMenu}
          aria-label={t.shell.searchMenu}
        />
        <kbd className="hidden @3xl:block">Ctrl + K</kbd>
      </label>
      <AnimatePresence>
        {open ? (
          <motion.ul
            id={list}
            role="listbox"
            className="menu-search-panel"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={FADE}
          >
            {hits.map((hit, i) => (
              <li
                key={hit.item.to}
                id={`${list}-${i}`}
                role="option"
                aria-selected={i === at}
                className="menu-search-hit"
                data-hit={hit.item.to}
                // Before the box loses focus and the list goes with it.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setAt(i)}
                onClick={() => go(hit.item.to)}
              >
                <span
                  className="menu-search-hit-icon"
                  style={{ ...SECTION_HUES[hit.item.hue], background: 'var(--page-hue-bg)', color: 'var(--page-hue-ink)' }}
                >
                  <Icon name={hit.item.icon} />
                </span>
                <span className="menu-search-hit-name">{hit.name}</span>
                <span className="menu-search-hit-pillar">{hit.pillar}</span>
              </li>
            ))}
            {hits.length === 0 ? <li className="menu-search-none">{t.shell.searchNone}</li> : null}
          </motion.ul>
        ) : null}
      </AnimatePresence>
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

function Header({ alerts }: { alerts?: { count: number | null; to: string } | undefined }) {
  return (
    /*
     * A container, so the bar folds on its own width rather than the window's:
     * the room the pickers have is what is left of the bar, not of the viewport.
     *
     * flex-wrap so that, folded, the pickers take a row of their own under the
     * search and the avatar. At full width everything fits on one line.
     *
     * The second row is made by `order`, not by moving the element, so the tab
     * and reading order stay what they are on a desktop.
     */
    <header className="header @container flex-wrap">
      <div className="hidden @5xl:flex">
        <HeaderTitle />
      </div>
      <MenuSearch />
      <div className="header-context order-last basis-full @3xl:order-none @3xl:basis-auto">
        {/*
          The branch and the term are in the header rather than inside each
          screen because they qualify everything below: a roster is a roster of
          a section, at a campus, in a term.

          Below 48rem, the one folded control; above it, the two pickers.
          `display: none` on whichever is not in use, so only one of them is
          ever in the accessibility tree.
        */}
        <div className="hidden @3xl:contents">
          <ContextPickers />
        </div>
        <div className="flex w-full @3xl:hidden">
          <ContextSummary />
        </div>
      </div>

      {/*
        The bell and the person. Language and theme are in the person's menu
        (owner, 2026-11-05, S4-WEB-55), with sign out.
      */}
      {/* ml-auto keeps it at the right edge when it has the first row to itself. */}
      <div className="header-who ml-auto">
        {alerts ? <AlertBell alerts={alerts} /> : null}

        <ProfileMenu />
      </div>
    </header>
  );
}
