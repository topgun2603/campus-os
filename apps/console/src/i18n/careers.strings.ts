/** Careers in the console (S4-WEB-50). Its own file, so these words sit together. */
export interface CareersStrings {
  title: string;
  lead: string;
  module: string;
  failed: string;
  offline: string;
  offlineNote: string;
  offlineWrite: string;
  empty: string;
  emptyAction: string;
  refresh: string;
  newPosting: string;
  back: string;
  stats: {
    open: string;
    openNote: string;
    drafts: string;
    draftsNote: string;
    closed: string;
    closedNote: string;
    applicants: string;
    applicantsNote: string;
  };
  search: string;
  statusLabel: string;
  filters: Record<'all' | 'draft' | 'published' | 'closed', string>;
  from: string;
  to: string;
  noMatch: string;
  tableLabel: string;
  col: { posting: string; campus: string; status: string; pay: string; applicants: string; closes: string; posted: string; actions: string };
  status: Record<'draft' | 'published' | 'closed', string>;
  noClosing: string;
  closingPassed: string;
  closedExpired: string;
  reopenWithDate: { label: string; confirm: string; cancel: string };
  takenDown: { badge: string; byCampusOs: string; reasonIs: string; final: string };
  pay: (min: string, max: string) => string;
  roles: Record<string, string>;
  types: Record<'full_time' | 'part_time' | 'contract', string>;
  /** The words for the school-and-perks keys (S4-API-59), in the form and on the list. */
  school: {
    mediums: Record<'english' | 'hindi' | 'regional', string>;
    campusKinds: Record<'day' | 'residential' | 'day_boarding', string>;
    pupils: Record<'co_ed' | 'girls' | 'boys', string>;
    perks: Record<'pf' | 'esi' | 'gratuity' | 'medical' | 'housing' | 'meals' | 'transport' | 'child_fee_waiver' | 'paid_leave', string>;
  };
  actions: { applicants: string; edit: string; publish: string; reopen: string; close: string };
  readOnly: string;
  published: (title: string) => string;
  closedDone: (title: string) => string;
  refused: string;
  conflict: string;
  actionFailed: string;
  form: {
    titleNew: string;
    titleEdit: string;
    lead: string;
    closedNote: string;
    campusFixed: string;
    fields: {
      title: string;
      campus: string;
      role: string;
      type: string;
      subject: string;
      level: string;
      salaryMin: string;
      salaryMax: string;
      experienceMin: string;
      experienceMax: string;
      openings: string;
      closesOn: string;
      urgent: string;
      summary: string;
      perks: string;
      responsibilities: string;
      requirements: string;
      benefits: string;
      hours: string;
      startDate: string;
      mediums: string;
      campusKind: string;
      pupils: string;
      requiredTraining: string;
      perkKeys: string;
    };
    schoolSection: { title: string; lead: string };
    hints: { salary: string; experienceMax: string; closesOn: string; perks: string; lines: string; mediums: string; requiredTraining: string; perkKeys: string };
    errors: Record<
      | 'title' | 'titleLong' | 'branch' | 'salary' | 'salaryOrder' | 'experience' | 'experienceOrder' | 'openings' | 'summary'
      | 'subject' | 'level' | 'perks' | 'hours' | 'startDate' | 'lines' | 'mediums',
      string
    >;
    fixThese: string;
    save: string;
    saveDraft: string;
    saving: string;
    cancel: string;
    saved: (title: string) => string;
  };
  board: {
    title: (posting: string) => string;
    lead: string;
    columns: Record<'applied' | 'shortlisted' | 'interview' | 'offer' | 'hired' | 'rejected' | 'withdrawn', string>;
    columnEmpty: string;
    withdrawnNote: string;
    none: string;
    loadFailed: string;
    retry: string;
    applied: (date: string) => string;
    years: (n: number) => string;
    interviewOn: (when: string) => string;
    profile: string;
    move: string;
    hiredNote: string;
    withdrawnCard: string;
  };
  statuses: Record<'submitted' | 'viewed' | 'shortlisted' | 'interview' | 'offered' | 'hired' | 'not_selected' | 'withdrawn', string>;
  person: {
    contact: string;
    headline: string;
    city: string;
    experience: string;
    subjects: string;
    boards: string;
    qualifications: string;
    about: string;
    coverNote: string;
    expected: string;
    notice: string;
    noticeDays: (n: number) => string;
    answers: string;
    timeline: string;
    none: string;
    loading: string;
    failed: string;
    currentJob: string;
    currentPay: string;
    experienceHistory: string;
    educationTitle: string;
    trainingTitle: string;
    languages: string;
    skills: string;
    preferences: string;
    preferredCities: string;
    relocate: string;
    relocateYes: string;
    relocateNo: string;
    gender: string;
    age: string;
    ageYears: (n: number) => string;
    genders: Record<'female' | 'male' | 'other', string>;
    present: string;
    pursuing: string;
    validUntil: (date: string) => string;
    duration: (years: number, months: number) => string;
    classes: (list: string) => string;
    score: (value: string) => string;
    modes: Record<'regular' | 'distance', string>;
    levels: Record<'secondary' | 'higher_secondary' | 'diploma' | 'bachelor' | 'master' | 'mphil' | 'phd' | 'other', string>;
    trainingKinds: Record<'bed' | 'deled' | 'ntt' | 'montessori' | 'bped' | 'med' | 'ctet_1' | 'ctet_2' | 'state_tet' | 'net' | 'set' | 'other', string>;
  };
  resume: { download: string; downloading: string; none: string; note: string; failed: string };
  moveForm: {
    title: string;
    to: string;
    note: string;
    noteHint: string;
    interviewAt: string;
    interviewNeeded: string;
    pick: string;
    send: string;
    sending: string;
    done: (name: string, status: string) => string;
    close: string;
  };
  /** The pipeline's filter bar, fit, bulk moves and export (S4-API-60). */
  pipeline: {
    filtersLabel: string;
    search: string;
    experience: string;
    minYears: string;
    maxYears: string;
    training: string;
    trainingNone: string;
    trainingCount: (n: number) => string;
    education: string;
    educationAny: string;
    educationAtLeast: (level: string) => string;
    more: string;
    moreCount: (n: number) => string;
    employed: string;
    employedAny: string;
    employedYes: string;
    employedNo: string;
    notice: string;
    inBand: string;
    city: string;
    relocate: string;
    board: string;
    boardAny: string;
    subject: string;
    sort: string;
    sorts: Record<'fit' | 'newest' | 'experience' | 'expected', string>;
    activeLabel: string;
    remove: (what: string) => string;
    clearAll: string;
    showing: (matching: number, total: number) => string;
    noMatch: string;
    clearFilters: string;
    updating: string;
    chip: {
      q: (q: string) => string;
      years: (min: string | null, max: string | null) => string;
      training: (name: string) => string;
      education: (level: string) => string;
      employed: string;
      notEmployed: string;
      notice: (days: number) => string;
      inBand: string;
      city: (city: string) => string;
      relocate: string;
      board: (board: string) => string;
      subject: (subject: string) => string;
    };
    fit: {
      score: (n: number) => string;
      meets: (list: string) => string;
      missing: (list: string) => string;
      title: string;
      met: Record<'training' | 'experience' | 'subject' | 'pay' | 'city' | 'board', string>;
      missed: Record<'training' | 'experience' | 'subject' | 'pay' | 'city' | 'board', string>;
    };
    select: {
      card: (name: string) => string;
      lane: (lane: string) => string;
    };
    bulk: {
      label: string;
      selected: (n: number) => string;
      clear: string;
      shortlist: string;
      notSelected: string;
      interview: string;
      note: string;
      interviewAt: string;
      interviewNeeded: string;
      confirmInterview: string;
      cancel: string;
      moving: string;
      moved: (n: number, status: string) => string;
      skipped: (n: number) => string;
      failed: string;
      dismiss: string;
    };
    export: { label: string; exporting: string; failed: string };
  };
}

export const careersEn: CareersStrings = {
  title: 'Careers',
  lead: 'Post jobs, and move each applicant through shortlist, interview and offer. What you write on a move goes on the candidate’s own timeline.',
  module: 'careers',
  failed: 'The postings could not be loaded.',
  offline: 'You are offline, so the postings could not be loaded.',
  offlineNote: 'You are offline. What is on screen is as it was; nothing can be changed until you are back.',
  offlineWrite: 'You are offline. Nothing was changed.',
  empty: 'No jobs posted yet.',
  emptyAction: 'Post your first job',
  refresh: 'Refresh',
  newPosting: 'New posting',
  back: 'All postings',
  stats: {
    open: 'Open now',
    openNote: 'Published and taking applications',
    drafts: 'Drafts',
    draftsNote: 'Not on the board yet',
    closed: 'Closed',
    closedNote: 'No longer taking applications',
    applicants: 'Applicants',
    applicantsNote: 'Across all postings, withdrawn not counted',
  },
  search: 'Search title, subject or role',
  statusLabel: 'Status',
  filters: { all: 'All', draft: 'Drafts', published: 'Published', closed: 'Closed' },
  from: 'Posted from',
  to: 'Posted to',
  noMatch: 'No posting matches these filters.',
  tableLabel: 'Postings',
  col: { posting: 'Posting', campus: 'Campus', status: 'Status', pay: 'Pay', applicants: 'Applicants', closes: 'Closes', posted: 'Posted', actions: 'Actions' },
  status: { draft: 'Draft', published: 'Published', closed: 'Closed' },
  noClosing: 'No closing date',
  closingPassed: 'Closing date has passed',
  takenDown: {
    badge: 'Taken down',
    byCampusOs: 'Taken down by Campus OS',
    reasonIs: 'Reason given',
    final: 'This is final. The posting cannot be published, edited or closed again; post the job afresh if it should run.',
  },
  closedExpired: 'Its closing date has passed. Reopen it with a new one.',
  reopenWithDate: { label: 'New closing date', confirm: 'Reopen', cancel: 'Cancel' },
  pay: (min, max) => `${min} to ${max} a month`,
  roles: {
    pgt: 'PGT',
    tgt: 'TGT',
    prt: 'PRT',
    'pre-primary': 'Pre-primary teacher',
    'special-educator': 'Special educator',
    'sports-coach': 'Sports coach',
    coordinator: 'Coordinator',
    'vice-principal': 'Vice principal',
    counsellor: 'Counsellor',
    librarian: 'Librarian',
    'lab-assistant': 'Lab assistant',
    accountant: 'Accountant',
    'transport-manager': 'Transport manager',
    'front-office': 'Front office',
  },
  types: { full_time: 'Full time', part_time: 'Part time', contract: 'Contract' },
  school: {
    mediums: { english: 'English medium', hindi: 'Hindi medium', regional: 'Regional language medium' },
    campusKinds: { day: 'Day school', residential: 'Residential', day_boarding: 'Day boarding' },
    pupils: { co_ed: 'Co-ed', girls: 'Girls’ school', boys: 'Boys’ school' },
    perks: {
      pf: 'PF',
      esi: 'ESI',
      gratuity: 'Gratuity',
      medical: 'Medical cover',
      housing: 'Housing',
      meals: 'Meals',
      transport: 'Transport',
      child_fee_waiver: 'Fee waiver for your children',
      paid_leave: 'Paid leave',
    },
  },
  actions: { applicants: 'Applicants', edit: 'Edit', publish: 'Publish', reopen: 'Reopen', close: 'Close' },
  readOnly: 'You can read postings and applicants here. Changing them needs write access to Careers.',
  published: (title) => `${title} is published.`,
  closedDone: (title) => `${title} is closed.`,
  refused: 'The school’s rules refused this:',
  conflict: 'This cannot be done in the posting’s current state.',
  actionFailed: 'That did not go through. Nothing was changed.',
  form: {
    titleNew: 'New posting',
    titleEdit: 'Edit posting',
    lead: 'It is saved as a draft. Publish it from the list when it is ready.',
    closedNote: 'A closed posting is reopened before it is changed.',
    campusFixed: 'A posting stays at its campus. Close it and post again to move it.',
    fields: {
      title: 'Job title',
      campus: 'Campus',
      role: 'Role',
      type: 'Type',
      subject: 'Subject',
      level: 'Level or classes',
      salaryMin: 'Pay from (₹ a month)',
      salaryMax: 'Pay up to (₹ a month)',
      experienceMin: 'Experience from (years)',
      experienceMax: 'Experience up to (years)',
      openings: 'Openings',
      closesOn: 'Last day to apply',
      urgent: 'Mark as urgent',
      summary: 'Summary',
      perks: 'Perks',
      responsibilities: 'Responsibilities',
      requirements: 'Requirements',
      benefits: 'Benefits',
      hours: 'Hours',
      startDate: 'Start date',
      mediums: 'Medium of instruction',
      campusKind: 'Kind of campus',
      pupils: 'Who the school teaches',
      requiredTraining: 'Training and tests required',
      perkKeys: 'Perks you offer',
    },
    schoolSection: { title: 'School and perks', lead: 'Candidates see these on the posting and can filter the board by them.' },
    hints: {
      salary: 'Whole rupees, from 5,000 to 10,00,000. Every salary is shown on the board.',
      experienceMax: 'Leave empty for no upper limit.',
      closesOn: 'After this day it leaves the board and takes no more applications.',
      perks: 'Up to six, separated by commas.',
      lines: 'One to a line.',
      mediums: 'Choose at least one.',
      requiredTraining: 'Leave all off if none is required.',
      perkKeys: 'Only what the school gives. Other perks go in the free-text list above.',
    },
    errors: {
      title: 'Give the job a title.',
      titleLong: 'The title can be at most 140 characters.',
      branch: 'Choose the campus the job is at.',
      salary: 'Pay must be a whole number of rupees between 5,000 and 10,00,000.',
      salaryOrder: 'The top of the pay range cannot be below the bottom.',
      experience: 'Experience must be a whole number of years, 0 to 50.',
      experienceOrder: 'The upper experience cannot be below the lower.',
      openings: 'Openings must be a whole number from 1 to 500.',
      summary: 'The summary can be at most 400 characters.',
      subject: 'The subject can be at most 60 characters.',
      level: 'The level can be at most 60 characters.',
      perks: 'At most six perks, each up to 40 characters.',
      hours: 'The hours can be at most 120 characters.',
      startDate: 'The start date can be at most 120 characters.',
      lines: 'At most 20 lines, each up to 300 characters.',
      mediums: 'Choose at least one medium of instruction.',
    },
    fixThese: 'Fix the marked fields to save.',
    save: 'Save changes',
    saveDraft: 'Save as draft',
    saving: 'Saving…',
    cancel: 'Cancel',
    saved: (title) => `${title} is saved.`,
  },
  board: {
    title: (posting) => `Applicants for ${posting}`,
    lead: 'Applied, shortlisted, interview, offer, hired, rejected. Applicants who withdrew are shown apart, because only the candidate withdraws.',
    columns: {
      applied: 'Applied',
      shortlisted: 'Shortlisted',
      interview: 'Interview',
      offer: 'Offer',
      hired: 'Hired',
      rejected: 'Rejected',
      withdrawn: 'Withdrawn',
    },
    columnEmpty: 'Nobody here',
    withdrawnNote: 'The candidate withdrew. These cannot be moved.',
    none: 'Nobody has applied to this posting yet.',
    loadFailed: 'The applicants could not be loaded.',
    retry: 'Try again',
    applied: (date) => `Applied ${date}`,
    years: (n) => (n === 1 ? '1 year' : `${n} years`),
    interviewOn: (when) => `Interview ${when}`,
    profile: 'Profile',
    move: 'Move',
    hiredNote: 'Hired: this applicant does not move.',
    withdrawnCard: 'Withdrawn: this applicant does not move.',
  },
  statuses: {
    submitted: 'Applied',
    viewed: 'Applied, viewed',
    shortlisted: 'Shortlisted',
    interview: 'Interview',
    offered: 'Offer made',
    hired: 'Hired',
    not_selected: 'Rejected',
    withdrawn: 'Withdrawn',
  },
  person: {
    contact: 'Contact',
    headline: 'Headline',
    city: 'City',
    experience: 'Experience',
    subjects: 'Subjects',
    boards: 'Boards',
    qualifications: 'Qualifications',
    about: 'About',
    coverNote: 'Cover note',
    expected: 'Expected pay',
    notice: 'Notice period',
    noticeDays: (n) => (n === 0 ? 'Can join at once' : `${n} days`),
    answers: 'Answers to your questions',
    timeline: 'Timeline',
    none: 'Not given',
    loading: 'Opening the profile…',
    failed: 'The profile could not be opened.',
    currentJob: 'Current',
    currentPay: 'Current pay',
    experienceHistory: 'Experience',
    educationTitle: 'Education',
    trainingTitle: 'Teacher training and eligibility',
    languages: 'Languages',
    skills: 'Skills',
    preferences: 'Preferences',
    preferredCities: 'Preferred cities',
    relocate: 'Willing to relocate',
    relocateYes: 'Yes',
    relocateNo: 'No',
    gender: 'Gender',
    age: 'Age',
    ageYears: (n) => `Age ${n}`,
    genders: { female: 'Female', male: 'Male', other: 'Other' },
    present: 'Present',
    pursuing: 'Pursuing',
    validUntil: (date) => `Valid until ${date}`,
    duration: (y, m) => [y > 0 ? (y === 1 ? '1 yr' : `${y} yrs`) : '', m > 0 ? (m === 1 ? '1 mo' : `${m} mos`) : ''].filter(Boolean).join(' '),
    classes: (list) => `Classes ${list}`,
    score: (value) => `Score ${value}`,
    modes: { regular: 'Regular', distance: 'Distance' },
    levels: {
      secondary: 'Class 10',
      higher_secondary: 'Class 12',
      diploma: 'Diploma',
      bachelor: 'Bachelor’s',
      master: 'Master’s',
      mphil: 'M.Phil.',
      phd: 'Ph.D.',
      other: 'Other',
    },
    trainingKinds: {
      bed: 'B.Ed.',
      deled: 'D.El.Ed.',
      ntt: 'NTT',
      montessori: 'Montessori training',
      bped: 'B.P.Ed.',
      med: 'M.Ed.',
      ctet_1: 'CTET Paper I',
      ctet_2: 'CTET Paper II',
      state_tet: 'State TET',
      net: 'UGC NET',
      set: 'State SET',
      other: 'Training',
    },
  },
  resume: {
    download: 'Download resume',
    downloading: 'Downloading…',
    none: 'No resume came with this application.',
    note: 'Each download is recorded.',
    failed: 'The resume could not be downloaded.',
  },
  moveForm: {
    title: 'Move this applicant',
    to: 'Move to',
    note: 'Note (visible to the candidate)',
    noteHint: 'The candidate reads this on their own timeline. Up to 500 characters.',
    interviewAt: 'Interview date and time',
    interviewNeeded: 'An interview needs a date and time.',
    pick: 'Choose where to move this applicant.',
    send: 'Move applicant',
    sending: 'Moving…',
    done: (name, status) => `${name} is now: ${status}.`,
    close: 'Close',
  },
  pipeline: {
    filtersLabel: 'Filter applicants',
    search: 'Search applicants',
    experience: 'Experience (years)',
    minYears: 'From',
    maxYears: 'To',
    training: 'Training held',
    trainingNone: 'Any training',
    trainingCount: (n) => `${n} chosen`,
    education: 'Education',
    educationAny: 'Any education',
    educationAtLeast: (level) => `${level} or above`,
    more: 'More filters',
    moreCount: (n) => `More filters (${n})`,
    employed: 'Currently employed',
    employedAny: 'Any',
    employedYes: 'Yes',
    employedNo: 'No',
    notice: 'Notice period up to (days)',
    inBand: 'Expected pay within this posting’s band',
    city: 'City',
    relocate: 'Willing to relocate',
    board: 'Board taught',
    boardAny: 'Any',
    subject: 'Subject',
    sort: 'Sort by',
    sorts: { fit: 'Best fit', newest: 'Newest', experience: 'Most experience', expected: 'Lowest expected pay' },
    activeLabel: 'Filters in force',
    remove: (what) => `Remove filter: ${what}`,
    clearAll: 'Clear all',
    showing: (matching, total) => `Showing ${matching} of ${total}`,
    noMatch: 'No applicants match these filters.',
    clearFilters: 'Clear filters',
    updating: 'Updating…',
    chip: {
      q: (q) => `Search: ${q}`,
      years: (min, max) => (min !== null && max !== null ? `${min}–${max} years` : min !== null ? `${min}+ years` : `Up to ${max} years`),
      training: (name) => `Holds ${name}`,
      education: (level) => `${level} or above`,
      employed: 'Employed now',
      notEmployed: 'Not employed now',
      notice: (days) => `Notice up to ${days} days`,
      inBand: 'Pay within band',
      city: (city) => `City: ${city}`,
      relocate: 'Will relocate',
      board: (board) => `Board: ${board}`,
      subject: (subject) => `Subject: ${subject}`,
    },
    fit: {
      score: (n) => `Fit ${n} out of 100`,
      meets: (list) => `Meets: ${list}`,
      missing: (list) => `Missing: ${list}`,
      title: 'Fit for this posting',
      met: { training: 'required training', experience: 'experience', subject: 'subject', pay: 'pay within band', city: 'city', board: 'board' },
      missed: { training: 'required training', experience: 'experience', subject: 'subject', pay: 'pay above band', city: 'city', board: 'board' },
    },
    select: {
      card: (name) => `Select ${name}`,
      lane: (lane) => `Select everyone in ${lane} who can be moved`,
    },
    bulk: {
      label: 'Move the selected applicants',
      selected: (n) => (n === 1 ? '1 selected' : `${n} selected`),
      clear: 'Clear selection',
      shortlist: 'Shortlist',
      notSelected: 'Not selected',
      interview: 'Move to interview',
      note: 'Note for the candidates (optional)',
      interviewAt: 'Interview date and time',
      interviewNeeded: 'An interview needs a date and time.',
      confirmInterview: 'Move to interview',
      cancel: 'Cancel',
      moving: 'Moving…',
      moved: (n, status) => (n === 1 ? `1 applicant moved to ${status}.` : `${n} applicants moved to ${status}.`),
      skipped: (n) => (n === 1 ? '1 was skipped:' : `${n} were skipped:`),
      failed: 'The applicants could not be moved. Nothing was changed.',
      dismiss: 'Dismiss',
    },
    export: { label: 'Export CSV', exporting: 'Exporting…', failed: 'The list could not be exported.' },
  },
};

export const careersHi: CareersStrings = {
  title: 'करियर',
  lead: 'नौकरियाँ पोस्ट करें और हर आवेदक को शॉर्टलिस्ट, इंटरव्यू और ऑफ़र तक आगे बढ़ाएँ। आगे बढ़ाते समय आप जो लिखते हैं, वह उम्मीदवार की अपनी टाइमलाइन पर दिखता है।',
  module: 'करियर',
  failed: 'पद लोड नहीं हो सके।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए पद लोड नहीं हो सके।',
  offlineNote: 'आप ऑफ़लाइन हैं। स्क्रीन पर वही है जो पहले था; वापस जुड़ने तक कुछ बदला नहीं जा सकता।',
  offlineWrite: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला गया।',
  empty: 'अभी कोई नौकरी पोस्ट नहीं की गई।',
  emptyAction: 'पहली नौकरी पोस्ट करें',
  refresh: 'ताज़ा करें',
  newPosting: 'नया पद',
  back: 'सभी पद',
  stats: {
    open: 'अभी खुले',
    openNote: 'प्रकाशित और आवेदन ले रहे हैं',
    drafts: 'ड्राफ़्ट',
    draftsNote: 'अभी बोर्ड पर नहीं',
    closed: 'बंद',
    closedNote: 'अब आवेदन नहीं ले रहे',
    applicants: 'आवेदक',
    applicantsNote: 'सभी पदों पर, वापस लिए गए नहीं गिने',
  },
  search: 'शीर्षक, विषय या भूमिका खोजें',
  statusLabel: 'स्थिति',
  filters: { all: 'सभी', draft: 'ड्राफ़्ट', published: 'प्रकाशित', closed: 'बंद' },
  from: 'पोस्ट की तारीख से',
  to: 'पोस्ट की तारीख तक',
  noMatch: 'इन फ़िल्टरों से कोई पद मेल नहीं खाता।',
  tableLabel: 'पद',
  col: { posting: 'पद', campus: 'कैंपस', status: 'स्थिति', pay: 'वेतन', applicants: 'आवेदक', closes: 'अंतिम तिथि', posted: 'पोस्ट किया', actions: 'कार्रवाई' },
  status: { draft: 'ड्राफ़्ट', published: 'प्रकाशित', closed: 'बंद' },
  noClosing: 'कोई अंतिम तिथि नहीं',
  closingPassed: 'अंतिम तिथि बीत चुकी है',
  takenDown: {
    badge: 'हटाया गया',
    byCampusOs: 'Campus OS ने हटाया',
    reasonIs: 'बताया गया कारण',
    final: 'यह अंतिम है। इस पद को दोबारा प्रकाशित, संपादित या बंद नहीं किया जा सकता; ज़रूरत हो तो नौकरी नए सिरे से पोस्ट करें।',
  },
  closedExpired: 'अंतिम तिथि बीत चुकी है। नई अंतिम तिथि देकर इसे फिर खोलें।',
  reopenWithDate: { label: 'नई अंतिम तिथि', confirm: 'फिर खोलें', cancel: 'रद्द करें' },
  pay: (min, max) => `${min} से ${max} प्रति माह`,
  roles: {
    pgt: 'पीजीटी',
    tgt: 'टीजीटी',
    prt: 'पीआरटी',
    'pre-primary': 'प्री-प्राइमरी शिक्षक',
    'special-educator': 'विशेष शिक्षक',
    'sports-coach': 'खेल प्रशिक्षक',
    coordinator: 'समन्वयक',
    'vice-principal': 'उप-प्रधानाचार्य',
    counsellor: 'काउंसलर',
    librarian: 'पुस्तकालयाध्यक्ष',
    'lab-assistant': 'प्रयोगशाला सहायक',
    accountant: 'लेखाकार',
    'transport-manager': 'परिवहन प्रबंधक',
    'front-office': 'फ़्रंट ऑफ़िस',
  },
  types: { full_time: 'पूर्णकालिक', part_time: 'अंशकालिक', contract: 'अनुबंध' },
  school: {
    mediums: { english: 'अंग्रेज़ी माध्यम', hindi: 'हिंदी माध्यम', regional: 'क्षेत्रीय भाषा माध्यम' },
    campusKinds: { day: 'डे स्कूल', residential: 'आवासीय', day_boarding: 'डे बोर्डिंग' },
    pupils: { co_ed: 'सह-शिक्षा', girls: 'कन्या विद्यालय', boys: 'बालक विद्यालय' },
    perks: {
      pf: 'पीएफ',
      esi: 'ईएसआई',
      gratuity: 'ग्रेच्युटी',
      medical: 'चिकित्सा कवर',
      housing: 'आवास',
      meals: 'भोजन',
      transport: 'परिवहन',
      child_fee_waiver: 'आपके बच्चों की फ़ीस माफ़ी',
      paid_leave: 'वेतन सहित छुट्टी',
    },
  },
  actions: { applicants: 'आवेदक', edit: 'बदलें', publish: 'प्रकाशित करें', reopen: 'फिर खोलें', close: 'बंद करें' },
  readOnly: 'यहाँ आप पद और आवेदक देख सकते हैं। उन्हें बदलने के लिए करियर में लिखने की अनुमति चाहिए।',
  published: (title) => `${title} प्रकाशित हो गया।`,
  closedDone: (title) => `${title} बंद हो गया।`,
  refused: 'स्कूल के नियमों ने इसे मना कर दिया:',
  conflict: 'पद की मौजूदा स्थिति में यह नहीं हो सकता।',
  actionFailed: 'यह पूरा नहीं हुआ। कुछ नहीं बदला गया।',
  form: {
    titleNew: 'नया पद',
    titleEdit: 'पद बदलें',
    lead: 'यह ड्राफ़्ट के रूप में सहेजा जाता है। तैयार होने पर सूची से प्रकाशित करें।',
    closedNote: 'बंद पद को बदलने से पहले फिर खोलना होता है।',
    campusFixed: 'पद अपने कैंपस पर ही रहता है। उसे बदलने के लिए इसे बंद करके दोबारा पोस्ट करें।',
    fields: {
      title: 'नौकरी का शीर्षक',
      campus: 'कैंपस',
      role: 'भूमिका',
      type: 'प्रकार',
      subject: 'विषय',
      level: 'स्तर या कक्षाएँ',
      salaryMin: 'वेतन से (₹ प्रति माह)',
      salaryMax: 'वेतन तक (₹ प्रति माह)',
      experienceMin: 'अनुभव से (वर्ष)',
      experienceMax: 'अनुभव तक (वर्ष)',
      openings: 'रिक्तियाँ',
      closesOn: 'आवेदन की अंतिम तिथि',
      urgent: 'तत्काल के रूप में चिह्नित करें',
      summary: 'सारांश',
      perks: 'सुविधाएँ',
      responsibilities: 'ज़िम्मेदारियाँ',
      requirements: 'आवश्यकताएँ',
      benefits: 'लाभ',
      hours: 'समय',
      startDate: 'शुरू होने की तारीख',
      mediums: 'शिक्षा का माध्यम',
      campusKind: 'कैंपस का प्रकार',
      pupils: 'स्कूल में कौन पढ़ता है',
      requiredTraining: 'आवश्यक प्रशिक्षण और परीक्षाएँ',
      perkKeys: 'आप कौन-सी सुविधाएँ देते हैं',
    },
    schoolSection: { title: 'स्कूल और सुविधाएँ', lead: 'उम्मीदवार इन्हें पद पर देखते हैं और बोर्ड को इनसे छाँट सकते हैं।' },
    hints: {
      salary: 'पूरे रुपये, 5,000 से 10,00,000 तक। हर वेतन बोर्ड पर दिखता है।',
      experienceMax: 'ऊपरी सीमा न हो तो खाली छोड़ें।',
      closesOn: 'इस दिन के बाद यह बोर्ड से हट जाता है और आवेदन नहीं लेता।',
      perks: 'अधिकतम छह, अल्पविराम से अलग।',
      lines: 'हर पंक्ति में एक।',
      mediums: 'कम से कम एक चुनें।',
      requiredTraining: 'कोई आवश्यक न हो तो सब बंद रहने दें।',
      perkKeys: 'केवल वही जो स्कूल देता है। अन्य सुविधाएँ ऊपर की खुली सूची में लिखें।',
    },
    errors: {
      title: 'नौकरी को एक शीर्षक दें।',
      titleLong: 'शीर्षक अधिकतम 140 अक्षरों का हो सकता है।',
      branch: 'वह कैंपस चुनें जहाँ नौकरी है।',
      salary: 'वेतन 5,000 से 10,00,000 के बीच पूरे रुपयों में होना चाहिए।',
      salaryOrder: 'वेतन की ऊपरी सीमा निचली से कम नहीं हो सकती।',
      experience: 'अनुभव 0 से 50 के बीच पूरे वर्षों में होना चाहिए।',
      experienceOrder: 'ऊपरी अनुभव निचले से कम नहीं हो सकता।',
      openings: 'रिक्तियाँ 1 से 500 के बीच पूरी संख्या में होनी चाहिए।',
      summary: 'सारांश अधिकतम 400 अक्षरों का हो सकता है।',
      subject: 'विषय अधिकतम 60 अक्षरों का हो सकता है।',
      level: 'स्तर अधिकतम 60 अक्षरों का हो सकता है।',
      perks: 'अधिकतम छह सुविधाएँ, हर एक 40 अक्षरों तक।',
      hours: 'समय अधिकतम 120 अक्षरों का हो सकता है।',
      startDate: 'शुरू होने की तिथि अधिकतम 120 अक्षरों की हो सकती है।',
      lines: 'अधिकतम 20 पंक्तियाँ, हर एक 300 अक्षरों तक।',
      mediums: 'शिक्षा का कम से कम एक माध्यम चुनें।',
    },
    fixThese: 'सहेजने के लिए चिह्नित खाने ठीक करें।',
    save: 'बदलाव सहेजें',
    saveDraft: 'ड्राफ़्ट के रूप में सहेजें',
    saving: 'सहेज रहे हैं…',
    cancel: 'रद्द करें',
    saved: (title) => `${title} सहेज लिया गया।`,
  },
  board: {
    title: (posting) => `${posting} के आवेदक`,
    lead: 'आवेदन, शॉर्टलिस्ट, इंटरव्यू, ऑफ़र, चयनित, अस्वीकृत। वापस लेने वाले आवेदक अलग दिखते हैं, क्योंकि वापस केवल उम्मीदवार ही लेता है।',
    columns: {
      applied: 'आवेदन',
      shortlisted: 'शॉर्टलिस्ट',
      interview: 'इंटरव्यू',
      offer: 'ऑफ़र',
      hired: 'चयनित',
      rejected: 'अस्वीकृत',
      withdrawn: 'वापस लिया',
    },
    columnEmpty: 'यहाँ कोई नहीं',
    withdrawnNote: 'उम्मीदवार ने आवेदन वापस ले लिया। इन्हें आगे नहीं बढ़ाया जा सकता।',
    none: 'इस पद पर अभी किसी ने आवेदन नहीं किया।',
    loadFailed: 'आवेदक लोड नहीं हो सके।',
    retry: 'फिर कोशिश करें',
    applied: (date) => `${date} को आवेदन`,
    years: (n) => `${n} वर्ष`,
    interviewOn: (when) => `इंटरव्यू ${when}`,
    profile: 'प्रोफ़ाइल',
    move: 'आगे बढ़ाएँ',
    hiredNote: 'चयनित: यह आवेदक आगे नहीं बढ़ता।',
    withdrawnCard: 'वापस लिया: यह आवेदक आगे नहीं बढ़ता।',
  },
  statuses: {
    submitted: 'आवेदन किया',
    viewed: 'आवेदन, देखा गया',
    shortlisted: 'शॉर्टलिस्ट',
    interview: 'इंटरव्यू',
    offered: 'ऑफ़र दिया',
    hired: 'चयनित',
    not_selected: 'अस्वीकृत',
    withdrawn: 'वापस लिया',
  },
  person: {
    contact: 'संपर्क',
    headline: 'परिचय',
    city: 'शहर',
    experience: 'अनुभव',
    subjects: 'विषय',
    boards: 'बोर्ड',
    qualifications: 'योग्यताएँ',
    about: 'परिचय विस्तार से',
    coverNote: 'कवर नोट',
    expected: 'अपेक्षित वेतन',
    notice: 'नोटिस अवधि',
    noticeDays: (n) => (n === 0 ? 'तुरंत जुड़ सकते हैं' : `${n} दिन`),
    answers: 'आपके सवालों के जवाब',
    timeline: 'टाइमलाइन',
    none: 'नहीं दिया',
    loading: 'प्रोफ़ाइल खोल रहे हैं…',
    failed: 'प्रोफ़ाइल नहीं खुल सकी।',
    currentJob: 'वर्तमान',
    currentPay: 'वर्तमान वेतन',
    experienceHistory: 'अनुभव',
    educationTitle: 'शिक्षा',
    trainingTitle: 'शिक्षक प्रशिक्षण और पात्रता',
    languages: 'भाषाएँ',
    skills: 'कौशल',
    preferences: 'पसंद',
    preferredCities: 'पसंदीदा शहर',
    relocate: 'दूसरे शहर जाने को तैयार',
    relocateYes: 'हाँ',
    relocateNo: 'नहीं',
    gender: 'लिंग',
    age: 'आयु',
    ageYears: (n) => `आयु ${n} वर्ष`,
    genders: { female: 'महिला', male: 'पुरुष', other: 'अन्य' },
    present: 'वर्तमान',
    pursuing: 'जारी है',
    validUntil: (date) => `${date} तक मान्य`,
    duration: (y, m) => [y > 0 ? `${y} वर्ष` : '', m > 0 ? `${m} माह` : ''].filter(Boolean).join(' '),
    classes: (list) => `कक्षाएँ ${list}`,
    score: (value) => `अंक ${value}`,
    modes: { regular: 'नियमित', distance: 'दूरस्थ' },
    levels: {
      secondary: 'कक्षा 10',
      higher_secondary: 'कक्षा 12',
      diploma: 'डिप्लोमा',
      bachelor: 'स्नातक',
      master: 'स्नातकोत्तर',
      mphil: 'एम.फिल.',
      phd: 'पीएच.डी.',
      other: 'अन्य',
    },
    trainingKinds: {
      bed: 'बी.एड.',
      deled: 'डी.एल.एड.',
      ntt: 'एनटीटी',
      montessori: 'मॉन्टेसरी प्रशिक्षण',
      bped: 'बी.पी.एड.',
      med: 'एम.एड.',
      ctet_1: 'सीटेट पेपर I',
      ctet_2: 'सीटेट पेपर II',
      state_tet: 'राज्य टीईटी',
      net: 'यूजीसी नेट',
      set: 'राज्य सेट',
      other: 'प्रशिक्षण',
    },
  },
  resume: {
    download: 'रिज़्यूमे डाउनलोड करें',
    downloading: 'डाउनलोड हो रहा है…',
    none: 'इस आवेदन के साथ कोई रिज़्यूमे नहीं आया।',
    note: 'हर डाउनलोड दर्ज होता है।',
    failed: 'रिज़्यूमे डाउनलोड नहीं हो सका।',
  },
  moveForm: {
    title: 'इस आवेदक को आगे बढ़ाएँ',
    to: 'यहाँ भेजें',
    note: 'नोट (उम्मीदवार को दिखेगा)',
    noteHint: 'उम्मीदवार इसे अपनी टाइमलाइन पर पढ़ता है। अधिकतम 500 अक्षर।',
    interviewAt: 'इंटरव्यू की तारीख और समय',
    interviewNeeded: 'इंटरव्यू के लिए तारीख और समय चाहिए।',
    pick: 'चुनें कि इस आवेदक को कहाँ भेजना है।',
    send: 'आवेदक को आगे बढ़ाएँ',
    sending: 'आगे बढ़ा रहे हैं…',
    done: (name, status) => `${name} अब: ${status}।`,
    close: 'बंद करें',
  },
  pipeline: {
    filtersLabel: 'आवेदकों को छाँटें',
    search: 'आवेदकों को खोजें',
    experience: 'अनुभव (वर्ष)',
    minYears: 'से',
    maxYears: 'तक',
    training: 'प्रशिक्षण (जो प्राप्त हो)',
    trainingNone: 'कोई भी प्रशिक्षण',
    trainingCount: (n) => `${n} चुने गए`,
    education: 'शिक्षा',
    educationAny: 'कोई भी शिक्षा',
    educationAtLeast: (level) => `${level} या उससे ऊपर`,
    more: 'और फ़िल्टर',
    moreCount: (n) => `और फ़िल्टर (${n})`,
    employed: 'अभी नौकरी में हैं',
    employedAny: 'कोई भी',
    employedYes: 'हाँ',
    employedNo: 'नहीं',
    notice: 'नोटिस अवधि अधिकतम (दिन)',
    inBand: 'अपेक्षित वेतन इस पद के वेतन-दायरे में',
    city: 'शहर',
    relocate: 'दूसरे शहर जाने को तैयार',
    board: 'पढ़ाया गया बोर्ड',
    boardAny: 'कोई भी',
    subject: 'विषय',
    sort: 'क्रम',
    sorts: { fit: 'सबसे उपयुक्त', newest: 'सबसे नए', experience: 'सबसे अधिक अनुभव', expected: 'सबसे कम अपेक्षित वेतन' },
    activeLabel: 'लगे हुए फ़िल्टर',
    remove: (what) => `फ़िल्टर हटाएँ: ${what}`,
    clearAll: 'सब हटाएँ',
    showing: (matching, total) => `${total} में से ${matching} दिख रहे हैं`,
    noMatch: 'इन फ़िल्टर से कोई आवेदक मेल नहीं खाता।',
    clearFilters: 'फ़िल्टर हटाएँ',
    updating: 'अपडेट हो रहा है…',
    chip: {
      q: (q) => `खोज: ${q}`,
      years: (min, max) => (min !== null && max !== null ? `${min}–${max} वर्ष` : min !== null ? `${min}+ वर्ष` : `अधिकतम ${max} वर्ष`),
      training: (name) => `${name} प्राप्त`,
      education: (level) => `${level} या उससे ऊपर`,
      employed: 'अभी नौकरी में',
      notEmployed: 'अभी नौकरी में नहीं',
      notice: (days) => `नोटिस अधिकतम ${days} दिन`,
      inBand: 'वेतन दायरे में',
      city: (city) => `शहर: ${city}`,
      relocate: 'दूसरे शहर जा सकते हैं',
      board: (board) => `बोर्ड: ${board}`,
      subject: (subject) => `विषय: ${subject}`,
    },
    fit: {
      score: (n) => `उपयुक्तता 100 में से ${n}`,
      meets: (list) => `पूरा करते हैं: ${list}`,
      missing: (list) => `कमी: ${list}`,
      title: 'इस पद के लिए उपयुक्तता',
      met: { training: 'ज़रूरी प्रशिक्षण', experience: 'अनुभव', subject: 'विषय', pay: 'वेतन दायरे में', city: 'शहर', board: 'बोर्ड' },
      missed: { training: 'ज़रूरी प्रशिक्षण', experience: 'अनुभव', subject: 'विषय', pay: 'वेतन दायरे से ऊपर', city: 'शहर', board: 'बोर्ड' },
    },
    select: {
      card: (name) => `${name} को चुनें`,
      lane: (lane) => `${lane} में जिन्हें आगे बढ़ाया जा सकता है, उन सबको चुनें`,
    },
    bulk: {
      label: 'चुने हुए आवेदकों को आगे बढ़ाएँ',
      selected: (n) => `${n} चुने गए`,
      clear: 'चयन हटाएँ',
      shortlist: 'शॉर्टलिस्ट करें',
      notSelected: 'चयनित नहीं',
      interview: 'इंटरव्यू में भेजें',
      note: 'उम्मीदवारों के लिए नोट (वैकल्पिक)',
      interviewAt: 'इंटरव्यू की तारीख और समय',
      interviewNeeded: 'इंटरव्यू के लिए तारीख और समय चाहिए।',
      confirmInterview: 'इंटरव्यू में भेजें',
      cancel: 'रद्द करें',
      moving: 'आगे बढ़ा रहे हैं…',
      moved: (n, status) => `${n} आवेदक “${status}” में भेजे गए।`,
      skipped: (n) => `${n} छोड़े गए:`,
      failed: 'आवेदकों को आगे नहीं बढ़ाया जा सका। कुछ भी नहीं बदला।',
      dismiss: 'बंद करें',
    },
    export: { label: 'CSV निर्यात करें', exporting: 'निर्यात हो रहा है…', failed: 'सूची निर्यात नहीं हो सकी।' },
  },
};
