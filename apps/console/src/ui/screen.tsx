import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { Button } from './button.js';

/**
 * The five states every screen ships, on the shadcn layer (S4-WEB-28).
 *
 * This was `components/Screen` and `components/ScreenState`, drawn out of a
 * hand-written stylesheet and the old `components/Button`. The contract is the
 * same and so are the rules, from the design system verbatim, because each one
 * exists to stop a specific failure that has happened to somebody before:
 *
 *   1 Loading       Skeletons mirror the final layout so nothing shifts when
 *                   data lands. No spinners on full pages.
 *   2 Empty         Say what belongs here in the school's words, give one
 *                   primary action, and an import path where it exists.
 *   3 Offline       Content stays readable with a timestamp; writes queue on
 *                   device and the banner counts them.
 *   4 Error         State whether anything was written, show a copyable trace
 *                   id, never blame the user's connection.
 *   5 No permission Name the role and the module, offer a request that lands
 *                   in the admin's queue, log the attempt.
 *
 * Each rule is held by a type: an error cannot be rendered without saying
 * whether anything was written, and a refusal cannot be rendered without a way
 * to record that it happened.
 *
 * `EmptyPanel` is the empty state inside a panel - a filter that matched
 * nothing, a queue with nothing in it. `ui/empty-state`'s `EmptyState` is the
 * whole-screen one, with the picture, for a screen that has nothing at all.
 */

/**
 * What a screen is currently able to show.
 *
 * A discriminated union rather than a set of booleans, because `loading &&
 * error && empty` has eight combinations and only five of them mean anything.
 * Adding a state here makes every screen that does not handle it a type error,
 * which is the point: the definition of done says all five ship.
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
      /** A drawing, where empty is the first thing a school sees. */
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
   * Required, and there is no default: a generic grey rectangle is a spinner
   * with square corners.
   */
  skeleton: ReactNode;
  /**
   * Present when the device has no connection. Not one of the kinds above:
   * offline is not instead of the content, it is above it.
   */
  offline?: { since: Date | string; queued?: number };
  className?: string;
  children: ReactNode;
}

export function Screen({ status, skeleton, offline, className, children }: ScreenProps) {
  return (
    <div data-slot="screen" className={cn('flex flex-col gap-[var(--cos-space-base)]', className)}>
      {offline ? <OfflineBanner since={offline.since} queued={offline.queued ?? 0} /> : null}
      {body(status, skeleton, children)}
    </div>
  );
}

function body(status: ScreenStatus, skeleton: ReactNode, children: ReactNode): ReactNode {
  switch (status.kind) {
    case 'loading':
      if (skeleton === null || skeleton === undefined || skeleton === false) {
        // React renders a missing node as nothing at all, so the failure would
        // otherwise be a blank page that looks like a screen with no data.
        throw new Error('A loading screen needs a skeleton that mirrors its own layout.');
      }
      return skeleton;
    case 'ready':
      return children;
    case 'empty':
      return (
        <EmptyPanel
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
      const unhandled: never = status;
      throw new Error(`Unhandled screen state: ${JSON.stringify(unhandled)}`);
    }
  }
}

type StateKind = 'empty' | 'noPermission';

/**
 * The marks, drawn rather than typed. An in-tray says "nothing arrived"
 * without offering to do anything - the `+` this once was read as a button. A
 * padlock says the refusal is about a door rather than about the person.
 */
const MARKS: Record<StateKind, ReactNode> = {
  empty: (
    <>
      <path d="M6.6 5.2h10.8l2.6 8.3v3.7a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 17.2v-3.7Z" />
      <path d="M4 13.5h4.2l1.4 2.4h4.8l1.4-2.4H20" />
    </>
  ),
  noPermission: (
    <>
      <rect x="5" y="10.4" width="14" height="9.6" rx="2.2" />
      <path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4" />
    </>
  ),
};

const MARK_TONE: Record<StateKind, string> = {
  empty: 'bg-[var(--cos-state-empty-bg)] text-[var(--cos-state-empty-ink)]',
  noPermission: 'bg-[var(--cos-state-no-permission-bg)] text-[var(--cos-state-no-permission-ink)]',
};

/**
 * The frame the empty and no-permission states share (the error state has
 * its own since S4-WEB-31): a centred stack that fills
 * whatever it is given, and nothing else.
 *
 * Not a card. Every panel that renders a state is already one, and a card
 * inside an identical card is the misalignment this once was. The width is
 * constrained on the text, not on the box.
 */
function StateFrame({
  kind,
  title,
  children,
  art,
}: {
  kind: StateKind;
  title: string;
  children: ReactNode;
  art?: ReactNode;
}) {
  return (
    <motion.section
      data-state={kind}
      className="flex w-full flex-col items-center gap-[var(--cos-space-base)] px-[var(--cos-space-loose)] py-[var(--cos-space-section)] text-center"
      // It rises into place; it does not fade in from nothing. A state whose
      // resting frame is invisible is a blank page in any static render.
      initial={{ y: 6 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      {art ?? (
        <span
          data-slot="state-mark"
          aria-hidden="true"
          className={cn('inline-flex size-11 flex-none items-center justify-center rounded-pill', MARK_TONE[kind])}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-[22px]"
          >
            {MARKS[kind]}
          </svg>
        </span>
      )}
      <h2 className="m-0 max-w-[46ch] text-card-title font-bold text-balance">{title}</h2>
      <div className="flex flex-col items-center gap-[var(--cos-space-base)]">{children}</div>
    </motion.section>
  );
}

function StateActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-[var(--cos-space-tight)]">{children}</div>
  );
}

function StateLine({ children }: { children: ReactNode }) {
  return <p className="m-0 max-w-[52ch] text-body text-muted-foreground text-pretty">{children}</p>;
}

/**
 * Nothing here yet, inside a panel.
 *
 * `what` is the school's words for the thing: "No students in 9-B yet", never
 * "No records found". A person handed a login cannot tell an empty list from a
 * broken one, and the difference decides whether they call the office or the
 * helpdesk.
 */
export function EmptyPanel({
  what,
  action,
  onAction,
  importPath,
  onImport,
  art,
  note,
}: {
  what: string;
  /** The one primary action. One, so it is obvious which. */
  action: string;
  onAction?: (() => void) | undefined;
  /** "Import from a spreadsheet". Offered only where an import actually exists. */
  importPath?: string | undefined;
  onImport?: (() => void) | undefined;
  art?: ReactNode;
  note?: string | undefined;
}) {
  return (
    <StateFrame kind="empty" title={what} art={art}>
      <StateActions>
        {/*
         * A button only where pressing it does something (S4-WEB-135). The
         * fee structures' "Create one for a class and a year" was drawn with
         * nothing to run; without an action the words are a hint instead -
         * for somebody who cannot write, what to ask for.
         */}
        {onAction ? (
          <Button onClick={onAction}>{action}</Button>
        ) : (
          <p className="m-0 text-body text-muted-foreground" data-part="empty-hint">
            {action}
          </p>
        )}
        {importPath ? (
          <Button variant="secondary" onClick={onImport}>
            {importPath}
          </Button>
        ) : null}
      </StateActions>
      {note ? <p className="mx-auto mt-[var(--cos-space-tight)] mb-0 max-w-[56ch] text-meta text-muted-foreground">{note}</p> : null}
    </StateFrame>
  );
}

/**
 * Whether anything was written. Not optional and not defaulted: "Something
 * went wrong" leaves a clerk not knowing whether to raise the invoice again.
 */
export type Wrote = 'nothing' | 'partial' | 'unknown';

/**
 * Something failed. The copy never mentions the reader's connection.
 *
 * Drawn, since S4-WEB-31: the owner called the old one - a pink dot, a bold
 * line and a trace-id chip floating on grey - ugly, and chose "E2" from four
 * mockups. A picture of a page with a warning mark beside the words, two ways
 * out rather than one, and the trace id as small print rather than as a
 * control that competes with Try again. Side by side where the panel is wide
 * enough, stacked where it is not - measured on the panel, not the window,
 * because the same state renders in a full page and in a side card.
 */
export function ErrorState({
  what,
  wrote,
  traceId,
  onRetry,
}: {
  /** What was being attempted: "Fees could not be loaded." */
  what: string;
  wrote: Wrote;
  /** The id in our logs. Copyable, because it is dictated over a phone otherwise. */
  traceId: string;
  onRetry?: (() => void) | undefined;
}) {
  const t = useStrings();
  const wrote_ = {
    nothing: t.states.wroteNothing,
    partial: t.states.wrotePartial,
    unknown: t.states.wroteUnknown,
  }[wrote];

  return (
    <motion.section
      data-state="error"
      role="alert"
      className="@container flex w-full justify-center px-[var(--cos-space-loose)] py-[var(--cos-space-section)]"
      initial={{ y: 6 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="flex flex-col items-center gap-[var(--cos-space-loose)] text-center @[560px]:flex-row @[560px]:gap-[var(--cos-space-section)] @[560px]:text-left">
        <ErrorArt />
        <div className="flex max-w-[400px] flex-col items-center gap-[var(--cos-space-base)] @[560px]:items-start">
          <h2 className="m-0 font-display text-page-title leading-tight font-semibold text-balance">
            {what}
          </h2>
          <StateLine>{wrote_}</StateLine>
          <div className="mt-[var(--cos-space-tight)] flex flex-wrap justify-center gap-[var(--cos-space-tight)] @[560px]:justify-start">
            {onRetry ? <Button onClick={onRetry}>{t.states.retry}</Button> : null}
            {/* Somewhere that works. A plain link rather than the router's,
                because this component sits below the router and must render
                where there is none; the session survives the reload. */}
            <Button asChild variant="secondary">
              <a href="/">{t.states.goHome}</a>
            </Button>
          </div>
          <TraceId value={traceId} />
        </div>
      </div>
    </motion.section>
  );
}

/**
 * The picture: a page tilted off its pile, a few lines of it, and a warning
 * mark - "this did not come through", without a cross that reads as "you did
 * something wrong". Tokens only, so a dark console draws it dark. Exported for
 * main.tsx's context-failed card, which is the same failure outside the shell.
 */
export function ErrorArt() {
  return (
    <svg
      data-slot="state-mark"
      aria-hidden="true"
      viewBox="0 0 220 200"
      className="h-auto w-[180px] flex-none @[560px]:w-[200px]"
    >
      <circle cx="110" cy="100" r="92" className="fill-[var(--cos-tint-amber-bg)]" />
      <g transform="translate(62 46) rotate(-6)">
        <rect
          width="100"
          height="124"
          rx="10"
          strokeWidth="2"
          className="fill-[var(--cos-color-surface-card)] stroke-[var(--cos-color-border-hairline)]"
        />
        <rect
          x="16"
          y="20"
          width="56"
          height="8"
          rx="4"
          className="fill-[var(--cos-tint-purple-on-rail)]"
        />
        {[40, 54, 68, 82].map((y, i) => (
          <rect
            key={y}
            x="16"
            y={y}
            width={[68, 60, 64, 40][i]}
            height="6"
            rx="3"
            className="fill-[var(--cos-color-border-hairline)]"
          />
        ))}
      </g>
      <path
        d="M150 58 l14 -14 M158 70 l20 -4 M146 48 l2 -18"
        strokeWidth="4"
        strokeLinecap="round"
        className="stroke-[var(--cos-tint-amber-solid)]"
      />
      <circle cx="152" cy="140" r="26" className="fill-[var(--cos-tint-rose-solid)]" />
      <path
        d="M152 128 v14"
        strokeWidth="4"
        strokeLinecap="round"
        className="stroke-[var(--cos-color-text-on-ink)]"
      />
      <circle cx="152" cy="151" r="2.6" className="fill-[var(--cos-color-text-on-ink)]" />
    </svg>
  );
}

/**
 * The trace id, copyable - and on the screen as text, not only behind the
 * button, because a browser with no clipboard must still let somebody read it
 * out. Small print since S4-WEB-31: it is for the helpdesk, and the person
 * reading the page has two better things to press first.
 */
export function TraceId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const t = useStrings();

  return (
    <span
      data-slot="trace"
      className="inline-flex items-center gap-[var(--cos-space-tight)] text-meta text-[var(--cos-color-text-faint)]"
    >
      {t.states.reference}
      <code className="select-all font-mono text-muted-foreground">{value}</code>
      <Button
        variant="link"
        size="xs"
        className="h-auto px-0"
        done={copied}
        doneLabel={t.states.copied}
        onClick={() => {
          // No clipboard in some browsers and none at all over plain http.
          void navigator.clipboard?.writeText(value).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
      >
        {t.states.copyTrace}
      </Button>
    </span>
  );
}

/**
 * Refused. Naming the role and the module turns "Access denied" into something
 * a person can act on. `onRefused` is required because the design system says
 * to log the attempt.
 */
export function NoPermissionState({
  module,
  roles,
  onRequest,
  onRefused,
}: {
  /** The module key that was refused: "fees". */
  module: string;
  /** The roles the person actually holds. Plural: masks intersect across them. */
  roles: string[];
  /** Sends a request that lands in the school admin's queue. */
  onRequest?: (() => void) | undefined;
  /** Records the attempt. The server's record is the one that counts. */
  onRefused: () => void;
}) {
  const t = useStrings();

  // Once per refusal, not once per re-render and not twice under StrictMode.
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    onRefused();
  }, [onRefused]);

  const held = roles.length > 0 ? roles.join(', ') : t.states.noRoleHeld;

  return (
    <StateFrame kind="noPermission" title={t.states.cannotOpen(module)}>
      <StateLine>
        {t.states.signedInAs(held)} {t.states.schoolDecides}
      </StateLine>
      <StateActions>
        <Button onClick={onRequest}>{t.states.askAdmin}</Button>
      </StateActions>
    </StateFrame>
  );
}

/**
 * Offline: a banner, and the content underneath stays readable. The timestamp
 * says how old it is, and the count how much of this person's work is still on
 * the device.
 */
export function OfflineBanner({
  since,
  queued = 0,
}: {
  since: Date | string;
  /** Writes waiting on this device. Each replays with its idempotency key. */
  queued?: number;
}) {
  const t = useStrings();
  const shown = typeof since === 'string' ? since : formatSince(since);
  return (
    <div
      role="status"
      aria-live="polite"
      data-state="offline"
      className="flex items-center gap-[var(--cos-space-tight)] rounded-inner bg-[var(--cos-state-offline-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-[var(--cos-state-offline-ink)]"
    >
      <span aria-hidden="true" className="size-2 flex-none rounded-pill bg-current" />
      <span className="text-meta">
        {t.states.offline(shown)} {queued > 0 ? t.states.offlineQueued(queued) : t.states.offlineNothing}
      </span>
    </div>
  );
}

/** "14:32" - the time, because the date is today or the content is stale enough to say so. */
function formatSince(when: Date): string {
  const sameDay = when.toDateString() === new Date().toDateString();
  return sameDay
    ? when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : when.toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
}
