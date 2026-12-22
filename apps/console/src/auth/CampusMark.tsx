import { cn } from '../lib/cn.js';

/** The product's name and its line (owner, 2026-12-22, S4-WEB-136). */
export const BRAND_NAME = 'Realtime Schools';
export const BRAND_TAGLINE = 'Learn. Grow. Lead.';

/*
 * The Realtime Schools mark: the red R with the sky swoosh under a navy cap,
 * cut from the owner's logo (docs/design/brand). The cap is navy, so on the
 * night the mark sits on a white plate, or it would lose its top.
 */
export function CampusMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const img = <img src="/brand/realtime-schools-mark.svg" alt="" className="size-full object-contain" draggable={false} />;
  if (!onDark) return <span className={cn('inline-flex', className)} aria-hidden="true">{img}</span>;
  return (
    <span className={cn('inline-flex items-center justify-center rounded-[22%] bg-white p-[12%] shadow-sm', className)} aria-hidden="true">
      {img}
    </span>
  );
}

/**
 * The full logo - the mark over REALTIME SCHOOLS - with "Learn. Grow. Lead."
 * under it. On the night it stands on a white card, for the same reason as
 * the mark.
 */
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
    <span
      className={cn(
        'inline-flex w-fit flex-col items-center',
        onDark && 'rounded-2xl bg-white shadow-[0_10px_30px_-12px_rgb(0_0_0/0.6)]',
        onDark && (size === 'lg' ? 'px-6 py-4' : 'px-4 py-3'),
        className,
      )}
      data-part="brand-logo"
    >
      <img
        src="/brand/realtime-schools-logo.svg"
        alt={BRAND_NAME}
        className={cn('w-auto', size === 'lg' ? 'h-24' : 'h-16')}
        draggable={false}
      />
      <span
        className={cn(
          'mt-1.5 whitespace-nowrap font-display font-bold uppercase text-[#041D5D]',
          size === 'lg' ? 'text-[13px] tracking-[0.3em]' : 'text-[10px] tracking-[0.24em]',
        )}
      >
        {BRAND_TAGLINE}
      </span>
    </span>
  );
}
