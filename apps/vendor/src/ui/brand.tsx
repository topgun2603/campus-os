import { cn } from '../lib/cn.ts';

/**
 * The portal's mark: a shopping bag whose handle is a school's arch, on a
 * violet tile with a mint spark - selling to schools, and the money landing.
 * Drawn in SVG from the brand's own custom properties, so it follows
 * tokens.json and never needs a raster.
 */
export function Mark({ className, size = 36 }: { className?: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      className={cn('flex-none', className)}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="vm-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--ais-brand-vendor-base)" />
          <stop offset="1" stopColor="var(--ais-brand-vendor-look-hero-from)" />
        </linearGradient>
        <linearGradient id="vm-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#vm-tile)" />
      <rect width="40" height="40" rx="11" fill="url(#vm-shine)" />
      <path d="M14.5 16v-2.2a5.5 5.5 0 0 1 11 0V16" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M11.2 16.5h17.6l-1.3 12.1a2.6 2.6 0 0 1-2.6 2.3H15.1a2.6 2.6 0 0 1-2.6-2.3z" fill="#fff" />
      <path d="M16.4 23.4l2.6 2.5 4.8-5" fill="none" stroke="var(--ais-brand-vendor-base)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="31" cy="9" r="3.2" fill="var(--ais-brand-vendor-look-cta)" />
    </svg>
  );
}

/** The mark and the name. `onDark` for the night band. */
export function Logo({ name, onDark = false, className, size = 34 }: { name: string; onDark?: boolean; className?: string; size?: number }) {
  const [first, ...rest] = name.split(' ');
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Mark size={size} />
      <span className={cn('text-[17px] font-bold leading-none tracking-[-0.02em]', onDark ? 'text-white' : 'text-ink')}>
        {first}
        {rest.length ? <span className={onDark ? 'text-white/70' : 'text-primary'}> {rest.join(' ')}</span> : null}
      </span>
    </span>
  );
}
