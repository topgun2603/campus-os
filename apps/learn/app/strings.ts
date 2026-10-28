import { cookies } from 'next/headers';
import { LOCALE_COOKIE, pickLocale, stringsFor, type Locale, type Strings } from '../src/i18n';

/** The visitor's language and its words, from the cookie `/lang` sets. */
export async function requestStrings(): Promise<{ locale: Locale; t: Strings }> {
  const locale = pickLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, t: stringsFor(locale) };
}
