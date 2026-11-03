import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { PortalShell } from '../../src/portal/shell';
import { siteName } from '../../src/site';
import { currentWho } from '../session';

/**
 * Every signed-in page: signed out goes to sign-in and back. The pages load
 * in the browser through /api/vendor, where the access token lives; whether
 * the account is a seller's is the API's to say, and each page draws the
 * no-permission state when it says no.
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const who = await currentWho();
  if (!who) redirect('/sign-in');
  return (
    <PortalShell name={who.name} siteName={siteName()}>
      {children}
    </PortalShell>
  );
}
