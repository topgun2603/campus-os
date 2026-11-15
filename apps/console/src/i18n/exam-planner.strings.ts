/** The exam planner (S4-WEB-102). Its own file, so these words sit together. */
export type PlannerKind = 'unit_test' | 'periodic_test' | 'half_yearly' | 'annual' | 'pre_board' | 'other';

export interface PlannerStrings {
  title: string;
  lead: string;
  studio: string;
  assessmentSchemes: string;
  internalAssessment: string;
  year: string;
  term: string;
  allTerms: string;
  newExam: string;
  campus: string;
  failed: string;
  offline: string;
  offlineWrites: string;
  refresh: string;
  noPlans: (year: string) => string;
  noPlansLead: string;
  noPlansReader: string;
  noTerms: (year: string) => string;
  noTermsLead: string;
  noTermsAsk: string;
  addTerms: string;
  kinds: Record<PlannerKind, string>;
  window: (from: string, to: string) => string;
  wholeYear: string;
  noClasses: string;
  progress: {
    dated: (x: number, y: number) => string;
    published: (x: number, y: number) => string;
    submitted: (n: number) => string;
    marksPublished: (n: number) => string;
  };
  openSheet: (className: string) => string;
  marks: string;
  openMarks: (className: string) => string;
  newDialog: {
    title: string;
    lead: string;
    kind: string;
    name: string;
    namePlaceholder: string;
    from: string;
    to: string;
    pickDay: string;
    classes: string;
    selectAll: string;
    clearAll: string;
    noClassesFound: (year: string) => string;
    defaults: string;
    totalMarks: string;
    duration: string;
    passMarks: string;
    save: string;
    created: (name: string) => string;
  };
  termsDialog: {
    title: string;
    lead: string;
    name: string;
    namePlaceholder: string;
    first: string;
    last: string;
    addRow: string;
    removeRow: string;
    save: string;
    added: (n: number) => string;
  };
  sheet: {
    title: (cls: string, exam: string) => string;
    lead: (from: string, to: string) => string;
    subject: string;
    date: string;
    time: string;
    duration: string;
    maxMarks: string;
    passMarks: string;
    status: string;
    pickDay: string;
    clearDay: string;
    clash: (days: string) => string;
    remove: string;
    removeLabel: (subject: string) => string;
    studioLink: string;
    empty: string;
    save: string;
    saved: string;
    publish: string;
    publishing: string;
    nothingChanged: string;
    close: string;
    cancel: string;
    saving: string;
    loadFailed: string;
    retry: string;
    noPermission: string;
    readOnly: string;
    confirmTitle: string;
    confirmBody: string;
    confirmYes: string;
    confirmNo: string;
    published: string;
    dropped: string;
    badNumber: (subject: string) => string;
    passOverMax: (subject: string) => string;
  };
  statuses: { draft: string; published: string; entering: string; handedIn: string; marksPublished: string };
  problems: {
    name: string;
    classes: string;
    window: string;
    order: string;
    termName: string;
    termDays: string;
    campus: string;
    number: string;
  };
  actionFailed: string;
  offlineWrite: string;
}

export const plannerEn: PlannerStrings = {
  title: 'Exams',
  lead: 'Plan an exam for many classes at once, set each class a date sheet, and see how far it has got.',
  studio: 'AI Exam Studio',
  assessmentSchemes: 'Assessment schemes',
  internalAssessment: 'Internal assessment',
  year: 'Academic year',
  term: 'Term',
  allTerms: 'All terms',
  newExam: 'New exam',
  campus: 'Campus',
  failed: 'The exams could not be read.',
  offline: 'You are offline, so the exams cannot be read right now.',
  offlineWrites: 'You are offline. You can read, but nothing can be changed until you are back.',
  refresh: 'Refresh',
  noPlans: (year) => `No exams planned for ${year} yet`,
  noPlansLead: 'Create one exam for as many classes as you like. Each class then gets its own date sheet.',
  noPlansReader: 'Nothing has been planned for this selection. The exams office adds them here.',
  noTerms: (year) => `No terms set for ${year}`,
  noTermsLead: 'Exams sit inside a term. Add this campus’s terms for the year, then plan the exams.',
  noTermsAsk: 'Ask the principal to add the terms for this year.',
  addTerms: 'Add terms',
  kinds: {
    unit_test: 'Unit test',
    periodic_test: 'Periodic test',
    half_yearly: 'Half-yearly',
    annual: 'Annual',
    pre_board: 'Pre-board',
    other: 'Other',
  },
  window: (from, to) => `${from} to ${to}`,
  wholeYear: 'No term',
  noClasses: 'No classes yet',
  progress: {
    dated: (x, y) => `${x} of ${y} papers dated`,
    published: (x, y) => `${x} of ${y} published`,
    submitted: (n) => `${n} handed in`,
    marksPublished: (n) => `${n} marks published`,
  },
  openSheet: (cls) => `Date sheet for ${cls}`,
  marks: 'Marks',
  openMarks: (cls) => `Enter marks for ${cls}`,
  newDialog: {
    title: 'New exam',
    lead: 'One exam, planned for every class you tick. Papers and dates come next, class by class.',
    kind: 'Kind',
    name: 'Name',
    namePlaceholder: 'Half-yearly 2026',
    from: 'First day',
    to: 'Last day',
    pickDay: 'Pick a day',
    classes: 'Classes',
    selectAll: 'Select all',
    clearAll: 'Clear',
    noClassesFound: (year) => `No classes are set up for ${year}.`,
    defaults: 'Defaults for each paper (optional)',
    totalMarks: 'Maximum marks',
    duration: 'Minutes',
    passMarks: 'Pass marks',
    save: 'Create exam',
    created: (name) => `${name} is planned.`,
  },
  termsDialog: {
    title: 'Add terms',
    lead: 'The terms this campus runs in the year. The dates are optional and can be set later.',
    name: 'Term name',
    namePlaceholder: 'Term 1',
    first: 'First day',
    last: 'Last day',
    addRow: 'Another term',
    removeRow: 'Remove term',
    save: 'Add terms',
    added: (n) => (n === 1 ? 'One term added.' : `${n} terms added.`),
  },
  sheet: {
    title: (cls, exam) => `${cls} · ${exam}`,
    lead: (from, to) => `The exam runs ${from} to ${to}. Changes are saved together or not at all.`,
    subject: 'Subject',
    date: 'Date',
    time: 'Starts',
    duration: 'Minutes',
    maxMarks: 'Max marks',
    passMarks: 'Pass marks',
    status: 'Status',
    pickDay: 'Pick a day',
    clearDay: 'No day',
    clash: (days) => `Two subjects sit on the same day: ${days}.`,
    remove: 'Remove subject',
    removeLabel: (s) => `Remove ${s} from the date sheet`,
    studioLink: 'Open in Studio',
    empty: 'No papers on this date sheet yet.',
    save: 'Save changes',
    saved: 'Date sheet saved.',
    publish: 'Publish date sheet',
    publishing: 'Publishing...',
    nothingChanged: 'Nothing has changed yet.',
    close: 'Close',
    cancel: 'Cancel',
    saving: 'Saving...',
    loadFailed: 'The date sheet could not be read.',
    retry: 'Try again',
    noPermission: 'You do not have access to this date sheet.',
    readOnly: 'You can read this date sheet but not change it.',
    confirmTitle: 'Publish this date sheet?',
    confirmBody:
      'Marks can then be entered for every paper on it, and each paper’s maximum marks and duration become fixed. Dates and pass marks can still be changed until marks are handed in.',
    confirmYes: 'Publish',
    confirmNo: 'Not yet',
    published: 'Date sheet published. Marks can now be entered.',
    dropped: 'Removed',
    badNumber: (s) => `${s}: marks and minutes must be whole numbers above zero.`,
    passOverMax: (s) => `${s}: the pass mark cannot be above the maximum.`,
  },
  statuses: {
    draft: 'Draft',
    published: 'Published',
    entering: 'Marks entering',
    handedIn: 'Marks handed in',
    marksPublished: 'Marks published',
  },
  problems: {
    name: 'Give the exam a name.',
    classes: 'Tick at least one class.',
    window: 'Pick the first and last day.',
    order: 'The last day cannot be before the first.',
    termName: 'Give every term a name.',
    termDays: 'A term’s last day cannot be before its first.',
    campus: 'Pick the campus.',
    number: 'Marks and minutes must be whole numbers above zero.',
  },
  actionFailed: 'That did not work. Nothing was changed.',
  offlineWrite: 'You are offline. Nothing was changed.',
};

export const plannerHi: PlannerStrings = {
  title: 'परीक्षाएँ',
  lead: 'कई कक्षाओं की परीक्षा एक साथ बनाएँ, हर कक्षा की डेट शीट तय करें और देखें कि काम कहाँ तक पहुँचा।',
  studio: 'AI परीक्षा स्टूडियो',
  assessmentSchemes: 'मूल्यांकन योजनाएँ',
  internalAssessment: 'आंतरिक मूल्यांकन',
  year: 'शैक्षणिक वर्ष',
  term: 'सत्र',
  allTerms: 'सभी सत्र',
  newExam: 'नई परीक्षा',
  campus: 'कैंपस',
  failed: 'परीक्षाएँ पढ़ी नहीं जा सकीं।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए अभी परीक्षाएँ नहीं पढ़ी जा सकतीं।',
  offlineWrites: 'आप ऑफ़लाइन हैं। पढ़ सकते हैं, पर इंटरनेट लौटने तक कुछ बदला नहीं जा सकता।',
  refresh: 'ताज़ा करें',
  noPlans: (year) => `${year} की कोई परीक्षा अभी नहीं बनी`,
  noPlansLead: 'जितनी कक्षाओं के लिए चाहें, एक परीक्षा बनाएँ। फिर हर कक्षा की अपनी डेट शीट होगी।',
  noPlansReader: 'इस चयन में कुछ तय नहीं हुआ है। परीक्षा कार्यालय यहाँ जोड़ता है।',
  noTerms: (year) => `${year} के लिए कोई सत्र नहीं है`,
  noTermsLead: 'परीक्षाएँ एक सत्र के भीतर होती हैं। इस कैंपस के सत्र जोड़ें, फिर परीक्षाएँ बनाएँ।',
  noTermsAsk: 'इस वर्ष के सत्र जोड़ने के लिए प्रधानाचार्य से कहें।',
  addTerms: 'सत्र जोड़ें',
  kinds: {
    unit_test: 'यूनिट टेस्ट',
    periodic_test: 'आवधिक परीक्षा',
    half_yearly: 'अर्धवार्षिक',
    annual: 'वार्षिक',
    pre_board: 'प्री-बोर्ड',
    other: 'अन्य',
  },
  window: (from, to) => `${from} से ${to}`,
  wholeYear: 'कोई सत्र नहीं',
  noClasses: 'अभी कोई कक्षा नहीं',
  progress: {
    dated: (x, y) => `${y} में से ${x} पेपर की तारीख़ तय`,
    published: (x, y) => `${y} में से ${x} प्रकाशित`,
    submitted: (n) => `${n} जमा`,
    marksPublished: (n) => `${n} के अंक प्रकाशित`,
  },
  openSheet: (cls) => `${cls} की डेट शीट`,
  marks: 'अंक',
  openMarks: (cls) => `${cls} के अंक भरें`,
  newDialog: {
    title: 'नई परीक्षा',
    lead: 'एक परीक्षा, हर चुनी कक्षा के लिए। पेपर और तारीख़ें अगले चरण में, कक्षा के अनुसार।',
    kind: 'प्रकार',
    name: 'नाम',
    namePlaceholder: 'अर्धवार्षिक 2026',
    from: 'पहला दिन',
    to: 'अंतिम दिन',
    pickDay: 'दिन चुनें',
    classes: 'कक्षाएँ',
    selectAll: 'सभी चुनें',
    clearAll: 'हटाएँ',
    noClassesFound: (year) => `${year} के लिए कोई कक्षा नहीं बनी है।`,
    defaults: 'हर पेपर के लिए शुरुआती मान (वैकल्पिक)',
    totalMarks: 'अधिकतम अंक',
    duration: 'मिनट',
    passMarks: 'उत्तीर्ण अंक',
    save: 'परीक्षा बनाएँ',
    created: (name) => `${name} तय हो गई।`,
  },
  termsDialog: {
    title: 'सत्र जोड़ें',
    lead: 'इस वर्ष में कैंपस के सत्र। तारीख़ें वैकल्पिक हैं और बाद में भी तय हो सकती हैं।',
    name: 'सत्र का नाम',
    namePlaceholder: 'सत्र 1',
    first: 'पहला दिन',
    last: 'अंतिम दिन',
    addRow: 'एक और सत्र',
    removeRow: 'सत्र हटाएँ',
    save: 'सत्र जोड़ें',
    added: (n) => `${n} सत्र जोड़े गए।`,
  },
  sheet: {
    title: (cls, exam) => `${cls} · ${exam}`,
    lead: (from, to) => `परीक्षा ${from} से ${to} तक है। बदलाव एक साथ सहेजे जाते हैं या बिल्कुल नहीं।`,
    subject: 'विषय',
    date: 'तारीख़',
    time: 'शुरू',
    duration: 'मिनट',
    maxMarks: 'अधिकतम अंक',
    passMarks: 'उत्तीर्ण अंक',
    status: 'स्थिति',
    pickDay: 'दिन चुनें',
    clearDay: 'कोई दिन नहीं',
    clash: (days) => `एक ही दिन दो विषय हैं: ${days}।`,
    remove: 'विषय हटाएँ',
    removeLabel: (s) => `${s} को डेट शीट से हटाएँ`,
    studioLink: 'स्टूडियो में खोलें',
    empty: 'इस डेट शीट पर अभी कोई पेपर नहीं।',
    save: 'बदलाव सहेजें',
    saved: 'डेट शीट सहेजी गई।',
    publish: 'डेट शीट प्रकाशित करें',
    publishing: 'प्रकाशित हो रही है...',
    nothingChanged: 'अभी कुछ बदला नहीं है।',
    close: 'बंद करें',
    cancel: 'रद्द करें',
    saving: 'सहेज रहे हैं...',
    loadFailed: 'डेट शीट पढ़ी नहीं जा सकी।',
    retry: 'फिर कोशिश करें',
    noPermission: 'आपको इस डेट शीट तक पहुँच नहीं है।',
    readOnly: 'आप यह डेट शीट पढ़ सकते हैं, बदल नहीं सकते।',
    confirmTitle: 'यह डेट शीट प्रकाशित करें?',
    confirmBody:
      'इसके बाद हर पेपर के अंक भरे जा सकेंगे और हर पेपर के अधिकतम अंक व अवधि तय हो जाएँगे। अंक जमा होने तक तारीख़ और उत्तीर्ण अंक बदले जा सकते हैं।',
    confirmYes: 'प्रकाशित करें',
    confirmNo: 'अभी नहीं',
    published: 'डेट शीट प्रकाशित हुई। अब अंक भरे जा सकते हैं।',
    dropped: 'हटाया गया',
    badNumber: (s) => `${s}: अंक और मिनट शून्य से बड़ी पूर्ण संख्या होने चाहिए।`,
    passOverMax: (s) => `${s}: उत्तीर्ण अंक अधिकतम से ज़्यादा नहीं हो सकते।`,
  },
  statuses: {
    draft: 'मसौदा',
    published: 'प्रकाशित',
    entering: 'अंक भरे जा रहे हैं',
    handedIn: 'अंक जमा',
    marksPublished: 'अंक प्रकाशित',
  },
  problems: {
    name: 'परीक्षा का नाम दें।',
    classes: 'कम से कम एक कक्षा चुनें।',
    window: 'पहला और अंतिम दिन चुनें।',
    order: 'अंतिम दिन पहले दिन से पहले नहीं हो सकता।',
    termName: 'हर सत्र को नाम दें।',
    termDays: 'सत्र का अंतिम दिन पहले दिन से पहले नहीं हो सकता।',
    campus: 'कैंपस चुनें।',
    number: 'अंक और मिनट शून्य से बड़ी पूर्ण संख्या होने चाहिए।',
  },
  actionFailed: 'यह नहीं हो सका। कुछ भी बदला नहीं गया।',
  offlineWrite: 'आप ऑफ़लाइन हैं। कुछ भी बदला नहीं गया।',
};
