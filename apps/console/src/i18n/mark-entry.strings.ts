/** Mark entry (S4-WEB-103). Its own file, so these words sit together. */
export interface MarkEntryStrings {
  title: string;
  lead: string;
  backToPlanner: string;
  forClass: (exam: string, className: string) => string;
  subject: string;
  section: string;
  allSections: string;
  notPublishedYet: string;
  subjectLocked: string;
  failed: string;
  offline: string;
  offlineWrites: string;
  refresh: string;
  noPapers: string;
  noPapersLead: string;
  noExam: string;
  noPermission: string;
  columns: { roll: string; student: string; marks: string; absent: string; remark: string; result: string };
  outOf: (total: number) => string;
  absentLabel: (name: string) => string;
  marksLabel: (name: string) => string;
  remarkLabel: (name: string) => string;
  remarkPlaceholder: string;
  overMax: (total: number) => string;
  notNumber: string;
  unsaved: string;
  readOnlyRow: string;
  noRows: string;
  passed: string;
  failedPaper: string;
  absentChip: string;
  unsavedCount: (n: number) => string;
  save: string;
  saving: string;
  saved: (n: number) => string;
  incomplete: string;
  nothingToSave: string;
  readerNote: string;
  statuses: { entering: string; submitted: string; signed_off: string; published: string };
  publish: string;
  publishDialog: {
    title: string;
    lead: string;
    marked: (n: number) => string;
    absent: (n: number) => string;
    blank: (n: number) => string;
    blankBlock: string;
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
  actionFailed: string;
  offlineWrite: string;
}

export const markEntryEn: MarkEntryStrings = {
  title: 'Mark entry',
  lead: 'Type each child’s marks, press Enter to move down, and save. When every child has a mark or is marked absent, publish to families.',
  backToPlanner: 'Back to the exam planner',
  forClass: (exam, className) => `${exam} · ${className}`,
  subject: 'Subject',
  section: 'Section',
  allSections: 'All sections',
  notPublishedYet: 'not published on the date sheet yet',
  subjectLocked: 'Save or discard your changes before changing the subject.',
  failed: 'The marks could not be read. Nothing was changed.',
  offline: 'You are offline, so the marks cannot be read right now.',
  offlineWrites: 'You are offline. You can read, but marks cannot be saved or published until you are back.',
  refresh: 'Refresh',
  noPapers: 'No paper of this exam is open for marks yet',
  noPapersLead: 'Marks open once the class’s date sheet is published. Publish it in the exam planner, then come back here.',
  noExam: 'Open mark entry from a class in the exam planner.',
  noPermission: 'You do not have access to these marks.',
  columns: { roll: 'Admission no.', student: 'Student', marks: 'Marks', absent: 'Absent', remark: 'Remark', result: 'Result' },
  outOf: (total) => `out of ${total}`,
  absentLabel: (name) => `${name} was absent`,
  marksLabel: (name) => `Marks for ${name}`,
  remarkLabel: (name) => `Remark for ${name}`,
  remarkPlaceholder: 'Optional',
  overMax: (total) => `At most ${total}.`,
  notNumber: 'Numbers only, up to two decimals.',
  unsaved: 'Unsaved',
  readOnlyRow: 'Not yours to change',
  noRows: 'No children to show for this section.',
  passed: 'Pass',
  failedPaper: 'Fail',
  absentChip: 'Absent',
  unsavedCount: (n) => (n === 1 ? '1 unsaved row' : `${n} unsaved rows`),
  save: 'Save',
  saving: 'Saving...',
  saved: (n) => (n === 1 ? 'Saved 1 row.' : `Saved ${n} rows.`),
  incomplete: 'A changed row has no mark and is not absent. Enter a mark or mark it absent.',
  nothingToSave: 'Nothing has changed.',
  readerNote: 'You can read these marks, not change them.',
  statuses: { entering: 'Entering', submitted: 'Handed in', signed_off: 'Handed in', published: 'Published' },
  publish: 'Publish to parents',
  publishDialog: {
    title: 'Publish these marks to parents?',
    lead: 'Families will see these marks now.',
    marked: (n) => `${n} marked`,
    absent: (n) => `${n} absent`,
    blank: (n) => `${n} still blank`,
    blankBlock: 'Every child needs a mark or an absence before this can be published.',
    unsavedBlock: 'Save your changes first. The counts above are of what is saved.',
    families: 'Families will see the marks as soon as you publish. If something is wrong you can recall them and fix it.',
    confirm: 'Publish now',
    working: 'Publishing...',
    cancel: 'Not yet',
    done: 'Published. Families can see these marks now.',
  },
  published: {
    banner: (by, at) => `Published by ${by} on ${at}. Families can see these marks.`,
    bannerNoWho: (at) => `Published on ${at}. Families can see these marks.`,
    readOnly: 'Published marks are read-only. Recall them to fix a mistake.',
    recall: 'Recall to fix',
    recalled: 'Recalled. Families no longer see these marks.',
  },
  recallDialog: {
    title: 'Recall these marks?',
    lead: 'Families stop seeing the marks until you publish them again.',
    reason: 'Why are you recalling them?',
    placeholder: 'For example: marks of two children were swapped',
    tooShort: 'Give a reason of at least 3 characters.',
    confirm: 'Recall marks',
    working: 'Recalling...',
    cancel: 'Cancel',
  },
  actionFailed: 'That could not be done. Nothing was changed.',
  offlineWrite: 'You are offline. Nothing was changed.',
};

export const markEntryHi: MarkEntryStrings = {
  title: 'अंक भरना',
  lead: 'हर बच्चे के अंक लिखें, नीचे जाने के लिए Enter दबाएँ और सहेजें। जब हर बच्चे के अंक भर जाएँ या वह अनुपस्थित दर्ज हो, तब अभिभावकों के लिए प्रकाशित करें।',
  backToPlanner: 'परीक्षा योजना पर लौटें',
  forClass: (exam, className) => `${exam} · ${className}`,
  subject: 'विषय',
  section: 'सेक्शन',
  allSections: 'सभी सेक्शन',
  notPublishedYet: 'डेट शीट पर अभी प्रकाशित नहीं',
  subjectLocked: 'विषय बदलने से पहले अपने बदलाव सहेजें।',
  failed: 'अंक पढ़े नहीं जा सके। कुछ भी बदला नहीं गया।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए अभी अंक नहीं पढ़े जा सकते।',
  offlineWrites: 'आप ऑफ़लाइन हैं। पढ़ सकते हैं, पर इंटरनेट लौटने तक अंक सहेजे या प्रकाशित नहीं किए जा सकते।',
  refresh: 'ताज़ा करें',
  noPapers: 'इस परीक्षा का कोई पेपर अभी अंकों के लिए खुला नहीं है',
  noPapersLead: 'कक्षा की डेट शीट प्रकाशित होने पर अंक भरे जा सकते हैं। उसे परीक्षा योजना में प्रकाशित करें और फिर यहाँ लौटें।',
  noExam: 'परीक्षा योजना में कक्षा से अंक भरना खोलें।',
  noPermission: 'आपको इन अंकों तक पहुँच नहीं है।',
  columns: { roll: 'प्रवेश क्र.', student: 'विद्यार्थी', marks: 'अंक', absent: 'अनुपस्थित', remark: 'टिप्पणी', result: 'परिणाम' },
  outOf: (total) => `${total} में से`,
  absentLabel: (name) => `${name} अनुपस्थित था`,
  marksLabel: (name) => `${name} के अंक`,
  remarkLabel: (name) => `${name} की टिप्पणी`,
  remarkPlaceholder: 'वैकल्पिक',
  overMax: (total) => `अधिकतम ${total}।`,
  notNumber: 'केवल संख्या, दो दशमलव तक।',
  unsaved: 'बिना सहेजा',
  readOnlyRow: 'बदलना आपके हाथ में नहीं',
  noRows: 'इस सेक्शन के लिए कोई बच्चा नहीं।',
  passed: 'उत्तीर्ण',
  failedPaper: 'अनुत्तीर्ण',
  absentChip: 'अनुपस्थित',
  unsavedCount: (n) => `${n} पंक्ति बिना सहेजी`,
  save: 'सहेजें',
  saving: 'सहेज रहे हैं...',
  saved: (n) => `${n} पंक्ति सहेजी गई।`,
  incomplete: 'बदली गई एक पंक्ति में न अंक हैं, न अनुपस्थिति। अंक भरें या अनुपस्थित दर्ज करें।',
  nothingToSave: 'कुछ बदला नहीं है।',
  readerNote: 'आप ये अंक पढ़ सकते हैं, बदल नहीं सकते।',
  statuses: { entering: 'भरे जा रहे हैं', submitted: 'जमा', signed_off: 'जमा', published: 'प्रकाशित' },
  publish: 'अभिभावकों के लिए प्रकाशित करें',
  publishDialog: {
    title: 'ये अंक अभिभावकों के लिए प्रकाशित करें?',
    lead: 'परिवार ये अंक अभी देख सकेंगे।',
    marked: (n) => `${n} के अंक भरे`,
    absent: (n) => `${n} अनुपस्थित`,
    blank: (n) => `${n} अभी खाली`,
    blankBlock: 'प्रकाशित करने से पहले हर बच्चे के अंक या अनुपस्थिति दर्ज होनी चाहिए।',
    unsavedBlock: 'पहले अपने बदलाव सहेजें। ऊपर की गिनती सहेजे हुए की है।',
    families: 'प्रकाशित करते ही परिवार अंक देख सकेंगे। कुछ गलत हो तो उन्हें वापस लेकर सुधार सकते हैं।',
    confirm: 'अभी प्रकाशित करें',
    working: 'प्रकाशित हो रहे हैं...',
    cancel: 'अभी नहीं',
    done: 'प्रकाशित हुए। परिवार अब ये अंक देख सकते हैं।',
  },
  published: {
    banner: (by, at) => `${by} ने ${at} को प्रकाशित किए। परिवार ये अंक देख सकते हैं।`,
    bannerNoWho: (at) => `${at} को प्रकाशित किए। परिवार ये अंक देख सकते हैं।`,
    readOnly: 'प्रकाशित अंक केवल पढ़े जा सकते हैं। गलती सुधारने के लिए उन्हें वापस लें।',
    recall: 'सुधारने के लिए वापस लें',
    recalled: 'वापस ले लिए। परिवार अब ये अंक नहीं देखते।',
  },
  recallDialog: {
    title: 'ये अंक वापस लें?',
    lead: 'दोबारा प्रकाशित करने तक परिवार ये अंक नहीं देखेंगे।',
    reason: 'वापस क्यों ले रहे हैं?',
    placeholder: 'जैसे: दो बच्चों के अंक आपस में बदल गए थे',
    tooShort: 'कम से कम 3 अक्षर का कारण दें।',
    confirm: 'अंक वापस लें',
    working: 'वापस ले रहे हैं...',
    cancel: 'रद्द करें',
  },
  actionFailed: 'यह नहीं हो सका। कुछ भी बदला नहीं गया।',
  offlineWrite: 'आप ऑफ़लाइन हैं। कुछ भी बदला नहीं गया।',
};
