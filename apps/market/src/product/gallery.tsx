'use client';

/**
 * The product's photographs: one large on its mat, the rest as thumbnails.
 * Under a mouse the large one zooms to 2x around the pointer, like holding
 * it closer; a tap toggles the same zoom on a phone. Arrow keys move between
 * photographs when the gallery has focus. Every move goes through Framer, so
 * reduced motion makes the swap a plain fade.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { ZoomIn } from 'lucide-react';
import Image from 'next/image';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Image as Img } from '../market-api.ts';
import { cn } from '../lib/cn.ts';

export function Gallery({ images, name }: { images: Img[]; name: string }) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const current = images[index] ?? images[0];
  if (!current) return <div className="aspect-[4/5] rounded-card bg-mat" aria-label={`${name}: no photograph yet`} />;

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setOrigin({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % images.length);
    if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + images.length) % images.length);
  };

  return (
    <div className="flex flex-col gap-3 lg:flex-row-reverse lg:gap-4" onKeyDown={keys}>
      <div
        className={cn('relative aspect-[4/5] flex-1 overflow-hidden rounded-card bg-mat lg:aspect-[5/6]', zoom ? 'cursor-zoom-out' : 'cursor-zoom-in')}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setZoom(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setZoom(false)}
        onPointerMove={move}
        onClick={(e) => {
          if ((e.nativeEvent as unknown as { pointerType?: string }).pointerType !== 'mouse') setZoom((z) => !z);
        }}
        role="group"
        aria-roledescription="gallery"
        aria-label={`${name}, photograph ${index + 1} of ${images.length}`}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={current.src} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
            <motion.div className="absolute inset-0" style={{ transformOrigin: `${origin.x}% ${origin.y}%` }} animate={{ scale: zoom ? 2 : 1 }} transition={{ type: 'spring', stiffness: 260, damping: 32 }}>
              <Image src={current.src} alt={current.alt} fill priority={index === 0} sizes="(min-width: 1024px) 50vw, 100vw" quality={80} className="object-cover" />
            </motion.div>
          </motion.div>
        </AnimatePresence>
        <span className="pointer-events-none absolute bottom-4 right-4 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-[12px] font-medium text-foreground shadow-sm backdrop-blur" aria-hidden="true">
          <ZoomIn className="size-3.5" /> <span className="[@media(hover:none)]:hidden">{zoom ? 'Move to look closer' : 'Hover to zoom'}</span><span className="[@media(hover:hover)]:hidden">{zoom ? 'Tap to step back' : 'Tap to zoom'}</span>
        </span>
        {images.length > 1 ? (
          <span className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-white/90 px-2.5 py-1 text-[12px] font-medium tabular-nums text-foreground shadow-sm backdrop-blur lg:hidden" aria-hidden="true">
            {index + 1} / {images.length}
          </span>
        ) : null}
      </div>
      {images.length > 1 ? (
        <ul className="no-scrollbar flex gap-3 overflow-x-auto lg:w-20 lg:flex-none lg:flex-col" aria-label="Photographs">
          {images.map((img, i) => (
            <li key={img.src} className="flex-none">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photograph ${i + 1}: ${img.alt}`}
                aria-current={i === index ? 'true' : undefined}
                className={cn('relative block size-20 overflow-hidden rounded-xl bg-mat ring-offset-2 ring-offset-background', i === index ? 'ring-2 ring-foreground' : 'opacity-70 hover:opacity-100')}
              >
                <Image src={img.src} alt="" fill sizes="80px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
