import type { Metadata } from 'next';
import { studioStrings } from '../../src/studio/strings';
import { TeachLanding } from '../../src/studio/teach';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await requestStrings();
  const s = studioStrings(locale);
  return { title: s.teachKicker, description: s.teachBody, alternates: { canonical: '/teach' } };
}

/** "Teach on Learn": the public page where a teacher becomes a creator (S4-PUB-05). */
export default async function TeachPage() {
  const [{ locale }, who] = await Promise.all([requestStrings(), currentWho()]);
  return <TeachLanding s={studioStrings(locale)} who={who} />;
}
