import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button.js';
import { useStrings } from '../i18n/context.js';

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

/**
 * The marks, drawn rather than typed.
 *
 * These were the characters `+`, `!` and `—` set in a tinted rounded
 * square. The plus was the problem: a `+` on a green square is what every
 * piece of software in the world uses for "add one", so an empty queue
 * looked like a button offering to create an approval. It is a status,
 * not an affordance, and it was the first thing anybody noticed on the
 * screen.
 *
 * An in-tray says "nothing arrived" without offering to do anything. A
 * padlock says who the refusal is about. Drawn here, at the same 24 grid
 * and single stroke as the rail's glyphs, for the reason given there:
 * three icons is not a reason to take on an icon set, and a set chosen
 * for breadth gives you a generic document where this product means
 * something specific.
 */
const MARKS: Record<'empty' | 'error' | 'noPermission', ReactNode> = {
  // An in-tray, open and with nothing in it.
  empty: (
    <>
      <path d="M6.6 5.2h10.8l2.6 8.3v3.7a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 17.2v-3.7Z" />
      <path d="M4 13.5h4.2l1.4 2.4h4.8l1.4-2.4H20" />
    </>
  ),
  error: (
    <>
      <path d="M12 6.4v7.1" />
      <circle cx="12" cy="17.3" r="1.05" />
    </>
  ),
  // A padlock. Unambiguous, and the refusal is about a door rather than
  // about the person.
  noPermission: (
    <>
      <rect x="5" y="10.4" width="14" height="9.6" rx="2.2" />
      <path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4" />
    </>
  ),
};

/**
 * The frame the four non-loading states share.
 *
 * A centred stack that fills whatever it is given, and nothing else.
 *
 * It used to be a card: its own border, its own `surface-card` ground and
 * `max-width: 560px`. Every panel that renders a state is already a card
 * with that same border and that same ground - the approvals queue, the
 * finance panels, the certificate register - so the result was a box
 * drawn inside an identical box, 560px wide, hard against the left edge
 * of a panel twice that width. That is the misalignment: not a margin
 * being wrong, but a container that should never have been there.
 *
 * So the width is constrained on the *text* rather than on the box. The
 * box fills its panel and the sentence stays readable, which is what the
 * max-width was reaching for and missing.
 */
function StateFrame({
  kind,
  title,
  children,
  art,
}: {
  kind: 'empty' | 'error' | 'noPermission';
  title: string;
  children: ReactNode;
  /** Replaces the small mark, where a screen has something better to show. */
  art?: ReactNode;
}) {
  return (
    <motion.section
      className={`state state--${kind}`}
      data-state={kind}
      role={kind === 'error' ? 'alert' : undefined}
      /*
       * It rises into place; it does not fade in from nothing.
       *
       * This was `initial={{ opacity: 0 }}`, which means the component's
       * resting state - what is on screen before Framer's first frame,
       * and what any static render produces - is invisible. In a
       * single-page app that is one frame and nobody sees it, so it
       * survived; it was caught by rendering this component to a file
       * and getting a blank page.
       *
       * The slide alone reads as the same softening when a skeleton is
       * replaced, and the state is never a thing that exists and cannot
       * be seen. That matters most for the error state, which is the one
       * whose whole job is to be noticed.
       */
      initial={{ y: 6 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      {art ?? (
        <span className="state-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            {MARKS[kind]}
          </svg>
        </span>
      )}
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
  /**
   * A drawing, for the screens where empty is the first thing a school sees.
   *
   * Optional because most empty states are a filter that matched nothing, and
   * a picture there is decoration in front of an answer. It earns its place on
   * the ones that greet somebody on their first morning, where the difference
   * between "nothing here yet" and "this is broken" decides whether they ring
   * the office or the helpdesk.
   */
  art?: ReactNode;
  /** One line under the buttons: what the school will need to hand. */
  note?: string | undefined;
}) {
  return (
    <StateFrame kind="empty" title={what} art={art}>
      <div className="state-actions">
        <Button onClick={onAction}>{action}</Button>
        {importPath ? (
          <Button variant="secondary" onClick={onImport}>
            {importPath}
          </Button>
        ) : null}
      </div>
      {note ? <p className="state-note ais-type-meta">{note}</p> : null}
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
  const t = useStrings();
  const wrote_ = {
    nothing: t.states.wroteNothing,
    partial: t.states.wrotePartial,
    unknown: t.states.wroteUnknown,
  }[wrote];

  return (
    <StateFrame kind="error" title={what}>
      <p className="state-line ais-type-body">{wrote_}</p>
      <div className="state-actions">
        {onRetry ? <Button onClick={onRetry}>{t.states.retry}</Button> : null}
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
  const t = useStrings();

  return (
    <span className="trace">
      <code className="trace-id">{value}</code>
      <Button
        variant="secondary"
        done={copied}
        doneLabel={t.states.copied}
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
        {t.states.copyTrace}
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
  const t = useStrings();

  // Once per refusal, not once per re-render and not twice under StrictMode's
  // double-invoked effects: a person sitting on this screen must not fill the
  // audit log by resizing their window.
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    onRefused();
  }, [onRefused]);

  const held = roles.length > 0 ? roles.join(', ') : t.states.noRoleHeld;

  return (
    <StateFrame kind="noPermission" title={t.states.cannotOpen(module)}>
      <p className="state-line ais-type-body">
        {t.states.signedInAs(held)} {t.states.schoolDecides}
      </p>
      <div className="state-actions">
        <Button onClick={onRequest}>{t.states.askAdmin}</Button>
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
  const t = useStrings();
  const shown = typeof since === 'string' ? since : formatSince(since);
  return (
    <div className="banner banner--offline" role="status" aria-live="polite" data-state="offline">
      <span className="banner-mark" aria-hidden="true" />
      <span className="banner-text ais-type-meta">
        {t.states.offline(shown)}{' '}
        {queued > 0 ? t.states.offlineQueued(queued) : t.states.offlineNothing}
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
