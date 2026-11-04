import type { EventKind } from './events';
import { EVENT_KINDS } from './events';

/**
 * The wording a school is offered for WhatsApp Business and SMS, per event.
 *
 * Same content rule as a push (events.ts): the message says that something
 * happened and nothing about what. Two variables only - the person's name and
 * the school's - so there is no slot for a figure or a sentence to leak
 * through, and a provider's reviewer approves a template that can only ever
 * say this.
 *
 * Written once with DLT's `{#var#}` and turned into Meta's numbered `{{1}}`
 * for WhatsApp, so the two registers (DLT for SMS, the provider for WhatsApp)
 * carry the same wording and cannot drift apart.
 *
 * Nothing here is approved. Rows are put on a school's list with no provider
 * name and no operator id, and a send from one is skipped with a reason that
 * says so. The ids arrive from the DLT portal and the WhatsApp provider's
 * dashboard, and are entered against the row (owner-questions.md, F).
 */
export interface NotifyTemplate {
  readonly key: string;
  readonly name: string;
  readonly variables: readonly ['name', 'school'];
  readonly en: string;
  readonly hi: string;
}

const T = (
  kind: EventKind,
  name: string,
  en: string,
  hi: string,
): readonly [EventKind, NotifyTemplate] => [
  kind,
  { key: `notify_${kind}`, name, variables: ['name', 'school'], en, hi },
];

export const NOTIFY_TEMPLATES: Readonly<Record<EventKind, NotifyTemplate>> = Object.fromEntries([
  T(
    'chat_message',
    'New message',
    'Hello {#var#}, you have a new message on the {#var#} app. Open the app to read it.',
    'नमस्ते {#var#}, {#var#} ऐप पर आपके लिए एक नया संदेश है। पढ़ने के लिए ऐप खोलें।',
  ),
  T(
    'notice',
    'New notice',
    'Hello {#var#}, {#var#} has posted a new notice. Open the app to read it.',
    'नमस्ते {#var#}, {#var#} ने एक नई सूचना भेजी है। पढ़ने के लिए ऐप खोलें।',
  ),
  T(
    'homework',
    'New homework',
    'Hello {#var#}, new homework has been set on the {#var#} app. Open the app to see it.',
    'नमस्ते {#var#}, {#var#} ऐप पर नया होमवर्क दिया गया है। देखने के लिए ऐप खोलें।',
  ),
  T(
    'fee_due',
    'Fee due soon',
    'Hello {#var#}, a fee payment to {#var#} is due soon. Open the app to see the details.',
    'नमस्ते {#var#}, {#var#} की फीस जल्द देय है। विवरण देखने के लिए ऐप खोलें।',
  ),
  T(
    'payment_receipt',
    'Payment received',
    'Hello {#var#}, {#var#} has received your payment. Your receipt is in the app.',
    'नमस्ते {#var#}, {#var#} को आपका भुगतान मिल गया है। आपकी रसीद ऐप में है।',
  ),
  T(
    'absence_alert',
    'Absence alert',
    'Hello {#var#}, {#var#} has marked your child absent today. Open the app to see the details.',
    'नमस्ते {#var#}, {#var#} ने आज आपके बच्चे को अनुपस्थित दर्ज किया है। विवरण के लिए ऐप खोलें।',
  ),
  T(
    'pupil_login',
    'Child given an app login',
    'Hello {#var#}, {#var#} has given your child an app login. If you did not expect this, please contact the school.',
    'नमस्ते {#var#}, {#var#} ने आपके बच्चे को ऐप लॉगिन दिया है। यदि आपको इसकी अपेक्षा नहीं थी, तो कृपया स्कूल से संपर्क करें।',
  ),
  T(
    'pre_trip_failed',
    'Bus check failed',
    'Hello {#var#}, a bus at {#var#} failed its pre-trip check. Open the transport desk to see it.',
    'नमस्ते {#var#}, {#var#} की एक बस प्री-ट्रिप जाँच में विफल रही। देखने के लिए ट्रांसपोर्ट डेस्क खोलें।',
  ),
  T(
    'stop_change_decided',
    'Stop change decided',
    'Hello {#var#}, {#var#} has decided on the bus stop change you asked for. Open the app to see it.',
    'नमस्ते {#var#}, {#var#} ने आपके बस स्टॉप बदलने के अनुरोध पर निर्णय ले लिया है। देखने के लिए ऐप खोलें।',
  ),
  T(
    'paper_due',
    'Transport paper due',
    'Hello {#var#}, a bus or crew paper at {#var#} is due for renewal. Open the transport desk to see it.',
    'नमस्ते {#var#}, {#var#} में बस या चालक दल का एक दस्तावेज़ नवीनीकरण के लिए देय है। देखने के लिए ट्रांसपोर्ट डेस्क खोलें।',
  ),
]) as Record<EventKind, NotifyTemplate>;

if (EVENT_KINDS.some((kind) => !NOTIFY_TEMPLATES[kind])) {
  throw new Error('Every notification event needs a template.');
}

/** DLT's positional placeholder to Meta's numbered one. */
export function toWhatsApp(body: string): string {
  let n = 0;
  return body.replace(/\{#var#\}/g, () => `{{${++n}}}`);
}

/** The Meta template name a school would register this under. */
export function suggestedTemplateName(kind: EventKind, language: 'en' | 'hi'): string {
  return `${NOTIFY_TEMPLATES[kind].key}_${language}`;
}
