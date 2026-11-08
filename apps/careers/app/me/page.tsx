import type { Metadata } from 'next';
import { EMPTY_QUERY, listJobs } from '../../src/careers-api';
import { ProfileScreen } from '../../src/candidate/profile';

export const metadata: Metadata = { title: 'Your profile', robots: { index: false, follow: false } };

/**
 * The candidate's profile and resume. Drawn in the browser from /api/careers/me, so every state is the screen's own.
 * The board is public, so the openings the header matches against are read here; if the board is down, there are none.
 */
export default async function MePage() {
  const board = await listJobs(EMPTY_QUERY, { revalidate: 120 }, 40);
  return <ProfileScreen openings={board.kind === 'ok' ? board.data.items : []} />;
}
