import type { Metadata } from 'next';
import { EmailLinkFlow } from '../../../src/auth/flows';
import { safeNext } from '../../../src/auth/session';
import { AuthShell } from '../../../src/auth/shell';
import { siteName } from '../../../src/site';

export const metadata: Metadata = { title: 'Signing you in', robots: { index: false, follow: false } };

/** Where a Firebase sign-in link brings the seller back (ADR-0030): checked in the browser that asked for it. */
export default async function EmailLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  const intent = params['intent'] === 'sign-up' ? 'sign-up' : 'sign-in';
  return (
    <AuthShell name={siteName()} aside={intent}>
      <EmailLinkFlow intent={intent} next={next} />
    </AuthShell>
  );
}
