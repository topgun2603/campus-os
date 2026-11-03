import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { signInMethods } from '../../src/auth/bff';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { SignInFlow } from '../../src/auth/sign-in';
import { isDemo } from '../../src/careers-api';
import { Button } from '../../src/ui/button';
import { currentWho } from '../session';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false, follow: false } };

/** Google, an email link or a phone code; the first time, it makes the candidate's profile. */
export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [who, params, methods] = await Promise.all([currentWho(), searchParams, signInMethods({})]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null, '/me');
  return (
    <AuthShell>
      {who ? (
        <div>
          <h1 className="display text-[34px] font-semibold leading-tight">You are signed in{who.name ? `, ${who.name}` : ''}.</h1>
          <p className="mt-3 text-muted-foreground">Carry on where you were going.</p>
          <Button asChild variant="cta" size="lg" className="mt-6">
            <a href={next}>
              Continue <ArrowRight aria-hidden="true" />
            </a>
          </Button>
        </div>
      ) : (
        <SignInFlow next={next} methods={methods} demo={isDemo()} expired={params['reason'] === 'expired'} />
      )}
    </AuthShell>
  );
}
