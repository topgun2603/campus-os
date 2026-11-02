import type { Metadata } from 'next';
import { SignedInAlready } from '../../../src/auth/account';
import { EmailLinkFlow } from '../../../src/auth/flows';
import { safeNext } from '../../../src/auth/session';
import { AuthShell } from '../../../src/auth/shell';
import { currentWho } from '../../session';
import { requestStrings } from '../../strings';

export const metadata: Metadata = {
  title: 'Signing you in',
  robots: { index: false, follow: false },
};

/**
 * Where a Firebase sign-in link brings the visitor back (S4-PUB-26). The
 * link carries what they came for: sign-in or sign-up, as a teacher or not,
 * and where to go after. The checking happens in the browser, which holds the
 * address the link was asked for.
 */
export default async function EmailLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ locale, t }, who, params] = await Promise.all([requestStrings(), currentWho(), searchParams]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  const intent = params['intent'] === 'sign-up' ? 'sign-up' : 'sign-in';
  const as = params['as'] === 'teacher' || next.startsWith('/studio') ? 'teacher' : 'learner';
  return (
    <AuthShell t={t}>
      {who ? <SignedInAlready t={t} who={who} next={next} /> : <EmailLinkFlow locale={locale} intent={intent} as={as} next={next} />}
    </AuthShell>
  );
}
