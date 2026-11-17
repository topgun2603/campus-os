/** AI readings to review (S4-WEB-96): the queue, its dialogs, and the decisions on the profile's card. */
import type { TamilOf } from './fallback.js';
export interface ReadingReviewStrings {
  title: string;
  lead: string;
  module: string;
  loading: string;
  empty: string;
  failed: string;
  offline: string;
  offlineWrite: string;
  refresh: string;
  classFilter: string;
  allClasses: string;
  classLabel: (className: string, sectionName: string) => string;
  noClass: string;
  count: (n: number) => string;
  admissionNo: (no: string) => string;
  asOf: (when: string) => string;
  writtenWithAi: string;
  draftNote: string;
  strengths: string;
  concerns: string;
  nextSteps: string;
  firstReading: string;
  changesSince: (when: string) => string;
  nothingChanged: string;
  change: {
    changed: (label: string, was: string, now: string) => string;
    new: (label: string, now: string) => string;
    gone: (label: string, was: string) => string;
  };
  approve: string;
  editApprove: string;
  drop: string;
  saving: string;
  approveAll: (n: number) => string;
  approved: (name: string) => string;
  edited: (name: string) => string;
  dropped: (name: string) => string;
  classApproved: (label: string, n: number, skipped: number) => string;
  problem: {
    decided: string;
    expired: string;
    notFound: string;
    notAllowed: string;
    badFigure: string;
    offline: string;
    failed: string;
  };
  editDialog: {
    title: (name: string) => string;
    lead: string;
    summary: string;
    point: (n: number) => string;
    step: (n: number) => string;
    cites: string;
    addStrength: string;
    addConcern: string;
    addStep: string;
    remove: string;
    summaryRequired: string;
    save: string;
  };
  dropDialog: {
    title: (name: string) => string;
    lead: string;
    reason: string;
    reasonRequired: string;
    save: string;
  };
  allDialog: {
    title: (label: string) => string;
    lead: (label: string, n: number) => string;
    save: (n: number) => string;
  };
  cancel: string;
  familiesSee: string;
  editedNote: string;
  decidedBy: (name: string, when: string) => string;
  droppedBecause: (reason: string) => string;
}

export const readingReviewEn: ReadingReviewStrings = {
  title: 'AI readings to review',
  lead:
    'Last night’s AI readings of pupils in your classes. Nothing here reaches a family until you approve it: ' +
    'approve it as written, change the wording first, or drop it and say why.',
  module: 'exams grading (write)',
  loading: 'Loading the readings to review…',
  empty: 'Nothing to review. New readings arrive overnight for pupils with something new recorded.',
  failed: 'The readings to review could not be loaded. Nothing was changed.',
  offline: 'You are offline, so the readings to review could not be loaded. Nothing was changed.',
  offlineWrite: 'You are offline. Readings can be approved or dropped once you are back online.',
  refresh: 'Refresh',
  classFilter: 'Class',
  allClasses: 'All my classes',
  classLabel: (c, s) => `${c} ${s}`,
  noClass: 'No class',
  count: (n) => (n === 1 ? '1 reading waiting' : `${n} readings waiting`),
  admissionNo: (no) => `Adm. ${no}`,
  asOf: (w) => `From the figures as of ${w}`,
  writtenWithAi: 'Written with AI',
  draftNote: 'A draft. The family sees it only after you approve it.',
  strengths: 'Strengths',
  concerns: 'Concerns',
  nextSteps: 'Next steps',
  firstReading: 'First reading of this pupil.',
  changesSince: (w) => `What changed since the reading of ${w}`,
  nothingChanged: 'No figure has changed since the previous reading.',
  change: {
    changed: (l, was, now) => `${l}: ${was} → ${now}`,
    new: (l, now) => `${l}: ${now} (new)`,
    gone: (l, was) => `${l}: no longer recorded (was ${was})`,
  },
  approve: 'Approve',
  editApprove: 'Edit then approve',
  drop: 'Drop',
  saving: 'Saving…',
  approveAll: (n) => `Approve all ${n}`,
  approved: (n) => `${n}’s reading approved. The family can see it now.`,
  edited: (n) => `${n}’s reading approved with your changes. The family sees your wording.`,
  dropped: (n) => `${n}’s reading dropped. The family will not see it.`,
  classApproved: (l, n, skipped) =>
    `${n} reading${n === 1 ? '' : 's'} approved for ${l}.` +
    (skipped ? ` ${skipped} had already been decided or were replaced, and were left as they were.` : ''),
  problem: {
    decided: 'This reading was already decided, or a newer one replaced it. The list has been refreshed.',
    expired: 'This reading is too old to approve. Drop it; a new one comes overnight.',
    notFound: 'This reading is not one you may decide.',
    notAllowed: 'Your role does not let you approve AI readings.',
    badFigure: 'A point cites a figure this reading was not written from.',
    offline: 'You are offline. Nothing was saved.',
    failed: 'That did not save. Nothing was changed; try again.',
  },
  editDialog: {
    title: (n) => `Edit ${n}’s reading`,
    lead:
      'Change the words the family will read, then approve. The AI draft is kept unchanged on the record; ' +
      'the figures each point cites stay with it.',
    summary: 'Summary',
    point: (n) => `Point ${n}`,
    step: (n) => `Step ${n}`,
    cites: 'Cites',
    addStrength: 'Add a strength',
    addConcern: 'Add a concern',
    addStep: 'Add a next step',
    remove: 'Remove',
    summaryRequired: 'Write a summary before approving.',
    save: 'Approve with my changes',
  },
  dropDialog: {
    title: (n) => `Drop ${n}’s reading`,
    lead: 'The family will not see this reading. Say why, for the record.',
    reason: 'Why drop it',
    reasonRequired: 'Say why before dropping it.',
    save: 'Drop the reading',
  },
  allDialog: {
    title: (l) => `Approve all readings for ${l}`,
    lead: (l, n) =>
      `${n} reading${n === 1 ? '' : 's'} for ${l}, as shown on this page, will be approved as written, and ` +
      'the families will see them. A reading that arrived since you opened the page is not included.',
    save: (n) => `Approve ${n}`,
  },
  cancel: 'Cancel',
  familiesSee: 'What the family sees',
  editedNote: 'Worded by the teacher. The AI draft is kept on the record.',
  decidedBy: (n, w) => `${n}, ${w}`,
  droppedBecause: (r) => `Dropped: ${r}`,
};

export const readingReviewHi: ReadingReviewStrings = {
  title: 'जाँच के लिए AI आकलन',
  lead:
    'आपकी कक्षाओं के विद्यार्थियों के कल रात के AI आकलन। आपकी स्वीकृति के बिना इनमें से कुछ भी परिवार तक नहीं पहुँचता: ' +
    'जैसा लिखा है वैसा स्वीकृत करें, पहले शब्द बदलें, या कारण बताकर हटा दें।',
  module: 'परीक्षा और अंक (लिखना)',
  loading: 'जाँच के लिए आकलन लोड हो रहे हैं…',
  empty: 'जाँचने को कुछ नहीं है। जिन विद्यार्थियों का कुछ नया दर्ज होता है, उनके नए आकलन रात में आते हैं।',
  failed: 'जाँच के लिए आकलन लोड नहीं हो सके। कुछ नहीं बदला।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए जाँच के लिए आकलन लोड नहीं हो सके। कुछ नहीं बदला।',
  offlineWrite: 'आप ऑफ़लाइन हैं। ऑनलाइन होने पर आकलन स्वीकृत किए या हटाए जा सकते हैं।',
  refresh: 'फिर से लोड करें',
  classFilter: 'कक्षा',
  allClasses: 'मेरी सभी कक्षाएँ',
  classLabel: (c, s) => `${c} ${s}`,
  noClass: 'कोई कक्षा नहीं',
  count: (n) => `${n} आकलन प्रतीक्षा में`,
  admissionNo: (no) => `प्रवेश ${no}`,
  asOf: (w) => `${w} तक के आँकड़ों से`,
  writtenWithAi: 'AI द्वारा लिखा गया',
  draftNote: 'यह मसौदा है। परिवार इसे आपकी स्वीकृति के बाद ही देखता है।',
  strengths: 'खूबियाँ',
  concerns: 'चिंताएँ',
  nextSteps: 'अगले कदम',
  firstReading: 'इस विद्यार्थी का पहला आकलन।',
  changesSince: (w) => `${w} के आकलन के बाद क्या बदला`,
  nothingChanged: 'पिछले आकलन के बाद कोई आँकड़ा नहीं बदला।',
  change: {
    changed: (l, was, now) => `${l}: ${was} → ${now}`,
    new: (l, now) => `${l}: ${now} (नया)`,
    gone: (l, was) => `${l}: अब दर्ज नहीं (पहले ${was})`,
  },
  approve: 'स्वीकृत करें',
  editApprove: 'बदलकर स्वीकृत करें',
  drop: 'हटाएँ',
  saving: 'सहेजा जा रहा है…',
  approveAll: (n) => `सभी ${n} स्वीकृत करें`,
  approved: (n) => `${n} का आकलन स्वीकृत हुआ। परिवार अब इसे देख सकता है।`,
  edited: (n) => `${n} का आकलन आपके बदलावों के साथ स्वीकृत हुआ। परिवार आपके शब्द देखता है।`,
  dropped: (n) => `${n} का आकलन हटाया गया। परिवार इसे नहीं देखेगा।`,
  classApproved: (l, n, skipped) =>
    `${l} के ${n} आकलन स्वीकृत हुए।` +
    (skipped ? ` ${skipped} पर पहले ही निर्णय हो चुका था या वे बदल दिए गए थे, इसलिए वे वैसे ही रहे।` : ''),
  problem: {
    decided: 'इस आकलन पर पहले ही निर्णय हो चुका है, या नए आकलन ने इसकी जगह ले ली है। सूची फिर से लोड की गई है।',
    expired: 'यह आकलन स्वीकृत करने के लिए बहुत पुराना है। इसे हटा दें; नया आकलन रात में आएगा।',
    notFound: 'इस आकलन पर निर्णय लेना आपके अधिकार में नहीं है।',
    notAllowed: 'आपकी भूमिका AI आकलन स्वीकृत करने की अनुमति नहीं देती।',
    badFigure: 'कोई बिंदु ऐसे आँकड़े का हवाला देता है जिससे यह आकलन नहीं लिखा गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं सहेजा गया।',
    failed: 'यह सहेजा नहीं गया। कुछ नहीं बदला; फिर से कोशिश करें।',
  },
  editDialog: {
    title: (n) => `${n} का आकलन बदलें`,
    lead:
      'परिवार जो शब्द पढ़ेगा उन्हें बदलें, फिर स्वीकृत करें। AI का मसौदा रिकॉर्ड में बिना बदले रखा जाता है; ' +
      'हर बिंदु जिन आँकड़ों का हवाला देता है वे उसके साथ रहते हैं।',
    summary: 'सारांश',
    point: (n) => `बिंदु ${n}`,
    step: (n) => `कदम ${n}`,
    cites: 'हवाला',
    addStrength: 'खूबी जोड़ें',
    addConcern: 'चिंता जोड़ें',
    addStep: 'अगला कदम जोड़ें',
    remove: 'हटाएँ',
    summaryRequired: 'स्वीकृत करने से पहले सारांश लिखें।',
    save: 'मेरे बदलावों के साथ स्वीकृत करें',
  },
  dropDialog: {
    title: (n) => `${n} का आकलन हटाएँ`,
    lead: 'परिवार यह आकलन नहीं देखेगा। रिकॉर्ड के लिए कारण बताएँ।',
    reason: 'हटाने का कारण',
    reasonRequired: 'हटाने से पहले कारण बताएँ।',
    save: 'आकलन हटाएँ',
  },
  allDialog: {
    title: (l) => `${l} के सभी आकलन स्वीकृत करें`,
    lead: (l, n) =>
      `इस पृष्ठ पर दिखाए गए ${l} के ${n} आकलन जैसे लिखे हैं वैसे स्वीकृत होंगे, और परिवार उन्हें देखेंगे। ` +
      'पृष्ठ खोलने के बाद आया कोई आकलन इसमें शामिल नहीं है।',
    save: (n) => `${n} स्वीकृत करें`,
  },
  cancel: 'रद्द करें',
  familiesSee: 'परिवार क्या देखता है',
  editedNote: 'शिक्षक के शब्दों में। AI का मसौदा रिकॉर्ड में रखा गया है।',
  decidedBy: (n, w) => `${n}, ${w}`,
  droppedBecause: (r) => `हटाया गया: ${r}`,
};

export const readingReviewTa: TamilOf<ReadingReviewStrings> = {
  title: 'மதிப்பாய்வுக்கான AI மதிப்பீடுகள்',
  lead:
    'உங்கள் வகுப்பு மாணவர்கள் குறித்து நேற்றிரவு AI எழுதிய மதிப்பீடுகள். நீங்கள் ஒப்புதல் அளிக்கும் வரை இங்குள்ள எதுவும் குடும்பத்தைச் சென்றடையாது: ' +
    'எழுதியபடியே ஒப்புதல் அளிக்கவும், முதலில் சொற்களை மாற்றவும், அல்லது காரணம் சொல்லி நீக்கவும்.',
  module: 'தேர்வுகள் தரமிடல் (எழுதுதல்)',
  loading: 'மதிப்பாய்வுக்கான மதிப்பீடுகள் ஏற்றப்படுகின்றன…',
  empty: 'மதிப்பாய்வு செய்ய எதுவும் இல்லை. புதிதாக ஏதேனும் பதிவான மாணவர்களுக்குப் புதிய மதிப்பீடுகள் இரவில் வரும்.',
  failed: 'மதிப்பாய்வுக்கான மதிப்பீடுகளை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே மதிப்பாய்வுக்கான மதிப்பீடுகளை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offlineWrite: 'இணைப்பு இல்லை. இணைப்பு திரும்பியதும் மதிப்பீடுகளுக்கு ஒப்புதல் அளிக்கலாம் அல்லது நீக்கலாம்.',
  refresh: 'புதுப்பி',
  classFilter: 'வகுப்பு',
  allClasses: 'என் அனைத்து வகுப்புகளும்',
  classLabel: (c, s) => `${c} ${s}`,
  noClass: 'வகுப்பு இல்லை',
  count: (n) => `${n} மதிப்பீடுகள் காத்திருக்கின்றன`,
  admissionNo: (no) => `சேர்க்கை ${no}`,
  asOf: (w) => `${w} நிலவரப்படியான எண்ணிக்கைகளிலிருந்து`,
  writtenWithAi: 'AI உதவியுடன் எழுதப்பட்டது',
  draftNote: 'வரைவு. நீங்கள் ஒப்புதல் அளித்த பிறகே குடும்பம் இதைப் பார்க்கும்.',
  strengths: 'பலங்கள்',
  concerns: 'கவலைகள்',
  nextSteps: 'அடுத்த படிகள்',
  firstReading: 'இந்த மாணவரின் முதல் மதிப்பீடு.',
  changesSince: (w) => `${w} மதிப்பீட்டுக்குப் பிறகு மாறியவை`,
  nothingChanged: 'முந்தைய மதிப்பீட்டுக்குப் பிறகு எந்த எண்ணிக்கையும் மாறவில்லை.',
  change: {
    changed: (l, was, now) => `${l}: ${was} → ${now}`,
    new: (l, now) => `${l}: ${now} (புதியது)`,
    gone: (l, was) => `${l}: இனி பதிவில் இல்லை (முன்பு ${was})`,
  },
  approve: 'ஒப்புதல் அளி',
  editApprove: 'திருத்தி ஒப்புதல் அளி',
  drop: 'நீக்கு',
  saving: 'சேமிக்கிறது…',
  approveAll: (n) => `அனைத்து ${n}-க்கும் ஒப்புதல் அளி`,
  approved: (n) => `${n}-இன் மதிப்பீட்டுக்கு ஒப்புதல் அளிக்கப்பட்டது. குடும்பம் இப்போது இதைப் பார்க்கலாம்.`,
  edited: (n) => `${n}-இன் மதிப்பீட்டுக்கு உங்கள் மாற்றங்களுடன் ஒப்புதல் அளிக்கப்பட்டது. குடும்பம் உங்கள் சொற்களைப் பார்க்கும்.`,
  dropped: (n) => `${n}-இன் மதிப்பீடு நீக்கப்பட்டது. குடும்பம் இதைப் பார்க்காது.`,
  classApproved: (l, n, skipped) =>
    `${l}-க்கு ${n} மதிப்பீடுகளுக்கு ஒப்புதல் அளிக்கப்பட்டது.` +
    (skipped ? ` ${skipped} ஏற்கெனவே முடிவுசெய்யப்பட்டவை அல்லது மாற்றப்பட்டவை, அவை அப்படியே விடப்பட்டன.` : ''),
  problem: {
    decided: 'இந்த மதிப்பீடு ஏற்கெனவே முடிவுசெய்யப்பட்டது, அல்லது புதியது இதை மாற்றியது. பட்டியல் புதுப்பிக்கப்பட்டது.',
    expired: 'இந்த மதிப்பீடு ஒப்புதல் அளிக்க மிகப் பழையது. இதை நீக்கவும்; புதியது இரவில் வரும்.',
    notFound: 'இந்த மதிப்பீட்டை நீங்கள் முடிவுசெய்ய முடியாது.',
    notAllowed: 'AI மதிப்பீடுகளுக்கு ஒப்புதல் அளிக்க உங்கள் பங்குக்கு அனுமதி இல்லை.',
    badFigure: 'இந்த மதிப்பீடு எழுதப்படாத ஒரு எண்ணிக்கையை ஒரு குறிப்பு மேற்கோள் காட்டுகிறது.',
    offline: 'இணைப்பு இல்லை. எதுவும் சேமிக்கப்படவில்லை.',
    failed: 'சேமிக்கப்படவில்லை. எதுவும் மாற்றப்படவில்லை; மீண்டும் முயலவும்.',
  },
  editDialog: {
    title: (n) => `${n}-இன் மதிப்பீட்டைத் திருத்து`,
    lead:
      'குடும்பம் படிக்கும் சொற்களை மாற்றி, பிறகு ஒப்புதல் அளிக்கவும். AI வரைவு பதிவில் மாற்றமின்றி வைக்கப்படும்; ' +
      'ஒவ்வொரு குறிப்பும் மேற்கோள் காட்டும் எண்ணிக்கைகள் அதனுடன் இருக்கும்.',
    summary: 'சுருக்கம்',
    point: (n) => `குறிப்பு ${n}`,
    step: (n) => `படி ${n}`,
    cites: 'மேற்கோள்',
    addStrength: 'பலத்தைச் சேர்',
    addConcern: 'கவலையைச் சேர்',
    addStep: 'அடுத்த படியைச் சேர்',
    remove: 'அகற்று',
    summaryRequired: 'ஒப்புதல் அளிக்கும் முன் சுருக்கம் எழுதவும்.',
    save: 'என் மாற்றங்களுடன் ஒப்புதல் அளி',
  },
  dropDialog: {
    title: (n) => `${n}-இன் மதிப்பீட்டை நீக்கு`,
    lead: 'குடும்பம் இந்த மதிப்பீட்டைப் பார்க்காது. பதிவுக்காக ஏன் என்று குறிப்பிடவும்.',
    reason: 'ஏன் நீக்குகிறீர்கள்',
    reasonRequired: 'நீக்கும் முன் காரணத்தைக் குறிப்பிடவும்.',
    save: 'மதிப்பீட்டை நீக்கு',
  },
  allDialog: {
    title: (l) => `${l}-க்கான அனைத்து மதிப்பீடுகளுக்கும் ஒப்புதல் அளி`,
    lead: (l, n) =>
      `இந்தப் பக்கத்தில் காட்டப்படும் ${l}-க்கான ${n} மதிப்பீடுகளுக்கு எழுதியபடியே ஒப்புதல் அளிக்கப்படும், ` +
      'குடும்பங்கள் அவற்றைப் பார்ப்பார்கள். பக்கத்தைத் திறந்த பிறகு வந்த மதிப்பீடு சேர்க்கப்படாது.',
    save: (n) => `${n}-க்கு ஒப்புதல் அளி`,
  },
  cancel: 'ரத்துசெய்',
  familiesSee: 'குடும்பம் பார்ப்பது',
  editedNote: 'ஆசிரியர் சொற்களில் எழுதியது. AI வரைவு பதிவில் வைக்கப்பட்டுள்ளது.',
  decidedBy: (n, w) => `${n}, ${w}`,
  droppedBecause: (r) => `நீக்கப்பட்டது: ${r}`,
};
