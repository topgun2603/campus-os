/**
 * The events that can reach a phone, and the rule about what a push may say.
 *
 * ## The content rule
 *
 * A push, a WhatsApp message and an SMS are all read on a lock screen, in a
 * shared pocket, by whoever picks the phone up. So none of them carries the
 * thing: no marks, no amounts, no message text - and above all no text from a
 * chat a child is in. They say that something happened, and the app, signed in
 * and behind the session lock, fetches the rest.
 *
 * That is enforced here rather than hoped for. `pushContent` builds the only
 * payload a push ever has, and builds it from two fixed strings (resource
 * names the phone localises itself) and a small set of ids. It takes no text
 * argument, so there is nothing for a caller to paste a message body into;
 * `assertNoContent` is the second wall, run on every payload before it leaves,
 * and refuses a value that is not an id or one of the fixed keys.
 */

export const EVENT_KINDS = [
  'chat_message',
  'notice',
  'homework',
  'fee_due',
  'payment_receipt',
  'absence_alert',
  'pupil_login',
  'pre_trip_failed',
  'stop_change_decided',
  'paper_due',
  'library',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const CHANNELS = ['push', 'whatsapp', 'sms'] as const;
export type Channel = (typeof CHANNELS)[number];

/** What a person gets before they have chosen anything. */
export const DEFAULT_CHANNELS: Readonly<Record<Channel, boolean>> = {
  push: true,
  // WhatsApp and SMS reach a person outside the app, on a number the school
  // holds. They are opt-in: the person chooses them on the settings screen,
  // and that choice is audited.
  whatsapp: false,
  sms: false,
};

interface EventSpec {
  /** Held by quiet hours? A receipt for a payment the person just made, a
   *  child marked absent and a pupil's login are not things to hold. */
  readonly quiet: boolean;
  /** A notice the guardian must be able to find even with every channel off:
   *  the in-app notice written with the event stands in for the phone. */
  readonly safety?: boolean;
  /** The ids this event's push may carry, beyond `kind`. */
  readonly ids: readonly string[];
}

export const EVENTS: Readonly<Record<EventKind, EventSpec>> = {
  chat_message: { quiet: true, ids: ['channelId', 'messageId'] },
  // An announcement post carries its channel and message; a published or cancelled
  // school event (S4-API-04) carries its event. Either way the phone fetches the rest.
  notice: { quiet: true, ids: ['channelId', 'messageId', 'eventId'] },
  homework: { quiet: true, ids: ['homeworkId'] },
  fee_due: { quiet: true, ids: ['invoiceId', 'studentId'] },
  payment_receipt: { quiet: false, ids: ['invoiceId', 'studentId'] },
  absence_alert: { quiet: false, ids: ['studentId'] },
  pupil_login: { quiet: false, safety: true, ids: ['studentId'] },
  // Crews check at 6:40, before quiet hours end, and that is when the desk has to know.
  pre_trip_failed: { quiet: false, safety: true, ids: ['checkId', 'routeId'] },
  stop_change_decided: { quiet: true, ids: ['stopChangeId', 'studentId'] },
  paper_due: { quiet: true, ids: ['paperId'] },
  // A book due tomorrow or overdue carries its loan; a copy set aside carries its hold
  // (S4-API-129). Never the title, never a fine: the phone fetches both.
  library: { quiet: true, ids: ['loanId', 'holdId', 'studentId'] },
};

export type PushRef = Partial<Record<string, string>>;

export interface PushContent {
  /** Android resource names, localised by the phone (en and hi). */
  readonly titleLocKey: string;
  readonly bodyLocKey: string;
  /** `kind` and ids only; strings, as FCM requires. */
  readonly data: Readonly<Record<string, string>>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pushContent(kind: EventKind, ref: PushRef): PushContent {
  const data: Record<string, string> = { kind };
  for (const name of EVENTS[kind].ids) {
    const value = ref[name];
    if (value !== undefined) data[name] = value;
  }
  const content: PushContent = {
    titleLocKey: `push_title_${kind}`,
    bodyLocKey: `push_body_${kind}`,
    data,
  };
  assertNoContent(content);
  return content;
}

/** Refuses anything in a push that is not a fixed key or an id. */
export function assertNoContent(content: PushContent): void {
  for (const [key, value] of Object.entries(content.data)) {
    if (key === 'kind') {
      if (!(EVENT_KINDS as readonly string[]).includes(value)) {
        throw new Error(`A push carries an event kind, not "${value}".`);
      }
      continue;
    }
    if (!key.endsWith('Id') || !UUID.test(value)) {
      throw new Error(`A push carries ids only; "${key}" is not one.`);
    }
  }
  if (!/^push_(title|body)_[a-z_]+$/.test(`${content.titleLocKey}`) ||
      !/^push_(title|body)_[a-z_]+$/.test(`${content.bodyLocKey}`)) {
    throw new Error('A push title and body are resource names, never text.');
  }
}
