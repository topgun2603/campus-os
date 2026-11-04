import type { ReactNode } from 'react';
import type { WorldKey } from '../products.ts';
import { siteName, talkHref } from '../site.ts';
import { Footer } from './footer.tsx';
import { Nav } from './nav.tsx';

/**
 * One page of the site. `data-world` repaints every token the page uses
 * (app/globals.css), so a world's components only ever say `bg-cta`, `text-ink`.
 */
export function Shell({
  world,
  onDark = true,
  ctaHref,
  ctaLabel = 'Talk to us',
  children,
}: {
  world: WorldKey | 'home';
  onDark?: boolean;
  ctaHref?: string;
  ctaLabel?: string;
  children: ReactNode;
}) {
  const name = siteName();
  const current = world === 'home' ? undefined : world;
  return (
    <div data-world={world} className="bg-background text-foreground">
      <Nav name={name} current={current} onDark={onDark} ctaHref={ctaHref ?? talkHref()} ctaLabel={ctaLabel} />
      <main id="main">{children}</main>
      <Footer name={name} current={current} />
    </div>
  );
}
