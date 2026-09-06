import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { markFor } from './ModuleTile.js';

/**
 * "DATA ROW · click-through list. Mark · title + meta · status · chevron.
 *  Whole row is the hit target; 44px minimum on mobile."
 *
 * The whole row being the target is why this renders one element rather than a
 * row containing a link: a row where only the name is clickable is a row that
 * misses on a phone, every time, for the person holding a register in the
 * other hand.
 */
export interface DataRowProps {
  title: string;
  /** The reason this row is worth opening. */
  meta: string;
  /** A Pill, usually. */
  status?: ReactNode;
  mark?: string;
  href?: string;
  onClick?: () => void;
}

export function DataRow({ title, meta, status, mark, href, onClick }: DataRowProps) {
  const Tag = href ? motion.a : motion.button;
  return (
    <Tag
      className="row"
      {...(href ? { href } : { type: 'button' as const, onClick })}
      whileHover={{ x: 2 }}
      whileTap={{ scale: 0.995 }}
      transition={{ type: 'spring', stiffness: 500, damping: 34 }}
    >
      <span className="row-mark ais-type-meta" aria-hidden="true">
        {mark ?? markFor(title)}
      </span>
      <span className="row-text">
        <span className="row-title ais-type-row-title">{title}</span>
        <span className="row-meta ais-type-meta">{meta}</span>
      </span>
      {status ? <span className="row-status">{status}</span> : null}
      <span className="row-chevron" aria-hidden="true">
        ›
      </span>
    </Tag>
  );
}
