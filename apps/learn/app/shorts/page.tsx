import type { Metadata } from 'next';
import { listShorts } from '../../src/market';
import { ShortsFeed } from '../../src/shorts/feed';
import { PageWrap, StateView } from '../../src/ui/parts';
import { failureKind } from '../../src/views';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export const metadata: Metadata = {
  title: 'Shorts',
  description: 'Short vertical lessons from teachers on Learn.',
  alternates: { canonical: '/shorts' },
};

type Search = Promise<{ start?: string }>;

/** The Shorts feed (S4-PUB-11): newest first, one vertical clip per screen. */
export default async function ShortsPage({ searchParams }: { searchParams: Search }) {
  const [{ t, locale }, page, who, { start }] = await Promise.all([requestStrings(), listShorts(), currentWho(), searchParams]);
  if (page.kind !== 'ok') {
    return (
      <PageWrap className="pt-10">
        <StateView kind={failureKind(page)} t={t} action={{ href: '/shorts', label: t.retry }} />
      </PageWrap>
    );
  }
  if (page.data.items.length === 0) {
    return (
      <PageWrap className="pt-10">
        <div className="mx-auto flex max-w-lg flex-col items-center rounded-card border bg-card px-6 py-14 text-center shadow-soft" data-state="empty">
          <h1 className="text-2xl font-extrabold tracking-tight">{t.shortsEmptyTitle}</h1>
          <p className="mt-2 text-pretty text-muted-foreground">{t.shortsEmptyBody}</p>
          <a href="/search" className="mt-6 font-bold text-primary hover:underline">
            {t.browse}
          </a>
        </div>
      </PageWrap>
    );
  }
  return <ShortsFeed initial={page.data} locale={locale} signedIn={who?.kind === 'learner'} startId={start ?? null} />;
}
