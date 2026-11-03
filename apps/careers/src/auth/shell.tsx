import type { ReactNode } from 'react';
import { Band, PageWrap } from '../ui/parts.tsx';

/**
 * The sign-in pages: a dramatic plum panel with a teacher's word on one side,
 * the form on a white card on the other. On phones, the panel shrinks to a
 * strip above the card.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <Band className="-mt-16 min-h-[calc(100dvh-4rem)] pt-16">
      <PageWrap className="relative grid grid-cols-[minmax(0,1fr)] gap-10 py-10 sm:py-16 lg:grid-cols-[minmax(0,1fr)_480px] lg:items-center lg:gap-16">
        <div className="max-lg:hidden">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">From a teacher on the network</p>
          <blockquote className="display mt-6 text-[clamp(2.4rem,4.4vw,4rem)] font-medium leading-[1.04] text-white">
            “I applied to three schools on a Sunday night. By Thursday I had a <em className="text-cta">demo class</em> booked.”
          </blockquote>
          <p className="mt-6 text-white/70">PGT Chemistry, now teaching in Jaipur</p>
          <ul className="mt-12 grid max-w-lg grid-cols-3 gap-4 text-white">
            {[
              ['2 min', 'to apply'],
              ['₹0', 'for candidates'],
              ['Every', 'reply tracked'],
            ].map(([a, b]) => (
              <li key={b} className="border-t border-white/15 pt-4">
                <span className="display block text-[28px] font-medium">{a}</span>
                <span className="text-sm text-white/60">{b}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-[32px] bg-card p-6 text-foreground shadow-[0_40px_120px_-30px_rgb(0_0_0/0.7)] sm:p-10">{children}</div>
      </PageWrap>
    </Band>
  );
}
