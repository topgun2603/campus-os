/** Promote a class (S4-WEB-46). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export interface PromoteStrings {
  title: string;
  lead: string;
  module: string;
  year: string;
  loading: string;
  failed: string;
  offline: string;
  empty: (year: string) => string;
  openAcademic: string;
  stats: {
    classes: string;
    classesNote: (nextYear: string, n: number) => string;
    waiting: string;
    waitingNote: (year: string) => string;
    moved: string;
    movedNote: (nextYear: string) => string;
    owing: string;
    owingNote: (year: string) => string;
    owingHidden: string;
  };
  noNextYear: (nextYear: string) => string;
  noNextYearAction: string;
  step1: string;
  step1Lead: string;
  children: (n: number) => string;
  owes: (n: number) => string;
  allMoved: string;
  step2: string;
  step2Lead: (nextYear: string) => string;
  stays: string;
  chooseSection: string;
  seats: (n: number) => string;
  noSeatLimit: string;
  noTargets: (nextYear: string) => string;
  step3: string;
  step3Lead: string;
  search: string;
  section: string;
  allSections: string;
  filterAll: string;
  filterOwing: string;
  holdAllOwing: (n: number) => string;
  held: (n: number) => string;
  clearHolds: string;
  feesHidden: string;
  col: { child: string; section: string; fees: string; decision: string; moves: string; from: string; to: string; result: string };
  clear: string;
  decision: Record<'moves' | 'fees_owing' | 'detained' | 'other', string>;
  none: string;
  childrenFailed: string;
  retry: string;
  preview: string;
  previewing: string;
  needMapping: string;
  step4: string;
  step4Lead: string;
  summary: { moving: string; held: string; staying: string; suspended: string; stayingNote: string; suspendedNote: string };
  rowCounts: (moving: number, held: number) => string;
  seatsTitle: string;
  seatLine: (already: number, arriving: number) => string;
  seatOf: (capacity: number) => string;
  overSeats: (label: string) => string;
  overHelp: string;
  outcome: Record<'all' | 'moves' | 'held' | 'stays', string>;
  reason: Record<'fees_owing' | 'detained' | 'other', string>;
  listLabel: string;
  noneMatch: string;
  caution: (year: string, nextYear: string) => string;
  move: (n: number, nextYear: string) => string;
  moving: string;
  nobodyMoves: string;
  offlineWrite: string;
  offlineNote: string;
  changed: string;
  refused: string;
  moveFailed: string;
  done: (n: number, klass: string, nextYear: string) => string;
  doneNote: (held: number, staying: number) => string;
  another: string;
}

export const promoteEn: PromoteStrings = {
  title: 'Promote a class',
  lead: 'Move a whole class into next year’s sections at once, leaving behind the children you name.',
  module: 'class promotion',
  year: 'Year closing',
  loading: 'Loading classes',
  failed: 'The classes could not be read.',
  offline: 'You are offline, so the classes could not be read.',
  empty: (year) => `No classes for ${year}. Classes are made in Academic settings; children move once they exist.`,
  openAcademic: 'Open Academic settings',
  stats: {
    classes: 'Classes this year',
    classesNote: (nextYear, n) => `${n} made for ${nextYear}`,
    waiting: 'Children waiting',
    waitingNote: (year) => `Still in a ${year} section`,
    moved: 'Moved up',
    movedNote: (nextYear) => `Already in a ${nextYear} section`,
    owing: 'Owing fees',
    owingNote: (year) => `For ${year}, among those waiting`,
    owingHidden: 'Your role does not read fees',
  },
  noNextYear: (nextYear) => `There are no ${nextYear} classes yet, so nobody has anywhere to go.`,
  noNextYearAction: 'Make next year’s classes',
  step1: 'Choose the class',
  step1Lead: 'One class at a time. Each is a separate move.',
  children: (n) => (n === 1 ? '1 child' : `${n} children`),
  owes: (n) => (n === 1 ? '1 owes fees' : `${n} owe fees`),
  allMoved: 'No children here',
  step2: 'Map each section',
  step2Lead: (nextYear) => `Where each section sits in ${nextYear}. A section left unmapped stays where it is.`,
  stays: 'Stays here',
  chooseSection: 'Next year’s section',
  seats: (n) => `${n} seats`,
  noSeatLimit: 'no seat limit',
  noTargets: (nextYear) => `This campus has no ${nextYear} sections yet.`,
  step3: 'Hold back named children',
  step3Lead: 'Everyone moves unless you say otherwise. Whoever you hold stays in this year’s section, and the reason goes on their record.',
  search: 'Search by name or admission number',
  section: 'Section',
  allSections: 'All sections',
  filterAll: 'All',
  filterOwing: 'Owe fees',
  holdAllOwing: (n) => `Hold back all ${n} who owe`,
  held: (n) => `${n} held back`,
  clearHolds: 'Clear all',
  feesHidden: 'Your role does not read fees, so this list does not say who owes.',
  col: { child: 'Child', section: 'Section', fees: 'Fees owing', decision: 'Decision', moves: 'Outcome', from: 'From', to: 'To', result: 'Why' },
  clear: 'Nothing due',
  decision: { moves: 'Moves up', fees_owing: 'Hold: fees owing', detained: 'Hold: detained', other: 'Hold: other reason' },
  none: 'No child matches.',
  childrenFailed: 'The children could not be read.',
  retry: 'Try again',
  preview: 'Preview the move',
  previewing: 'Working it out',
  needMapping: 'Map at least one section to preview.',
  step4: 'Check, then move',
  step4Lead: 'Nothing has changed yet. This is what the move will do.',
  summary: {
    moving: 'Will move',
    held: 'Held back',
    staying: 'In unmapped sections',
    suspended: 'Suspended',
    stayingNote: 'Stay where they are',
    suspendedNote: 'Not enrolled, so not moved',
  },
  rowCounts: (moving, held) => (held ? `${moving} move, ${held} held` : `${moving} move`),
  seatsTitle: 'Seats next year',
  seatLine: (already, arriving) => `${already} already there, ${arriving} arriving`,
  seatOf: (capacity) => `${capacity} seats`,
  overSeats: (label) => `${label} would be over its seats.`,
  overHelp: 'Hold back fewer, map to another section, or raise its seats in Academic settings. Nothing can move until it fits.',
  outcome: { all: 'Everyone', moves: 'Moves up', held: 'Held back', stays: 'Stays' },
  reason: { fees_owing: 'Fees owing', detained: 'Detained', other: 'Other reason' },
  listLabel: 'Each child and what happens to them',
  noneMatch: 'No child matches this filter.',
  caution: (year, nextYear) =>
    `They leave ${year} registers the moment you press this and appear on ${nextYear} ones, with their teacher’s lists changing too. Each child’s record shows who moved them.`,
  move: (n, nextYear) => `Move ${n === 1 ? '1 child' : `${n} children`} to ${nextYear}`,
  moving: 'Moving',
  nobodyMoves: 'Nobody would move, so there is nothing to do.',
  offlineWrite: 'You are offline. Nothing was moved; reconnect and try again.',
  offlineNote: 'A class moves only while you are online. Nothing here is queued.',
  changed: 'This class changed after the preview, so nothing was moved. Look at the new preview before moving.',
  refused: 'This was refused, and nothing was moved.',
  moveFailed: 'The move did not go through, and nothing was moved.',
  done: (n, klass, nextYear) => `${n === 1 ? '1 child' : `${n} children`} of ${klass} moved to ${nextYear}.`,
  doneNote: (held, staying) => `${held} held back, ${staying} in unmapped sections. All of it is on the audit trail.`,
  another: 'Promote another class',
};

export const promoteHi: PromoteStrings = {
  title: 'कक्षा को आगे बढ़ाएँ',
  lead: 'पूरी कक्षा को एक साथ अगले वर्ष के अनुभागों में ले जाएँ; जिन बच्चों का नाम आप लें, वे यहीं रुकेंगे।',
  module: 'कक्षा पदोन्नति',
  year: 'समाप्त होने वाला वर्ष',
  loading: 'कक्षाएँ आ रही हैं',
  failed: 'कक्षाएँ पढ़ी नहीं जा सकीं।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए कक्षाएँ पढ़ी नहीं जा सकीं।',
  empty: (year) => `${year} की कोई कक्षा नहीं है। कक्षाएँ शैक्षणिक सेटिंग में बनती हैं; उनके बनने के बाद ही बच्चे आगे बढ़ते हैं।`,
  openAcademic: 'शैक्षणिक सेटिंग खोलें',
  stats: {
    classes: 'इस वर्ष की कक्षाएँ',
    classesNote: (nextYear, n) => `${nextYear} के लिए ${n} बनीं`,
    waiting: 'प्रतीक्षारत बच्चे',
    waitingNote: (year) => `अभी ${year} के अनुभाग में`,
    moved: 'आगे बढ़ चुके',
    movedNote: (nextYear) => `${nextYear} के अनुभाग में पहुँच चुके`,
    owing: 'बकाया शुल्क',
    owingNote: (year) => `${year} का, प्रतीक्षारत बच्चों में`,
    owingHidden: 'आपकी भूमिका शुल्क नहीं देख सकती',
  },
  noNextYear: (nextYear) => `${nextYear} की कक्षाएँ अभी नहीं बनीं, इसलिए बच्चों के जाने की कोई जगह नहीं है।`,
  noNextYearAction: 'अगले वर्ष की कक्षाएँ बनाएँ',
  step1: 'कक्षा चुनें',
  step1Lead: 'एक बार में एक कक्षा। हर कक्षा का स्थानांतरण अलग होता है।',
  children: (n) => `${n.toLocaleString('hi-IN')} बच्चे`,
  owes: (n) => `${n.toLocaleString('hi-IN')} पर शुल्क बकाया`,
  allMoved: 'यहाँ कोई बच्चा नहीं',
  step2: 'हर अनुभाग का मिलान करें',
  step2Lead: (nextYear) => `${nextYear} में हर अनुभाग कहाँ बैठेगा। जिसका मिलान नहीं होगा, वह यहीं रहेगा।`,
  stays: 'यहीं रहेगा',
  chooseSection: 'अगले वर्ष का अनुभाग',
  seats: (n) => `${n.toLocaleString('hi-IN')} सीटें`,
  noSeatLimit: 'सीटों की कोई सीमा नहीं',
  noTargets: (nextYear) => `इस परिसर में ${nextYear} का कोई अनुभाग अभी नहीं है।`,
  step3: 'चुने हुए बच्चों को रोकें',
  step3Lead: 'जब तक आप न कहें, सभी आगे बढ़ेंगे। जिन्हें आप रोकेंगे वे इसी वर्ष के अनुभाग में रहेंगे, और कारण उनके अभिलेख में दर्ज होगा।',
  search: 'नाम या प्रवेश संख्या से खोजें',
  section: 'अनुभाग',
  allSections: 'सभी अनुभाग',
  filterAll: 'सभी',
  filterOwing: 'शुल्क बकाया',
  holdAllOwing: (n) => `बकाया वाले सभी ${n.toLocaleString('hi-IN')} बच्चों को रोकें`,
  held: (n) => `${n.toLocaleString('hi-IN')} रोके गए`,
  clearHolds: 'सब हटाएँ',
  feesHidden: 'आपकी भूमिका शुल्क नहीं देख सकती, इसलिए यह सूची नहीं बताती कि किस पर बकाया है।',
  col: { child: 'बच्चा', section: 'अनुभाग', fees: 'बकाया शुल्क', decision: 'निर्णय', moves: 'परिणाम', from: 'कहाँ से', to: 'कहाँ तक', result: 'कारण' },
  clear: 'कुछ बकाया नहीं',
  decision: { moves: 'आगे बढ़ेगा', fees_owing: 'रोकें: शुल्क बकाया', detained: 'रोकें: अनुत्तीर्ण', other: 'रोकें: अन्य कारण' },
  none: 'कोई बच्चा नहीं मिला।',
  childrenFailed: 'बच्चों की सूची पढ़ी नहीं जा सकी।',
  retry: 'फिर प्रयास करें',
  preview: 'स्थानांतरण का पूर्वावलोकन',
  previewing: 'गणना हो रही है',
  needMapping: 'पूर्वावलोकन के लिए कम से कम एक अनुभाग का मिलान करें।',
  step4: 'जाँचें, फिर बढ़ाएँ',
  step4Lead: 'अभी कुछ नहीं बदला है। स्थानांतरण से यह होगा।',
  summary: {
    moving: 'आगे बढ़ेंगे',
    held: 'रोके गए',
    staying: 'बिना मिलान के अनुभागों में',
    suspended: 'निलंबित',
    stayingNote: 'जहाँ हैं वहीं रहेंगे',
    suspendedNote: 'नामांकित नहीं, इसलिए नहीं बढ़ेंगे',
  },
  rowCounts: (moving, held) =>
    held ? `${moving.toLocaleString('hi-IN')} बढ़ेंगे, ${held.toLocaleString('hi-IN')} रुके` : `${moving.toLocaleString('hi-IN')} बढ़ेंगे`,
  seatsTitle: 'अगले वर्ष की सीटें',
  seatLine: (already, arriving) => `${already.toLocaleString('hi-IN')} पहले से, ${arriving.toLocaleString('hi-IN')} आ रहे`,
  seatOf: (capacity) => `${capacity.toLocaleString('hi-IN')} सीटें`,
  overSeats: (label) => `${label} में सीटों से अधिक बच्चे हो जाएँगे।`,
  overHelp: 'कम बच्चों को बढ़ाएँ, किसी और अनुभाग से मिलान करें, या शैक्षणिक सेटिंग में सीटें बढ़ाएँ। जब तक यह ठीक न हो, कोई नहीं बढ़ सकता।',
  outcome: { all: 'सभी', moves: 'आगे बढ़ेंगे', held: 'रोके गए', stays: 'यहीं रहेंगे' },
  reason: { fees_owing: 'शुल्क बकाया', detained: 'अनुत्तीर्ण', other: 'अन्य कारण' },
  listLabel: 'हर बच्चा और उसके साथ क्या होगा',
  noneMatch: 'इस छँटनी में कोई बच्चा नहीं है।',
  caution: (year, nextYear) =>
    `यह दबाते ही वे ${year} की पंजियों से हटकर ${nextYear} की पंजियों में आ जाएँगे, और उनके शिक्षकों की सूचियाँ भी बदल जाएँगी। हर बच्चे के अभिलेख में दर्ज रहेगा कि किसने बढ़ाया।`,
  move: (n, nextYear) => `${n.toLocaleString('hi-IN')} बच्चों को ${nextYear} में बढ़ाएँ`,
  moving: 'बढ़ाया जा रहा है',
  nobodyMoves: 'कोई नहीं बढ़ेगा, इसलिए करने को कुछ नहीं है।',
  offlineWrite: 'आप ऑफ़लाइन हैं। कोई नहीं बढ़ाया गया; जुड़कर फिर प्रयास करें।',
  offlineNote: 'कक्षा केवल ऑनलाइन रहते हुए बढ़ती है। यहाँ कुछ भी कतार में नहीं रखा जाता।',
  changed: 'पूर्वावलोकन के बाद यह कक्षा बदल गई, इसलिए कोई नहीं बढ़ाया गया। बढ़ाने से पहले नया पूर्वावलोकन देखें।',
  refused: 'यह अस्वीकार हुआ, और कोई नहीं बढ़ाया गया।',
  moveFailed: 'स्थानांतरण पूरा नहीं हुआ, और कोई नहीं बढ़ाया गया।',
  done: (n, klass, nextYear) => `${klass} के ${n.toLocaleString('hi-IN')} बच्चे ${nextYear} में बढ़ाए गए।`,
  doneNote: (held, staying) =>
    `${held.toLocaleString('hi-IN')} रोके गए, ${staying.toLocaleString('hi-IN')} बिना मिलान के अनुभागों में। सब कुछ लेखा-परीक्षा में दर्ज है।`,
  another: 'दूसरी कक्षा बढ़ाएँ',
};

export const promoteTa: TamilOf<PromoteStrings> = {
  title: 'வகுப்பை உயர்த்து',
  lead: 'நீங்கள் குறிப்பிடும் மாணவர்களைத் தவிர, ஒரு முழு வகுப்பையும் ஒரே நேரத்தில் அடுத்த ஆண்டின் பிரிவுகளுக்கு மாற்றவும்.',
  module: 'வகுப்பு உயர்வு',
  year: 'முடியும் ஆண்டு',
  loading: 'வகுப்புகள் ஏற்றப்படுகின்றன',
  failed: 'வகுப்புகளைப் படிக்க முடியவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே வகுப்புகளைப் படிக்க முடியவில்லை.',
  empty: (year) => `${year}-க்கு வகுப்புகள் இல்லை. வகுப்புகள் கல்வி அமைப்புகளில் உருவாக்கப்படுகின்றன; அவை உருவான பிறகே மாணவர்கள் உயர்த்தப்படுவார்கள்.`,
  openAcademic: 'கல்வி அமைப்புகளைத் திற',
  stats: {
    classes: 'இந்த ஆண்டின் வகுப்புகள்',
    classesNote: (nextYear, n) => `${nextYear}-க்கு ${n} உருவாக்கப்பட்டன`,
    waiting: 'காத்திருக்கும் மாணவர்கள்',
    waitingNote: (year) => `இன்னும் ${year} பிரிவில்`,
    moved: 'உயர்த்தப்பட்டவர்கள்',
    movedNote: (nextYear) => `ஏற்கெனவே ${nextYear} பிரிவில்`,
    owing: 'கட்டண நிலுவை',
    owingNote: (year) => `${year}-க்கு, காத்திருப்பவர்களில்`,
    owingHidden: 'உங்கள் பங்குக்குக் கட்டணங்களைப் பார்க்க அனுமதி இல்லை',
  },
  noNextYear: (nextYear) => `${nextYear} வகுப்புகள் இன்னும் இல்லை, எனவே யாரும் செல்ல இடமில்லை.`,
  noNextYearAction: 'அடுத்த ஆண்டின் வகுப்புகளை உருவாக்கு',
  step1: 'வகுப்பைத் தேர்ந்தெடு',
  step1Lead: 'ஒரு நேரத்தில் ஒரு வகுப்பு. ஒவ்வொன்றும் தனி மாற்றம்.',
  children: (n) => `${n.toLocaleString('ta-IN')} மாணவர்கள்`,
  owes: (n) => `${n.toLocaleString('ta-IN')} பேருக்குக் கட்டண நிலுவை`,
  allMoved: 'இங்கே மாணவர்கள் இல்லை',
  step2: 'ஒவ்வொரு பிரிவையும் பொருத்து',
  step2Lead: (nextYear) => `${nextYear}-இல் ஒவ்வொரு பிரிவும் எங்கே அமையும். பொருத்தப்படாத பிரிவு இருக்கும் இடத்திலேயே இருக்கும்.`,
  stays: 'இங்கேயே இருக்கும்',
  chooseSection: 'அடுத்த ஆண்டின் பிரிவு',
  seats: (n) => `${n.toLocaleString('ta-IN')} இடங்கள்`,
  noSeatLimit: 'இட வரம்பு இல்லை',
  noTargets: (nextYear) => `இந்த வளாகத்தில் இன்னும் ${nextYear} பிரிவுகள் இல்லை.`,
  step3: 'குறிப்பிட்ட மாணவர்களை நிறுத்திவை',
  step3Lead: 'நீங்கள் வேறு எதுவும் சொல்லாவிட்டால் அனைவரும் உயர்த்தப்படுவார்கள். நீங்கள் நிறுத்தும் மாணவர் இந்த ஆண்டின் பிரிவிலேயே இருப்பார், காரணம் அவரது பதிவில் சேரும்.',
  search: 'பெயர் அல்லது சேர்க்கை எண்ணால் தேடு',
  section: 'பிரிவு',
  allSections: 'அனைத்துப் பிரிவுகளும்',
  filterAll: 'அனைத்தும்',
  filterOwing: 'கட்டண நிலுவை',
  holdAllOwing: (n) => `நிலுவையுள்ள ${n.toLocaleString('ta-IN')} பேரையும் நிறுத்திவை`,
  held: (n) => `${n.toLocaleString('ta-IN')} நிறுத்தப்பட்டனர்`,
  clearHolds: 'அனைத்தையும் அழி',
  feesHidden: 'உங்கள் பங்குக்குக் கட்டணங்களைப் பார்க்க அனுமதி இல்லை, எனவே யாருக்கு நிலுவை உள்ளது என்பதை இந்தப் பட்டியல் காட்டாது.',
  col: { child: 'மாணவர்', section: 'பிரிவு', fees: 'கட்டண நிலுவை', decision: 'முடிவு', moves: 'விளைவு', from: 'இருந்து', to: 'வரை', result: 'ஏன்' },
  clear: 'நிலுவை இல்லை',
  decision: { moves: 'உயர்த்தப்படுவார்', fees_owing: 'நிறுத்து: கட்டண நிலுவை', detained: 'நிறுத்து: தக்கவைப்பு', other: 'நிறுத்து: வேறு காரணம்' },
  none: 'பொருந்தும் மாணவர் இல்லை.',
  childrenFailed: 'மாணவர்களைப் படிக்க முடியவில்லை.',
  retry: 'மீண்டும் முயலவும்',
  preview: 'மாற்றத்தை முன்னோட்டமிடு',
  previewing: 'கணக்கிடுகிறது',
  needMapping: 'முன்னோட்டமிட குறைந்தது ஒரு பிரிவைப் பொருத்தவும்.',
  step4: 'சரிபார்த்து, பிறகு மாற்று',
  step4Lead: 'இன்னும் எதுவும் மாறவில்லை. மாற்றம் செய்யப்போவது இதுதான்.',
  summary: {
    moving: 'உயர்த்தப்படுவோர்',
    held: 'நிறுத்தப்பட்டோர்',
    staying: 'பொருத்தப்படாத பிரிவுகளில்',
    suspended: 'இடைநீக்கம்',
    stayingNote: 'இருக்கும் இடத்திலேயே இருப்பார்கள்',
    suspendedNote: 'சேர்க்கையில் இல்லை, எனவே மாற்றப்படவில்லை',
  },
  rowCounts: (moving, held) =>
    held ? `${moving.toLocaleString('ta-IN')} உயர்வு, ${held.toLocaleString('ta-IN')} நிறுத்தம்` : `${moving.toLocaleString('ta-IN')} உயர்வு`,
  seatsTitle: 'அடுத்த ஆண்டின் இடங்கள்',
  seatLine: (already, arriving) => `${already.toLocaleString('ta-IN')} ஏற்கெனவே உள்ளனர், ${arriving.toLocaleString('ta-IN')} வருகின்றனர்`,
  seatOf: (capacity) => `${capacity.toLocaleString('ta-IN')} இடங்கள்`,
  overSeats: (label) => `${label} அதன் இடங்களை மீறும்.`,
  overHelp: 'குறைவானவர்களை நிறுத்தவும், வேறு பிரிவுக்குப் பொருத்தவும், அல்லது கல்வி அமைப்புகளில் அதன் இடங்களை அதிகரிக்கவும். பொருந்தும் வரை எதுவும் மாற்றப்படாது.',
  outcome: { all: 'அனைவரும்', moves: 'உயர்த்தப்படுவார்', held: 'நிறுத்தப்பட்டார்', stays: 'இருப்பார்' },
  reason: { fees_owing: 'கட்டண நிலுவை', detained: 'தக்கவைப்பு', other: 'வேறு காரணம்' },
  listLabel: 'ஒவ்வொரு மாணவரும் அவருக்கு என்ன நடக்கும் என்பதும்',
  noneMatch: 'இந்த வடிகட்டிக்குப் பொருந்தும் மாணவர் இல்லை.',
  caution: (year, nextYear) =>
    `இதை அழுத்தியவுடன் அவர்கள் ${year} பதிவேடுகளிலிருந்து நீங்கி ${nextYear} பதிவேடுகளில் தோன்றுவார்கள், அவர்களின் ஆசிரியர்களின் பட்டியல்களும் மாறும். ஒவ்வொரு மாணவரின் பதிவிலும் அவரை மாற்றியவர் யார் என்பது காட்டப்படும்.`,
  move: (n, nextYear) => `${n.toLocaleString('ta-IN')} மாணவர்களை ${nextYear}-க்கு உயர்த்து`,
  moving: 'மாற்றுகிறது',
  nobodyMoves: 'யாரும் மாற்றப்பட மாட்டார்கள், எனவே செய்ய எதுவும் இல்லை.',
  offlineWrite: 'இணைப்பு இல்லை. எதுவும் மாற்றப்படவில்லை; மீண்டும் இணைந்து முயலவும்.',
  offlineNote: 'இணைப்பு இருக்கும்போது மட்டுமே வகுப்பு மாற்றப்படும். இங்கே எதுவும் வரிசையில் வைக்கப்படாது.',
  changed: 'முன்னோட்டத்துக்குப் பிறகு இந்த வகுப்பு மாறியது, எனவே எதுவும் மாற்றப்படவில்லை. மாற்றும் முன் புதிய முன்னோட்டத்தைப் பார்க்கவும்.',
  refused: 'இது மறுக்கப்பட்டது, எதுவும் மாற்றப்படவில்லை.',
  moveFailed: 'மாற்றம் நிறைவேறவில்லை, எதுவும் மாற்றப்படவில்லை.',
  done: (n, klass, nextYear) => `${klass}-இன் ${n.toLocaleString('ta-IN')} மாணவர்கள் ${nextYear}-க்கு உயர்த்தப்பட்டனர்.`,
  doneNote: (held, staying) =>
    `${held.toLocaleString('ta-IN')} நிறுத்தப்பட்டனர், ${staying.toLocaleString('ta-IN')} பொருத்தப்படாத பிரிவுகளில். அனைத்தும் தணிக்கைப் பதிவில் உள்ளது.`,
  another: 'மற்றொரு வகுப்பை உயர்த்து',
};
