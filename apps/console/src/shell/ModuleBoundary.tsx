import { ErrorComponent } from '@tanstack/react-router';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { ChunkLoadFailed } from '../app/chunks.js';
import { useStrings } from '../i18n/context.js';
import { Screen } from '../ui/screen.js';
import { SkeletonKpi, SkeletonRow } from '../ui/skeleton.js';

/**
 * While a module's screens are on the way (S4-WEB-34). The router's pending
 * component, so each route is its own Suspense boundary: a boundary already on
 * screen would keep its old page up through a navigation's transition, and on a
 * slow connection the click would seem to do nothing until the chunk arrived.
 *
 * The page's own shape, from the skeletons the screens use: a row of tiles in the
 * dashboard's grid, then a list. Nothing above it moves when the screen lands,
 * since the shell is already drawn and this only fills the page.
 */
export function ModuleFallback() {
  const t = useStrings();
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" role="status" aria-label={t.states.loading} data-part="module-fallback">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-[var(--ais-space-base)]">
        {Array.from({ length: 4 }, (_, i) => (
          <SkeletonKpi key={i} />
        ))}
      </div>
      <div className="flex flex-col gap-[var(--ais-space-tight)]">
        {Array.from({ length: 5 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}

/**
 * The router's error component. A chunk that did not arrive is drawn here, inside
 * the shell, with offline said above it. Retrying reloads, because a browser keeps
 * a failed import's answer until then, and a release that replaced the file this
 * tab asked for is only found that way. A screen that threw stays the router's to
 * report, as it was before the screens were split.
 */
export function ModuleError(props: ErrorComponentProps) {
  const t = useStrings();
  if (!(props.error instanceof ChunkLoadFailed)) return <ErrorComponent {...props} />;
  const offline = globalThis.navigator?.onLine === false;
  return (
    <Screen
      status={{
        kind: 'error',
        what: t.shell.moduleFailed,
        wrote: 'nothing',
        traceId: 'chunk-load',
        onRetry: () => globalThis.location.reload(),
      }}
      skeleton={null}
      {...(offline ? { offline: { since: new Date() } } : {})}
    >
      {null}
    </Screen>
  );
}
