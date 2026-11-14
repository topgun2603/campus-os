/** AI readings to review (S4-WEB-96): the queue, its dialogs, and the decisions on the profile's card. */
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
