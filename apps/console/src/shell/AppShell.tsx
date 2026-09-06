import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { NAV } from './nav.js';
import { useTenant } from './tenant-context.js';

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

  return (
    <nav className="rail" aria-label="Sections">
      <div className="rail-brand">
        <span className="rail-brand-mark" aria-hidden="true" />
        <span className="rail-brand-name">{school.name}</span>
      </div>

      {NAV.map((group) => (
        <div className="rail-group" key={group.pillar}>
          <div className="rail-pillar ais-type-section-label">{group.pillar}</div>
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
                <span>{item.label}</span>
                {/* Only things needing a human, and only when there are any. */}
                {item.canAwait && count > 0 ? (
                  <span className="rail-badge" aria-label={`${count} awaiting you`}>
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

  return (
    <header className="header">
      <div className="header-context">
        {/*
          The branch and the term are in the header rather than inside each
          screen because they qualify everything below: a roster is a roster of
          a section, at a campus, in a term. Putting them on the screens would
          mean every screen deciding for itself, and two screens disagreeing.
        */}
        <label className="header-field">
          <span className="header-label ais-type-section-label">Campus</span>
          <select
            className="header-select"
            value={branch?.id ?? ''}
            onChange={(event) => setBranch(event.target.value || null)}
          >
            {/* Absent, not a fourth option: no branch is what a school-wide
                grant actually is. */}
            <option value="">All campuses</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>

        <label className="header-field">
          <span className="header-label ais-type-section-label">Term</span>
          <select
            className="header-select"
            value={term?.id ?? ''}
            onChange={(event) => setTerm(event.target.value)}
            disabled={terms.length === 0}
          >
            {terms.length === 0 ? <option value="">No terms yet</option> : null}
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.academicYear}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="header-user">
        <span className="header-user-name">{user.name}</span>
        <span className="header-user-role ais-type-section-label">
          {user.roles.length ? user.roles.join(' · ') : 'No role'}
        </span>
        <span className="header-user-school" title={school.slug}>
          {school.slug}
        </span>
      </div>
    </header>
  );
}
