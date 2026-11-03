import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { signInMethods } from '../../src/auth/bff';
import { SignInFlow } from '../../src/auth/flows';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { siteName } from '../../src/site';
import { currentWho } from '../session';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false, follow: false } };

type Params = Promise<Record<string, string | string[] | undefined>>;

/** Google, an email link or a phone code, for the seller account it holds. Signed in already goes straight on. */
export default async function SignInPage({ searchParams }: { searchParams: Params }) {
  const [who, params, methods] = await Promise.all([currentWho(), searchParams, signInMethods({})]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  const expired = params['reason'] === 'expired';
  if (who && !expired) redirect(next);
  return (
    <AuthShell name={siteName()}>
      <SignInFlow methods={methods} next={next} expired={expired} />
    </AuthShell>
  );
}
