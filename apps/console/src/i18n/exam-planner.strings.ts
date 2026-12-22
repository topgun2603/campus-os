/** The exam planner (S4-WEB-102). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export type PlannerKind = 'unit_test' | 'periodic_test' | 'quarterly' | 'half_yearly' | 'annual' | 'pre_board' | 'other';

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
  /** The closed exam's summary: how many classes sit it (S4-WEB-134). */
  classCount: (n: number) => string;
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
    kindHint: string;
    term: string;
    termHint: string;
    mismatch: (kind: string, term: string) => string;
    autoName: (kind: string, year: string) => string;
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
    /** An optional subject's paper (S4-API-120). */
    optionalNotHeld: string;
    optionalHeld: string;
    optionalHint: string;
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
    quarterly: 'Quarterly',
    half_yearly: 'Half-yearly',
    annual: 'Annual',
    pre_board: 'Pre-board',
    other: 'Other',
  },
  window: (from, to) => `${from} to ${to}`,
  wholeYear: 'No term',
  noClasses: 'No classes yet',
  classCount: (n) => (n === 1 ? '1 class' : `${n} classes`),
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
    kind: 'Type of exam',
    kindHint: 'Decides which row of the report card the marks fill.',
    term: 'Report card term',
    termHint: 'The term whose report card these marks go on.',
    mismatch: (kind, term) => `This is a ${kind} exam under the ${term} term: its marks will go on the ${term} report card. Check that is what you want.`,
    autoName: (kind, year) => `${kind} ${year}`,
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
    optionalNotHeld: 'Optional · not held without a day',
    optionalHeld: 'Optional · held on this day',
    optionalHint: 'Leave it without a day if the school is not holding this exam: the date sheet publishes without it and no marks are asked for.',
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
    quarterly: 'त्रैमासिक',
    half_yearly: 'अर्धवार्षिक',
    annual: 'वार्षिक',
    pre_board: 'प्री-बोर्ड',
    other: 'अन्य',
  },
  window: (from, to) => `${from} से ${to}`,
  wholeYear: 'कोई सत्र नहीं',
  noClasses: 'अभी कोई कक्षा नहीं',
  classCount: (n) => (n === 1 ? '1 कक्षा' : `${n} कक्षाएँ`),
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
    kind: 'परीक्षा का प्रकार',
    kindHint: 'तय करता है कि अंक रिपोर्ट कार्ड की किस पंक्ति में जाएँगे।',
    term: 'रिपोर्ट कार्ड का सत्र',
    termHint: 'वह सत्र जिसके रिपोर्ट कार्ड पर ये अंक जाएँगे।',
    mismatch: (kind, term) => `यह ${kind} परीक्षा ${term} सत्र में है: इसके अंक ${term} के रिपोर्ट कार्ड पर जाएँगे। जाँच लें कि यही चाहिए।`,
    autoName: (kind, year) => `${kind} ${year}`,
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
    optionalNotHeld: 'वैकल्पिक · बिना दिन के नहीं होगा',
    optionalHeld: 'वैकल्पिक · इस दिन होगा',
    optionalHint: 'अगर स्कूल यह परीक्षा नहीं ले रहा तो इसे बिना दिन छोड़ दें: डेट शीट इसके बिना प्रकाशित होगी और अंक नहीं माँगे जाएँगे।',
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

export const plannerTa: TamilOf<PlannerStrings> = {
  title: 'தேர்வுகள்',
  lead: 'பல வகுப்புகளுக்கு ஒரே நேரத்தில் தேர்வைத் திட்டமிடுங்கள், ஒவ்வொரு வகுப்புக்கும் தேர்வு அட்டவணை அமையுங்கள், அது எவ்வளவு முன்னேறியுள்ளது என்று பாருங்கள்.',
  studio: 'AI தேர்வு ஸ்டுடியோ',
  assessmentSchemes: 'மதிப்பீட்டுத் திட்டங்கள்',
  internalAssessment: 'உள் மதிப்பீடு',
  year: 'கல்வியாண்டு',
  term: 'பருவம்',
  allTerms: 'அனைத்துப் பருவங்களும்',
  newExam: 'புதிய தேர்வு',
  campus: 'வளாகம்',
  failed: 'தேர்வுகளைப் படிக்க முடியவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே இப்போது தேர்வுகளைப் படிக்க முடியாது.',
  offlineWrites: 'இணைப்பு இல்லை. படிக்கலாம், ஆனால் மீண்டும் இணையும் வரை எதையும் மாற்ற முடியாது.',
  refresh: 'புதுப்பி',
  noPlans: (year) => `${year}-க்கு இன்னும் தேர்வு எதுவும் திட்டமிடப்படவில்லை`,
  noPlansLead: 'விரும்பும் அளவு வகுப்புகளுக்கு ஒரே தேர்வை உருவாக்குங்கள். பிறகு ஒவ்வொரு வகுப்புக்கும் தனி தேர்வு அட்டவணை கிடைக்கும்.',
  noPlansReader: 'நீங்கள் தேர்ந்தெடுத்தவற்றுக்கு எதுவும் திட்டமிடப்படவில்லை. தேர்வு அலுவலகம் இவற்றை இங்கே சேர்க்கும்.',
  noTerms: (year) => `${year}-க்குப் பருவங்கள் அமைக்கப்படவில்லை`,
  noTermsLead: 'தேர்வுகள் ஒரு பருவத்துக்குள் நடக்கும். இந்த வளாகத்தின் இந்த ஆண்டுப் பருவங்களைச் சேர்த்து, பிறகு தேர்வுகளைத் திட்டமிடுங்கள்.',
  noTermsAsk: 'இந்த ஆண்டின் பருவங்களைச் சேர்க்க முதல்வரிடம் கேட்கவும்.',
  addTerms: 'பருவங்களைச் சேர்',
  kinds: {
    unit_test: 'அலகுத் தேர்வு',
    periodic_test: 'காலமுறைத் தேர்வு',
    quarterly: 'காலாண்டு',
    half_yearly: 'அரையாண்டு',
    annual: 'ஆண்டு இறுதி',
    pre_board: 'முன்-பொதுத்தேர்வு',
    other: 'பிற',
  },
  window: (from, to) => `${from} முதல் ${to} வரை`,
  wholeYear: 'பருவம் இல்லை',
  noClasses: 'இன்னும் வகுப்புகள் இல்லை',
  classCount: (n) => `${n} வகுப்புகள்`,
  progress: {
    dated: (x, y) => `${y} தாள்களில் ${x}-க்குத் தேதி இடப்பட்டது`,
    published: (x, y) => `${y}-இல் ${x} வெளியிடப்பட்டது`,
    submitted: (n) => `${n} சமர்ப்பிக்கப்பட்டது`,
    marksPublished: (n) => `${n} மதிப்பெண்கள் வெளியிடப்பட்டன`,
  },
  openSheet: (cls) => `${cls}-இன் தேர்வு அட்டவணை`,
  marks: 'மதிப்பெண்கள்',
  openMarks: (cls) => `${cls}-க்கு மதிப்பெண்களை உள்ளிடுக`,
  newDialog: {
    title: 'புதிய தேர்வு',
    lead: 'ஒரே தேர்வு, நீங்கள் தேர்ந்தெடுக்கும் ஒவ்வொரு வகுப்புக்கும். தாள்களும் தேதிகளும் அடுத்து, வகுப்பு வாரியாக.',
    kind: 'வகை',
    name: 'பெயர்',
    namePlaceholder: 'அரையாண்டு 2026',
    from: 'முதல் நாள்',
    to: 'கடைசி நாள்',
    pickDay: 'நாளைத் தேர்ந்தெடு',
    classes: 'வகுப்புகள்',
    selectAll: 'அனைத்தையும் தேர்ந்தெடு',
    clearAll: 'அழி',
    noClassesFound: (year) => `${year}-க்கு வகுப்புகள் எதுவும் அமைக்கப்படவில்லை.`,
    defaults: 'ஒவ்வொரு தாளுக்குமான இயல்பு மதிப்புகள் (விருப்பத்தேர்வு)',
    totalMarks: 'அதிகபட்ச மதிப்பெண்கள்',
    duration: 'நிமிடங்கள்',
    passMarks: 'தேர்ச்சி மதிப்பெண்கள்',
    save: 'தேர்வை உருவாக்கு',
    created: (name) => `${name} திட்டமிடப்பட்டது.`,
  },
  termsDialog: {
    title: 'பருவங்களைச் சேர்',
    lead: 'இந்த வளாகம் இந்த ஆண்டில் நடத்தும் பருவங்கள். தேதிகள் விருப்பத்தேர்வு, பின்னரும் அமைக்கலாம்.',
    name: 'பருவத்தின் பெயர்',
    namePlaceholder: 'பருவம் 1',
    first: 'முதல் நாள்',
    last: 'கடைசி நாள்',
    addRow: 'இன்னொரு பருவம்',
    removeRow: 'பருவத்தை நீக்கு',
    save: 'பருவங்களைச் சேர்',
    added: (n) => (n === 1 ? 'ஒரு பருவம் சேர்க்கப்பட்டது.' : `${n} பருவங்கள் சேர்க்கப்பட்டன.`),
  },
  sheet: {
    title: (cls, exam) => `${cls} · ${exam}`,
    lead: (from, to) => `தேர்வு ${from} முதல் ${to} வரை நடக்கும். மாற்றங்கள் அனைத்தும் ஒன்றாகச் சேமிக்கப்படும், இல்லையெனில் எதுவும் சேமிக்கப்படாது.`,
    subject: 'பாடம்',
    date: 'தேதி',
    time: 'தொடக்கம்',
    duration: 'நிமிடங்கள்',
    maxMarks: 'அதிகபட்ச மதிப்பெண்',
    passMarks: 'தேர்ச்சி மதிப்பெண்',
    status: 'நிலை',
    pickDay: 'நாளைத் தேர்ந்தெடு',
    clearDay: 'நாள் இல்லை',
    clash: (days) => `ஒரே நாளில் இரண்டு பாடங்கள் உள்ளன: ${days}.`,
    remove: 'பாடத்தை நீக்கு',
    removeLabel: (s) => `${s}-ஐ தேர்வு அட்டவணையிலிருந்து நீக்கு`,
    studioLink: 'ஸ்டுடியோவில் திற',
    empty: 'இந்தத் தேர்வு அட்டவணையில் இன்னும் தாள்கள் இல்லை.',
    save: 'மாற்றங்களைச் சேமி',
    saved: 'தேர்வு அட்டவணை சேமிக்கப்பட்டது.',
    publish: 'தேர்வு அட்டவணையை வெளியிடு',
    publishing: 'வெளியிடுகிறது...',
    nothingChanged: 'இன்னும் எதுவும் மாறவில்லை.',
    close: 'மூடு',
    cancel: 'ரத்துசெய்',
    saving: 'சேமிக்கிறது...',
    loadFailed: 'தேர்வு அட்டவணையைப் படிக்க முடியவில்லை.',
    retry: 'மீண்டும் முயலவும்',
    noPermission: 'இந்தத் தேர்வு அட்டவணையை அணுக உங்களுக்கு அனுமதி இல்லை.',
    readOnly: 'இந்தத் தேர்வு அட்டவணையைப் படிக்கலாம், ஆனால் மாற்ற முடியாது.',
    confirmTitle: 'இந்தத் தேர்வு அட்டவணையை வெளியிடவா?',
    confirmBody:
      'அதன் பிறகு இதிலுள்ள ஒவ்வொரு தாளுக்கும் மதிப்பெண்களை உள்ளிடலாம்; ஒவ்வொரு தாளின் அதிகபட்ச மதிப்பெண்ணும் கால அளவும் நிலையாகிவிடும். மதிப்பெண்கள் சமர்ப்பிக்கப்படும் வரை தேதிகளையும் தேர்ச்சி மதிப்பெண்களையும் மாற்றலாம்.',
    confirmYes: 'வெளியிடு',
    confirmNo: 'இப்போது வேண்டாம்',
    published: 'தேர்வு அட்டவணை வெளியிடப்பட்டது. இப்போது மதிப்பெண்களை உள்ளிடலாம்.',
    dropped: 'நீக்கப்பட்டது',
    badNumber: (s) => `${s}: மதிப்பெண்களும் நிமிடங்களும் பூஜ்ஜியத்தை விடப் பெரிய முழு எண்களாக இருக்க வேண்டும்.`,
    passOverMax: (s) => `${s}: தேர்ச்சி மதிப்பெண் அதிகபட்சத்தை விட அதிகமாக இருக்க முடியாது.`,
  },
  statuses: {
    draft: 'வரைவு',
    published: 'வெளியிடப்பட்டது',
    entering: 'மதிப்பெண்கள் உள்ளிடப்படுகின்றன',
    handedIn: 'மதிப்பெண்கள் சமர்ப்பிக்கப்பட்டன',
    marksPublished: 'மதிப்பெண்கள் வெளியிடப்பட்டன',
  },
  problems: {
    name: 'தேர்வுக்கு ஒரு பெயர் இடவும்.',
    classes: 'குறைந்தது ஒரு வகுப்பைத் தேர்ந்தெடுக்கவும்.',
    window: 'முதல் நாளையும் கடைசி நாளையும் தேர்ந்தெடுக்கவும்.',
    order: 'கடைசி நாள் முதல் நாளுக்கு முன் இருக்க முடியாது.',
    termName: 'ஒவ்வொரு பருவத்துக்கும் பெயர் இடவும்.',
    termDays: 'பருவத்தின் கடைசி நாள் அதன் முதல் நாளுக்கு முன் இருக்க முடியாது.',
    campus: 'வளாகத்தைத் தேர்ந்தெடுக்கவும்.',
    number: 'மதிப்பெண்களும் நிமிடங்களும் பூஜ்ஜியத்தை விடப் பெரிய முழு எண்களாக இருக்க வேண்டும்.',
  },
  actionFailed: 'அது நடக்கவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offlineWrite: 'இணைப்பு இல்லை. எதுவும் மாற்றப்படவில்லை.',
};
