import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { NAV } from './nav.js';
import { useTenant } from './tenant-context.js';
import { useModules } from './modules-context.js';
import { Select } from '../components/Select.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { LOCALES, LOCALE_NAMES } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';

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
}: {
  children: ReactNode;
  /** The live, AI or approval column. Absent on screens that do not need one. */
  context?: ReactNode;
  /** Counts of things needing a human, keyed by nav item label. */
  awaiting?: Readonly<Record<string, number>>;
}) {
  return (
    <div className="shell">
      <NavRail awaiting={awaiting} />
      <div className="shell-body">
        <Header />
        <div className={context ? 'shell-main shell-main--with-context' : 'shell-main'}>
          <main className="shell-content">{children}</main>
          {context ? <aside className="shell-context">{context}</aside> : null}
        </div>
      </div>
    </div>
  );
}

function NavRail({ awaiting }: { awaiting: Readonly<Record<string, number>> }) {
  const { school } = useTenant();
  const modules = useModules();
  const t = useStrings();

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
    items: group.items.filter((item) => !reachable || reachable.has(item.module)),
  })).filter((group) => group.items.length > 0);

  return (
    <nav className="rail" aria-label={t.shell.sections}>
      <div className="rail-brand">
        <span className="rail-brand-mark" aria-hidden="true" />
        <span className="rail-brand-name">{school.name}</span>
      </div>

      {groups.map((group) => (
        <div className="rail-group" key={group.pillar}>
          {/* The pillar's English name is its key. A translation missing from
              the table falls back to it rather than to a blank heading. */}
          <div className="rail-pillar ais-type-section-label">
            {t.nav.pillars[group.pillar] ?? group.pillar}
          </div>
          {group.items.map((item) => {
            const count = awaiting[item.label] ?? 0;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="rail-item"
                // The router decides what is current, not window.location read
                // once at render: under client navigation the pathname never
                // changed and the highlight stayed on whichever section the
                // browser had last loaded from the server.
                activeProps={{ className: 'rail-item--current', 'aria-current': 'page' }}
                // Dashboard is "/" and every other path starts with it, so
                // without this the whole rail is permanently current.
                activeOptions={{ exact: item.to === '/' }}
              >
                <span>{t.nav.items[item.label] ?? item.label}</span>
                {/* Only things needing a human, and only when there are any. */}
                {item.canAwait && count > 0 ? (
                  <span className="rail-badge" aria-label={t.shell.awaiting(count)}>
                    {count}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Header() {
  const { school, branches, branch, setBranch, terms, term, setTerm, user } = useTenant();
  const modules = useModules();
  const t = useStrings();
  const language = useLanguage();

  return (
    <header className="header">
      <div className="header-context">
        {/*
          The branch and the term are in the header rather than inside each
          screen because they qualify everything below: a roster is a roster of
          a section, at a campus, in a term. Putting them on the screens would
          mean every screen deciding for itself, and two screens disagreeing.
        */}
        <Select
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

        <Select
          label={t.shell.term}
          value={term?.id ?? ''}
          onChange={setTerm}
          placeholder={t.shell.term}
          // "No terms yet" rather than an empty menu: nothing to choose is not
          // the same as choosing nothing, and an empty box reads as a failure
          // to load.
          emptyLabel={t.shell.noTerms}
          options={terms.map((t) => ({ value: t.id, label: t.name, hint: t.academicYear }))}
        />
      </div>

      {/*
        The person and the way out, together on the right.
        
        These were two children of a space-between header alongside the campus
        and term pickers, so the name floated in the middle of the bar with a
        hole on either side. They are one group now: who you are, and how you
        stop being them.
      */}
      <div className="header-who">
        <div className="header-user">
          <span className="header-user-name">{user.name}</span>
          <span className="header-user-role ais-type-section-label">
            {user.roles.length ? user.roles.join(' · ') : t.shell.noRole}
          </span>
          <span className="header-user-school" title={school.slug}>
            {school.slug}
          </span>
        </div>

        {/*
          Sign out belongs beside the name of the person signing out. On a
          shared staffroom machine it is the most important control on the
          page, and one buried in a menu is one nobody finds in the ten seconds
          before the next teacher sits down.
        */}
        {/*
          The language switch belongs where a person already is, not only on
          the sign-in screen they saw once. Somebody handed a laptop mid-morning
          should not have to sign out to read it.
        */}
        {language ? (
          <Select
            label={t.shell.language}
            value={language.locale}
            onChange={(next) => language.setLocale(next as Locale)}
            options={LOCALES.map((code) => ({ value: code, label: LOCALE_NAMES[code] }))}
          />
        ) : null}

        {modules ? (
          <button type="button" className="header-signout ais-type-meta" onClick={modules.signOut}>
            {t.shell.signOut}
          </button>
        ) : null}
      </div>
    </header>
  );
}
