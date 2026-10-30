import type { Metadata } from 'next';
import { SignedInAlready } from '../../src/auth/account';
import { SignInFlow } from '../../src/auth/flows';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

/**
 * Phone OTP sign-in, to whichever account the number holds: learner or
 * parent, or a teacher's studio. Coming from the studio or the teach page
 * (`?as=teacher`, or a /studio `next`) prefers the studio when the number
 * holds both.
 */
export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ locale, t }, who, params] = await Promise.all([requestStrings(), currentWho(), searchParams]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  const expired = params['reason'] === 'expired';
  const as = params['as'] === 'teacher' || next.startsWith('/studio') ? 'teacher' : 'learner';
  return (
    <AuthShell t={t}>
      {who ? <SignedInAlready t={t} who={who} next={next} /> : <SignInFlow locale={locale} next={next} expired={expired} as={as} />}
    </AuthShell>
  );
}
