import type { FeeNudgeRecipient, FeeRiskItem } from './fee-risk.source.js';

/** Points to one decimal, trailing zero dropped: 11.7, 12. A reason with no weight counts as none. */
export function pointsOf(weight: number | null): string {
  return String(Math.round((weight ?? 0) * 10) / 10);
}

/** The recipients the model found a channel for. */
export function reachable(recipients: readonly FeeNudgeRecipient[]): FeeNudgeRecipient[] {
  return recipients.filter((r) => r.channel !== null);
}

/** True when no guardian can be sent a message: every one opted out, or none on file. Somebody must telephone. */
export function unreachable(item: Pick<FeeRiskItem, 'recipients'>): boolean {
  return reachable(item.recipients).length === 0;
}

/** True once the proposal is past its time; it can then only be rejected. */
export function expired(item: Pick<FeeRiskItem, 'expiresAt'>, now: Date = new Date()): boolean {
  return new Date(item.expiresAt).getTime() <= now.getTime();
}
