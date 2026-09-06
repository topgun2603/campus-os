import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { routeTree } from './routes.js';

/**
 * The console's router.
 *
 * A factory rather than a module-level singleton, so a test can build one at a
 * given path with an in-memory history and no browser. The application makes
 * exactly one, in main.tsx.
 */
export function makeRouter(at?: string) {
  return createRouter({
    routeTree,
    ...(at ? { history: createMemoryHistory({ initialEntries: [at] }) } : {}),
    // Scroll restoration is on because the student list is long: coming back
    // from a profile to the top of a roster you had scrolled through is how a
    // list of nineteen hundred becomes unusable.
    scrollRestoration: true,
  });
}

export type ConsoleRouter = ReturnType<typeof makeRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: ConsoleRouter;
  }
}
