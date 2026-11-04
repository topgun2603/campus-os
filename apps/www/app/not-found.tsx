import type { Metadata } from 'next';
import { Shell } from '../src/chrome/shell';
import { Button } from '../src/ui/button';
import { Link } from '../src/ui/link';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <Shell world="home" onDark={false}>
      <section className="page-wrap grid min-h-[80dvh] place-content-center pt-24 text-center">
        <p className="font-mono text-sm uppercase tracking-[0.18em] text-ink/60">404</p>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,7vw,5rem)] font-bold leading-none tracking-[-0.04em] text-ink">This page bunked class.</h1>
        <div className="mt-8">
          <Button asChild size="lg" variant="ink">
            <Link href="/">Back to the home page</Link>
          </Button>
        </div>
      </section>
    </Shell>
  );
}
