import type { Strings } from '../i18n/strings.js';

/**
 * What an answer from the auth API means on the sign-in screen.
 *
 * It is a pure function of the step and the status code, in its own file, for
 * one reason: this is the part of sign-in that is easy to get wrong and
 * impossible to see. A wrong password, an unreachable API, a school nobody
 * recognises, a throttled number and a login that opens nothing are five
 * different facts, and three of them are indistinguishable in a screenshot.
 * Here they can be asserted one status at a time.
 *
 * The rule that matters most is the one in `request`: an unknown school and a
 * known one must end at the same place. Reporting "no such school" would turn
 * the login box into a way to ask which schools are on the platform, and
 * reporting "no such number" into a way to ask who attends one.
 */
export type Outcome =
  /** Tokens came back. Sign in. */
  | { kind: 'in' }
  /** A code is on its way - or would be, if that number belongs to anybody. */
  | { kind: 'sent' }
  | { kind: 'problem'; tone: 'error' | 'noPermission'; text: string };

export type Step = 'password' | 'request' | 'verify';

export function outcomeFor(step: Step, status: number, t: Strings): Outcome {
  const problem = (text: string, tone: 'error' | 'noPermission' = 'error'): Outcome => ({
    kind: 'problem',
    tone,
    text,
  });

  // Ours. Said as ours, and clear that nothing left the machine - a person who
  // has just been told their password is wrong types it again, and ten of
  // those is a fifteen-minute lock for a fault that was never theirs.
  if (status >= 500) return problem(t.signIn.ourFault);

  // The details are right and the console still does not open. The
  // no-permission state, which on this screen can only take this one shape.
  if (status === 403) return problem(t.signIn.noAccess, 'noPermission');

  if (step === 'request') {
    // The throttle is the one refusal worth telling the truth about, and it
    // gives nothing away: codes are counted per number whether or not the
    // number belongs to anybody.
    if (status === 429) return problem(t.signIn.tooManyCodes);
    // A school code or number the API cannot read. It says nothing about which
    // schools or people exist - only about the characters typed - and calling
    // it "sent" left the owner waiting for a code that was never made
    // (S4-WEB-132).
    if (status === 400) return problem(t.signIn.checkSchoolAndPhone);
    /*
     * Everything else is "sent", including 401 - which is what an unknown
     * school answers. That is deliberate: the alternative tells a stranger
     * which schools are here. What it costs is a person who mistyped the
     * school waiting for a code that is not coming, which is what
     * `codeLate` under the field is for, and it is shown to everybody.
     */
    return { kind: 'sent' };
  }

  if (status >= 200 && status < 300) return { kind: 'in' };

  // One message for a wrong school, a wrong address and a wrong password.
  // Saying which was wrong tells somebody guessing which half to keep.
  if (step === 'password') return problem(t.signIn.wrongDetails);

  // By this point the school and the number have been accepted and the only
  // thing in front of the person is six digits, so the sentence is about the
  // digits rather than about everything they have typed.
  return problem(t.signIn.wrongCode);
}
