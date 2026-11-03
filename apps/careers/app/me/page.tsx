import type { Metadata } from 'next';
import { ProfileScreen } from '../../src/candidate/profile';

export const metadata: Metadata = { title: 'Your profile', robots: { index: false, follow: false } };

/** The candidate's profile and resume. Drawn in the browser from /api/careers/me, so every state is the screen's own. */
export default function MePage() {
  return <ProfileScreen />;
}
