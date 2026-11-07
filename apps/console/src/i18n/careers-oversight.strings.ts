/** Careers network oversight in the platform console (S4-PLT-04). */
type Reason = 'misleading' | 'fake_job' | 'asks_for_money' | 'discriminatory' | 'inappropriate' | 'other';

export interface CareersOversightStrings {
  title: string;
  lead: string;
  module: string;
  failed: string;
  offline: string;
  offlineAction: string;
  readOnly: string;
  viewLabel: string;
  views: Record<'postings' | 'reports', string>;
  search: string;
  statusLabel: string;
  postingFilters: Record<'live' | 'taken_down', string>;
  reportFilters: Record<'open' | 'actioned' | 'dismissed', string>;
  stats: { postings: string; applicants: string; applicantsNote: string; openReports: string; openReportsNote: string };
  emptyPostings: Record<'live' | 'taken_down', string>;
  emptySearch: string;
  emptyReports: Record<'open' | 'actioned' | 'dismissed', string>;
  emptyAction: string;
  showMore: string;
  showing: (shown: number, total: number) => string;
  status: Record<'published' | 'closed' | 'taken_down', string>;
  notOnBoard: string;
  roles: Record<string, string>;
  types: Record<'full_time' | 'part_time' | 'contract', string>;
  pay: (min: string, max: string) => string;
  openings: (n: number) => string;
  applicants: (n: number) => string;
  openReports: (n: number) => string;
  posted: (day: string) => string;
  closes: (day: string) => string;
  noClosing: string;
  takenDownBy: (by: string, day: string) => string;
  reasonIs: string;
  takeDown: string;
  seeReports: string;
  takeDownForm: {
    title: (posting: string) => string;
    warning: string;
    reasonLabel: string;
    reasonHint: string;
    sure: string;
    confirm: string;
    working: string;
    cancel: string;
    reasonShort: string;
    reasonLong: string;
    sureNeeded: string;
    done: (posting: string) => string;
  };
  reasons: Record<Reason, string>;
  reportsNote: string;
  about: (posting: string) => string;
  atSchool: (school: string) => string;
  reported: (day: string) => string;
  decided: (by: string, day: string) => string;
  detailsIs: string;
  decisionIs: string;
  postingState: Record<'published' | 'closed' | 'taken_down', string>;
  closeReport: string;
  closeForm: {
    title: string;
    lead: string;
    outcomeLabel: string;
    outcomes: Record<'dismissed' | 'actioned', string>;
    outcomeHints: Record<'dismissed' | 'actioned', string>;
    noteLabel: string;
    noteHint: string;
    confirm: string;
    working: string;
    cancel: string;
    noteShort: string;
    noteLong: string;
    done: Record<'dismissed' | 'actioned', string>;
  };
  refused: string;
  conflict: string;
  actionFailed: string;
}

export const careersOversightEn: CareersOversightStrings = {
  title: 'Careers oversight',
  lead: 'Every live job across the schools on the careers network, with its school and how many people applied, and what candidates have reported. A posting that breaks the rules can be taken down with a reason; the school is told.',
  module: 'market moderation',
  failed: 'The careers postings could not be loaded.',
  offline: 'You are offline, so the careers postings could not be loaded.',
  offlineAction: 'You are offline. Nothing was changed.',
  readOnly: 'You can read postings and reports here. Taking a posting down or closing a report needs full access (level A) to market moderation.',
  viewLabel: 'Show',
  views: { postings: 'Postings', reports: 'Reports' },
  search: 'Search title, role, subject, school or city',
  statusLabel: 'Status',
  postingFilters: { live: 'Live', taken_down: 'Taken down' },
  reportFilters: { open: 'Open', actioned: 'Acted on', dismissed: 'Dismissed' },
  stats: {
    postings: 'Postings',
    applicants: 'Applicants',
    applicantsNote: 'On the postings shown below',
    openReports: 'Open reports',
    openReportsNote: 'On the postings shown below',
  },
  emptyPostings: { live: 'No live postings on the careers network.', taken_down: 'No posting has been taken down.' },
  emptySearch: 'No posting matches that search.',
  emptyReports: { open: 'No open reports.', actioned: 'No report has been acted on.', dismissed: 'No report has been dismissed.' },
  emptyAction: 'Show everything',
  showMore: 'Show more',
  showing: (shown, total) => `Showing ${shown} of ${total}`,
  status: { published: 'Live', closed: 'Closed', taken_down: 'Taken down' },
  notOnBoard: 'Not on the public board',
  roles: {
    pgt: 'PGT', tgt: 'TGT', prt: 'PRT', 'pre-primary': 'Pre-primary', 'special-educator': 'Special educator',
    'sports-coach': 'Sports coach', coordinator: 'Coordinator', 'vice-principal': 'Vice principal', counsellor: 'Counsellor',
    librarian: 'Librarian', 'lab-assistant': 'Lab assistant', accountant: 'Accountant', 'transport-manager': 'Transport manager',
    'front-office': 'Front office',
  },
  types: { full_time: 'Full time', part_time: 'Part time', contract: 'Contract' },
  pay: (min, max) => `${min} to ${max} a month`,
  openings: (n) => (n === 1 ? '1 opening' : `${n} openings`),
  applicants: (n) => (n === 1 ? '1 applicant' : `${n} applicants`),
  openReports: (n) => (n === 1 ? '1 open report' : `${n} open reports`),
  posted: (day) => `Posted ${day}`,
  closes: (day) => `Closes ${day}`,
  noClosing: 'No closing date',
  takenDownBy: (by, day) => `Taken down by ${by} on ${day}`,
  reasonIs: 'Reason the school reads',
  takeDown: 'Take down',
  seeReports: 'See reports',
  takeDownForm: {
    title: (posting) => `Take down “${posting}”`,
    warning:
      'This is final. The posting leaves the careers board, the school cannot publish, edit or close it again, and there is no way to put it back. The school is told, and its careers staff read the reason you write here, so name no candidate.',
    reasonLabel: 'Reason',
    reasonHint: 'Between 3 and 500 characters. It is kept in the audit trail.',
    sure: 'I understand this cannot be undone.',
    confirm: 'Take it down',
    working: 'Taking down…',
    cancel: 'Cancel',
    reasonShort: 'Write a reason of at least 3 characters.',
    reasonLong: 'The reason can be at most 500 characters.',
    sureNeeded: 'Tick the box to confirm. Taking a posting down cannot be undone.',
    done: (posting) => `“${posting}” was taken down. The school has been told.`,
  },
  reasons: {
    misleading: 'Misleading',
    fake_job: 'Fake job',
    asks_for_money: 'Asks for money',
    discriminatory: 'Discriminatory',
    inappropriate: 'Inappropriate',
    other: 'Other',
  },
  reportsNote: 'A report never shows who sent it, here or to the school.',
  about: (posting) => posting,
  atSchool: (school) => `at ${school}`,
  reported: (day) => `Reported on ${day}`,
  decided: (by, day) => `Closed by ${by} on ${day}`,
  detailsIs: 'What the candidate wrote',
  decisionIs: 'Note recorded',
  postingState: { published: 'Posting is live', closed: 'Posting is closed', taken_down: 'Posting is taken down' },
  closeReport: 'Close report',
  closeForm: {
    title: 'Close this report',
    lead: 'Say what came of it. The note is kept in the audit trail; the school does not see it.',
    outcomeLabel: 'Outcome',
    outcomes: { dismissed: 'Not borne out', actioned: 'Acted on' },
    outcomeHints: {
      dismissed: 'Nothing wrong was found. The posting stays as it is.',
      actioned: 'Only once the posting has been taken down. Take it down first.',
    },
    noteLabel: 'Note',
    noteHint: 'Between 3 and 1000 characters.',
    confirm: 'Close report',
    working: 'Closing…',
    cancel: 'Cancel',
    noteShort: 'Write a note of at least 3 characters.',
    noteLong: 'The note can be at most 1000 characters.',
    done: { dismissed: 'The report was dismissed.', actioned: 'The report was closed as acted on.' },
  },
  refused: 'Not done.',
  conflict: 'This was already decided. The list has been refreshed.',
  actionFailed: 'That could not be done. Nothing was changed.',
};

export const careersOversightHi: CareersOversightStrings = {
  title: 'करियर निगरानी',
  lead: 'करियर नेटवर्क के सभी स्कूलों की हर लाइव नौकरी, उसके स्कूल और आवेदकों की संख्या के साथ, और उम्मीदवारों की शिकायतें। नियम तोड़ने वाली नौकरी कारण के साथ हटाई जा सकती है; स्कूल को बताया जाता है।',
  module: 'मार्केट मॉडरेशन',
  failed: 'करियर पद लोड नहीं हो सके।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए करियर पद लोड नहीं हो सके।',
  offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
  readOnly: 'यहाँ आप पद और शिकायतें पढ़ सकते हैं। पद हटाने या शिकायत बंद करने के लिए मार्केट मॉडरेशन में पूरी पहुँच (स्तर A) चाहिए।',
  viewLabel: 'दिखाएँ',
  views: { postings: 'पद', reports: 'शिकायतें' },
  search: 'शीर्षक, भूमिका, विषय, स्कूल या शहर खोजें',
  statusLabel: 'स्थिति',
  postingFilters: { live: 'लाइव', taken_down: 'हटाए गए' },
  reportFilters: { open: 'खुली', actioned: 'कार्रवाई हुई', dismissed: 'खारिज' },
  stats: {
    postings: 'पद',
    applicants: 'आवेदक',
    applicantsNote: 'नीचे दिखाए गए पदों पर',
    openReports: 'खुली शिकायतें',
    openReportsNote: 'नीचे दिखाए गए पदों पर',
  },
  emptyPostings: { live: 'करियर नेटवर्क पर कोई लाइव पद नहीं।', taken_down: 'कोई पद हटाया नहीं गया।' },
  emptySearch: 'इस खोज से कोई पद नहीं मिला।',
  emptyReports: { open: 'कोई खुली शिकायत नहीं।', actioned: 'किसी शिकायत पर कार्रवाई नहीं हुई।', dismissed: 'कोई शिकायत खारिज नहीं हुई।' },
  emptyAction: 'सब दिखाएँ',
  showMore: 'और दिखाएँ',
  showing: (shown, total) => `${total} में से ${shown} दिख रहे हैं`,
  status: { published: 'लाइव', closed: 'बंद', taken_down: 'हटाया गया' },
  notOnBoard: 'सार्वजनिक बोर्ड पर नहीं',
  roles: {
    pgt: 'PGT', tgt: 'TGT', prt: 'PRT', 'pre-primary': 'प्री-प्राइमरी', 'special-educator': 'विशेष शिक्षक',
    'sports-coach': 'खेल प्रशिक्षक', coordinator: 'समन्वयक', 'vice-principal': 'उप-प्राचार्य', counsellor: 'काउंसलर',
    librarian: 'लाइब्रेरियन', 'lab-assistant': 'लैब सहायक', accountant: 'लेखाकार', 'transport-manager': 'परिवहन प्रबंधक',
    'front-office': 'फ्रंट ऑफ़िस',
  },
  types: { full_time: 'पूर्णकालिक', part_time: 'अंशकालिक', contract: 'अनुबंध' },
  pay: (min, max) => `${min} से ${max} प्रति माह`,
  openings: (n) => `${n} रिक्तियाँ`,
  applicants: (n) => `${n} आवेदक`,
  openReports: (n) => `${n} खुली शिकायतें`,
  posted: (day) => `${day} को पोस्ट`,
  closes: (day) => `अंतिम तिथि ${day}`,
  noClosing: 'अंतिम तिथि नहीं',
  takenDownBy: (by, day) => `${by} ने ${day} को हटाया`,
  reasonIs: 'कारण, जो स्कूल पढ़ता है',
  takeDown: 'हटाएँ',
  seeReports: 'शिकायतें देखें',
  takeDownForm: {
    title: (posting) => `“${posting}” हटाएँ`,
    warning:
      'यह अंतिम है। पद करियर बोर्ड से हट जाता है, स्कूल उसे दोबारा प्रकाशित, संपादित या बंद नहीं कर सकता, और उसे वापस लाने का कोई तरीका नहीं है। स्कूल को बताया जाता है, और उसके करियर स्टाफ़ आपका लिखा कारण पढ़ेंगे, इसलिए किसी उम्मीदवार का नाम न लिखें।',
    reasonLabel: 'कारण',
    reasonHint: '3 से 500 अक्षर। यह ऑडिट ट्रेल में रखा जाता है।',
    sure: 'मैं समझता/समझती हूँ कि इसे वापस नहीं किया जा सकता।',
    confirm: 'हटा दें',
    working: 'हटाया जा रहा है…',
    cancel: 'रद्द करें',
    reasonShort: 'कम से कम 3 अक्षर का कारण लिखें।',
    reasonLong: 'कारण अधिकतम 500 अक्षर का हो सकता है।',
    sureNeeded: 'पुष्टि के लिए बॉक्स पर टिक करें। पद हटाना वापस नहीं हो सकता।',
    done: (posting) => `“${posting}” हटा दिया गया। स्कूल को बता दिया गया है।`,
  },
  reasons: {
    misleading: 'भ्रामक',
    fake_job: 'फ़र्ज़ी नौकरी',
    asks_for_money: 'पैसे माँगती है',
    discriminatory: 'भेदभावपूर्ण',
    inappropriate: 'अनुचित',
    other: 'अन्य',
  },
  reportsNote: 'शिकायत में यहाँ या स्कूल को कभी नहीं दिखता कि किसने भेजी।',
  about: (posting) => posting,
  atSchool: (school) => `${school} में`,
  reported: (day) => `${day} को शिकायत`,
  decided: (by, day) => `${by} ने ${day} को बंद की`,
  detailsIs: 'उम्मीदवार ने क्या लिखा',
  decisionIs: 'दर्ज टिप्पणी',
  postingState: { published: 'पद लाइव है', closed: 'पद बंद है', taken_down: 'पद हटाया जा चुका है' },
  closeReport: 'शिकायत बंद करें',
  closeForm: {
    title: 'यह शिकायत बंद करें',
    lead: 'बताएँ कि क्या हुआ। टिप्पणी ऑडिट ट्रेल में रखी जाती है; स्कूल इसे नहीं देखता।',
    outcomeLabel: 'नतीजा',
    outcomes: { dismissed: 'सही नहीं निकली', actioned: 'कार्रवाई हुई' },
    outcomeHints: {
      dismissed: 'कुछ गलत नहीं मिला। पद जैसा है वैसा रहेगा।',
      actioned: 'केवल तब, जब पद हटाया जा चुका हो। पहले उसे हटाएँ।',
    },
    noteLabel: 'टिप्पणी',
    noteHint: '3 से 1000 अक्षर।',
    confirm: 'शिकायत बंद करें',
    working: 'बंद की जा रही है…',
    cancel: 'रद्द करें',
    noteShort: 'कम से कम 3 अक्षर की टिप्पणी लिखें।',
    noteLong: 'टिप्पणी अधिकतम 1000 अक्षर की हो सकती है।',
    done: { dismissed: 'शिकायत खारिज कर दी गई।', actioned: 'शिकायत “कार्रवाई हुई” के रूप में बंद की गई।' },
  },
  refused: 'नहीं हुआ।',
  conflict: 'इस पर पहले ही फ़ैसला हो चुका है। सूची ताज़ा कर दी गई है।',
  actionFailed: 'यह नहीं हो सका। कुछ नहीं बदला।',
};
