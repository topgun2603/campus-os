'use client';

/**
 * A row of product cards that scrolls sideways, edge to edge on a phone and
 * inside the page column on a desktop, with arrow buttons once the pointer
 * can use them. Scrolling is the browser's own (snap points, momentum); the
 * arrows ask it to scroll by one view.
 */
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ProductSummary } from '../market-api.ts';
import { Button } from './button.tsx';
import { ProductCard } from './product-card.tsx';

export function Rail({ items, label }: { items: ProductSummary[]; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  const by = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? 'auto' : 'smooth' });
  };
  return (
    <div className="relative">
      <ul ref={ref} aria-label={label} className="no-scrollbar page-wrap flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 sm:gap-6">
        {items.map((p) => (
          <li key={p.slug} className="w-[68%] flex-none snap-start sm:w-[40%] lg:w-[calc((100%-4.5rem)/4)]">
            <ProductCard product={p} />
          </li>
        ))}
      </ul>
      <div className="page-wrap pointer-events-none absolute inset-x-0 top-[38%] hidden justify-between lg:flex">
        <Button variant="outline" size="icon" className="pointer-events-auto -ml-5 bg-card/95 shadow-card backdrop-blur disabled:opacity-0" onClick={() => by(-1)} disabled={edge.start} aria-label="Scroll back">
          <ArrowLeft aria-hidden="true" />
        </Button>
        <Button variant="outline" size="icon" className="pointer-events-auto -mr-5 bg-card/95 shadow-card backdrop-blur disabled:opacity-0" onClick={() => by(1)} disabled={edge.end} aria-label="Scroll on">
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
