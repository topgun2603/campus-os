/** The student profile (S4-WEB-94). Its own file, so these words sit together. */
export interface ProfileStrings {
  back: string;
  loading: string;
  /** The page itself: the record could not be read. */
  notFound: string;
  failed: string;
  offline: string;
  refused: string;
  retry: string;
  admissionNo: (no: string) => string;
  rollNo: (no: string) => string;
  edit: string;
  saved: string;
  photoFailed: string;
  figures: {
    attendance: string;
    attendanceNote: (attended: number, marked: number) => string;
    attendanceNone: string;
    fees: string;
    feesNote: (n: number) => string;
    feesClear: string;
    result: string;
    resultNone: string;
    unavailable: string;
  };
  tabsLabel: string;
  tabs: {
    overview: string;
    attendance: string;
    fees: string;
    academics: string;
    awards: string;
    transport: string;
    consent: string;
    kit: string;
    timetable: string;
    history: string;
  };
  /** One part of a tab, in its own states. */
  part: {
    loading: string;
    denied: string;
    failed: string;
    offline: string;
  };
  hiddenForRole: string;
  notRecorded: string;
  overview: {
    personal: string;
    contact: string;
    health: string;
    ids: string;
    background: string;
    guardians: string;
    aiSlot: string;
    fields: {
      dateOfBirth: string;
      gender: string;
      campusName: string;
      enrolledOn: string;
      addressLine: string;
      city: string;
      state: string;
      pinCode: string;
      emergencyContactName: string;
      emergencyContactPhone: string;
      bloodGroup: string;
      allergies: string;
      medicalNotes: string;
      aadhaar: string;
      apaarId: string;
      pen: string;
      rollNumber: string;
      religion: string;
      socialCategory: string;
      motherTongue: string;
      nationality: string;
      previousSchool: string;
    };
  };
  attendance: {
    title: string;
    child: string;
    wholeClass: string;
    days: (attended: number, marked: number) => string;
    classWithheld: Record<'too_few_children' | 'no_class' | 'nothing_recorded', string>;
    none: string;
    range: (from: string, to: string) => string;
  };
  fees: {
    invoices: string;
    receipts: string;
    inProgress: string;
    mandates: string;
    noInvoices: string;
    noReceipts: string;
    noInProgress: string;
    noMandates: string;
    due: (day: string) => string;
    owed: (amount: string) => string;
    paidOf: (paid: string, net: string) => string;
    holdsUntil: (when: string) => string;
    upTo: (amount: string, frequency: string) => string;
    invoiceStatus: Record<'issued' | 'part_paid' | 'paid' | 'void', string>;
    receiptStatus: Record<'succeeded' | 'refunded', string>;
    mandateStatus: Record<'pending' | 'active' | 'paused' | 'revoked' | 'expired' | 'failed', string>;
    frequency: Record<string, string>;
    method: Record<string, string>;
  };
  academics: {
    results: string;
    comparison: string;
    homework: string;
    streak: string;
    practice: string;
    noResults: string;
    noComparison: string;
    noHomework: string;
    noPractice: string;
    absent: string;
    marks: (marks: number, total: number) => string;
    classAverage: (pct: string) => string;
    compareWithheld: string;
    dueOn: (day: string) => string;
    homeworkState: Record<'not_started' | 'missing' | 'submitted' | 'returned' | 'marked', string>;
    late: string;
    streakDays: (n: number) => string;
    bestStreak: (n: number) => string;
    learnedToday: string;
    notToday: string;
    attempts: (n: number, sets: number) => string;
    rightWeek: (now: number, before: number) => string;
    best: (correct: number, total: number) => string;
  };
  awards: {
    title: string;
    none: string;
    year: (year: string) => string;
    level: Record<'class' | 'school' | 'district' | 'state' | 'national' | 'international', string>;
    category: Record<'academic' | 'sports' | 'arts' | 'conduct' | 'other', string>;
    certificate: string;
    /** Opens the scanned certificate through the API. */
    openCertificate: string;
    add: string;
    change: string;
    remove: string;
    addTitle: string;
    changeTitle: (title: string) => string;
    formDescription: string;
    fields: {
      title: string;
      category: string;
      level: string;
      awardedOn: string;
      note: string;
      certificate: string;
      certificateHint: string;
      certificateOnFile: (name: string) => string;
    };
    save: string;
    saving: string;
    cancel: string;
    removeTitle: (title: string) => string;
    removeBody: string;
    keep: string;
    removing: string;
    refused: {
      title: string;
      day: string;
      future: string;
      fileType: string;
      fileSize: string;
      nothing: string;
      failed: string;
      offline: string;
    };
    /** The award was saved and its certificate was not. */
    certificateFailed: (why: string) => string;
    added: (title: string) => string;
    changed: (title: string) => string;
    removed: (title: string) => string;
  };
  transport: {
    route: string;
    riding: string;
    notOnRoute: string;
    routeStop: (route: string, stop: string) => string;
    since: (day: string) => string;
    pickup: (time: string) => string;
    drop: (time: string) => string;
    notRidingToday: string;
    noRequests: string;
    offBus: (from: string, to: string) => string;
    stopChange: (route: string, stop: string, from: string) => string;
  };
  consent: {
    title: string;
    certificates: string;
    noCertificates: string;
    state: Record<'granted' | 'withdrawn' | 'none', string>;
    cancelled: string;
    issued: (day: string) => string;
  };
  library: {
    title: string;
    none: string;
    out: (issued: string, due: string) => string;
    returned: (day: string) => string;
    overdue: (n: number) => string;
    fine: (amount: string) => string;
  };
  timetable: {
    title: string;
    none: string;
    holiday: string;
    noLessons: string;
  };
  history: {
    title: string;
    none: string;
    by: (who: string) => string;
    system: string;
  };
  /** The AI reading of the pupil, under the header (S4-AI-11). */
  aiReading: {
    title: string;
    writtenWithAi: string;
    loading: string;
    asOf: (when: string) => string;
    status: { draft: string; approved: string; edited_and_approved: string; dropped: string };
    draftNote: string;
    strengths: string;
    concerns: string;
    nextSteps: string;
    none: string;
    readAgain: string;
    reading: string;
    readFailed: string;
    noConsent: string;
    consentWithdrawn: string;
    addonOff: string;
    capReached: string;
    denied: string;
    offline: string;
    failed: string;
    thisPupil: string;
  };
}

export const profileEn: ProfileStrings = {
  back: 'Back to student records',
  loading: 'Loading the student…',
  notFound: 'There is no such student, or they are not on a register you can see.',
  failed: 'The student could not be loaded. Nothing was changed.',
  offline: 'You are offline, so the student could not be loaded. Nothing was changed.',
  refused: 'Your role does not let you open this student.',
  retry: 'Try again',
  admissionNo: (no) => `Admission no. ${no}`,
  rollNo: (no) => `Roll no. ${no}`,
  edit: 'Edit',
  saved: 'Saved.',
  photoFailed: 'The record saved, but the photograph did not upload.',
  figures: {
    attendance: 'Attendance this month',
    attendanceNote: (a, m) => `${a} of ${m} days`,
    attendanceNone: 'Nothing marked yet',
    fees: 'Fees outstanding',
    feesNote: (n) => (n === 1 ? '1 bill open' : `${n} bills open`),
    feesClear: 'Nothing owed',
    result: 'Latest result',
    resultNone: 'No results yet',
    unavailable: 'Could not load',
  },
  tabsLabel: 'Parts of the student’s record',
  tabs: {
    overview: 'Overview',
    attendance: 'Attendance',
    fees: 'Fees',
    academics: 'Academics',
    awards: 'Awards',
    transport: 'Transport',
    consent: 'Consent & certificates',
    kit: 'Kit & library',
    timetable: 'Timetable',
    history: 'History',
  },
  part: {
    loading: 'Loading…',
    denied: 'You have no access to this part of the record.',
    failed: 'This part could not be loaded. Nothing was changed.',
    offline: 'You are offline. This part will load when you are back online.',
  },
  hiddenForRole: 'Hidden for your role',
  notRecorded: 'Not recorded',
  overview: {
    personal: 'Personal',
    contact: 'Contact',
    health: 'Health',
    ids: 'Government IDs',
    background: 'Background',
    guardians: 'Guardians and app access',
    aiSlot: 'AI reading',
    fields: {
      dateOfBirth: 'Date of birth',
      gender: 'Gender',
      campusName: 'Campus',
      enrolledOn: 'Enrolled on',
      addressLine: 'Address',
      city: 'City',
      state: 'State',
      pinCode: 'PIN code',
      emergencyContactName: 'Emergency contact',
      emergencyContactPhone: 'Emergency phone',
      bloodGroup: 'Blood group',
      allergies: 'Allergies',
      medicalNotes: 'Medical notes',
      aadhaar: 'Aadhaar',
      apaarId: 'APAAR ID',
      pen: 'PEN',
      rollNumber: 'Roll number',
      religion: 'Religion',
      socialCategory: 'Social category',
      motherTongue: 'Mother tongue',
      nationality: 'Nationality',
      previousSchool: 'Previous school',
    },
  },
  attendance: {
    title: 'Attendance beside the class',
    child: 'This student',
    wholeClass: 'The whole class',
    days: (a, m) => `${a} of ${m} days present`,
    classWithheld: {
      too_few_children: 'Too few children to show a class figure',
      no_class: 'Not placed in a class',
      nothing_recorded: 'Nothing recorded for the class',
    },
    none: 'No attendance has been marked this month.',
    range: (from, to) => `${from} – ${to}`,
  },
  fees: {
    invoices: 'Bills',
    receipts: 'Receipts',
    inProgress: 'Payments in progress',
    mandates: 'Autopay mandates',
    noInvoices: 'No bills have been raised for this student.',
    noReceipts: 'No payments have been received.',
    noInProgress: 'No payment is in progress.',
    noMandates: 'No autopay mandate is set up.',
    due: (d) => `Due ${d}`,
    owed: (a) => `${a} owed`,
    paidOf: (p, n) => `${p} paid of ${n}`,
    holdsUntil: (w) => `Held until ${w}`,
    upTo: (a, f) => `Up to ${a}, ${f}`,
    invoiceStatus: { issued: 'Issued', part_paid: 'Part paid', paid: 'Paid', void: 'Void' },
    receiptStatus: { succeeded: 'Received', refunded: 'Refunded' },
    mandateStatus: {
      pending: 'Pending',
      active: 'Active',
      paused: 'Paused',
      revoked: 'Revoked',
      expired: 'Expired',
      failed: 'Failed',
    },
    frequency: {
      daily: 'daily',
      weekly: 'weekly',
      monthly: 'monthly',
      quarterly: 'quarterly',
      half_yearly: 'half-yearly',
      yearly: 'yearly',
      as_presented: 'as presented',
    },
    method: {
      upi: 'UPI',
      card: 'Card',
      netbanking: 'Net banking',
      cash: 'Cash',
      cheque: 'Cheque',
      bank_transfer: 'Bank transfer',
    },
  },
  academics: {
    results: 'Exam results',
    comparison: 'Beside the class',
    homework: 'Homework',
    streak: 'Learning streak',
    practice: 'Practice',
    noResults: 'No results have been published for this student.',
    noComparison: 'Nothing to compare yet.',
    noHomework: 'No homework has been set.',
    noPractice: 'No practice attempted yet.',
    absent: 'Absent',
    marks: (m, t) => `${m} / ${t}`,
    classAverage: (p) => `Class ${p}`,
    compareWithheld: 'Class figure withheld',
    dueOn: (d) => `Due ${d}`,
    homeworkState: {
      not_started: 'Not started',
      missing: 'Missing',
      submitted: 'Submitted',
      returned: 'Returned',
      marked: 'Marked',
    },
    late: 'Late',
    streakDays: (n) => (n === 1 ? '1 day' : `${n} days`),
    bestStreak: (n) => `Best ${n}`,
    learnedToday: 'Learned today',
    notToday: 'Not yet today',
    attempts: (n, s) => `${n} attempts across ${s} sets`,
    rightWeek: (now, before) => `${now} right this week, ${before} last week`,
    best: (c, t) => `Best ${c}/${t}`,
  },
  awards: {
    title: 'Awards and achievements',
    none: 'No awards recorded yet.',
    year: (y) => y,
    level: {
      class: 'Class',
      school: 'School',
      district: 'District',
      state: 'State',
      national: 'National',
      international: 'International',
    },
    category: { academic: 'Academic', sports: 'Sports', arts: 'Arts', conduct: 'Conduct', other: 'Other' },
    certificate: 'Certificate on file',
    openCertificate: 'Certificate',
    add: 'Add award',
    change: 'Change',
    remove: 'Remove',
    addTitle: 'Add an award',
    changeTitle: (t) => `Change “${t}”`,
    formDescription: 'What the child won, when, and how far it reached. A scanned certificate can go with it.',
    fields: {
      title: 'Title',
      category: 'Category',
      level: 'Level',
      awardedOn: 'Awarded on',
      note: 'Note',
      certificate: 'Certificate',
      certificateHint: 'A PDF, JPEG, PNG or WebP, up to 5 MB.',
      certificateOnFile: (n) => `On file: ${n}. Choose a file to replace it.`,
    },
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    removeTitle: (t) => `Remove “${t}”?`,
    removeBody: 'For an award entered by mistake. Its certificate goes with it; the audit trail keeps what it said.',
    keep: 'Keep',
    removing: 'Removing…',
    refused: {
      title: 'An award needs a title.',
      day: 'Give the day it was awarded.',
      future: 'An award cannot be dated in the future.',
      fileType: 'A certificate must be a PDF, JPEG, PNG or WebP.',
      fileSize: 'A certificate can be up to 5 MB.',
      nothing: 'Nothing has changed.',
      failed: 'This could not be saved. Nothing was changed.',
      offline: 'You are offline. Nothing was saved.',
    },
    certificateFailed: (why) => `The award was saved, but the certificate was not: ${why}`,
    added: (t) => `Added “${t}”.`,
    changed: (t) => `Changed “${t}”.`,
    removed: (t) => `Removed “${t}”.`,
  },
  transport: {
    route: 'Route and stop',
    riding: 'Days off the bus and stop changes',
    notOnRoute: 'Not on a school route.',
    routeStop: (r, s) => `${r} · ${s}`,
    since: (d) => `Since ${d}`,
    pickup: (t) => `Pickup ${t}`,
    drop: (t) => `Drop ${t}`,
    notRidingToday: 'Not riding today',
    noRequests: 'No days off the bus or stop changes.',
    offBus: (f, t) => `Off the bus ${f} – ${t}`,
    stopChange: (r, s, f) => `To ${r} · ${s} from ${f}`,
  },
  consent: {
    title: 'Consent',
    certificates: 'Certificates',
    noCertificates: 'No certificates have been issued.',
    state: { granted: 'Given', withdrawn: 'Withdrawn', none: 'Not recorded' },
    cancelled: 'Cancelled',
    issued: (d) => `Issued ${d}`,
  },
  library: {
    title: 'Library books',
    none: 'No books borrowed.',
    out: (i, d) => `Out ${i}, due ${d}`,
    returned: (d) => `Returned ${d}`,
    overdue: (n) => (n === 1 ? '1 day overdue' : `${n} days overdue`),
    fine: (a) => `Fine ${a}`,
  },
  timetable: {
    title: 'This week',
    none: 'No timetable has been published for this student’s section.',
    holiday: 'School closed',
    noLessons: 'No lessons',
  },
  history: {
    title: 'Changes to this record',
    none: 'Nothing has been changed yet.',
    by: (w) => `by ${w}`,
    system: 'the system',
  },
  aiReading: {
    title: 'AI reading',
    writtenWithAi: 'Written with AI',
    loading: 'Loading the AI reading…',
    asOf: (w) => `From the figures as of ${w}`,
    status: {
      draft: 'Draft',
      approved: 'Approved by a teacher',
      edited_and_approved: 'Edited and approved by a teacher',
      dropped: 'Dropped',
    },
    draftNote: 'A draft for staff. Families see a reading only after a teacher approves it.',
    strengths: 'Strengths',
    concerns: 'Concerns',
    nextSteps: 'Next steps',
    none: 'No AI reading yet. One is written overnight once something new is recorded for this pupil.',
    readAgain: 'Read again',
    reading: 'Reading…',
    readFailed: 'The reading could not be written. Nothing was changed; try again.',
    noConsent: 'No consent to an AI reading of this pupil’s progress is on record, so none is written.',
    consentWithdrawn: 'Consent to an AI reading of this pupil’s progress was withdrawn, so none is written.',
    addonOff: 'The Claude add-on is not switched on for this school, so pupils are not read by AI.',
    capReached: 'This month’s Claude spend has reached the school’s cap. Readings resume next month.',
    denied: 'AI readings are for staff who read this pupil’s marks.',
    offline: 'You are offline, so the AI reading could not be loaded.',
    failed: 'The AI reading could not be loaded.',
    thisPupil: 'this pupil',
  },
};

export const profileHi: ProfileStrings = {
  back: 'विद्यार्थी रिकॉर्ड पर वापस',
  loading: 'विद्यार्थी लोड हो रहा है…',
  notFound: 'ऐसा कोई विद्यार्थी नहीं है, या वह आपको दिखने वाले रजिस्टर में नहीं है।',
  failed: 'विद्यार्थी लोड नहीं हो सका। कुछ नहीं बदला।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए विद्यार्थी लोड नहीं हो सका। कुछ नहीं बदला।',
  refused: 'आपकी भूमिका इस विद्यार्थी को खोलने की अनुमति नहीं देती।',
  retry: 'फिर से कोशिश करें',
  admissionNo: (no) => `प्रवेश सं. ${no}`,
  rollNo: (no) => `रोल सं. ${no}`,
  edit: 'बदलें',
  saved: 'सहेजा गया।',
  photoFailed: 'रिकॉर्ड सहेजा गया, पर फ़ोटो अपलोड नहीं हुई।',
  figures: {
    attendance: 'इस महीने की उपस्थिति',
    attendanceNote: (a, m) => `${m} में से ${a} दिन`,
    attendanceNone: 'अभी कुछ दर्ज नहीं',
    fees: 'बकाया फ़ीस',
    feesNote: (n) => `${n} बिल खुले`,
    feesClear: 'कुछ बकाया नहीं',
    result: 'नवीनतम परिणाम',
    resultNone: 'अभी कोई परिणाम नहीं',
    unavailable: 'लोड नहीं हो सका',
  },
  tabsLabel: 'विद्यार्थी के रिकॉर्ड के हिस्से',
  tabs: {
    overview: 'सारांश',
    attendance: 'उपस्थिति',
    fees: 'फ़ीस',
    academics: 'पढ़ाई',
    awards: 'पुरस्कार',
    transport: 'परिवहन',
    consent: 'सहमति और प्रमाणपत्र',
    kit: 'किट और पुस्तकालय',
    timetable: 'समय-सारिणी',
    history: 'इतिहास',
  },
  part: {
    loading: 'लोड हो रहा है…',
    denied: 'रिकॉर्ड के इस हिस्से तक आपकी पहुँच नहीं है।',
    failed: 'यह हिस्सा लोड नहीं हो सका। कुछ नहीं बदला।',
    offline: 'आप ऑफ़लाइन हैं। वापस ऑनलाइन होने पर यह हिस्सा लोड होगा।',
  },
  hiddenForRole: 'आपकी भूमिका के लिए छिपा',
  notRecorded: 'दर्ज नहीं',
  overview: {
    personal: 'व्यक्तिगत',
    contact: 'संपर्क',
    health: 'स्वास्थ्य',
    ids: 'सरकारी पहचान',
    background: 'पृष्ठभूमि',
    guardians: 'अभिभावक और ऐप पहुँच',
    aiSlot: 'AI आकलन',
    fields: {
      dateOfBirth: 'जन्म तिथि',
      gender: 'लिंग',
      campusName: 'कैंपस',
      enrolledOn: 'नामांकन तिथि',
      addressLine: 'पता',
      city: 'शहर',
      state: 'राज्य',
      pinCode: 'पिन कोड',
      emergencyContactName: 'आपातकालीन संपर्क',
      emergencyContactPhone: 'आपातकालीन फ़ोन',
      bloodGroup: 'रक्त समूह',
      allergies: 'एलर्जी',
      medicalNotes: 'चिकित्सा टिप्पणी',
      aadhaar: 'आधार',
      apaarId: 'APAAR ID',
      pen: 'PEN',
      rollNumber: 'रोल नंबर',
      religion: 'धर्म',
      socialCategory: 'सामाजिक श्रेणी',
      motherTongue: 'मातृभाषा',
      nationality: 'राष्ट्रीयता',
      previousSchool: 'पिछला स्कूल',
    },
  },
  attendance: {
    title: 'कक्षा के साथ उपस्थिति',
    child: 'यह विद्यार्थी',
    wholeClass: 'पूरी कक्षा',
    days: (a, m) => `${m} में से ${a} दिन उपस्थित`,
    classWithheld: {
      too_few_children: 'कक्षा का आँकड़ा दिखाने के लिए बच्चे बहुत कम हैं',
      no_class: 'किसी कक्षा में नहीं रखा गया',
      nothing_recorded: 'कक्षा के लिए कुछ दर्ज नहीं',
    },
    none: 'इस महीने कोई उपस्थिति दर्ज नहीं हुई।',
    range: (from, to) => `${from} – ${to}`,
  },
  fees: {
    invoices: 'बिल',
    receipts: 'रसीदें',
    inProgress: 'चल रहे भुगतान',
    mandates: 'ऑटोपे मैंडेट',
    noInvoices: 'इस विद्यार्थी के लिए कोई बिल नहीं बना।',
    noReceipts: 'कोई भुगतान प्राप्त नहीं हुआ।',
    noInProgress: 'कोई भुगतान चल नहीं रहा।',
    noMandates: 'कोई ऑटोपे मैंडेट नहीं है।',
    due: (d) => `देय ${d}`,
    owed: (a) => `${a} बकाया`,
    paidOf: (p, n) => `${n} में से ${p} चुकाया`,
    holdsUntil: (w) => `${w} तक रुका`,
    upTo: (a, f) => `${a} तक, ${f}`,
    invoiceStatus: { issued: 'जारी', part_paid: 'आंशिक भुगतान', paid: 'चुकाया', void: 'रद्द' },
    receiptStatus: { succeeded: 'प्राप्त', refunded: 'वापस किया' },
    mandateStatus: {
      pending: 'लंबित',
      active: 'सक्रिय',
      paused: 'रुका',
      revoked: 'वापस लिया',
      expired: 'समाप्त',
      failed: 'विफल',
    },
    frequency: {
      daily: 'रोज़',
      weekly: 'साप्ताहिक',
      monthly: 'मासिक',
      quarterly: 'त्रैमासिक',
      half_yearly: 'छमाही',
      yearly: 'वार्षिक',
      as_presented: 'माँग पर',
    },
    method: {
      upi: 'UPI',
      card: 'कार्ड',
      netbanking: 'नेट बैंकिंग',
      cash: 'नकद',
      cheque: 'चेक',
      bank_transfer: 'बैंक ट्रांसफ़र',
    },
  },
  academics: {
    results: 'परीक्षा परिणाम',
    comparison: 'कक्षा के साथ',
    homework: 'गृहकार्य',
    streak: 'सीखने का सिलसिला',
    practice: 'अभ्यास',
    noResults: 'इस विद्यार्थी का कोई परिणाम प्रकाशित नहीं हुआ।',
    noComparison: 'अभी तुलना के लिए कुछ नहीं।',
    noHomework: 'कोई गृहकार्य नहीं दिया गया।',
    noPractice: 'अभी कोई अभ्यास नहीं किया।',
    absent: 'अनुपस्थित',
    marks: (m, t) => `${m} / ${t}`,
    classAverage: (p) => `कक्षा ${p}`,
    compareWithheld: 'कक्षा का आँकड़ा रोका गया',
    dueOn: (d) => `देय ${d}`,
    homeworkState: {
      not_started: 'शुरू नहीं',
      missing: 'नहीं मिला',
      submitted: 'जमा',
      returned: 'लौटाया',
      marked: 'जाँचा गया',
    },
    late: 'देर से',
    streakDays: (n) => `${n} दिन`,
    bestStreak: (n) => `सर्वश्रेष्ठ ${n}`,
    learnedToday: 'आज सीखा',
    notToday: 'आज अभी नहीं',
    attempts: (n, s) => `${s} सेट में ${n} प्रयास`,
    rightWeek: (now, before) => `इस सप्ताह ${now} सही, पिछले सप्ताह ${before}`,
    best: (c, t) => `सर्वश्रेष्ठ ${c}/${t}`,
  },
  awards: {
    title: 'पुरस्कार और उपलब्धियाँ',
    none: 'अभी कोई पुरस्कार दर्ज नहीं।',
    year: (y) => y,
    level: {
      class: 'कक्षा',
      school: 'स्कूल',
      district: 'ज़िला',
      state: 'राज्य',
      national: 'राष्ट्रीय',
      international: 'अंतरराष्ट्रीय',
    },
    category: { academic: 'शैक्षिक', sports: 'खेल', arts: 'कला', conduct: 'आचरण', other: 'अन्य' },
    certificate: 'प्रमाणपत्र दर्ज है',
    openCertificate: 'प्रमाणपत्र',
    add: 'पुरस्कार जोड़ें',
    change: 'बदलें',
    remove: 'हटाएँ',
    addTitle: 'पुरस्कार जोड़ें',
    changeTitle: (t) => `“${t}” बदलें`,
    formDescription: 'बच्चे ने क्या जीता, कब, और वह कितने बड़े स्तर का था। साथ में स्कैन किया हुआ प्रमाणपत्र भी लगाया जा सकता है।',
    fields: {
      title: 'शीर्षक',
      category: 'श्रेणी',
      level: 'स्तर',
      awardedOn: 'पुरस्कार की तारीख',
      note: 'टिप्पणी',
      certificate: 'प्रमाणपत्र',
      certificateHint: 'PDF, JPEG, PNG या WebP, 5 MB तक।',
      certificateOnFile: (n) => `दर्ज है: ${n}। बदलने के लिए नई फ़ाइल चुनें।`,
    },
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है…',
    cancel: 'रद्द करें',
    removeTitle: (t) => `“${t}” हटाएँ?`,
    removeBody: 'गलती से दर्ज पुरस्कार के लिए। इसका प्रमाणपत्र भी हट जाएगा; ऑडिट रिकॉर्ड में इसका विवरण बना रहेगा।',
    keep: 'रहने दें',
    removing: 'हटाया जा रहा है…',
    refused: {
      title: 'पुरस्कार का शीर्षक ज़रूरी है।',
      day: 'पुरस्कार मिलने की तारीख दें।',
      future: 'पुरस्कार की तारीख भविष्य की नहीं हो सकती।',
      fileType: 'प्रमाणपत्र PDF, JPEG, PNG या WebP होना चाहिए।',
      fileSize: 'प्रमाणपत्र 5 MB तक का हो सकता है।',
      nothing: 'कुछ भी नहीं बदला है।',
      failed: 'यह सहेजा नहीं जा सका। कुछ नहीं बदला।',
      offline: 'आप ऑफ़लाइन हैं। कुछ भी सहेजा नहीं गया।',
    },
    certificateFailed: (why) => `पुरस्कार सहेजा गया, पर प्रमाणपत्र नहीं: ${why}`,
    added: (t) => `“${t}” जोड़ा गया।`,
    changed: (t) => `“${t}” बदला गया।`,
    removed: (t) => `“${t}” हटाया गया।`,
  },
  transport: {
    route: 'रूट और स्टॉप',
    riding: 'बस से छुट्टी और स्टॉप बदलाव',
    notOnRoute: 'किसी स्कूल रूट पर नहीं।',
    routeStop: (r, s) => `${r} · ${s}`,
    since: (d) => `${d} से`,
    pickup: (t) => `पिकअप ${t}`,
    drop: (t) => `ड्रॉप ${t}`,
    notRidingToday: 'आज बस में नहीं',
    noRequests: 'बस से कोई छुट्टी या स्टॉप बदलाव नहीं।',
    offBus: (f, t) => `बस से छुट्टी ${f} – ${t}`,
    stopChange: (r, s, f) => `${f} से ${r} · ${s} पर`,
  },
  consent: {
    title: 'सहमति',
    certificates: 'प्रमाणपत्र',
    noCertificates: 'कोई प्रमाणपत्र जारी नहीं हुआ।',
    state: { granted: 'दी गई', withdrawn: 'वापस ली गई', none: 'दर्ज नहीं' },
    cancelled: 'रद्द',
    issued: (d) => `${d} को जारी`,
  },
  library: {
    title: 'पुस्तकालय की किताबें',
    none: 'कोई किताब नहीं ली गई।',
    out: (i, d) => `${i} को ली, ${d} तक देय`,
    returned: (d) => `${d} को लौटाई`,
    overdue: (n) => `${n} दिन देर`,
    fine: (a) => `जुर्माना ${a}`,
  },
  timetable: {
    title: 'इस सप्ताह',
    none: 'इस विद्यार्थी के सेक्शन की कोई समय-सारिणी प्रकाशित नहीं हुई।',
    holiday: 'स्कूल बंद',
    noLessons: 'कोई पाठ नहीं',
  },
  history: {
    title: 'इस रिकॉर्ड में बदलाव',
    none: 'अभी तक कुछ नहीं बदला।',
    by: (w) => `${w} द्वारा`,
    system: 'सिस्टम',
  },
  aiReading: {
    title: 'AI आकलन',
    writtenWithAi: 'AI द्वारा लिखा गया',
    loading: 'AI आकलन लोड हो रहा है…',
    asOf: (w) => `${w} तक के आँकड़ों से`,
    status: {
      draft: 'मसौदा',
      approved: 'शिक्षक द्वारा स्वीकृत',
      edited_and_approved: 'शिक्षक द्वारा संपादित और स्वीकृत',
      dropped: 'हटाया गया',
    },
    draftNote: 'यह स्टाफ़ के लिए मसौदा है। परिवार आकलन तभी देखते हैं जब कोई शिक्षक उसे स्वीकृत करे।',
    strengths: 'खूबियाँ',
    concerns: 'चिंताएँ',
    nextSteps: 'अगले कदम',
    none: 'अभी कोई AI आकलन नहीं है। इस विद्यार्थी का कुछ नया दर्ज होने पर रात में एक लिखा जाता है।',
    readAgain: 'फिर से आकलन करें',
    reading: 'आकलन हो रहा है…',
    readFailed: 'आकलन नहीं लिखा जा सका। कुछ नहीं बदला; फिर से कोशिश करें।',
    noConsent: 'इस विद्यार्थी की प्रगति के AI आकलन की सहमति दर्ज नहीं है, इसलिए कोई आकलन नहीं लिखा जाता।',
    consentWithdrawn: 'इस विद्यार्थी की प्रगति के AI आकलन की सहमति वापस ले ली गई, इसलिए कोई आकलन नहीं लिखा जाता।',
    addonOff: 'इस स्कूल के लिए Claude ऐड-ऑन चालू नहीं है, इसलिए विद्यार्थियों का AI आकलन नहीं होता।',
    capReached: 'इस महीने का Claude खर्च स्कूल की सीमा तक पहुँच गया है। आकलन अगले महीने फिर शुरू होंगे।',
    denied: 'AI आकलन उन स्टाफ़ के लिए है जो इस विद्यार्थी के अंक देख सकते हैं।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए AI आकलन लोड नहीं हो सका।',
    failed: 'AI आकलन लोड नहीं हो सका।',
    thisPupil: 'इस विद्यार्थी',
  },
};
