import { loadHome } from '../src/load';
import { isDemo } from '../src/market-api';
import { fixtureBuyer } from '../src/fixtures/index';
import { HomeView } from '../src/views/home';
import { StateView, stateForReason } from '../src/ui/parts';
import { currentVisitor } from './session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { who, audience } = await currentVisitor();
  const feed = await loadHome(audience ? { audience } : {});
  if (feed.kind !== 'ok') {
    return <StateView kind={feed.kind === 'error' ? stateForReason(feed.reason) : feed.kind === 'noPermission' ? 'noPermission' : 'empty'} action={{ href: '/', label: 'Try again' }} />;
  }
  const schoolName = who?.kind === 'parent' && isDemo() ? fixtureBuyer('parent').school.name : null;
  return <HomeView feed={feed.data} kind={who?.kind ?? null} schoolName={schoolName} />;
}
