import { useCallback } from 'react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { useRouter } from '@tanstack/react-router';

/**
 * Moving to another screen without loading the application again.
 *
 * `window.location.href = '/students'` and a bare `<a href="/students">` both
 * ask the browser for a new page: the bundle boots from nothing, the session is
 * read back, the nav rail redraws, and whatever the screen had in memory is
 * gone. On the dashboard that was every button on it (S1-WEB-39).
 *
 * These go through the router instead, so only the screen changes. Where there
 * is no router - screens are rendered on their own in tests, the same reason
 * `arrivingWith` reads the location rather than `useSearch` - they fall back to
 * an ordinary page load, which is still correct, only slower.
 */
export function useGo(): (to: string) => void {
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | undefined;
  return useCallback(
    (to: string) => {
      if (router) {
        // Paths here are built at run time (a student's id), so they are not
        // the router's literal route types.
        void router.navigate({ to: to as never });
        return;
      }
      globalThis.location?.assign(to);
    },
    [router],
  );
}

/**
 * A plain click that the browser would treat as "open here".
 *
 * Ctrl, cmd, shift or a middle click mean a new tab or window, and that has to
 * stay the browser's - taking it over would be the one thing worse than the
 * reload this replaces.
 */
function isPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

type GoLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string };

/**
 * An in-app link. A real anchor with a real `href`, so it can be opened in a
 * new tab, copied and read out as a link - and a plain click moves through the
 * router rather than reloading the page.
 */
export function GoLink({ to, onClick, ...rest }: GoLinkProps) {
  const go = useGo();
  return (
    <a
      {...rest}
      href={to}
      onClick={(event) => {
        onClick?.(event);
        if (!isPlainClick(event)) return;
        event.preventDefault();
        go(to);
      }}
    />
  );
}
