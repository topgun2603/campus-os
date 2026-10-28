/**
 * The site's words, in English first, with Tamil and Hindi as the learning
 * app has them (the shared words are copied from apps/mobile's learn strings so
 * the app and the site say the same thing).
 *
 * The visitor's choice is a cookie set by `/lang`, so a page link stays one URL
 * per page for search engines. Untranslated keys fall back to English rather
 * than rendering a key name.
 */

export const LOCALES = ['en', 'ta', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'learn_lang';

const en = {
  tagline: 'Courses from India’s best teachers',
  heroTitle: 'Learn from teachers who know your syllabus',
  heroBody: 'Short video lessons, practice and notes from independent teachers and schools - for boards, entrance exams and the skills in between.',
  searchHint: 'Search courses',
  searchButton: 'Search',
  browse: 'Browse courses',
  categories: 'Categories',
  categoriesTitle: 'Explore by category',
  featured: 'Popular right now',
  newest: 'Just added',
  seeAll: 'See all',
  courseCount: (n: number) => (n === 1 ? '1 course' : `${n} courses`),
  lessons: (n: number) => (n === 0 ? 'No lessons' : n === 1 ? '1 lesson' : `${n} lessons`),
  by: 'by',
  free: 'Free',
  inclGst: 'incl. GST',
  priceBefore: 'Price',
  gst: (rate: string) => `GST (${rate})`,
  total: 'You pay',
  buy: 'Buy this course',
  buySoon: 'Checkout opens with sign-in, coming soon.',
  classLabel: 'Class',
  subjectLabel: 'Subject',
  language: 'Language',
  listed: 'Listed',
  whatsInside: 'What’s inside',
  insideLessons: (n: number) => `${n} video ${n === 1 ? 'lesson' : 'lessons'}, watched at your own pace`,
  insideLanguage: (lang: string) => `Taught in ${lang}`,
  insideDevices: 'On the web and in the Learn app',
  aboutCourse: 'About this course',
  noSummary: 'The teacher has not written a description yet.',
  teacher: 'Your teacher',
  moreFrom: (name: string) => `More from ${name}`,
  viewProfile: 'View profile',
  results: (n: number, more: boolean) => (more ? `${n}+ courses` : n === 1 ? '1 course' : `${n} courses`),
  resultsFor: (q: string) => `Results for “${q}”`,
  allCourses: 'All courses',
  filters: 'Filters',
  sortBy: 'Sort by',
  sortRelevance: 'Most relevant',
  sortNewest: 'Newest',
  sortPriceAsc: 'Price: low to high',
  sortPriceDesc: 'Price: high to low',
  priceFacet: 'Price',
  priceFree: 'Free',
  priceUnder500: 'Under ₹500',
  price500to2000: '₹500 – ₹2,000',
  priceOver2000: 'Over ₹2,000',
  languageFacet: 'Language',
  anyOption: 'Any',
  apply: 'Apply',
  showMore: 'Show more courses',
  clearFilters: 'Clear search and filters',
  home: 'Home',
  creatorCourses: (n: number) => (n === 1 ? '1 course on sale' : `${n} courses on sale`),
  emptyTitle: 'No courses yet',
  emptyBody: 'Teachers are getting their first courses ready. New ones appear here as soon as they are approved.',
  noMatchTitle: 'Nothing matches',
  noMatchBody: 'Try fewer words, or another category, language or price.',
  errorTitle: 'Could not load the courses',
  errorBody: 'Our catalogue did not answer. This is on our side, not yours.',
  busyTitle: 'Too many requests',
  busyBody: 'Wait a minute and try again.',
  retry: 'Try again',
  offlineTitle: 'You are offline',
  offlineBody: 'This will show here when the connection is back.',
  offlineBanner: 'You are offline. Pages you open now may be out of date.',
  noPermissionTitle: 'Not available to you',
  noPermissionBody: 'This part of the catalogue is not open here. Browse the rest of the courses instead.',
  notFoundTitle: 'We could not find that',
  notFoundBody: 'The course or page may have been taken off sale, or the link is mistyped.',
  footerAbout: 'A marketplace for Indian learners. Every course is reviewed before it goes on sale.',
  footerExplore: 'Explore',
  footerLanguage: 'Language',
  skip: 'Skip to content',
  pointReviewed: 'Every course reviewed before sale',
  pointLanguages: 'Taught in English, Tamil and Hindi',
  pointDevices: 'Watch on the web or in the Learn app',
  popular: 'Popular',
  shelfTitle: 'Courses to get you started',
  shelfBody: 'The newest courses, and the biggest subjects on the site.',
  categoriesBody: 'Board syllabus, entrance exams and the skills in between.',
  includes: 'This course includes',
  activeFilters: 'Active filters',
  removeFilter: (name: string) => `Remove filter: ${name}`,
  clearAll: 'Clear all',
  close: 'Close',
  coursesTitle: 'Courses',
  filterResults: 'Filter results',
};

export type Strings = typeof en;

const ta: Partial<Strings> = {
  tagline: 'இந்தியாவின் சிறந்த ஆசிரியர்களின் பாடங்கள்',
  heroTitle: 'உங்கள் பாடத்திட்டம் அறிந்த ஆசிரியர்களிடம் கற்றுக்கொள்ளுங்கள்',
  searchHint: 'பாடங்களைத் தேடு',
  searchButton: 'தேடு',
  browse: 'பாடங்களைப் பார்',
  categories: 'வகைகள்',
  classLabel: 'வகுப்பு',
  subjectLabel: 'பாடம்',
  free: 'இலவசம்',
  emptyTitle: 'இன்னும் பாடங்கள் இல்லை',
  noMatchTitle: 'பொருந்துவது எதுவும் இல்லை',
  noMatchBody: 'குறைவான சொற்களை அல்லது வேறு வகுப்பு, பாடத்தை முயலவும்.',
  clearFilters: 'தேடலையும் வடிகட்டிகளையும் அழி',
  errorTitle: 'பாடங்களை ஏற்ற முடியவில்லை',
  offlineBody: 'இணைப்பு திரும்பியதும் இது இங்கே தோன்றும்.',
  retry: 'மீண்டும் முயல்க',
  home: 'முகப்பு',
};

const hi: Partial<Strings> = {
  tagline: 'भारत के बेहतरीन शिक्षकों के कोर्स',
  heroTitle: 'उन शिक्षकों से सीखें जो आपका सिलेबस जानते हैं',
  searchHint: 'कोर्स खोजें',
  searchButton: 'खोजें',
  browse: 'कोर्स देखें',
  categories: 'श्रेणियाँ',
  classLabel: 'कक्षा',
  subjectLabel: 'विषय',
  free: 'मुफ़्त',
  emptyTitle: 'अभी कोई कोर्स नहीं',
  noMatchTitle: 'कुछ नहीं मिला',
  noMatchBody: 'कम शब्द आज़माएँ, या कोई और कक्षा या विषय चुनें।',
  clearFilters: 'खोज और फ़िल्टर हटाएँ',
  errorTitle: 'कोर्स लोड नहीं हो सके',
  offlineBody: 'कनेक्शन लौटते ही यह यहाँ दिखेगा।',
  retry: 'फिर कोशिश करें',
  home: 'होम',
};

const table: Record<Locale, Partial<Strings>> = { en, ta, hi };

export function stringsFor(locale: Locale): Strings {
  return { ...en, ...table[locale] };
}

export function pickLocale(cookie: string | undefined): Locale {
  return (LOCALES as readonly string[]).includes(cookie ?? '') ? (cookie as Locale) : 'en';
}

/** A language's own name, for the switcher and a course's language line. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  ta: 'தமிழ்',
  hi: 'हिन्दी',
};

export const languageName = (code: string): string => LANGUAGE_NAMES[code] ?? code.toUpperCase();
