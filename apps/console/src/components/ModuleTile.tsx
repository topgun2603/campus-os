import { motion } from 'framer-motion';

/**
 * "MODULE TILE · quick action … Two-letter marks instead of icons — an ERP has
 *  40+ modules and no icon set survives that honestly."
 *
 * The mark is derived rather than passed, so nobody has to invent one and no
 * two people invent different marks for the same module.
 */
export type ModuleTone = 'academics' | 'exams' | 'finance' | 'operations';

export interface ModuleTileProps {
  title: string;
  /** A count, a date, an amount. The reason to look now rather than later. */
  sub: string;
  tone: ModuleTone;
  /** Override only when the derived mark collides with another module's. */
  mark?: string;
  href?: string;
  onClick?: () => void;
}

/**
 * "Admissions" -> "AD", "Fee run" -> "FR", "AI Insights" -> "AI".
 *
 * Two words give their initials; one word gives its first two letters. Always
 * upper case and always exactly two characters, because a three-letter mark in
 * a grid of two-letter ones is the only thing anybody would see.
 */
export function markFor(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const raw =
    words.length >= 2
      ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`
      : (words[0] ?? '').slice(0, 2);
  return raw.toUpperCase().padEnd(2, '·').slice(0, 2);
}

export function ModuleTile({ title, sub, tone, mark, href, onClick }: ModuleTileProps) {
  const Tag = href ? motion.a : motion.button;
  return (
    <Tag
      className={`tile tile--${tone}`}
      {...(href ? { href } : { type: 'button' as const, onClick })}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
    >
      <span className="tile-mark ais-type-card-title">{mark ?? markFor(title)}</span>
      <span className="tile-title ais-type-card-title">{title}</span>
      <span className="tile-sub ais-type-meta">{sub}</span>
    </Tag>
  );
}
