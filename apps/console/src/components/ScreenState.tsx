import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button.js';

/**
 * The five states every screen ships.
 *
 * From the design system, verbatim, because each rule exists to stop a
 * specific failure that has happened to somebody before:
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
 * Loading lives in Skeleton.tsx, because a skeleton is the shape of a
 * particular component rather than a state of the page. The other four are
 * here, and each one's rule is held by its type: an error cannot be rendered
 * without saying whether anything was written, and a refusal cannot be
 * rendered without a way to record that it happened.
 */

/** The frame the four non-loading states share. */
function StateFrame({
  kind,
  mark,
  title,
  children,
}: {
  kind: 'empty' | 'error' | 'noPermission';
  mark: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <motion.section
      className={`state state--${kind}`}
      data-state={kind}
      role={kind === 'error' ? 'alert' : undefined}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="state-mark ais-type-card-title" aria-hidden="true">
        {mark}
      </span>
      <h2 className="state-title ais-type-card-title">{title}</h2>
      <div className="state-body">{children}</div>
    </motion.section>
  );
}

/**
 * Nothing here yet.
 *
 * `what` is the school's words for the thing, not ours: "No students in 9-B
 * yet", never "No records found". A person who has just been handed a login
 * cannot tell an empty list from a broken one, and the difference between
 * those two sentences is whether they call the office or the helpdesk.
 */
export function EmptyState({
  what,
  action,
  onAction,
  importPath,
  onImport,
}: {
  what: string;
  /** The one primary action. One, so it is obvious which. */
  action: string;
  onAction?: (() => void) | undefined;
  /** "Import from a spreadsheet". Offered only where an import actually exists. */
  importPath?: string | undefined;
  onImport?: (() => void) | undefined;
}) {
  return (
    <StateFrame kind="empty" mark="+" title={what}>
      <div className="state-actions">
        <Button onClick={onAction}>{action}</Button>
        {importPath ? (
          <Button variant="secondary" onClick={onImport}>
            {importPath}
          </Button>
        ) : null}
      </div>
    </StateFrame>
  );
}

/**
 * Whether anything was written.
 *
 * Not optional and not defaulted. "Something went wrong" leaves a clerk not
 * knowing whether to raise the invoice again, and raising it twice is a real
 * charge on a real parent.
 */
export type Wrote = 'nothing' | 'partial' | 'unknown';

const WROTE: Record<Wrote, string> = {
  nothing: 'Nothing was saved. It is safe to try again.',
  partial: 'Some of this was saved. Check before trying again.',
  unknown: 'We cannot tell whether this was saved. Check before trying again.',
};

/**
 * Something failed.
 *
 * The copy never mentions the reader's connection. Blaming it is wrong most of
 * the time - the fault is usually ours - and it teaches people that the
 * software is unreliable rather than that this request failed.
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
  return (
    <StateFrame kind="error" mark="!" title={what}>
      <p className="state-line ais-type-body">{WROTE[wrote]}</p>
      <div className="state-actions">
        {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
        <TraceId value={traceId} />
      </div>
    </StateFrame>
  );
}

/**
 * The trace id, copyable.
 *
 * A support call where somebody reads out a UUID character by character is a
 * support call that goes wrong. The button is the point of this component.
 */
export function TraceId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <span className="trace">
      <code className="trace-id">{value}</code>
      <Button
        variant="secondary"
        done={copied}
        doneLabel="Copied"
        onClick={() => {
          // No clipboard in some browsers and none at all over plain http.
          // The id is on the screen either way, which is why it is rendered as
          // text and not hidden behind the button.
          void navigator.clipboard?.writeText(value).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
      >
        Copy trace id
      </Button>
    </span>
  );
}

/**
 * Refused.
 *
 * Naming the role and the module is what turns "Access denied" into something
 * a person can act on: they now know which of their roles was checked and what
 * to ask for. `onRefused` is required because the design system says to log the
 * attempt - a refusal nobody records is a permission bug nobody ever hears
 * about, and it is also how a school finds out somebody is trying doors.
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
  /** Records the attempt. Wire it to the API; the server's record is the one that counts. */
  onRefused: () => void;
}) {
  // Once per refusal, not once per re-render and not twice under StrictMode's
  // double-invoked effects: a person sitting on this screen must not fill the
  // audit log by resizing their window.
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    onRefused();
  }, [onRefused]);

  const held = roles.length > 0 ? roles.join(', ') : 'no role';

  return (
    <StateFrame kind="noPermission" mark="—" title={`You cannot open ${module}`}>
      <p className="state-line ais-type-body">
        You are signed in as <strong>{held}</strong>, and {module} is not part of that. Your school
        decides this, not us — ask them and they can change it today.
      </p>
      <div className="state-actions">
        <Button onClick={onRequest}>Ask your school admin</Button>
      </div>
    </StateFrame>
  );
}

/**
 * Offline.
 *
 * A banner rather than a screen, and that is the whole rule: the content
 * underneath stays readable. A teacher taking attendance in a corridor with no
 * signal needs yesterday's roll, not an apology where it used to be. The
 * timestamp says how old what they are reading is, and the count says how much
 * of their own work is still on the device.
 */
export function OfflineBanner({
  since,
  queued = 0,
}: {
  /** When the content below was last true. */
  since: Date | string;
  /** Writes waiting on this device. Each replays with its idempotency key. */
  queued?: number;
}) {
  const shown = typeof since === 'string' ? since : formatSince(since);
  return (
    <div className="banner banner--offline" role="status" aria-live="polite" data-state="offline">
      <span className="banner-mark" aria-hidden="true" />
      <span className="banner-text ais-type-meta">
        Offline. Showing what we had at {shown}.
        {queued > 0
          ? ` ${queued} ${queued === 1 ? 'change is' : 'changes are'} saved on this device and will send when you are back.`
          : ' Anything you do now is saved here and sent when you are back.'}
      </span>
    </div>
  );
}

/** "14:32" — the time, because the date is today or the content is stale enough to say so. */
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
