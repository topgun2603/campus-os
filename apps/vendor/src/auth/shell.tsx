import { BadgeIndianRupee, CheckCircle2, PackageCheck, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '../ui/brand.tsx';

/**
 * The sign-in and sign-up frame: the form on the right, and on a wide screen
 * the night band on the left saying what the seller is signing in to. On a
 * phone the band shrinks to a header strip so the form is first.
 */
export function AuthShell({ name, children, aside = 'sign-in' }: { name: string; children: ReactNode; aside?: 'sign-in' | 'sign-up' }) {
  const points =
    aside === 'sign-up'
      ? [
          [ShieldCheck, 'KYC once, sell everywhere', 'GSTIN, PAN and your bank - checked by two people, then you are live.'],
          [PackageCheck, 'Schools choose you', 'Each school offers your catalogue to its own parents.'],
          [BadgeIndianRupee, 'Paid before you pack', 'Escrow holds every order; your share settles when it ships.'],
        ]
      : [
          [PackageCheck, 'Orders to act on, first', 'Accept, dispatch and deliver from one list.'],
          [BadgeIndianRupee, 'Every rupee accounted for', 'Held, released, settled - by school.'],
          [ShieldCheck, 'Your account, protected', 'Bank changes need two approvals. Always.'],
        ];
  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <aside className="band relative isolate overflow-hidden text-white">
        <div className="dots pointer-events-none absolute inset-0 -z-10 text-white/50 [mask-image:radial-gradient(70%_60%_at_20%_20%,black,transparent)]" />
        <div className="flex h-full flex-col px-5 py-5 sm:px-10 lg:px-14 lg:py-12">
          <a href="/" aria-label={`${name} home`} className="w-fit rounded-xl">
            <Logo name={name} onDark />
          </a>
          <div className="my-auto hidden max-w-md py-16 lg:block">
            <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-cta">The seller portal</p>
            <h2 className="mt-4 text-balance text-[40px] font-semibold leading-[1.06] tracking-[-0.032em]">
              {aside === 'sign-up' ? (
                <>
                  Your next hundred schools <span className="font-serif font-normal italic text-cta">start here.</span>
                </>
              ) : (
                <>
                  Welcome back. <span className="font-serif font-normal italic text-cta">Orders are waiting.</span>
                </>
              )}
            </h2>
            <ul className="mt-10 grid gap-5">
              {points.map(([Icon, title, body]) => {
                const I = Icon as typeof ShieldCheck;
                return (
                  <li key={title as string} className="flex gap-4">
                    <span className="grid size-11 flex-none place-items-center rounded-[14px] border border-white/10 bg-white/[0.08]">
                      <I className="size-5 text-cta" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="font-semibold">{title as string}</p>
                      <p className="text-[14px] text-white/65">{body as string}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="hidden items-center gap-2 text-[13px] text-white/55 lg:flex">
            <CheckCircle2 className="size-4 text-cta" aria-hidden="true" />
            Payments held by an RBI-regulated payment aggregator, never by us.
          </p>
        </div>
      </aside>
      <main id="main" className="flex items-start justify-center px-4 py-10 sm:px-8 sm:py-16 lg:items-center">
        <div className="w-full max-w-[440px]">{children}</div>
      </main>
    </div>
  );
}
