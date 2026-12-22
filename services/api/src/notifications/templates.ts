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
/**
 * The languages a template is written in, in the order a school is offered
 * them: English, Tamil, Hindi (owner, 2026-11-16).
 */
export const NOTIFY_LANGUAGES = ['en', 'ta', 'hi'] as const;
export type NotifyLanguage = (typeof NOTIFY_LANGUAGES)[number];

/** A stored or reported code as one we write in; anything else is English. */
export function notifyLanguage(code: string | null | undefined): NotifyLanguage {
  return (NOTIFY_LANGUAGES as readonly string[]).includes(code ?? '') ? (code as NotifyLanguage) : 'en';
}

export interface NotifyTemplate {
  readonly key: string;
  readonly name: string;
  readonly variables: readonly ['name', 'school'];
  readonly en: string;
  readonly ta: string;
  readonly hi: string;
}

const T = (
  kind: EventKind,
  name: string,
  en: string,
  ta: string,
  hi: string,
): readonly [EventKind, NotifyTemplate] => [
  kind,
  { key: `notify_${kind}`, name, variables: ['name', 'school'], en, ta, hi },
];

export const NOTIFY_TEMPLATES: Readonly<Record<EventKind, NotifyTemplate>> = Object.fromEntries([
  T(
    'chat_message',
    'New message',
    'Hello {#var#}, you have a new message on the {#var#} app. Open the app to read it.',
    'வணக்கம் {#var#}, {#var#} செயலியில் உங்களுக்கு ஒரு புதிய செய்தி வந்துள்ளது. படிக்க செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} ऐप पर आपके लिए एक नया संदेश है। पढ़ने के लिए ऐप खोलें।',
  ),
  T(
    'notice',
    'New notice',
    'Hello {#var#}, {#var#} has posted a new notice. Open the app to read it.',
    'வணக்கம் {#var#}, {#var#} ஒரு புதிய அறிவிப்பை வெளியிட்டுள்ளது. படிக்க செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} ने एक नई सूचना भेजी है। पढ़ने के लिए ऐप खोलें।',
  ),
  T(
    'homework',
    'New homework',
    'Hello {#var#}, new homework has been set on the {#var#} app. Open the app to see it.',
    'வணக்கம் {#var#}, {#var#} செயலியில் புதிய வீட்டுப்பாடம் கொடுக்கப்பட்டுள்ளது. பார்க்க செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} ऐप पर नया होमवर्क दिया गया है। देखने के लिए ऐप खोलें।',
  ),
  T(
    'fee_due',
    'Fee due soon',
    'Hello {#var#}, a fee payment to {#var#} is due soon. Open the app to see the details.',
    'வணக்கம் {#var#}, {#var#}-க்குச் செலுத்த வேண்டிய கட்டணம் விரைவில் நிலுவையாகிறது. விவரங்களுக்கு செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} की फीस जल्द देय है। विवरण देखने के लिए ऐप खोलें।',
  ),
  T(
    'payment_receipt',
    'Payment received',
    'Hello {#var#}, {#var#} has received your payment. Your receipt is in the app.',
    'வணக்கம் {#var#}, உங்கள் பணம் {#var#}-க்குக் கிடைத்துவிட்டது. உங்கள் ரசீது செயலியில் உள்ளது.',
    'नमस्ते {#var#}, {#var#} को आपका भुगतान मिल गया है। आपकी रसीद ऐप में है।',
  ),
  T(
    'absence_alert',
    'Absence alert',
    'Hello {#var#}, {#var#} has marked your child absent today. Open the app to see the details.',
    'வணக்கம் {#var#}, இன்று உங்கள் குழந்தை வரவில்லை என {#var#} பதிவு செய்துள்ளது. விவரங்களுக்கு செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} ने आज आपके बच्चे को अनुपस्थित दर्ज किया है। विवरण के लिए ऐप खोलें।',
  ),
  T(
    'pupil_login',
    'Child given an app login',
    'Hello {#var#}, {#var#} has given your child an app login. If you did not expect this, please contact the school.',
    'வணக்கம் {#var#}, {#var#} உங்கள் குழந்தைக்குச் செயலியில் உள்நுழைவு வழங்கியுள்ளது. இதை நீங்கள் எதிர்பார்க்கவில்லை என்றால், பள்ளியைத் தொடர்புகொள்ளவும்.',
    'नमस्ते {#var#}, {#var#} ने आपके बच्चे को ऐप लॉगिन दिया है। यदि आपको इसकी अपेक्षा नहीं थी, तो कृपया स्कूल से संपर्क करें।',
  ),
  T(
    'pre_trip_failed',
    'Bus check failed',
    'Hello {#var#}, a bus at {#var#} failed its pre-trip check. Open the transport desk to see it.',
    'வணக்கம் {#var#}, {#var#}-இன் ஒரு பேருந்து பயணத்துக்கு முந்தைய சோதனையில் தோல்வியடைந்தது. பார்க்க போக்குவரத்துப் பிரிவைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} की एक बस प्री-ट्रिप जाँच में विफल रही। देखने के लिए ट्रांसपोर्ट डेस्क खोलें।',
  ),
  T(
    'stop_change_decided',
    'Stop change decided',
    'Hello {#var#}, {#var#} has decided on the bus stop change you asked for. Open the app to see it.',
    'வணக்கம் {#var#}, நீங்கள் கேட்ட பேருந்து நிறுத்த மாற்றம் குறித்து {#var#} முடிவு செய்துள்ளது. பார்க்க செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} ने आपके बस स्टॉप बदलने के अनुरोध पर निर्णय ले लिया है। देखने के लिए ऐप खोलें।',
  ),
  T(
    'paper_due',
    'Transport paper due',
    'Hello {#var#}, a bus or crew paper at {#var#} is due for renewal. Open the transport desk to see it.',
    'வணக்கம் {#var#}, {#var#}-இல் ஒரு பேருந்து அல்லது பணிக்குழு ஆவணம் புதுப்பிக்க வேண்டியுள்ளது. பார்க்க போக்குவரத்துப் பிரிவைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} में बस या चालक दल का एक दस्तावेज़ नवीनीकरण के लिए देय है। देखने के लिए ट्रांसपोर्ट डेस्क खोलें।',
  ),
  T(
    'library',
    'Library',
    'Hello {#var#}, the library at {#var#} has news about a book: one is due, overdue or ready to collect. Open the app to see it.',
    'வணக்கம் {#var#}, {#var#} நூலகத்திலிருந்து ஒரு புத்தகம் பற்றிய செய்தி: திருப்பித் தர வேண்டியது, தாமதமானது அல்லது பெற்றுக்கொள்ளத் தயாராக உள்ளது. பார்க்க செயலியைத் திறக்கவும்.',
    'नमस्ते {#var#}, {#var#} की लाइब्रेरी से एक किताब की सूचना: लौटाने की तारीख़ आ गई है, देर हो गई है, या किताब लेने के लिए तैयार है। देखने के लिए ऐप खोलें।',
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
export function suggestedTemplateName(kind: EventKind, language: NotifyLanguage): string {
  return `${NOTIFY_TEMPLATES[kind].key}_${language}`;
}
