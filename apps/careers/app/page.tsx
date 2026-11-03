import { loadHome } from '../src/load';
import { HomeView } from '../src/views/home';

/** Fresh within a minute: the stream of openings is the point of the page. */
export const revalidate = 60;

export default async function HomePage() {
  return <HomeView data={await loadHome()} />;
}
