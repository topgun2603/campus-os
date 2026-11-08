import { redirect } from 'next/navigation';
import { safeNext } from '../../../src/auth/session';

/**
 * Where an emailed sign-in link used to land. The email link is gone
 * (S4-PUB-37), so a link sent before then goes to sign-in, where they choose
 * another way in.
 */
export default async function EmailLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null, '/me');
  redirect(next === '/me' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(next)}`);
}
