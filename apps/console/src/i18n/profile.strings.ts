/** The student profile (S4-WEB-94). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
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
    /** Money taken at the counter, and a cheque the bank returned (S4-WEB-150). */
    counter: {
      record: string;
      recordFor: (number: string) => string;
      lead: string;
      owedNow: (amount: string) => string;
      amount: string;
      amountHint: string;
      method: string;
      methods: Record<'cash' | 'cheque' | 'bank_transfer', string>;
      paidOn: string;
      chequeNo: string;
      chequeNoHint: string;
      bank: string;
      utr: string;
      utrHint: string;
      note: string;
      save: string;
      saving: string;
      cancel: string;
      done: (receipt: string, owed: string) => string;
      printReceipt: string;
      close: string;
      tooMuch: (amount: string) => string;
      badAmount: string;
      needCheque: string;
      needUtr: string;
      offline: string;
      refused: string;
      failed: string;
      bounce: string;
      bounceFor: (receipt: string) => string;
      bounceLead: string;
      reason: string;
      returnedOn: string;
      bounceSave: string;
      bounced: (owed: string) => string;
      needReason: string;
    };
    /** Printing a bill, a year of bills or a receipt (S4-WEB-148). */
    print: {
      print: string;
      printBill: (number: string) => string;
      printAll: string;
      printAllTitle: (year: string) => string;
      printReceipt: (number: string) => string;
      billTitle: (number: string) => string;
      receiptTitle: (number: string) => string;
      lead: string;
      language: string;
      languages: Record<'en' | 'ta' | 'hi', string>;
      copies: string;
      copyOptions: Record<'one' | 'parent' | 'school' | 'both', string>;
      preview: string;
      download: string;
      printNow: string;
      cancel: string;
      retry: string;
      offline: string;
      refused: string;
      missing: string;
      failed: string;
    };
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
    counter: {
      record: 'Record payment',
      recordFor: (number) => `Record a payment on ${number}`,
      lead: 'Money handed to the office: cash, a cheque, or a bank transfer straight to the school. It is credited to this bill now and given the next receipt number.',
      owedNow: (amount) => `Still owed on this bill: ${amount}`,
      amount: 'Amount received (₹)',
      amountHint: 'In rupees, up to what is still owed. Paise after a point, if any.',
      method: 'How it was paid',
      methods: { cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer' },
      paidOn: 'Date received',
      chequeNo: 'Cheque number',
      chequeNoHint: 'The six digits printed at the foot of the cheque.',
      bank: 'Bank the cheque is drawn on',
      utr: 'Transfer reference (UTR)',
      utrHint: 'From the family’s bank message: 6 to 30 letters and digits.',
      note: 'Note (optional)',
      save: 'Record payment',
      saving: 'Recording…',
      cancel: 'Cancel',
      done: (receipt, owed) => `Recorded as receipt ${receipt}. Still owed on the bill: ${owed}.`,
      printReceipt: 'Print receipt',
      close: 'Close',
      tooMuch: (amount) => `That is more than the ${amount} still owed.`,
      badAmount: 'Enter an amount of at least ₹1.',
      needCheque: 'Enter the six-digit cheque number and the bank.',
      needUtr: 'Enter the transfer reference: 6 to 30 letters and digits.',
      offline: 'You are offline. Nothing was recorded; try again once connected.',
      refused: 'You may not take fees for this pupil.',
      failed: 'The payment was not recorded.',
      bounce: 'Mark bounced',
      bounceFor: (receipt) => `Cheque returned by the bank: ${receipt}`,
      bounceLead: 'The bill will owe this cheque’s amount again. The receipt stays in the register, marked returned. If the cheque is presented again and clears, record it as a new payment.',
      reason: 'Reason on the bank’s return memo',
      returnedOn: 'Date returned',
      bounceSave: 'Mark bounced',
      bounced: (owed) => `Marked returned. The bill now owes ${owed}.`,
      needReason: 'Say why the bank returned it.',
    },
    print: {
      print: 'Print',
      printBill: (n) => `Print bill ${n}`,
      printAll: 'Print all bills',
      printAllTitle: (y) => `All bills, ${y}`,
      printReceipt: (n) => `Print receipt ${n}`,
      billTitle: (n) => `Bill ${n}`,
      receiptTitle: (n) => `Receipt ${n}`,
      lead: 'This is the page that prints. Choose the language and the copies, then print or download it.',
      language: 'Language',
      languages: { en: 'English', ta: 'தமிழ்', hi: 'हिन्दी' },
      copies: 'Copies',
      copyOptions: { one: 'One copy', parent: 'Parent’s copy', school: 'School copy', both: 'Both copies' },
      preview: 'Print preview',
      download: 'Download',
      printNow: 'Print',
      cancel: 'Close',
      retry: 'Try again',
      offline: 'You are offline. The page needs the server; try again when you are back online.',
      refused: 'You are not allowed to print this.',
      missing: 'There is nothing to print here any more. It may have been removed.',
      failed: 'The page could not be prepared. Try again.',
    },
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
    counter: {
      record: 'भुगतान दर्ज करें',
      recordFor: (number) => `${number} पर भुगतान दर्ज करें`,
      lead: 'कार्यालय में दिया गया पैसा: नकद, चेक, या सीधे स्कूल के खाते में बैंक ट्रांसफ़र। यह अभी इस बिल में जमा होगा और इसे अगली रसीद संख्या मिलेगी।',
      owedNow: (amount) => `इस बिल पर अभी बाकी: ${amount}`,
      amount: 'प्राप्त राशि (₹)',
      amountHint: 'रुपयों में, बाकी राशि तक। पैसे हों तो दशमलव के बाद।',
      method: 'भुगतान कैसे हुआ',
      methods: { cash: 'नकद', cheque: 'चेक', bank_transfer: 'बैंक ट्रांसफ़र' },
      paidOn: 'प्राप्ति की तारीख',
      chequeNo: 'चेक संख्या',
      chequeNoHint: 'चेक के नीचे छपे छह अंक।',
      bank: 'चेक किस बैंक का है',
      utr: 'ट्रांसफ़र संदर्भ (UTR)',
      utrHint: 'परिवार के बैंक संदेश से: 6 से 30 अक्षर और अंक।',
      note: 'टिप्पणी (वैकल्पिक)',
      save: 'भुगतान दर्ज करें',
      saving: 'दर्ज हो रहा है…',
      cancel: 'रद्द करें',
      done: (receipt, owed) => `रसीद ${receipt} के रूप में दर्ज हुआ। बिल पर अभी बाकी: ${owed}।`,
      printReceipt: 'रसीद प्रिंट करें',
      close: 'बंद करें',
      tooMuch: (amount) => `यह बाकी ${amount} से अधिक है।`,
      badAmount: 'कम से कम ₹1 की राशि लिखें।',
      needCheque: 'छह अंकों की चेक संख्या और बैंक लिखें।',
      needUtr: 'ट्रांसफ़र संदर्भ लिखें: 6 से 30 अक्षर और अंक।',
      offline: 'आप ऑफ़लाइन हैं। कुछ दर्ज नहीं हुआ; जुड़ने पर फिर से कोशिश करें।',
      refused: 'आप इस विद्यार्थी की फ़ीस नहीं ले सकते।',
      failed: 'भुगतान दर्ज नहीं हुआ।',
      bounce: 'बाउंस दर्ज करें',
      bounceFor: (receipt) => `बैंक से लौटा चेक: ${receipt}`,
      bounceLead: 'बिल पर इस चेक की राशि फिर से बाकी हो जाएगी। रसीद रजिस्टर में रहेगी, लौटाई गई के रूप में। चेक दोबारा जमा होकर पास हो, तो उसे नए भुगतान के रूप में दर्ज करें।',
      reason: 'बैंक के वापसी पर्चे पर लिखा कारण',
      returnedOn: 'लौटने की तारीख',
      bounceSave: 'बाउंस दर्ज करें',
      bounced: (owed) => `लौटाया गया दर्ज हुआ। बिल पर अब बाकी: ${owed}।`,
      needReason: 'बताएँ कि बैंक ने इसे क्यों लौटाया।',
    },
    print: {
      print: 'प्रिंट',
      printBill: (n) => `बिल ${n} प्रिंट करें`,
      printAll: 'सभी बिल प्रिंट करें',
      printAllTitle: (y) => `सभी बिल, ${y}`,
      printReceipt: (n) => `रसीद ${n} प्रिंट करें`,
      billTitle: (n) => `बिल ${n}`,
      receiptTitle: (n) => `रसीद ${n}`,
      lead: 'यही पृष्ठ प्रिंट होगा। भाषा और प्रतियाँ चुनें, फिर प्रिंट या डाउनलोड करें।',
      language: 'भाषा',
      languages: { en: 'English', ta: 'தமிழ்', hi: 'हिन्दी' },
      copies: 'प्रतियाँ',
      copyOptions: { one: 'एक प्रति', parent: 'अभिभावक की प्रति', school: 'विद्यालय की प्रति', both: 'दोनों प्रतियाँ' },
      preview: 'प्रिंट पूर्वावलोकन',
      download: 'डाउनलोड',
      printNow: 'प्रिंट',
      cancel: 'बंद करें',
      retry: 'फिर से कोशिश करें',
      offline: 'आप ऑफ़लाइन हैं। पृष्ठ के लिए सर्वर चाहिए; ऑनलाइन होने पर फिर से कोशिश करें।',
      refused: 'आपको इसे प्रिंट करने की अनुमति नहीं है।',
      missing: 'यहाँ प्रिंट करने के लिए अब कुछ नहीं है। शायद इसे हटा दिया गया है।',
      failed: 'पृष्ठ तैयार नहीं हो सका। फिर से कोशिश करें।',
    },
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

export const profileTa: TamilOf<ProfileStrings> = {
  back: 'மாணவர் பதிவுகளுக்குத் திரும்பு',
  loading: 'மாணவர் விவரம் ஏற்றுகிறது…',
  notFound: 'அப்படி ஒரு மாணவர் இல்லை, அல்லது நீங்கள் பார்க்கக்கூடிய பதிவேட்டில் அவர் இல்லை.',
  failed: 'மாணவர் விவரத்தை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே மாணவர் விவரத்தை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  refused: 'உங்கள் பங்கு இந்த மாணவரைத் திறக்க அனுமதிக்கவில்லை.',
  retry: 'மீண்டும் முயலவும்',
  admissionNo: (no) => `சேர்க்கை எண் ${no}`,
  rollNo: (no) => `வரிசை எண் ${no}`,
  edit: 'திருத்து',
  saved: 'சேமிக்கப்பட்டது.',
  photoFailed: 'பதிவு சேமிக்கப்பட்டது, ஆனால் புகைப்படம் பதிவேறவில்லை.',
  figures: {
    attendance: 'இந்த மாத வருகைப்பதிவு',
    attendanceNote: (a, m) => `${m} நாட்களில் ${a}`,
    attendanceNone: 'இன்னும் எதுவும் பதியப்படவில்லை',
    fees: 'நிலுவைக் கட்டணம்',
    feesNote: (n) => (n === 1 ? '1 பில் நிலுவையில்' : `${n} பில்கள் நிலுவையில்`),
    feesClear: 'நிலுவை எதுவும் இல்லை',
    result: 'சமீபத்திய முடிவு',
    resultNone: 'இன்னும் முடிவுகள் இல்லை',
    unavailable: 'ஏற்ற முடியவில்லை',
  },
  tabsLabel: 'மாணவர் பதிவின் பகுதிகள்',
  tabs: {
    overview: 'கண்ணோட்டம்',
    attendance: 'வருகைப்பதிவு',
    fees: 'கட்டணம்',
    academics: 'கல்வி',
    awards: 'விருதுகள்',
    transport: 'போக்குவரத்து',
    consent: 'ஒப்புதல் & சான்றிதழ்கள்',
    kit: 'கிட் & நூலகம்',
    timetable: 'கால அட்டவணை',
    history: 'வரலாறு',
  },
  part: {
    loading: 'ஏற்றுகிறது…',
    denied: 'பதிவின் இந்தப் பகுதியை அணுக உங்களுக்கு அனுமதி இல்லை.',
    failed: 'இந்தப் பகுதியை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
    offline: 'இணைப்பு இல்லை. மீண்டும் இணைந்ததும் இந்தப் பகுதி ஏற்றப்படும்.',
  },
  hiddenForRole: 'உங்கள் பங்கிற்கு மறைக்கப்பட்டது',
  notRecorded: 'பதிவு செய்யப்படவில்லை',
  overview: {
    personal: 'தனிப்பட்டவை',
    contact: 'தொடர்பு',
    health: 'உடல்நலம்',
    ids: 'அரசு அடையாளங்கள்',
    background: 'பின்னணி',
    guardians: 'பாதுகாவலர்களும் செயலி அணுகலும்',
    aiSlot: 'AI மதிப்பீடு',
    fields: {
      dateOfBirth: 'பிறந்த தேதி',
      gender: 'பாலினம்',
      campusName: 'வளாகம்',
      enrolledOn: 'சேர்ந்த தேதி',
      addressLine: 'முகவரி',
      city: 'நகரம்',
      state: 'மாநிலம்',
      pinCode: 'PIN குறியீடு',
      emergencyContactName: 'அவசரத் தொடர்பு',
      emergencyContactPhone: 'அவசரத் தொலைபேசி',
      bloodGroup: 'இரத்த வகை',
      allergies: 'ஒவ்வாமைகள்',
      medicalNotes: 'மருத்துவக் குறிப்புகள்',
      aadhaar: 'ஆதார்',
      apaarId: 'APAAR ID',
      pen: 'PEN',
      rollNumber: 'வரிசை எண்',
      religion: 'மதம்',
      socialCategory: 'சமூகப் பிரிவு',
      motherTongue: 'தாய்மொழி',
      nationality: 'நாட்டுரிமை',
      previousSchool: 'முந்தைய பள்ளி',
    },
  },
  attendance: {
    title: 'வகுப்போடு ஒப்பிட்ட வருகைப்பதிவு',
    child: 'இந்த மாணவர்',
    wholeClass: 'முழு வகுப்பு',
    days: (a, m) => `${m} நாட்களில் ${a} நாட்கள் வருகை`,
    classWithheld: {
      too_few_children: 'வகுப்பு எண்ணிக்கையைக் காட்டக் குழந்தைகள் மிகக் குறைவு',
      no_class: 'எந்த வகுப்பிலும் சேர்க்கப்படவில்லை',
      nothing_recorded: 'வகுப்புக்கு எதுவும் பதிவு செய்யப்படவில்லை',
    },
    none: 'இந்த மாதம் வருகைப்பதிவு எதுவும் பதியப்படவில்லை.',
    range: (from, to) => `${from} – ${to}`,
  },
  fees: {
    invoices: 'பில்கள்',
    receipts: 'ரசீதுகள்',
    inProgress: 'நடைபெறும் கட்டணங்கள்',
    mandates: 'தானியங்கு கட்டண ஆணைகள்',
    noInvoices: 'இந்த மாணவருக்கு எந்த பில்லும் உருவாக்கப்படவில்லை.',
    noReceipts: 'எந்தக் கட்டணமும் பெறப்படவில்லை.',
    counter: {
      record: 'கட்டணம் பதிவு',
      recordFor: (number) => `${number} இல் கட்டணம் பதிவு செய்க`,
      lead: 'அலுவலகத்தில் கொடுத்த பணம்: ரொக்கம், காசோலை, அல்லது பள்ளி கணக்கிற்கு நேரடி வங்கிப் பரிமாற்றம். இது இப்போதே இந்த பில்லில் வரவு வைக்கப்பட்டு அடுத்த ரசீது எண் பெறும்.',
      owedNow: (amount) => `இந்த பில்லில் இன்னும் நிலுவை: ${amount}`,
      amount: 'பெற்ற தொகை (₹)',
      amountHint: 'ரூபாயில், நிலுவைத் தொகை வரை. பைசா இருந்தால் புள்ளிக்குப் பின்.',
      method: 'எப்படி செலுத்தப்பட்டது',
      methods: { cash: 'ரொக்கம்', cheque: 'காசோலை', bank_transfer: 'வங்கிப் பரிமாற்றம்' },
      paidOn: 'பெற்ற தேதி',
      chequeNo: 'காசோலை எண்',
      chequeNoHint: 'காசோலையின் அடியில் அச்சிட்ட ஆறு இலக்கங்கள்.',
      bank: 'காசோலை எந்த வங்கியுடையது',
      utr: 'பரிமாற்றக் குறிப்பு (UTR)',
      utrHint: 'குடும்பத்தின் வங்கிச் செய்தியிலிருந்து: 6 முதல் 30 எழுத்துகள், எண்கள்.',
      note: 'குறிப்பு (விருப்பம்)',
      save: 'கட்டணம் பதிவு',
      saving: 'பதிவாகிறது…',
      cancel: 'ரத்து',
      done: (receipt, owed) => `ரசீது ${receipt} ஆகப் பதிவானது. பில்லில் இன்னும் நிலுவை: ${owed}.`,
      printReceipt: 'ரசீது அச்சிடு',
      close: 'மூடு',
      tooMuch: (amount) => `இது நிலுவையான ${amount} ஐ விட அதிகம்.`,
      badAmount: 'குறைந்தது ₹1 தொகையை உள்ளிடுக.',
      needCheque: 'ஆறு இலக்க காசோலை எண்ணையும் வங்கியையும் உள்ளிடுக.',
      needUtr: 'பரிமாற்றக் குறிப்பை உள்ளிடுக: 6 முதல் 30 எழுத்துகள், எண்கள்.',
      offline: 'நீங்கள் இணைப்பில் இல்லை. எதுவும் பதிவாகவில்லை; இணைந்ததும் மீண்டும் முயலுங்கள்.',
      refused: 'இந்த மாணவருக்கு நீங்கள் கட்டணம் பெற இயலாது.',
      failed: 'கட்டணம் பதிவாகவில்லை.',
      bounce: 'திரும்பியதாகக் குறி',
      bounceFor: (receipt) => `வங்கி திருப்பிய காசோலை: ${receipt}`,
      bounceLead: 'இந்தக் காசோலையின் தொகை மீண்டும் பில்லில் நிலுவையாகும். ரசீது பதிவேட்டில் திரும்பியது எனக் குறிக்கப்பட்டு இருக்கும். காசோலை மீண்டும் செலுத்தி வரவானால், புதிய கட்டணமாகப் பதிவு செய்க.',
      reason: 'வங்கியின் திருப்பு குறிப்பில் உள்ள காரணம்',
      returnedOn: 'திரும்பிய தேதி',
      bounceSave: 'திரும்பியதாகக் குறி',
      bounced: (owed) => `திரும்பியதாகக் குறிக்கப்பட்டது. பில்லில் இப்போது நிலுவை: ${owed}.`,
      needReason: 'வங்கி ஏன் திருப்பியது என்று கூறுக.',
    },
    print: {
      print: 'அச்சிடு',
      printBill: (n) => `பட்டியல் ${n} அச்சிடு`,
      printAll: 'அனைத்துப் பட்டியல்களையும் அச்சிடு',
      printAllTitle: (y) => `அனைத்துப் பட்டியல்கள், ${y}`,
      printReceipt: (n) => `ரசீது ${n} அச்சிடு`,
      billTitle: (n) => `பட்டியல் ${n}`,
      receiptTitle: (n) => `ரசீது ${n}`,
      lead: 'அச்சாகும் பக்கம் இதுவே. மொழியையும் நகல்களையும் தேர்ந்தெடுத்து அச்சிடவும் அல்லது பதிவிறக்கவும்.',
      language: 'மொழி',
      languages: { en: 'English', ta: 'தமிழ்', hi: 'இந்தி' },
      copies: 'நகல்கள்',
      copyOptions: { one: 'ஒரு நகல்', parent: 'பெற்றோர் நகல்', school: 'பள்ளி நகல்', both: 'இரண்டு நகல்களும்' },
      preview: 'அச்சு முன்னோட்டம்',
      download: 'பதிவிறக்கு',
      printNow: 'அச்சிடு',
      cancel: 'மூடு',
      retry: 'மீண்டும் முயற்சி செய்',
      offline: 'நீங்கள் இணைப்பில் இல்லை. பக்கத்திற்கு சேவையகம் தேவை; இணைப்பு வந்ததும் மீண்டும் முயற்சிக்கவும்.',
      refused: 'இதை அச்சிட உங்களுக்கு அனுமதி இல்லை.',
      missing: 'இங்கே அச்சிட இனி எதுவும் இல்லை. அது நீக்கப்பட்டிருக்கலாம்.',
      failed: 'பக்கத்தைத் தயாரிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.',
    },
    noInProgress: 'எந்தக் கட்டணமும் நடைபெறவில்லை.',
    noMandates: 'தானியங்கு கட்டண ஆணை எதுவும் அமைக்கப்படவில்லை.',
    due: (d) => `நிலுவை தேதி ${d}`,
    owed: (a) => `${a} நிலுவை`,
    paidOf: (p, n) => `${n}-இல் ${p} செலுத்தப்பட்டது`,
    holdsUntil: (w) => `${w} வரை நிறுத்தி வைக்கப்பட்டது`,
    upTo: (a, f) => `${a} வரை, ${f}`,
    invoiceStatus: { issued: 'வழங்கப்பட்டது', part_paid: 'பகுதி செலுத்தப்பட்டது', paid: 'செலுத்தப்பட்டது', void: 'செல்லாது' },
    receiptStatus: { succeeded: 'பெறப்பட்டது', refunded: 'திருப்பி அளிக்கப்பட்டது' },
    mandateStatus: {
      pending: 'நிலுவையில்',
      active: 'செயலில்',
      paused: 'இடைநிறுத்தப்பட்டது',
      revoked: 'திரும்பப் பெறப்பட்டது',
      expired: 'காலாவதியானது',
      failed: 'தோல்வி',
    },
    frequency: {
      daily: 'தினசரி',
      weekly: 'வாராந்திர',
      monthly: 'மாதாந்திர',
      quarterly: 'காலாண்டு',
      half_yearly: 'அரையாண்டு',
      yearly: 'ஆண்டுதோறும்',
      as_presented: 'கோரிக்கையின்படி',
    },
    method: {
      upi: 'UPI',
      card: 'அட்டை',
      netbanking: 'நெட் பேங்கிங்',
      cash: 'ரொக்கம்',
      cheque: 'காசோலை',
      bank_transfer: 'வங்கிப் பரிமாற்றம்',
    },
  },
  academics: {
    results: 'தேர்வு முடிவுகள்',
    comparison: 'வகுப்போடு ஒப்பீடு',
    homework: 'வீட்டுப்பாடம்',
    streak: 'கற்றல் தொடர்',
    practice: 'பயிற்சி',
    noResults: 'இந்த மாணவருக்கு எந்த முடிவும் வெளியிடப்படவில்லை.',
    noComparison: 'ஒப்பிட இன்னும் எதுவும் இல்லை.',
    noHomework: 'வீட்டுப்பாடம் எதுவும் கொடுக்கப்படவில்லை.',
    noPractice: 'இன்னும் பயிற்சி எதுவும் செய்யப்படவில்லை.',
    absent: 'வரவில்லை',
    marks: (m, t) => `${m} / ${t}`,
    classAverage: (p) => `வகுப்பு ${p}`,
    compareWithheld: 'வகுப்பு எண்ணிக்கை மறைக்கப்பட்டது',
    dueOn: (d) => `நிலுவை தேதி ${d}`,
    homeworkState: {
      not_started: 'தொடங்கவில்லை',
      missing: 'சமர்ப்பிக்கவில்லை',
      submitted: 'சமர்ப்பிக்கப்பட்டது',
      returned: 'திருப்பி அனுப்பப்பட்டது',
      marked: 'மதிப்பிடப்பட்டது',
    },
    late: 'தாமதம்',
    streakDays: (n) => (n === 1 ? '1 நாள்' : `${n} நாட்கள்`),
    bestStreak: (n) => `சிறந்தது ${n}`,
    learnedToday: 'இன்று கற்றார்',
    notToday: 'இன்று இன்னும் இல்லை',
    attempts: (n, s) => `${s} தொகுப்புகளில் ${n} முயற்சிகள்`,
    rightWeek: (now, before) => `இந்த வாரம் ${now} சரி, கடந்த வாரம் ${before}`,
    best: (c, t) => `சிறந்தது ${c}/${t}`,
  },
  awards: {
    title: 'விருதுகளும் சாதனைகளும்',
    none: 'இன்னும் விருதுகள் எதுவும் பதிவு செய்யப்படவில்லை.',
    year: (y) => y,
    level: {
      class: 'வகுப்பு',
      school: 'பள்ளி',
      district: 'மாவட்டம்',
      state: 'மாநிலம்',
      national: 'தேசிய',
      international: 'சர்வதேச',
    },
    category: { academic: 'கல்வி', sports: 'விளையாட்டு', arts: 'கலை', conduct: 'நடத்தை', other: 'பிற' },
    certificate: 'சான்றிதழ் பதிவில் உள்ளது',
    openCertificate: 'சான்றிதழ்',
    add: 'விருது சேர்',
    change: 'மாற்று',
    remove: 'நீக்கு',
    addTitle: 'விருது ஒன்றைச் சேர்',
    changeTitle: (t) => `“${t}”-ஐ மாற்று`,
    formDescription: 'குழந்தை என்ன வென்றது, எப்போது, எந்த நிலை வரை சென்றது. ஸ்கேன் செய்த சான்றிதழையும் இணைக்கலாம்.',
    fields: {
      title: 'தலைப்பு',
      category: 'வகை',
      level: 'நிலை',
      awardedOn: 'வழங்கப்பட்ட தேதி',
      note: 'குறிப்பு',
      certificate: 'சான்றிதழ்',
      certificateHint: 'PDF, JPEG, PNG அல்லது WebP, 5 MB வரை.',
      certificateOnFile: (n) => `பதிவில் உள்ளது: ${n}. மாற்ற ஒரு கோப்பைத் தேர்ந்தெடுக்கவும்.`,
    },
    save: 'சேமி',
    saving: 'சேமிக்கிறது…',
    cancel: 'ரத்துசெய்',
    removeTitle: (t) => `“${t}”-ஐ நீக்கவா?`,
    removeBody: 'தவறுதலாகப் பதிந்த விருதுக்கு. அதன் சான்றிதழும் நீக்கப்படும்; அது என்ன சொன்னது என்பதைத் தணிக்கைப் பதிவு வைத்திருக்கும்.',
    keep: 'வைத்திரு',
    removing: 'நீக்குகிறது…',
    refused: {
      title: 'விருதுக்குத் தலைப்பு தேவை.',
      day: 'விருது வழங்கப்பட்ட நாளைக் குறிப்பிடவும்.',
      future: 'விருதுக்கு எதிர்காலத் தேதி இட முடியாது.',
      fileType: 'சான்றிதழ் PDF, JPEG, PNG அல்லது WebP ஆக இருக்க வேண்டும்.',
      fileSize: 'சான்றிதழ் 5 MB வரை இருக்கலாம்.',
      nothing: 'எதுவும் மாறவில்லை.',
      failed: 'இதைச் சேமிக்க முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
      offline: 'இணைப்பு இல்லை. எதுவும் சேமிக்கப்படவில்லை.',
    },
    certificateFailed: (why) => `விருது சேமிக்கப்பட்டது, ஆனால் சான்றிதழ் சேமிக்கப்படவில்லை: ${why}`,
    added: (t) => `“${t}” சேர்க்கப்பட்டது.`,
    changed: (t) => `“${t}” மாற்றப்பட்டது.`,
    removed: (t) => `“${t}” நீக்கப்பட்டது.`,
  },
  transport: {
    route: 'வழித்தடமும் நிறுத்தமும்',
    riding: 'பேருந்து விடுப்பு நாட்களும் நிறுத்த மாற்றங்களும்',
    notOnRoute: 'பள்ளி வழித்தடம் எதிலும் இல்லை.',
    routeStop: (r, s) => `${r} · ${s}`,
    since: (d) => `${d} முதல்`,
    pickup: (t) => `ஏற்றுதல் ${t}`,
    drop: (t) => `இறக்குதல் ${t}`,
    notRidingToday: 'இன்று பேருந்தில் வரவில்லை',
    noRequests: 'பேருந்து விடுப்பு நாட்களோ நிறுத்த மாற்றங்களோ இல்லை.',
    offBus: (f, t) => `பேருந்து விடுப்பு ${f} – ${t}`,
    stopChange: (r, s, f) => `${f} முதல் ${r} · ${s}-க்கு`,
  },
  consent: {
    title: 'ஒப்புதல்',
    certificates: 'சான்றிதழ்கள்',
    noCertificates: 'சான்றிதழ்கள் எதுவும் வழங்கப்படவில்லை.',
    state: { granted: 'வழங்கப்பட்டது', withdrawn: 'திரும்பப் பெறப்பட்டது', none: 'பதிவு செய்யப்படவில்லை' },
    cancelled: 'ரத்துசெய்யப்பட்டது',
    issued: (d) => `${d} அன்று வழங்கப்பட்டது`,
  },
  library: {
    title: 'நூலகப் புத்தகங்கள்',
    none: 'புத்தகம் எதுவும் எடுக்கப்படவில்லை.',
    out: (i, d) => `${i} அன்று எடுத்தது, ${d}-க்குள் திருப்ப வேண்டும்`,
    returned: (d) => `${d} அன்று திருப்பப்பட்டது`,
    overdue: (n) => (n === 1 ? '1 நாள் தாமதம்' : `${n} நாட்கள் தாமதம்`),
    fine: (a) => `அபராதம் ${a}`,
  },
  timetable: {
    title: 'இந்த வாரம்',
    none: 'இந்த மாணவரின் பிரிவுக்குக் கால அட்டவணை எதுவும் வெளியிடப்படவில்லை.',
    holiday: 'பள்ளி விடுமுறை',
    noLessons: 'பாடங்கள் இல்லை',
  },
  history: {
    title: 'இந்தப் பதிவில் செய்த மாற்றங்கள்',
    none: 'இன்னும் எதுவும் மாற்றப்படவில்லை.',
    by: (w) => `${w} மூலம்`,
    system: 'அமைப்பு',
  },
  aiReading: {
    title: 'AI மதிப்பீடு',
    writtenWithAi: 'AI உதவியுடன் எழுதப்பட்டது',
    loading: 'AI மதிப்பீடு ஏற்றுகிறது…',
    asOf: (w) => `${w} நிலவரப்படியான எண்ணிக்கைகளிலிருந்து`,
    status: {
      draft: 'வரைவு',
      approved: 'ஆசிரியர் ஒப்புதல் அளித்தது',
      edited_and_approved: 'ஆசிரியர் திருத்தி ஒப்புதல் அளித்தது',
      dropped: 'கைவிடப்பட்டது',
    },
    draftNote: 'பணியாளர்களுக்கான வரைவு. ஆசிரியர் ஒப்புதல் அளித்த பிறகே குடும்பங்கள் மதிப்பீட்டைப் பார்ப்பார்கள்.',
    strengths: 'பலங்கள்',
    concerns: 'கவலைகள்',
    nextSteps: 'அடுத்த படிகள்',
    none: 'இன்னும் AI மதிப்பீடு இல்லை. இந்த மாணவருக்குப் புதிதாக ஏதேனும் பதிவானதும் இரவில் ஒன்று எழுதப்படும்.',
    readAgain: 'மீண்டும் மதிப்பிடு',
    reading: 'மதிப்பிடுகிறது…',
    readFailed: 'மதிப்பீட்டை எழுத முடியவில்லை. எதுவும் மாற்றப்படவில்லை; மீண்டும் முயலவும்.',
    noConsent: 'இந்த மாணவரின் முன்னேற்றத்தை AI மதிப்பிட ஒப்புதல் பதிவில் இல்லை, எனவே எதுவும் எழுதப்படவில்லை.',
    consentWithdrawn: 'இந்த மாணவரின் முன்னேற்றத்தை AI மதிப்பிடுவதற்கான ஒப்புதல் திரும்பப் பெறப்பட்டது, எனவே எதுவும் எழுதப்படவில்லை.',
    addonOff: 'இந்தப் பள்ளிக்கு Claude துணைச் சேவை இயக்கப்படவில்லை, எனவே மாணவர்கள் AI மூலம் மதிப்பிடப்படுவதில்லை.',
    capReached: 'இந்த மாத Claude செலவு பள்ளியின் வரம்பை எட்டிவிட்டது. மதிப்பீடுகள் அடுத்த மாதம் மீண்டும் தொடங்கும்.',
    denied: 'இந்த மாணவரின் மதிப்பெண்களைப் பார்க்கும் பணியாளர்களுக்கு மட்டுமே AI மதிப்பீடுகள்.',
    offline: 'இணைப்பு இல்லை, எனவே AI மதிப்பீட்டை ஏற்ற முடியவில்லை.',
    failed: 'AI மதிப்பீட்டை ஏற்ற முடியவில்லை.',
    thisPupil: 'இந்த மாணவர்',
  },
};
