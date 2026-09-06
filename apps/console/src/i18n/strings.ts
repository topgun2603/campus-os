/**
 * The string layer.
 *
 * The handoff's answer to "which languages ship first" is "English + Hindi,
 * with the string layer ready for regional languages" - and it is still an
 * open question, so this is the layer rather than a translation of the
 * product. Sign-in is translated because sign-in is the one screen somebody
 * meets before anybody has told them anything, and a person who cannot read
 * the sign-in page cannot ask for help with it.
 *
 * The rest of the console is English (S1-WEB-11). A language switch that
 * changed one screen and silently left the others would be worse than none, so
 * the switch says so.
 *
 * A record keyed by a literal union, not a lookup returning the key when it
 * misses: a missing translation should fail the typecheck here rather than
 * render its own identifier in front of a parent.
 */
export const LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  // In its own script. A language menu that lists "Hindi" in English is a
  // menu for people who already read English.
  hi: 'हिन्दी',
};

export interface Strings {
  signInTitle: string;
  signInLead: string;
  school: string;
  schoolHint: string;
  email: string;
  password: string;
  signIn: string;
  signingIn: string;
  useCode: string;
  usePassword: string;
  phone: string;
  sendCode: string;
  code: string;
  codeSent: string;
  verify: string;
  ssoTitle: string;
  ssoNotReady: string;
  languageLabel: string;
  languagePartial: string;
  wrongDetails: string;
  unreachable: string;
  needSchool: string;
}

const en: Strings = {
  signInTitle: 'Sign in',
  signInLead: 'Your school gave you a web address and a login. Use those.',
  school: 'School',
  schoolHint: 'The part before .ai-school.example',
  email: 'Email',
  password: 'Password',
  signIn: 'Sign in',
  signingIn: 'Signing in',
  useCode: 'Sign in with a code instead',
  usePassword: 'Sign in with a password instead',
  phone: 'Mobile number',
  sendCode: 'Send me a code',
  code: 'The six digits we sent',
  codeSent: 'Sent. It is valid for five minutes.',
  verify: 'Continue',
  ssoTitle: 'Or use your school account',
  // Named rather than hidden: a school that was promised Google sign-in should
  // see that we know, not wonder whether they were sold something else.
  ssoNotReady: 'Google and Microsoft sign-in are not connected yet (S2-API-06).',
  languageLabel: 'Language',
  languagePartial: 'Sign-in only for now — the rest of the console is English (S1-WEB-11).',
  wrongDetails: 'That school, email and password do not go together. Nothing else is wrong.',
  unreachable: 'We cannot reach AI School from here. Your details have not been sent.',
  needSchool: 'Which school? Type the name from your web address.',
};

const hi: Strings = {
  signInTitle: 'साइन इन करें',
  signInLead: 'आपके स्कूल ने आपको एक वेब पता और लॉगिन दिया है। वही इस्तेमाल करें।',
  school: 'स्कूल',
  schoolHint: '.ai-school.example से पहले वाला हिस्सा',
  email: 'ईमेल',
  password: 'पासवर्ड',
  signIn: 'साइन इन करें',
  signingIn: 'साइन इन हो रहा है',
  useCode: 'इसके बजाय कोड से साइन इन करें',
  usePassword: 'इसके बजाय पासवर्ड से साइन इन करें',
  phone: 'मोबाइल नंबर',
  sendCode: 'मुझे कोड भेजें',
  code: 'हमने जो छह अंक भेजे हैं',
  codeSent: 'भेज दिया गया। यह पाँच मिनट तक चलेगा।',
  verify: 'आगे बढ़ें',
  ssoTitle: 'या अपने स्कूल खाते से',
  ssoNotReady: 'Google और Microsoft साइन-इन अभी जुड़े नहीं हैं (S2-API-06)।',
  languageLabel: 'भाषा',
  languagePartial: 'फ़िलहाल केवल साइन-इन — बाकी कंसोल अंग्रेज़ी में है (S1-WEB-11)।',
  wrongDetails: 'यह स्कूल, ईमेल और पासवर्ड आपस में मेल नहीं खाते। और कुछ गलत नहीं है।',
  unreachable: 'यहाँ से AI School तक नहीं पहुँच पा रहे हैं। आपकी जानकारी भेजी नहीं गई है।',
  needSchool: 'कौन सा स्कूल? अपने वेब पते से नाम लिखें।',
};

const TABLE: Record<Locale, Strings> = { en, hi };

const KEY = 'ai-school.locale';

export function stringsFor(locale: Locale): Strings {
  return TABLE[locale];
}

export function storedLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(KEY);
    return isLocale(saved) ? saved : preferred();
  } catch {
    return preferred();
  }
}

export function storeLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(KEY, locale);
  } catch {
    // The choice lasts until the tab closes, which is better than refusing to
    // change the language at all.
  }
}

/** What the browser already says, before anybody has chosen. */
function preferred(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag?.split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}

function isLocale(value: string | null | undefined): value is Locale {
  return LOCALES.includes(value as Locale);
}
