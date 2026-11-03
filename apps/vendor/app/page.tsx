import type { Metadata } from 'next';
import { Landing } from '../src/landing/landing';
import { siteName } from '../src/site';
import { currentWho } from './session';

export const metadata: Metadata = { alternates: { canonical: '/' } };

/** The public landing (S4-PUB-27): why sell here, how it works, how the money moves. */
export default async function HomePage() {
  const who = await currentWho();
  return <Landing name={siteName()} signedIn={who !== null} />;
}
