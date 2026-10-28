import { cookies } from 'next/headers';
import type { Who } from '../src/auth/session';
import { COOKIE, decodeWho } from '../src/auth/session';

/**
 * Who is signed in, for drawing a page. Display only: a page that acts on
 * the session does it through a route handler, which refreshes the tokens and
 * lets the API decide. No refresh cookie means signed out, whatever else is
 * left over.
 */
export async function currentWho(): Promise<Who | null> {
  const jar = await cookies();
  if (!jar.get(COOKIE.refresh)?.value) return null;
  return decodeWho(jar.get(COOKIE.who)?.value) ?? { name: '', kind: 'learner' };
}
