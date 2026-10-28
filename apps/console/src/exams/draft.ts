/**
 * The AI draft's rules, apart from its drawing (S4-WEB-09).
 *
 * Functions of what the API answered, so each can be held in a test: whether
 * the add-on is on, which plain sentence a refusal gets, and whether a
 * rejection has the reason it requires.
 */

/** The school-level flag `/v1/me/context` carries (S4-API-11). No amounts: those are behind `claude_addon`. */
type AddonFlag = { readonly claudeAddon?: { readonly enabled: boolean; readonly capReached: boolean } | undefined };

/**
 * Whether the platform has switched the Claude add-on on for this school.
 *
 * A property of the school, read from the flag in `/v1/me/context`, never from
 * the `claude_addon` permission cell: only the principal preset holds that
 * cell, so a teacher would always see "off" (S4-API-11). With no flag at all -
 * a test, a shell that failed to load it - nothing is known and the answer is
 * "on": the gateway refuses with `addon_disabled` anyway, and a screen that
 * hid the button on a guess would hide it from a school that paid for it.
 */
export function claudeAddonOn(context: AddonFlag | null): boolean {
  return context?.claudeAddon ? context.claudeAddon.enabled : true;
}

/** Whether this month's cap is spent. Unknown is "no": the gateway's refusal still decides. */
export function claudeCapReached(context: AddonFlag | null): boolean {
  return context?.claudeAddon?.capReached ?? false;
}

export type DraftOp = 'generate' | 'confirm' | 'reject';

export type DraftRefusal =
  | 'addonOff'
  | 'capReached'
  | 'bankTooSmall'
  | 'modelFailed'
  | 'notDraft'
  | 'stale'
  | 'expired'
  | 'permission'
  | 'offline'
  | 'plain';

/**
 * Which plain sentence a refusal gets. Status 0 never reached the server.
 *
 * The two 403s differ by the API's code: the add-on being off is the
 * platform's to fix, the monthly cap is the school's. A 409 means something
 * else on each call - generating, the paper is no longer a draft; deciding,
 * the proposal was superseded or the paper moved on since the model looked.
 */
export function draftRefusal(status: number, code: string, op: DraftOp): DraftRefusal {
  if (status === 0) return 'offline';
  if (status === 403) {
    if (code === 'addon_cap_reached') return 'capReached';
    if (code === 'addon_disabled') return 'addonOff';
    return 'permission';
  }
  if (status === 409) return op === 'generate' ? 'notDraft' : 'stale';
  if (status === 410) return 'expired';
  if (status === 422 && op === 'generate') return 'bankTooSmall';
  if (status === 502 || status === 503 || status === 504) return 'modelFailed';
  return 'plain';
}

/** A reason is required to reject, and whitespace is not one. */
export function reasonGiven(reason: string): boolean {
  return reason.trim().length > 0;
}

/** US dollars as the draft's cost line prints them; a call with no price says so. */
export function costLabel(costUsd: number | null): string {
  if (costUsd === null) return '-';
  return `$${costUsd > 0 && costUsd < 0.01 ? costUsd.toFixed(4) : costUsd.toFixed(2)}`;
}
