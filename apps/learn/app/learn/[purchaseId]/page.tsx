import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isUuid } from '../../../src/learning/model';
import { Panel } from '../../../src/learning/parts';
import { Player } from '../../../src/learning/player';
import { learnStrings } from '../../../src/learning/strings';
import { currentWho } from '../../session';
import { requestStrings } from '../../strings';

export const metadata: Metadata = {
  title: 'Learning',
  robots: { index: false, follow: false },
};

/**
 * The lesson player for one bought course (S4-PUB-04). `?lesson=` opens a
 * given lesson; without it the player picks up where the learner left off.
 * Whether the course is theirs is the API's to say, through the route
 * handlers; this page only checks there is a session and a well-formed id.
 */
export default async function LearnPage({ params, searchParams }: { params: Promise<{ purchaseId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ purchaseId }, query, { locale }, who] = await Promise.all([params, searchParams, requestStrings(), currentWho()]);
  const lesson = typeof query['lesson'] === 'string' && isUuid(query['lesson']) ? query['lesson'] : null;
  if (!who) redirect(`/sign-in?next=${encodeURIComponent(`/learn/${isUuid(purchaseId) ? purchaseId : ''}`)}`);
  const s = learnStrings(locale);
  if (who.kind === 'teacher' || !isUuid(purchaseId)) {
    return (
      <div data-state="noPermission" className="page-wrap pt-8">
        {who.kind === 'teacher' ? (
          <Panel kind="noPermission" title={s.teacherTitle} body={s.teacherBody} action={{ label: s.browse, href: '/search' }} />
        ) : (
          <Panel kind="noPermission" title={s.notOwnedTitle} body={s.notOwnedBody} action={{ label: s.backToLibrary, href: '/my-learning' }} />
        )}
      </div>
    );
  }
  return <Player locale={locale} purchaseId={purchaseId} initialLesson={lesson} />;
}
