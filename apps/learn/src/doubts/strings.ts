/**
 * What doubts say (S4-PUB-21): to learners in the player (English, Tamil and
 * Hindi, as the site is), and to the creator in the studio (English, as the
 * studio is). The thread view reads the same keys from either.
 */
import type { Locale } from '../i18n.ts';

const when = (iso: string, locale: Locale): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return locale === 'ta' ? 'இப்போது' : locale === 'hi' ? 'अभी' : 'just now';
  if (mins < 60) return locale === 'ta' ? `${mins} நிமி. முன்` : locale === 'hi' ? `${mins} मिनट पहले` : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return locale === 'ta' ? `${hours} மணி முன்` : locale === 'hi' ? `${hours} घंटे पहले` : `${hours} h ago`;
  return d.toLocaleDateString(locale === 'en' ? 'en-IN' : `${locale}-IN`, { day: 'numeric', month: 'short' });
};

const en = {
  locale: 'en' as Locale,
  when: (iso: string) => when(iso, 'en'),
  // The player's section
  title: 'Doubts',
  body: 'Ask about this course or this lesson. Your teacher and other learners can answer.',
  thisLesson: 'This lesson',
  wholeCourse: 'Whole course',
  waiting: 'Waiting',
  answered: 'Answered',
  mine: 'Mine',
  search: 'Search doubts',
  sortLabel: 'Sort doubts',
  sortActive: 'Recently active',
  sortNewest: 'Newest',
  sortMost: 'Most discussed',
  ask: 'Ask a doubt',
  emptyTitle: 'No doubts yet',
  emptyLesson: 'Stuck on something in this lesson? Ask - your teacher will see it.',
  emptyCourse: 'Stuck on something? Ask - your teacher will see it.',
  filteredTitle: 'No doubts like that',
  filteredBody: 'Try another filter, or the whole course.',
  showAll: 'Show all doubts',
  more: 'Show more doubts',
  shownOf: (shown: number, total: number) => `${shown} of ${total} doubts`,
  comments: (n: number) => (n === 0 ? 'No replies yet' : n === 1 ? '1 reply' : `${n} replies`),
  about: (lesson: string) => `About: ${lesson}`,
  hiddenBadge: 'Taken down',
  // Asking
  askTitle: 'Ask a doubt',
  askBody: 'Be specific: what you tried, and where you got stuck. You can write maths between dollar signs, like $x^2$.',
  fieldTitle: 'Your question in one line',
  fieldTitlePlaceholder: 'e.g. Why is the discriminant negative here?',
  fieldBody: 'Details',
  fieldBodyPlaceholder: 'What did you try? Which step confuses you?',
  aboutLesson: (lesson: string) => `About this lesson: ${lesson}`,
  titleShort: 'Write at least 3 characters.',
  bodyRequired: 'Add a few words about it.',
  post: 'Post doubt',
  cancel: 'Cancel',
  close: 'Close',
  // The thread
  asked: (name: string, at: string) => `${name} asked ${at}`,
  teacher: 'Teacher',
  you: 'You',
  answerBadge: 'Answer',
  markAnswer: 'Mark as answer',
  unmarkAnswer: 'Not the answer',
  reply: 'Your reply',
  replyPlaceholder: 'Write a reply. Maths between dollar signs works.',
  send: 'Reply',
  noReplies: 'No replies yet. Your teacher has been told.',
  noRepliesTeacher: 'No replies yet - be the first to answer.',
  report: 'Report',
  reportTitle: 'Report this',
  reportReason: { inappropriate: 'Inappropriate', spam: 'Spam', unsafe_for_children: 'Unsafe for children', off_topic: 'Off topic', other: 'Something else' } as Record<string, string>,
  reported: 'Thanks - the platform will look at it.',
  alreadyReported: 'You reported this already.',
  closedNote: 'This doubt was taken down by the platform.',
  hiddenOwn: 'The platform took this doubt down. Only you can see it.',
  offline: 'You are offline. What you wrote is still here; send it when you are back online.',
  failed: 'That did not go through. Try again in a moment.',
  loading: 'Loading the doubt',
};

export type DoubtStrings = typeof en;

const ta: Partial<DoubtStrings> = {
  locale: 'ta',
  when: (iso: string) => when(iso, 'ta'),
  title: 'சந்தேகங்கள்',
  body: 'இந்தப் பாடநெறி அல்லது இந்தப் பாடம் பற்றிக் கேளுங்கள். ஆசிரியரும் மற்ற கற்பவர்களும் பதிலளிக்கலாம்.',
  thisLesson: 'இந்தப் பாடம்',
  wholeCourse: 'முழுப் பாடநெறி',
  waiting: 'காத்திருக்கிறது',
  answered: 'பதிலளிக்கப்பட்டது',
  mine: 'என்னுடையவை',
  search: 'சந்தேகங்களைத் தேடு',
  sortLabel: 'வரிசைப்படுத்து',
  sortActive: 'சமீபத்திய செயல்பாடு',
  sortNewest: 'புதியவை',
  sortMost: 'அதிகம் விவாதிக்கப்பட்டவை',
  ask: 'சந்தேகம் கேள்',
  emptyTitle: 'இன்னும் சந்தேகங்கள் இல்லை',
  emptyLesson: 'இந்தப் பாடத்தில் ஏதாவது புரியவில்லையா? கேளுங்கள் - ஆசிரியர் பார்ப்பார்.',
  emptyCourse: 'ஏதாவது புரியவில்லையா? கேளுங்கள் - ஆசிரியர் பார்ப்பார்.',
  filteredTitle: 'அப்படி சந்தேகங்கள் இல்லை',
  filteredBody: 'வேறு வடிகட்டியை முயலுங்கள்.',
  showAll: 'அனைத்து சந்தேகங்களும்',
  more: 'மேலும் சந்தேகங்கள்',
  shownOf: (shown: number, total: number) => `${total} இல் ${shown}`,
  comments: (n: number) => (n === 0 ? 'இன்னும் பதில் இல்லை' : `${n} பதில்கள்`),
  about: (lesson: string) => `பாடம்: ${lesson}`,
  askTitle: 'சந்தேகம் கேள்',
  fieldTitle: 'ஒரு வரியில் உங்கள் கேள்வி',
  fieldBody: 'விவரங்கள்',
  post: 'இடு',
  cancel: 'ரத்து',
  close: 'மூடு',
  teacher: 'ஆசிரியர்',
  you: 'நீங்கள்',
  answerBadge: 'பதில்',
  markAnswer: 'பதிலாகக் குறி',
  unmarkAnswer: 'பதில் அல்ல',
  reply: 'உங்கள் பதில்',
  send: 'பதிலளி',
  report: 'புகார்',
  offline: 'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். இணைப்பு வந்ததும் அனுப்புங்கள்.',
  failed: 'அனுப்ப முடியவில்லை. மீண்டும் முயலுங்கள்.',
};

const hi: Partial<DoubtStrings> = {
  locale: 'hi',
  when: (iso: string) => when(iso, 'hi'),
  title: 'शंकाएँ',
  body: 'इस कोर्स या इस पाठ के बारे में पूछें। आपके शिक्षक और दूसरे शिक्षार्थी जवाब दे सकते हैं।',
  thisLesson: 'यह पाठ',
  wholeCourse: 'पूरा कोर्स',
  waiting: 'प्रतीक्षा में',
  answered: 'जवाब मिला',
  mine: 'मेरी',
  search: 'शंकाएँ खोजें',
  sortLabel: 'क्रम',
  sortActive: 'हाल की गतिविधि',
  sortNewest: 'नवीनतम',
  sortMost: 'सबसे ज़्यादा चर्चित',
  ask: 'शंका पूछें',
  emptyTitle: 'अभी कोई शंका नहीं',
  emptyLesson: 'इस पाठ में कुछ समझ नहीं आया? पूछें - आपके शिक्षक देखेंगे।',
  emptyCourse: 'कुछ समझ नहीं आया? पूछें - आपके शिक्षक देखेंगे।',
  filteredTitle: 'ऐसी कोई शंका नहीं',
  filteredBody: 'कोई और फ़िल्टर चुनें।',
  showAll: 'सभी शंकाएँ',
  more: 'और शंकाएँ',
  shownOf: (shown: number, total: number) => `${total} में से ${shown}`,
  comments: (n: number) => (n === 0 ? 'अभी कोई जवाब नहीं' : `${n} जवाब`),
  about: (lesson: string) => `पाठ: ${lesson}`,
  askTitle: 'शंका पूछें',
  fieldTitle: 'एक पंक्ति में आपका सवाल',
  fieldBody: 'विवरण',
  post: 'पोस्ट करें',
  cancel: 'रद्द करें',
  close: 'बंद करें',
  teacher: 'शिक्षक',
  you: 'आप',
  answerBadge: 'जवाब',
  markAnswer: 'जवाब चुनें',
  unmarkAnswer: 'जवाब नहीं',
  reply: 'आपका जवाब',
  send: 'जवाब दें',
  report: 'रिपोर्ट',
  offline: 'आप ऑफ़लाइन हैं। ऑनलाइन होते ही भेजें।',
  failed: 'नहीं भेजा जा सका। फिर कोशिश करें।',
};

const table: Record<Locale, Partial<DoubtStrings>> = { en, ta, hi };

export function doubtStrings(locale: Locale): DoubtStrings {
  return { ...en, ...table[locale] };
}

/** The studio's Doubts page (English, as the studio is). */
export const studioDoubtStrings = {
  title: 'Doubts',
  body: 'Questions learners asked on your courses. Answer in the thread, then mark the reply that answered it.',
  search: 'Search doubts, courses or lessons',
  colDoubt: 'Doubt',
  colCourse: 'Course',
  colLesson: 'Lesson',
  colAsked: 'Asked by',
  colReplies: 'Replies',
  colState: 'State',
  colActive: 'Last activity',
  waitingTile: 'Waiting for an answer',
  answeredTile: 'Answered',
  totalTile: 'Doubts',
  wholeCourse: 'Whole course',
  emptyTitle: 'No doubts yet',
  emptyBody: 'When a learner asks a question on one of your courses, it shows here.',
  open: 'Answer',
  view: 'View',
};
