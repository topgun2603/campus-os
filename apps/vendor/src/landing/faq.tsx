'use client';

/** The landing's questions: one open at a time, the answer unfolding through Framer Motion. */
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn.ts';

export interface Question {
  q: string;
  a: string;
}

export function Faq({ items }: { items: Question[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <ul className="divide-y rounded-card border bg-card shadow-soft">
      {items.map((item, i) => {
        const shown = open === i;
        return (
          <li key={item.q}>
            <h3>
              <button
                type="button"
                aria-expanded={shown}
                aria-controls={`faq-${i}`}
                onClick={() => setOpen(shown ? null : i)}
                className="flex w-full items-center justify-between gap-6 px-5 py-5 text-left text-[16px] font-semibold tracking-[-0.01em] text-ink hover:text-primary sm:px-7 sm:text-[17px]"
              >
                {item.q}
                <motion.span
                  animate={{ rotate: shown ? 45 : 0 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                  className={cn('grid size-8 flex-none place-items-center rounded-full border', shown && 'border-primary/30 bg-accent text-primary')}
                  aria-hidden="true"
                >
                  <Plus className="size-4" />
                </motion.span>
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {shown ? (
                <motion.div
                  id={`faq-${i}`}
                  key="a"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <p className="max-w-3xl px-5 pb-6 text-[15px] leading-relaxed text-muted-foreground sm:px-7">{item.a}</p>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}
