import { useId } from 'react';
import { cn } from '../lib/cn.js';

/*
 * The Campus OS mark (owner's asset pack, docs/design/campus-os, 2026-11-01):
 * a graduation cap over an open book, in the pack's blues. Drawn rather than
 * an image, so it is sharp at every size and sits on white or on the night.
 * `onDark` turns the cap blue, as the dark logo has it.
 */
export function CampusMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-book`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3BA7FF" />
          <stop offset="1" stopColor="#0647D9" />
        </linearGradient>
        <linearGradient id={`${id}-page`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E8F4FF" />
          <stop offset="1" stopColor="#9ED3FF" />
        </linearGradient>
        <linearGradient id={`${id}-cap`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={onDark ? '#3BA7FF' : '#1E3A8A'} />
          <stop offset="1" stopColor={onDark ? '#0A66FF' : '#0B1B3B'} />
        </linearGradient>
      </defs>
      {/* The book: two blue covers, light pages inside. */}
      <path d="M4 30c10-3 20-1 27 6v22c-7-6-17-8-27-5Z" fill={`url(#${id}-book)`} />
      <path d="M60 30c-10-3-20-1-27 6v22c7-6 17-8 27-5Z" fill={`url(#${id}-book)`} />
      <path d="M9 32c8-1 15 1 21 6v15c-6-4-13-5-21-4Z" fill={`url(#${id}-page)`} />
      <path d="M55 32c-8-1-15 1-21 6v15c6-4 13-5 21-4Z" fill={`url(#${id}-page)`} />
      {/* The cap. */}
      <path d="M18 21v8c0 3 6 6 14 6s14-3 14-6v-8l-14 6Z" fill={`url(#${id}-cap)`} />
      <path d="M32 6 58 17 32 28 6 17Z" fill={`url(#${id}-cap)`} />
      <path d="M32 9 52 17 32 25 12 17Z" fill="#FFFFFF" opacity="0.14" />
      <path d="M54 18.5v10" stroke="#00D4FF" strokeWidth="2" strokeLinecap="round" />
      <circle cx="54" cy="30" r="2.4" fill="#00D4FF" />
    </svg>
  );
}

/** The mark, "Campus OS" and the platform line: the horizontal logo. */
export function CampusLogo({
  onDark = false,
  className,
  size = 'md',
}: {
  onDark?: boolean;
  className?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <CampusMark onDark={onDark} className={size === 'lg' ? 'size-14' : 'size-11'} />
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            'font-display font-extrabold tracking-tight',
            size === 'lg' ? 'text-[34px]' : 'text-[26px]',
            onDark ? 'text-white' : 'text-[#0B1B3B]',
          )}
        >
          Campus <span className="text-[#0A66FF]">OS</span>
        </span>
        <span
          className={cn(
            'mt-1.5 whitespace-nowrap font-semibold uppercase',
            size === 'lg' ? 'text-[11px] tracking-[0.18em]' : 'text-[8px] tracking-[0.1em]',
            onDark ? 'text-white/80' : 'text-[#0B1B3B]/70',
          )}
        >
          Unified campus management platform
        </span>
      </span>
    </span>
  );
}
