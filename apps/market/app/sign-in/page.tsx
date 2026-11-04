import type { Metadata } from 'next';
import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { safeNext } from '../../src/auth/session';
import { SignIn } from '../../src/auth/sign-in';
import { EDITORIAL } from '../../src/fixtures/photos';
import { isDemo } from '../../src/market-api';
import { Button } from '../../src/ui/button';
import { PageWrap } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false, follow: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ who }, params] = await Promise.all([currentVisitor(), searchParams]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null, '/');
  const img = EDITORIAL['cat-books']!;
  return (
    <PageWrap className="grid gap-10 py-10 lg:grid-cols-[1fr_minmax(0,460px)] lg:gap-16 lg:py-16">
      <div className="relative hidden min-h-[560px] overflow-hidden rounded-[28px] bg-mat lg:block">
        <Image src={img.src} alt={img.alt} fill priority sizes="50vw" quality={75} className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" aria-hidden="true" />
        <p className="display absolute inset-x-10 bottom-10 text-[40px] leading-[1.05] text-white">
          Order, track and collect, all in one place.
        </p>
      </div>
      <div className="self-center">
        {who ? (
          <div>
            <h1 className="display text-[28px] leading-tight sm:text-[34px]">You are signed in{who.name ? `, ${who.name}` : ''}.</h1>
            <p className="mt-3 text-muted-foreground">Carry on where you were going.</p>
            <Button asChild size="lg" className="mt-6">
              <a href={next}>
                Continue <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          </div>
        ) : (
          <SignIn next={next} demo={isDemo()} initial={params['as'] === 'parent' ? 'parent' : params['as'] === 'school' ? 'school' : 'shopper'} />
        )}
      </div>
    </PageWrap>
  );
}
