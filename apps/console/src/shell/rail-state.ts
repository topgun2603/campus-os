import { useCallback, useEffect, useState } from 'react';

/**
 * Whether the rail is collapsed, and who decided.
 *
 * Three things can decide, and the order between them is the whole design:
 *
 *   1. The person, if they have ever clicked the toggle. Remembered.
 *   2. The window, if they have not. A 238px rail on a 1024px tablet is a
 *      quarter of the screen given to navigation.
 *   3. Expanded, on anything wider.
 *
 * The distinction that matters is 1 over 2. Following the window width
 * unconditionally means someone who deliberately collapsed the rail on a
 * desktop finds it open again after they resize, and someone who deliberately
 * opened it on a tablet finds it shut. A preference that a resize overrules is
 * not a preference.
 */

const KEY = 'ais.rail.collapsed';

/**
 * Below this the rail starts collapsed unless told otherwise.
 *
 * 1040 rather than the 1100 the context column drops at: those two happening
 * at the same width would make one resize change the whole page at once, and
 * a layout that rearranges in two steps is easier to follow than one that
 * jumps.
 */
const NARROW = '(max-width: 1040px)';

/** localStorage throws in a private window and is absent during a string render. */
function readChoice(): boolean | null {
  try {
    const stored = globalThis.localStorage?.getItem(KEY);
    return stored === null || stored === undefined ? null : stored === 'true';
  } catch {
    return null;
  }
}

function writeChoice(collapsed: boolean): void {
  try {
    globalThis.localStorage?.setItem(KEY, String(collapsed));
  } catch {
    // A rail that will not remember is a small loss. A rail that throws on
    // click is not.
  }
}

function isNarrow(): boolean {
  return globalThis.matchMedia?.(NARROW).matches ?? false;
}

export interface RailState {
  readonly collapsed: boolean;
  readonly toggle: () => void;
}

export function useRail(): RailState {
  /*
   * Computed in the initialiser rather than in an effect.
   *
   * An effect would render expanded first and then collapse, so someone who
   * chose a collapsed rail watches it slam shut on every page load. The
   * guards inside readChoice and isNarrow are what make this safe to run
   * during a server render, where neither localStorage nor matchMedia exists
   * and the answer is simply "expanded".
   */
  const [collapsed, setCollapsed] = useState(() => readChoice() ?? isNarrow());

  const toggle = useCallback(() => {
    setCollapsed((was) => {
      writeChoice(!was);
      return !was;
    });
  }, []);

  // Follow the window, but only for as long as nobody has expressed a
  // preference. Re-read the choice on each change rather than capturing it, so
  // the first click stops this for good without needing a second state.
  useEffect(() => {
    const query = globalThis.matchMedia?.(NARROW);
    if (!query) return undefined;

    const onChange = (event: MediaQueryListEvent): void => {
      if (readChoice() === null) setCollapsed(event.matches);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  /*
   * A keyboard shortcut, and the one check that makes it safe.
   *
   * "[" is a character somebody types. Without the check below, a teacher
   * writing a remark containing a bracket collapses the navigation instead,
   * which is the kind of bug that gets reported as "the screen jumped".
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== '[' || event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      event.preventDefault();
      toggle();
    };

    globalThis.addEventListener?.('keydown', onKey);
    return () => globalThis.removeEventListener?.('keydown', onKey);
  }, [toggle]);

  return { collapsed, toggle };
}
