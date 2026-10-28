import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

/**
 * What this person may see, and how they leave.
 *
 * Separate from the tenant context on purpose. That one answers "which school,
 * which campus, which term" - facts about where you are. This answers "what
 * are you allowed to open" and "how do you get out", which are facts about
 * you. A screen that needs one rarely needs the other, and merging them would
 * mean every consumer of the school's name re-rendering when a session ends.
 *
 * The nav rail uses `modules` to stop offering sections the signed-in person
 * would be refused, which is S1-WEB-09. It is carried here from sign-in
 * because /v1/me/context returns it in the same answer as the school.
 */
export interface ModulesContextValue {
  /** Module keys with the strongest level held. Absent modules are not listed at all. */
  readonly modules: readonly { readonly key: string; readonly level: string }[];
  /**
   * The school's Claude add-on, from `/v1/me/context` (S4-API-11): a fact about
   * the school, not a permission. No cap amount and no spend. Absent when
   * unknown, which screens treat as "on" and leave to the gateway's refusal.
   */
  readonly claudeAddon?: { readonly enabled: boolean; readonly capReached: boolean } | undefined;
  readonly signOut: () => void;
  /**
   * Re-reads `/v1/me/context` and re-renders everything under it.
   *
   * Here because entering or leaving a support session changes which
   * school the console is looking at without anybody signing in or
   * out - and a reload of the page would resume as the operator,
   * since the stored refresh token is theirs.
   */
  readonly reload?: (() => void) | undefined;
}

const ModulesContext = createContext<ModulesContextValue | null>(null);

export function ModulesProvider({
  value,
  children,
}: {
  value: ModulesContextValue;
  children: ReactNode;
}) {
  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
}

/**
 * Returns null outside a provider rather than throwing.
 *
 * The opposite of useTenant, and for the opposite reason: rendering a screen
 * with no school is a correctness bug worth crashing over, but rendering a nav
 * rail with no module list is a rail that shows everything, which is what it
 * did before this existed. A test that renders the shell alone should not have
 * to build a session first.
 */
export function useModules(): ModulesContextValue | null {
  return useContext(ModulesContext);
}
