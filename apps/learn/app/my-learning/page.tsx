import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MyLearning } from '../../src/learning/library';
import { Panel } from '../../src/learning/parts';
import { learnStrings } from '../../src/learning/strings';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export const metadata: Metadata = {
  title: 'My learning',
  robots: { index: false, follow: false },
};

/**
 * My learning (S4-PUB-04). Signed out goes to sign-in and back; a teacher
 * account is told this is for learner accounts. The courses themselves load
 * in the browser through this site's route handlers: the access token lives
 * on /api only, so the page never holds one.
 */
export default async function MyLearningPage() {
  const [{ locale }, who] = await Promise.all([requestStrings(), currentWho()]);
  if (!who) redirect('/sign-in?next=%2Fmy-learning');
  if (who.kind === 'teacher') {
    const s = learnStrings(locale);
    return (
      <div data-state="noPermission" className="page-wrap pt-8">
        <Panel kind="noPermission" title={s.teacherTitle} body={s.teacherBody} action={{ label: s.browse, href: '/search' }} />
      </div>
    );
  }
  return <MyLearning locale={locale} selfName={who.name} />;
}
