import { useEffect, useState } from 'react';
import type { ApprovalSource } from '../approvals/approvals.source.js';

/**
 * How many approvals are waiting on this person - the header bell's number
 * (S4-WEB-20).
 *
 * The only count in the top bar, and a real one: the same question the
 * dashboard's queue asks (GET /v1/approvals?waitingOnMe=true), answered by the
 * same endpoint, so the badge and the queue cannot disagree about what is
 * waiting. Read once when the shell mounts and again when the window regains
 * focus - somebody who decided three requests in another tab comes back to a
 * badge that says so, without a timer polling a school's API all day.
 *
 * Null until answered and whenever it fails. Null draws a bell with no badge,
 * never a zero: "nothing waiting" and "could not check" are different things
 * to tell a principal.
 */
export function useWaitingOnMe(source: ApprovalSource): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => {
      source.waiting().then(
        (items) => {
          if (live) setCount(items.filter((item) => item.status === 'pending').length);
        },
        () => {
          if (live) setCount(null);
        },
      );
    };
    read();
    globalThis.addEventListener?.('focus', read);
    return () => {
      live = false;
      globalThis.removeEventListener?.('focus', read);
    };
  }, [source]);

  return count;
}
