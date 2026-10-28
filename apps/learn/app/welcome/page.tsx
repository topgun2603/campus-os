import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WelcomeView } from '../../src/auth/account';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export const metadata: Metadata = {
  title: 'Welcome',
  robots: { index: false, follow: false },
};

/** After sign-up: a parent is pointed to "Add your child"; a teacher to what comes next. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ t }, who, params] = await Promise.all([requestStrings(), currentWho(), searchParams]);
  if (!who) redirect('/sign-in?next=%2Fwelcome');
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  return (
    <AuthShell t={t} aside={false}>
      <WelcomeView t={t} who={who} returning={params['back'] === '1'} next={next} />
    </AuthShell>
  );
}
