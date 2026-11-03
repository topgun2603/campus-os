import type { Metadata } from 'next';
import { safeNext } from '../../../src/auth/session';
import { AuthShell } from '../../../src/auth/shell';
import { EmailLanding } from '../../../src/auth/sign-in';

export const metadata: Metadata = { title: 'Signing in', robots: { index: false, follow: false } };

/** Where an emailed sign-in link lands. */
export default async function EmailLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null, '/me');
  return (
    <AuthShell>
      <EmailLanding next={next} />
    </AuthShell>
  );
}
