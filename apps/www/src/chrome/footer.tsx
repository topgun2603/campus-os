import { ArrowRight } from 'lucide-react';
import { PRODUCTS, nextAfter, type WorldKey } from '../products.ts';
import { Link } from '../ui/link.ts';

/**
 * The end of every world: the next product as one huge line, so the site reads
 * as a walk rather than five separate brochures, and the product list.
 */
export function Footer({ name, current }: { name: string; current?: WorldKey }) {
  const next = current ? nextAfter(current) : null;
  return (
    <footer className="bg-[#0d0f16] text-white">
      {next ? (
        <Link href={next.href} className="group block border-b border-white/10">
          <div className="page-wrap flex items-end justify-between gap-6 py-14 md:py-24">
            <span>
              <span className="block font-mono text-xs uppercase tracking-[0.18em] text-white/60">Next</span>
              <span className="mt-3 block font-display text-[clamp(3rem,11vw,10rem)] font-bold leading-[0.9] tracking-[-0.045em]">{next.name}</span>
              <span className="mt-4 block text-lg text-white/70">{next.line}</span>
            </span>
            <ArrowRight aria-hidden="true" className="mb-4 size-10 flex-none transition-colors group-hover:text-cta md:size-20" />
          </div>
        </Link>
      ) : null}
      <div className="page-wrap flex flex-col gap-6 py-10 md:flex-row md:items-center md:justify-between">
        <Link href="/" className="font-display text-xl font-bold tracking-[-0.03em]">
          {name}
        </Link>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/70">
          {PRODUCTS.map((p) => (
            <li key={p.key}>
              <Link href={p.href} className="hover:text-white">
                {p.name}
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-white/60">Built for Indian schools.</p>
      </div>
    </footer>
  );
}
