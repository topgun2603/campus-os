/**
 * How many requests the console has in flight, for the bar along the top
 * (owner, 2026-11-01: "an application level loader").
 *
 * Counted where every API call passes - the client's middleware - rather
 * than per screen, so no screen has to remember to say it is busy. Each
 * begin hands back its own end, and an end runs once however often it is
 * called: a request that both errors and is retried must not take the count
 * below what is really open.
 */
let inFlight = 0;
const listeners = new Set<(count: number) => void>();

const emit = () => {
  for (const listener of listeners) listener(inFlight);
};

export function begin(): () => void {
  inFlight += 1;
  emit();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    inFlight = Math.max(0, inFlight - 1);
    emit();
  };
}

export function inFlightNow(): number {
  return inFlight;
}

export function onActivity(listener: (count: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
