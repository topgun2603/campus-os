/**
 * Which integrations the platform has paused from its console (S4-PLT-23).
 *
 * Held in the process, not read per message: a sender runs inside a school's
 * transaction and has no business reading the platform's rows. The platform's
 * integrations service fills this at boot, every 30 seconds, and the moment an
 * operator flips the switch on this server - so another server lags by at most
 * one refresh.
 *
 * A pause sends nothing and writes the message to the log, the way an
 * unconfigured deployment does. It is the switch for "the provider is sending
 * the wrong thing to every parent", not a queue.
 */
const paused = new Set<string>();

export type PausableIntegration = 'whatsapp' | 'sms';

export const PAUSABLE: readonly PausableIntegration[] = ['whatsapp', 'sms'];

export function isPaused(key: PausableIntegration): boolean {
  return paused.has(key);
}

export function setPaused(keys: Iterable<string>): void {
  paused.clear();
  for (const key of keys) paused.add(key);
}
