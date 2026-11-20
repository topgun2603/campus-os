import { useRouterState } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { GoLink } from '../lib/go.js';
import { useStrings } from '../i18n/context.js';
import { trailFor } from './trail.js';
import type { Trail } from './trail.js';
import type { Strings } from '../i18n/strings.js';

/**
 * The breadcrumb trail above a screen off the rail (S4-WEB-133): Exams >
 * Mark entry. Each parent is a link; the last crumb is this screen, marked
 * `aria-current`, and not a link. Nothing at all on a screen the rail lists.
 */
export function Breadcrumbs() {
  const t = useStrings();
  const location = useRouterState({ select: (state) => state.location });
  const trail = trailFor(location.pathname, (location.search ?? {}) as Record<string, unknown>);
  return trail ? <TrailView trail={trail} t={t} /> : null;
}

/** The trail as drawn; apart from the router so a test can draw one. */
export function TrailView({ trail, t }: { trail: Trail; t: Strings }) {
  const name = (crumb: Trail['parents'][number]) =>
    'navLabel' in crumb ? (t.nav.items[crumb.navLabel] ?? crumb.navLabel) : t.trail[crumb.leaf];
  return (
    <nav aria-label={t.trail.label} className="pb-3" data-part="breadcrumbs">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-meta">
        {trail.parents.map((crumb) => (
          <li key={crumb.to} className="inline-flex items-center gap-1">
            <GoLink
              to={crumb.to}
              className="rounded-sm font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              data-crumb={crumb.to}
            >
              {name(crumb)}
            </GoLink>
            <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </li>
        ))}
        <li className="inline-flex items-center">
          <span aria-current="page" className="font-medium text-muted-foreground" data-crumb="current">
            {t.trail[trail.leaf]}
          </span>
        </li>
      </ol>
    </nav>
  );
}
