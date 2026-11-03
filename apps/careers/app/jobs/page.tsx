import type { Metadata } from 'next';
import { isFiltered, jobsHref } from '../../src/careers-api';
import { loadBoard } from '../../src/load';
import { BoardView, boardTitle } from '../../src/views/board';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const data = await loadBoard(await searchParams);
  const total = data.results.kind === 'ok' ? data.results.data.total : null;
  return {
    title: boardTitle(data),
    description: `${total === null ? 'Teaching and school staff' : `${total} teaching and school staff`} openings at CBSE, ICSE and State-board schools. Salary shown on every posting.`,
    alternates: { canonical: jobsHref({ ...data.query, cursor: null, sort: null }) },
    // A deep combination of filters is not a page worth indexing; one facet is.
    ...(isFiltered(data.query) && [data.query.q, data.query.experience, data.query.minSalary, data.query.type, data.query.subject].some(Boolean) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function JobsPage({ searchParams }: Props) {
  return <BoardView data={await loadBoard(await searchParams)} />;
}
