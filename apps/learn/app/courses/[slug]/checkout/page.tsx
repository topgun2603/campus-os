import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import { CheckoutApp } from '../../../../src/checkout/app';
import { checkoutStrings } from '../../../../src/checkout/strings';
import { brandApi } from '../../../../src/brand';
import { getCourse } from '../../../../src/market';
import { PageWrap, StateView } from '../../../../src/ui/parts';
import { SignOutButton } from '../../../../src/auth/flows';
import { requestBrand } from '../../../brand';
import { currentWho } from '../../../session';
import { requestStrings } from '../../../strings';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false, follow: false } };

type Params = Promise<{ slug: string }>;

/**
 * Buying a course (S4-PUB-03). Signed out goes to sign-in and comes back; a
 * teacher account is told to use their learner account; anybody else gets
 * the form, which loads their family in the browser.
 */
export default async function CheckoutPage({ params }: { params: Params }) {
  const { slug } = await params;
  const here = `/courses/${slug}/checkout`;
  // Not another seller's course on a white-label host (S4-PUB-24).
  const brand = await requestBrand();
  const [{ t }, who, course] = await Promise.all([requestStrings(), currentWho(), getCourse(slug, brandApi(brand))]);
  if (!who) redirect(`/sign-in?next=${encodeURIComponent(here)}`);
  if (course.kind === 'notFound') notFound();
  const s = checkoutStrings();
  if (course.kind !== 'ok') {
    return (
      <PageWrap className="pt-10">
        <StateView kind="error" t={t} action={{ href: here, label: t.retry }} />
      </PageWrap>
    );
  }
  const c = course.data;
  if (who.kind !== 'learner') {
    return (
      <PageWrap className="pt-10 sm:pt-14">
        <div className="mx-auto max-w-xl rounded-card border bg-card p-8 text-center shadow-soft sm:p-10" data-state="noPermission">
          <span className="mx-auto flex size-16 items-center justify-center rounded-[22px] bg-secondary text-secondary-foreground">
            <GraduationCap className="size-8" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight">{s.teacherTitle}</h1>
          <p className="mt-2 text-pretty text-muted-foreground">{s.teacherBody}</p>
          <div className="mt-6 flex justify-center">
            <SignOutButton label={t.signOut} />
          </div>
        </div>
      </PageWrap>
    );
  }
  return (
    <PageWrap className="pt-6 sm:pt-10">
      <a href={`/courses/${c.slug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> {s.backToCourse}
      </a>
      <h1 className="mb-6 mt-3 text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] font-extrabold tracking-tight sm:mb-8">{s.title}</h1>
      <CheckoutApp course={c} buyerName={who.name} />
    </PageWrap>
  );
}
