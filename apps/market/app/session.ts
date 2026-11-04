import { cookies } from 'next/headers';
import type { Audience } from '../src/market-api';
import type { Who } from '../src/auth/session';
import { COOKIE, decodeWho, demoKindOf } from '../src/auth/session';
import type { Session } from '../src/bff';
import { LOCATION_COOKIE, decodeLocation, type BuyerLocation } from '../src/geo';

/**
 * Who is signed in, for drawing a page. Display only: a page that acts does it
 * through a route handler, and the API decides. No refresh cookie means
 * signed out.
 */
export interface Visitor {
  who: Who | null;
  session: Session;
  /** A parent sees their school's store; a school and a visitor see the whole market. */
  audience: Audience | undefined;
  /** Where the buyer said they are, for distances. Null until they do. */
  near: BuyerLocation | null;
}

export async function currentVisitor(): Promise<Visitor> {
  const jar = await cookies();
  const refresh = jar.get(COOKIE.refresh)?.value;
  const near = decodeLocation(jar.get(LOCATION_COOKIE)?.value);
  const session: Session = { refresh, access: jar.get(COOKIE.access)?.value ?? (demoKindOf(refresh) ? refresh : undefined) };
  if (!refresh) return { who: null, session, audience: undefined, near };
  const who = decodeWho(jar.get(COOKIE.who)?.value) ?? { name: '', kind: demoKindOf(refresh) ?? 'school' };
  return { who, session, audience: who.kind === 'parent' ? 'parent' : undefined, near };
}
