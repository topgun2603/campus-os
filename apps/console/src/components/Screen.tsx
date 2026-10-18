import type { ReactNode } from 'react';
import { EmptyState, ErrorState, NoPermissionState, OfflineBanner } from './ScreenState.js';
import type { Wrote } from './ScreenState.js';

/**
 * What a screen is currently able to show.
 *
 * A discriminated union rather than a set of booleans, because `loading &&
 * error && empty` has eight combinations and only five of them mean anything.
 * Adding a state here makes every screen that does not handle it a type error,
 * which is the point: the definition of done says all five ship, and a rule
 * the compiler holds is a rule that survives a busy week.
 */
export type ScreenStatus =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | {
      kind: 'empty';
      what: string;
      action: string;
      onAction?: (() => void) | undefined;
      importPath?: string | undefined;
      onImport?: (() => void) | undefined;
      /**
       * A drawing, where empty is the first thing a school sees.
       *
       * Not on every empty state: most of them answer a filter that matched
       * nothing, and a picture in front of an answer is decoration. It earns
       * its place on the ones that greet somebody on their first morning.
       */
      art?: ReactNode;
      /** One line under the buttons: what the school will need to hand. */
      note?: string | undefined;
    }
  | {
      kind: 'error';
      what: string;
      wrote: Wrote;
      traceId: string;
      onRetry?: (() => void) | undefined;
    }
  | {
      kind: 'noPermission';
      module: string;
      roles: string[];
      onRequest?: (() => void) | undefined;
      onRefused: () => void;
    };

export interface ScreenProps {
  status: ScreenStatus;
  /**
   * The skeleton for this screen, mirroring its own layout.
   *
   * Required, and there is no default. A default would be a generic grey
   * rectangle, which is a spinner with square corners — and the design system
   * rules out spinners on full pages precisely because they say "wait" without
   * saying what for.
   */
  skeleton: ReactNode;
  /**
   * Present when the device has no connection.
   *
   * Deliberately not one of the five kinds above: offline is not instead of
   * the content, it is above it. A teacher in a corridor with no signal needs
   * yesterday's roll on the screen, not an apology where it used to be.
   */
  offline?: { since: Date | string; queued?: number };
  children: ReactNode;
}

export function Screen({ status, skeleton, offline, children }: ScreenProps) {
  return (
    <div className="screen">
      {offline ? <OfflineBanner since={offline.since} queued={offline.queued ?? 0} /> : null}
      {body(status, skeleton, children)}
    </div>
  );
}

function body(status: ScreenStatus, skeleton: ReactNode, children: ReactNode): ReactNode {
  switch (status.kind) {
    case 'loading':
      if (skeleton === null || skeleton === undefined || skeleton === false) {
        // The type already says this is required. This is the other half:
        // React renders a missing node as nothing at all, so the failure would
        // otherwise be a blank page that looks like a screen with no data -
        // exactly the confusion skeletons exist to prevent.
        throw new Error('A loading screen needs a skeleton that mirrors its own layout.');
      }
      return skeleton;
    case 'ready':
      return children;
    case 'empty':
      return (
        <EmptyState
          what={status.what}
          action={status.action}
          onAction={status.onAction}
          importPath={status.importPath}
          onImport={status.onImport}
          art={status.art}
          note={status.note}
        />
      );
    case 'error':
      return (
        <ErrorState
          what={status.what}
          wrote={status.wrote}
          traceId={status.traceId}
          onRetry={status.onRetry}
        />
      );
    case 'noPermission':
      return (
        <NoPermissionState
          module={status.module}
          roles={status.roles}
          onRefused={status.onRefused}
          onRequest={status.onRequest}
        />
      );
    default: {
      // A state nobody wrote a face for. Unreachable while the union is
      // exhaustive, and a compile error the moment it is not.
      const unhandled: never = status;
      throw new Error(`Unhandled screen state: ${JSON.stringify(unhandled)}`);
    }
  }
}
