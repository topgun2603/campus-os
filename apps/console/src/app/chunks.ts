import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

/**
 * The console's code, split by plug-in module (ADR-0029, S4-WEB-34).
 *
 * "Not held means not loaded": a school without a hostel downloads no hostel
 * code. This is about speed and cost, not access. The API's gate decides who
 * may, and `Gated` in routes.tsx stands in front of every lazy page, so a school
 * that types /facilities is told it cannot open it and fetches nothing.
 *
 * Each file under chunks/ is one plug-in module's screens with their sources
 * already bound, so a source travels with its screen rather than sitting in the
 * entry. The Platform team's screens are a chunk of their own: no school needs
 * them. The dashboard is one too, because it carries the charts and a person may
 * land anywhere.
 */
const LOADERS = {
  dashboard: () => import('./chunks/dashboard.js'),
  administrative: () => import('./chunks/administrative.js'),
  academics: () => import('./chunks/academics.js'),
  examinations: () => import('./chunks/examinations.js'),
  accounts: () => import('./chunks/accounts.js'),
  library: () => import('./chunks/library.js'),
  hostel: () => import('./chunks/hostel.js'),
  events: () => import('./chunks/events.js'),
  learning: () => import('./chunks/learning.js'),
  transport: () => import('./chunks/transport.js'),
  platform: () => import('./chunks/platform.js'),
  gallery: () => import('./chunks/gallery.js'),
};

export type ChunkName = keyof typeof LOADERS;
type Chunk<K extends ChunkName> = Awaited<ReturnType<(typeof LOADERS)[K]>>;

/**
 * A chunk did not arrive: the network dropped, or a release replaced the file
 * this tab was going to ask for. Named so ModuleBoundary can tell it from a
 * screen that threw, which stays the router's to report.
 */
export class ChunkLoadFailed extends Error {
  constructor(chunk: ChunkName, cause: unknown) {
    super(`The ${chunk} screens did not load`, { cause });
    this.name = 'ChunkLoadFailed';
  }
}

/** The lazy form of a chunk's export, with that export's own props. */
type Page<T> = T extends (props: infer P) => React.ReactNode ? LazyExoticComponent<ComponentType<P>> : never;

/** One page of a chunk, as a component a route can draw inside the shell's boundary. */
export function page<K extends ChunkName, N extends keyof Chunk<K>>(chunk: K, name: N): Page<Chunk<K>[N]> {
  const lazily = lazy(async () => {
    let loaded: Chunk<K>;
    try {
      loaded = (await LOADERS[chunk]()) as Chunk<K>;
    } catch (error) {
      throw new ChunkLoadFailed(chunk, error);
    }
    return { default: loaded[name] as ComponentType<object> };
  });
  return lazily as Page<Chunk<K>[N]>;
}

/** The chunk each rail destination opens. nav.test holds this to the rail, so a new section is not left out. */
const CHUNK_OF: Readonly<Record<string, ChunkName>> = {
  '/': 'dashboard',
  '/students': 'administrative',
  '/admissions': 'administrative',
  '/staff': 'administrative',
  '/certificates': 'administrative',
  '/governance': 'administrative',
  '/governance/roles': 'administrative',
  '/settings': 'administrative',
  '/settings/academic': 'administrative',
  '/settings/campuses': 'administrative',
  '/settings/modules': 'administrative',
  '/settings/claude': 'administrative',
  '/consent': 'administrative',
  '/alumni': 'administrative',
  '/support': 'administrative',
  '/data-requests': 'administrative',
  '/group/benchmark': 'administrative',
  '/promote': 'administrative',
  '/attendance': 'academics',
  '/calendar': 'academics',
  '/timetable': 'academics',
  '/appraisal': 'academics',
  '/exams/studio': 'examinations',
  '/invoices': 'accounts',
  '/fees': 'accounts',
  '/fee-risk': 'accounts',
  '/settings/gst': 'accounts',
  '/group/finance': 'accounts',
  '/library': 'library',
  '/facilities': 'hostel',
  '/events': 'events',
  '/lms': 'learning',
  '/lms/doubts': 'learning',
  '/lms/courses': 'learning',
  '/lms/author': 'learning',
  '/transport': 'transport',
  '/transport/live': 'transport',
};

/** Which chunk a path opens. Every /platform address is the Platform team's. */
export const chunkOf = (path: string): ChunkName | undefined =>
  CHUNK_OF[path] ?? (path === '/platform' || path.startsWith('/platform/') ? 'platform' : undefined);

const asked = new Set<ChunkName>();

/**
 * Fetch a chunk before the click, on hover over the pillar or tab that opens it.
 *
 * A hint, so it fails silently and tries again next time: the click that follows
 * is what reports a failure. Not for somebody who asked their browser to save
 * data, because a hover they did not mean should not cost them anything. Says
 * whether it asked.
 */
export function prefetch(path: string): boolean {
  const chunk = chunkOf(path);
  if (!chunk || asked.has(chunk)) return false;
  const connection = (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection;
  if (connection?.saveData) return false;
  asked.add(chunk);
  LOADERS[chunk]().catch(() => asked.delete(chunk));
  return true;
}
