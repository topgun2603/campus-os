/** Internal assessment (S4-WEB-105). Its own file, so these words sit together. */
export interface InternalStrings {
  title: string;
  lead: string;
  backToPlanner: string;
  schemesLink: string;
  year: string;
  term: string;
  klass: string;
  section: string;
  subject: string;
  failed: string;
  offline: string;
  offlineWrites: string;
  refresh: string;
  noTerms: (year: string) => string;
  noTermsLead: string;
  noSections: string;
  noSectionsLead: string;
  noSubjects: string;
  noSubjectsLead: string;
  noScheme: string;
  noSchemeLead: string;
  openSchemes: string;
  noRows: string;
  readerNote: string;
  notYourSection: string;
  forSheet: (section: string, subject: string, term: string) => string;
  window: (from: string, to: string) => string;
  fromExams: (labels: string) => string;
  columns: { roll: string; student: string; total: string };
  outOf: (max: number) => string;
  rule: Record<string, string>;
  statuses: { entering: string; published: string };
  unsaved: string;
  unsavedCount: (n: number) => string;
  readOnlyRow: string;
  manualLabel: (name: string, component: string) => string;
  overMax: (max: number) => string;
  notNumber: string;
  proposed: string;
  proposedTitle: string;
  cannotCalculate: string;
  kept: string;
  overridden: string;
  changedSince: string;
  changedSinceTitle: string;
  notKept: string;
  complete: string;
  incomplete: string;
  inputs: {
    attendance: (present: number, marked: number, pct: number | null) => string;
    handedIn: (handed: number, set: number) => string;
    average: (pct: number, scored: number) => string;
  };
  openCell: (name: string, component: string) => string;
  save: string;
  saving: string;
  saved: (n: number) => string;
  nothingToSave: string;
  confirmAll: string;
  confirmAllDialog: {
    title: string;
    lead: string;
    count: (n: number) => string;
    nothing: string;
    confirm: string;
    working: string;
    cancel: string;
    done: (n: number) => string;
  };
  publish: string;
  publishDialog: {
    title: string;
    lead: string;
    complete: (n: number) => string;
    incomplete: (n: number) => string;
    incompleteBlock: string;
    unsavedBlock: string;
    families: string;
    confirm: string;
    working: string;
    cancel: string;
    done: string;
  };
  published: {
    banner: (by: string, at: string) => string;
    bannerNoWho: (at: string) => string;
    readOnly: string;
    recall: string;
    recalled: string;
    reopened: (by: string, reason: string) => string;
  };
  recallDialog: {
    title: string;
    lead: string;
    reason: string;
    placeholder: string;
    tooShort: string;
    confirm: string;
    working: string;
    cancel: string;
  };
  cellDialog: {
    title: (name: string, component: string) => string;
    lead: string;
    readOnlyLead: string;
    calculated: string;
    keptNow: string;
    nothingKept: string;
    cannotCalculate: string;
    confirm: string;
    confirmHint: string;
    overrideHeading: string;
    value: string;
    reason: string;
    reasonPlaceholder: string;
    reasonNeeded: string;
    valueNeeded: string;
    override: string;
    clear: string;
    cancel: string;
    working: string;
    done: string;
  };
  actionFailed: string;
  offlineWrite: string;
}

export const internalEn: InternalStrings = {
  title: 'Internal assessment',
  lead: 'Attendance and homework marks are worked out from the registers. Confirm them or use your own figure with a reason, type the activity marks, then publish to parents.',
  backToPlanner: 'Exam planner',
  schemesLink: 'Assessment schemes',
  year: 'Academic year',
  term: 'Term',
  klass: 'Class',
  section: 'Section',
  subject: 'Subject',
  failed: 'The internal assessment could not be loaded.',
  offline: 'You are offline. The sheet shows once the connection is back.',
  offlineWrites: 'You are offline: confirming, saving and publishing are off until the connection is back.',
  refresh: 'Refresh',
  noTerms: (year) => `No terms are set up for ${year}`,
  noTermsLead: 'Internal marks belong to a term. Add the year’s terms in the exam planner first.',
  noSections: 'No sections to show',
  noSectionsLead: 'Add a class with a section under Settings, then come back.',
  noSubjects: 'This class takes no subjects',
  noSubjectsLead: 'Add subjects to the class under Settings, then come back.',
  noScheme: 'This class has no assessment scheme for the term yet',
  noSchemeLead: 'Set the parts of the term’s marks first. Internal marks are worked out from the scheme.',
  openSchemes: 'Set up the scheme',
  noRows: 'No children in this section.',
  readerNote: 'You can read these marks. Changing them needs write access to exams and grading.',
  notYourSection: 'This is not one of your sections, so you cannot open it.',
  forSheet: (section, subject, term) => `${section} · ${subject} · ${term}`,
  window: (from, to) => `Counted from ${from} to ${to}`,
  fromExams: (labels) => `${labels} comes from exam marks and is not entered here.`,
  columns: { roll: 'Adm. no', student: 'Child', total: 'Total' },
  outOf: (max) => `out of ${max}`,
  rule: {
    bands: 'by bands of attendance',
    proportional: 'by share of days present',
    completion: 'by share handed in',
    average: 'by average of homework marks',
  },
  statuses: { entering: 'Entering', published: 'Published' },
  unsaved: 'Unsaved',
  unsavedCount: (n) => (n === 1 ? '1 unsaved mark' : `${n} unsaved marks`),
  readOnlyRow: 'read-only',
  manualLabel: (name, component) => `${component} for ${name}`,
  overMax: (max) => `At most ${max}.`,
  notNumber: 'Type a number.',
  proposed: 'proposed',
  proposedTitle: 'Worked out from the register. Not kept until you confirm it.',
  cannotCalculate: 'cannot be worked out',
  kept: 'kept',
  overridden: 'your figure',
  changedSince: 'changed since',
  changedSinceTitle: 'The register or homework changed after this mark was kept.',
  notKept: 'not kept',
  complete: 'Complete',
  incomplete: 'Marks to keep',
  inputs: {
    attendance: (present, marked, pct) => `${present} of ${marked} days${pct === null ? '' : ` (${pct}%)`}`,
    handedIn: (handed, set) => `${handed} of ${set} handed in`,
    average: (pct, scored) => `average ${pct}% over ${scored} scored`,
  },
  openCell: (name, component) => `${component} for ${name}: confirm or override`,
  save: 'Save marks',
  saving: 'Saving…',
  saved: (n) => (n === 1 ? '1 mark saved.' : `${n} marks saved.`),
  nothingToSave: 'Nothing has changed.',
  confirmAll: 'Confirm all calculated',
  confirmAllDialog: {
    title: 'Confirm all calculated marks?',
    lead: 'Every figure worked out from the registers is kept as it stands, with the days or homework it came from. Marks you have already kept or overridden are left alone.',
    count: (n) => (n === 1 ? '1 mark will be kept.' : `${n} marks will be kept.`),
    nothing: 'There is nothing left to confirm.',
    confirm: 'Confirm all',
    working: 'Confirming…',
    cancel: 'Cancel',
    done: (n) => (n === 1 ? '1 calculated mark kept.' : `${n} calculated marks kept.`),
  },
  publish: 'Publish to parents',
  publishDialog: {
    title: 'Publish internal marks?',
    lead: 'Every child’s internal marks go to their family.',
    complete: (n) => `${n} complete`,
    incomplete: (n) => `${n} with marks still to keep`,
    incompleteBlock: 'Keep every mark first: confirm, override or type it, for every child.',
    unsavedBlock: 'Save the marks you typed first.',
    families: 'Families will see the marks as soon as you publish. You can recall them later, with a reason.',
    confirm: 'Publish',
    working: 'Publishing…',
    cancel: 'Cancel',
    done: 'Published to parents.',
  },
  published: {
    banner: (by, at) => `Published by ${by} on ${at}.`,
    bannerNoWho: (at) => `Published on ${at}.`,
    readOnly: 'These marks are read-only while they are published.',
    recall: 'Recall to fix',
    recalled: 'Recalled. You can change the marks again.',
    reopened: (by, reason) => `Recalled by ${by}: ${reason}`,
  },
  recallDialog: {
    title: 'Recall these marks?',
    lead: 'Families stop seeing them until you publish again. The reason is kept in the audit trail.',
    reason: 'Why',
    placeholder: 'For example Homework for July was entered late',
    tooShort: 'Give a reason of at least three letters.',
    confirm: 'Recall',
    working: 'Recalling…',
    cancel: 'Cancel',
  },
  cellDialog: {
    title: (name, component) => `${component}: ${name}`,
    lead: 'Keep the figure worked out from the register, or use your own with a reason.',
    readOnlyLead: 'You can read this mark but not change it.',
    calculated: 'Worked out',
    keptNow: 'Kept now',
    nothingKept: 'Nothing kept yet',
    cannotCalculate: 'It cannot be worked out for this child.',
    confirm: 'Confirm',
    confirmHint: 'Keeps the worked-out figure with the days or homework it came from.',
    overrideHeading: 'Or use your own figure',
    value: 'Marks',
    reason: 'Reason',
    reasonPlaceholder: 'For example Medical leave for two weeks in July',
    reasonNeeded: 'An override needs a reason.',
    valueNeeded: 'Type the marks to use.',
    override: 'Override',
    clear: 'Clear',
    cancel: 'Cancel',
    working: 'Saving…',
    done: 'Mark kept.',
  },
  actionFailed: 'That did not work. Nothing was changed.',
  offlineWrite: 'You are offline. Nothing was saved.',
};

export const internalHi: InternalStrings = {
  title: 'आंतरिक मूल्यांकन',
  lead: 'उपस्थिति और गृहकार्य के अंक रजिस्टर से निकाले जाते हैं। उन्हें पक्का करें या कारण के साथ अपना अंक दें, गतिविधि के अंक भरें, फिर अभिभावकों के लिए प्रकाशित करें।',
  backToPlanner: 'परीक्षा योजना',
  schemesLink: 'मूल्यांकन योजनाएँ',
  year: 'शैक्षणिक वर्ष',
  term: 'सत्र',
  klass: 'कक्षा',
  section: 'अनुभाग',
  subject: 'विषय',
  failed: 'आंतरिक मूल्यांकन लोड नहीं हो सका।',
  offline: 'आप ऑफ़लाइन हैं। कनेक्शन लौटने पर शीट दिखेगी।',
  offlineWrites: 'आप ऑफ़लाइन हैं: कनेक्शन लौटने तक पक्का करना, सहेजना और प्रकाशित करना बंद है।',
  refresh: 'ताज़ा करें',
  noTerms: (year) => `${year} के लिए कोई सत्र नहीं बना है`,
  noTermsLead: 'आंतरिक अंक किसी सत्र के होते हैं। पहले परीक्षा योजना में वर्ष के सत्र जोड़ें।',
  noSections: 'दिखाने के लिए कोई अनुभाग नहीं',
  noSectionsLead: 'सेटिंग्स में अनुभाग वाली कक्षा जोड़ें, फिर लौटें।',
  noSubjects: 'इस कक्षा में कोई विषय नहीं है',
  noSubjectsLead: 'सेटिंग्स में कक्षा में विषय जोड़ें, फिर लौटें।',
  noScheme: 'इस कक्षा की इस सत्र के लिए अभी कोई मूल्यांकन योजना नहीं है',
  noSchemeLead: 'पहले सत्र के अंकों के हिस्से तय करें। आंतरिक अंक योजना से निकाले जाते हैं।',
  openSchemes: 'योजना बनाएँ',
  noRows: 'इस अनुभाग में कोई बच्चा नहीं।',
  readerNote: 'आप ये अंक पढ़ सकते हैं। बदलने के लिए परीक्षा और ग्रेडिंग में लिखने की पहुँच चाहिए।',
  notYourSection: 'यह आपके अनुभागों में से नहीं है, इसलिए खुल नहीं सकता।',
  forSheet: (section, subject, term) => `${section} · ${subject} · ${term}`,
  window: (from, to) => `${from} से ${to} तक गिना गया`,
  fromExams: (labels) => `${labels} परीक्षा के अंकों से आता है, यहाँ नहीं भरा जाता।`,
  columns: { roll: 'प्रवेश सं.', student: 'बच्चा', total: 'कुल' },
  outOf: (max) => `${max} में से`,
  rule: {
    bands: 'उपस्थिति के स्तर से',
    proportional: 'उपस्थित दिनों के अनुपात से',
    completion: 'जमा किए गए के अनुपात से',
    average: 'गृहकार्य अंकों के औसत से',
  },
  statuses: { entering: 'भरे जा रहे हैं', published: 'प्रकाशित' },
  unsaved: 'सहेजा नहीं',
  unsavedCount: (n) => `${n} अंक सहेजे नहीं गए`,
  readOnlyRow: 'केवल पढ़ने के लिए',
  manualLabel: (name, component) => `${name} के लिए ${component}`,
  overMax: (max) => `अधिकतम ${max}।`,
  notNumber: 'संख्या लिखें।',
  proposed: 'प्रस्तावित',
  proposedTitle: 'रजिस्टर से निकाला गया। पक्का करने तक रखा नहीं गया।',
  cannotCalculate: 'निकाला नहीं जा सकता',
  kept: 'रखा गया',
  overridden: 'आपका अंक',
  changedSince: 'बाद में बदला',
  changedSinceTitle: 'अंक रखे जाने के बाद रजिस्टर या गृहकार्य बदल गया।',
  notKept: 'रखा नहीं गया',
  complete: 'पूरा',
  incomplete: 'रखने को अंक बाकी',
  inputs: {
    attendance: (present, marked, pct) => `${marked} में से ${present} दिन${pct === null ? '' : ` (${pct}%)`}`,
    handedIn: (handed, set) => `${set} में से ${handed} जमा`,
    average: (pct, scored) => `${scored} जाँचे गए पर औसत ${pct}%`,
  },
  openCell: (name, component) => `${name} का ${component}: पक्का करें या बदलें`,
  save: 'अंक सहेजें',
  saving: 'सहेज रहे हैं…',
  saved: (n) => `${n} अंक सहेजे गए।`,
  nothingToSave: 'कुछ बदला नहीं है।',
  confirmAll: 'सभी निकाले गए अंक पक्का करें',
  confirmAllDialog: {
    title: 'सभी निकाले गए अंक पक्का करें?',
    lead: 'रजिस्टर से निकाला हर अंक, उन दिनों या गृहकार्य के साथ जिनसे वह बना, जैसा है वैसा रखा जाएगा। जो अंक पहले रखे या बदले जा चुके हैं, वे छुए नहीं जाएँगे।',
    count: (n) => `${n} अंक रखे जाएँगे।`,
    nothing: 'पक्का करने को कुछ बाकी नहीं है।',
    confirm: 'सब पक्का करें',
    working: 'पक्का हो रहा है…',
    cancel: 'रद्द करें',
    done: (n) => `${n} निकाले गए अंक रखे गए।`,
  },
  publish: 'अभिभावकों के लिए प्रकाशित करें',
  publishDialog: {
    title: 'आंतरिक अंक प्रकाशित करें?',
    lead: 'हर बच्चे के आंतरिक अंक उसके परिवार तक जाएँगे।',
    complete: (n) => `${n} पूरे`,
    incomplete: (n) => `${n} में रखने को अंक बाकी`,
    incompleteBlock: 'पहले हर बच्चे का हर अंक रखें: पक्का करें, बदलें या भरें।',
    unsavedBlock: 'पहले भरे हुए अंक सहेजें।',
    families: 'प्रकाशित करते ही परिवार अंक देख सकेंगे। बाद में कारण देकर उन्हें वापस ले सकते हैं।',
    confirm: 'प्रकाशित करें',
    working: 'प्रकाशित हो रहा है…',
    cancel: 'रद्द करें',
    done: 'अभिभावकों के लिए प्रकाशित हुआ।',
  },
  published: {
    banner: (by, at) => `${by} ने ${at} को प्रकाशित किया।`,
    bannerNoWho: (at) => `${at} को प्रकाशित।`,
    readOnly: 'प्रकाशित रहने तक ये अंक केवल पढ़ने के लिए हैं।',
    recall: 'सुधारने के लिए वापस लें',
    recalled: 'वापस ले लिया। अब आप अंक बदल सकते हैं।',
    reopened: (by, reason) => `${by} ने वापस लिया: ${reason}`,
  },
  recallDialog: {
    title: 'ये अंक वापस लें?',
    lead: 'दोबारा प्रकाशित करने तक परिवार इन्हें नहीं देखेंगे। कारण ऑडिट में रखा जाता है।',
    reason: 'क्यों',
    placeholder: 'जैसे जुलाई का गृहकार्य देर से दर्ज हुआ',
    tooShort: 'कम से कम तीन अक्षर का कारण दें।',
    confirm: 'वापस लें',
    working: 'वापस ले रहे हैं…',
    cancel: 'रद्द करें',
  },
  cellDialog: {
    title: (name, component) => `${component}: ${name}`,
    lead: 'रजिस्टर से निकला अंक रखें, या कारण के साथ अपना अंक दें।',
    readOnlyLead: 'आप यह अंक पढ़ सकते हैं, बदल नहीं सकते।',
    calculated: 'निकाला गया',
    keptNow: 'अभी रखा है',
    nothingKept: 'अभी कुछ रखा नहीं',
    cannotCalculate: 'इस बच्चे के लिए निकाला नहीं जा सकता।',
    confirm: 'पक्का करें',
    confirmHint: 'निकाला गया अंक, उन दिनों या गृहकार्य के साथ जिनसे वह बना, रखता है।',
    overrideHeading: 'या अपना अंक दें',
    value: 'अंक',
    reason: 'कारण',
    reasonPlaceholder: 'जैसे जुलाई में दो सप्ताह की चिकित्सा छुट्टी',
    reasonNeeded: 'बदलने के लिए कारण चाहिए।',
    valueNeeded: 'इस्तेमाल करने के अंक लिखें।',
    override: 'बदलें',
    clear: 'हटाएँ',
    cancel: 'रद्द करें',
    working: 'सहेज रहे हैं…',
    done: 'अंक रखा गया।',
  },
  actionFailed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
  offlineWrite: 'आप ऑफ़लाइन हैं। कुछ सहेजा नहीं गया।',
};
