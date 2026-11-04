'use client';

/**
 * Which pages of a document print. The box and the thumbnails are one choice
 * seen two ways: typing "1-5, 8" ticks those pages, and tapping a page rewrites
 * the box. Pages are drawn only as they scroll into view, so a 500 page PDF
 * costs what the buyer looks at.
 */
import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { formatPageRange, parsePageRange } from '../print.ts';
import { cn } from '../lib/cn.ts';

function PageThumb({ doc, page, on, onToggle }: { doc: PDFDocumentProxy; page: number; on: boolean; onToggle: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void (async () => {
          try {
            const p = await doc.getPage(page);
            if (cancelled) return;
            const start = p.getViewport({ scale: 1 });
            const viewport = p.getViewport({ scale: Math.min(240 / start.width, 2) });
            el.width = Math.floor(viewport.width);
            el.height = Math.floor(viewport.height);
            const ctx = el.getContext('2d');
            if (!ctx) return;
            task = p.render({ canvasContext: ctx, viewport });
            await task.promise;
            if (!cancelled) setDrawn(true);
          } catch {
            /* a page that will not draw stays a numbered blank: it can still be chosen */
          }
        })();
      },
      { rootMargin: '160px' },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
      task?.cancel();
    };
  }, [doc, page]);

  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={`Page ${page}`} onClick={onToggle} className={cn('group relative block aspect-[1/1.414] w-full overflow-hidden rounded-lg border-2 bg-white', on ? 'border-primary' : 'border-input opacity-60 hover:opacity-100')}>
      <canvas ref={canvas} className={cn('size-full object-contain', drawn ? '' : 'invisible')} aria-hidden="true" />
      {drawn ? null : <span className="absolute inset-0 animate-pulse bg-muted" aria-hidden="true" />}
      <span className={cn('absolute right-1 top-1 grid size-5 place-items-center rounded-full', on ? 'bg-primary text-primary-foreground' : 'border border-input bg-card')} aria-hidden="true">
        {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
      </span>
      <span className="absolute inset-x-0 bottom-0 bg-foreground/75 py-0.5 text-center text-[11px] font-semibold tabular-nums text-background">{page}</span>
    </button>
  );
}

export interface PageChoice {
  /** The box's words, even while they do not yet parse. */
  text: string;
  /** What they mean: null while they do not. */
  pages: number[] | null;
}

const everyPage = (total: number): number[] => Array.from({ length: total }, (_, i) => i + 1);

export function PagePicker({ doc, total, value, onChange, idPrefix }: { doc: PDFDocumentProxy | null; total: number | null; value: PageChoice; onChange: (next: PageChoice) => void; idPrefix: string }) {
  const parsed = parsePageRange(value.text, total);
  const error = value.text.trim() === '' ? 'Choose at least one page.' : parsed.ok ? null : parsed.reason;
  const chosen = new Set(value.pages ?? []);

  const setPages = (pages: number[]) => onChange({ text: formatPageRange(pages), pages: pages.length ? pages : null });
  const toggle = (page: number) => setPages(chosen.has(page) ? [...chosen].filter((p) => p !== page) : [...chosen, page]);
  const presets: { label: string; pages: number[] }[] = total ? [{ label: 'All', pages: everyPage(total) }, { label: 'Odd', pages: everyPage(total).filter((p) => p % 2 === 1) }, { label: 'Even', pages: everyPage(total).filter((p) => p % 2 === 0) }] : [];

  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[10rem] flex-1">
          <label htmlFor={`${idPrefix}-pages`} className="mb-1.5 block text-[13px] font-semibold">
            Pages to print
          </label>
          <input id={`${idPrefix}-pages`} type="text" inputMode="numeric" autoComplete="off" value={value.text} placeholder="1-5, 8, 11-12" aria-invalid={error ? true : undefined} aria-describedby={error ? `${idPrefix}-pages-error` : undefined} onChange={(e) => { const r = parsePageRange(e.target.value, total); onChange({ text: e.target.value, pages: r.ok ? r.pages : null }); }} className={cn('h-11 w-full rounded-xl border bg-card px-3 text-[15px] font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring', error ? 'border-destructive' : 'border-input')} />
        </div>
        {presets.map((p) => (
          <button key={p.label} type="button" onClick={() => setPages(p.pages)} disabled={p.pages.length === 0} className="h-11 rounded-xl border bg-card px-3 text-[13px] font-medium hover:border-foreground/40 disabled:opacity-40">
            {p.label}
          </button>
        ))}
      </div>
      {error ? (
        <p id={`${idPrefix}-pages-error`} role="alert" className="mt-1.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {doc && total ? (
        <div role="group" aria-label="Tap pages to choose them" className="mt-3 grid max-h-[22rem] grid-cols-3 gap-2 overflow-y-auto rounded-xl bg-muted/60 p-2 sm:grid-cols-4 md:grid-cols-5">
          {everyPage(total).map((page) => (
            <PageThumb key={page} doc={doc} page={page} on={chosen.has(page)} onToggle={() => toggle(page)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
