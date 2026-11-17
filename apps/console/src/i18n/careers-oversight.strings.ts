/** Careers network oversight in the platform console (S4-PLT-04). */
import type { TamilOf } from './fallback.js';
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
  module: 'careers moderation',
  failed: 'The careers postings could not be loaded.',
  offline: 'You are offline, so the careers postings could not be loaded.',
  offlineAction: 'You are offline. Nothing was changed.',
  readOnly: 'You can read postings and reports here. Taking a posting down or closing a report needs full access (level A) to careers moderation.',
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
  module: 'करियर मॉडरेशन',
  failed: 'करियर पद लोड नहीं हो सके।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए करियर पद लोड नहीं हो सके।',
  offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
  readOnly: 'यहाँ आप पद और शिकायतें पढ़ सकते हैं। पद हटाने या शिकायत बंद करने के लिए करियर मॉडरेशन में पूरी पहुँच (स्तर A) चाहिए।',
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

export const careersOversightTa: TamilOf<CareersOversightStrings> = {
  title: 'பணிவாய்ப்பு மேற்பார்வை',
  lead: 'பணிவாய்ப்பு வலையமைப்பில் உள்ள பள்ளிகளின் நேரலையில் உள்ள ஒவ்வொரு வேலையும், அதன் பள்ளி, எத்தனை பேர் விண்ணப்பித்தனர், விண்ணப்பதாரர்கள் புகாரளித்தவை ஆகியவற்றுடன். விதிகளை மீறும் பதிவைக் காரணத்துடன் நீக்கலாம்; பள்ளிக்குத் தெரிவிக்கப்படும்.',
  module: 'பணிவாய்ப்பு நெறிப்படுத்தல்',
  failed: 'பணிவாய்ப்புப் பதிவுகளை ஏற்ற முடியவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே பணிவாய்ப்புப் பதிவுகளை ஏற்ற முடியவில்லை.',
  offlineAction: 'இணைப்பு இல்லை. எதுவும் மாற்றப்படவில்லை.',
  readOnly: 'இங்கே பதிவுகளையும் புகார்களையும் பார்க்கலாம். பதிவை நீக்க அல்லது புகாரை முடிக்க, பணிவாய்ப்பு நெறிப்படுத்தலில் முழு அனுமதி (நிலை A) தேவை.',
  viewLabel: 'காட்டு',
  views: { postings: 'பதிவுகள்', reports: 'புகார்கள்' },
  search: 'தலைப்பு, பணி, பாடம், பள்ளி அல்லது நகரத்தைத் தேடு',
  statusLabel: 'நிலை',
  postingFilters: { live: 'நேரலை', taken_down: 'நீக்கப்பட்டவை' },
  reportFilters: { open: 'திறந்தவை', actioned: 'நடவடிக்கை எடுக்கப்பட்டவை', dismissed: 'நிராகரிக்கப்பட்டவை' },
  stats: {
    postings: 'பதிவுகள்',
    applicants: 'விண்ணப்பதாரர்கள்',
    applicantsNote: 'கீழே காட்டப்படும் பதிவுகளில்',
    openReports: 'திறந்த புகார்கள்',
    openReportsNote: 'கீழே காட்டப்படும் பதிவுகளில்',
  },
  emptyPostings: { live: 'பணிவாய்ப்பு வலையமைப்பில் நேரலைப் பதிவுகள் இல்லை.', taken_down: 'எந்தப் பதிவும் நீக்கப்படவில்லை.' },
  emptySearch: 'அந்தத் தேடலுக்குப் பொருந்தும் பதிவு இல்லை.',
  emptyReports: { open: 'திறந்த புகார்கள் இல்லை.', actioned: 'எந்தப் புகாருக்கும் நடவடிக்கை எடுக்கப்படவில்லை.', dismissed: 'எந்தப் புகாரும் நிராகரிக்கப்படவில்லை.' },
  emptyAction: 'அனைத்தையும் காட்டு',
  showMore: 'மேலும் காட்டு',
  showing: (shown, total) => `${total}-இல் ${shown} காட்டப்படுகின்றன`,
  status: { published: 'நேரலை', closed: 'முடிந்தது', taken_down: 'நீக்கப்பட்டது' },
  notOnBoard: 'பொதுப் பலகையில் இல்லை',
  roles: {
    pgt: 'PGT', tgt: 'TGT', prt: 'PRT', 'pre-primary': 'முன்தொடக்கநிலை', 'special-educator': 'சிறப்புக் கல்வியாளர்',
    'sports-coach': 'விளையாட்டுப் பயிற்சியாளர்', coordinator: 'ஒருங்கிணைப்பாளர்', 'vice-principal': 'துணை முதல்வர்', counsellor: 'ஆலோசகர்',
    librarian: 'நூலகர்', 'lab-assistant': 'ஆய்வக உதவியாளர்', accountant: 'கணக்காளர்', 'transport-manager': 'போக்குவரத்து மேலாளர்',
    'front-office': 'முன் அலுவலகம்',
  },
  types: { full_time: 'முழு நேரம்', part_time: 'பகுதி நேரம்', contract: 'ஒப்பந்தம்' },
  pay: (min, max) => `மாதம் ${min} முதல் ${max} வரை`,
  openings: (n) => `${n} காலியிடங்கள்`,
  applicants: (n) => `${n} விண்ணப்பதாரர்கள்`,
  openReports: (n) => `${n} திறந்த புகார்கள்`,
  posted: (day) => `${day} அன்று பதிவிடப்பட்டது`,
  closes: (day) => `கடைசி நாள் ${day}`,
  noClosing: 'கடைசி நாள் இல்லை',
  takenDownBy: (by, day) => `${day} அன்று ${by} நீக்கினார்`,
  reasonIs: 'பள்ளி படிக்கும் காரணம்',
  takeDown: 'நீக்கு',
  seeReports: 'புகார்களைப் பார்',
  takeDownForm: {
    title: (posting) => `“${posting}”-ஐ நீக்கு`,
    warning:
      'இது இறுதியானது. பதிவு பணிவாய்ப்புப் பலகையிலிருந்து நீங்கும், பள்ளி அதை மீண்டும் வெளியிடவோ, திருத்தவோ, முடிக்கவோ முடியாது, மீட்டெடுக்கவும் வழியில்லை. பள்ளிக்குத் தெரிவிக்கப்படும், நீங்கள் இங்கே எழுதும் காரணத்தை அதன் பணிவாய்ப்புப் பணியாளர்கள் படிப்பார்கள், எனவே எந்த விண்ணப்பதாரர் பெயரையும் குறிப்பிட வேண்டாம்.',
    reasonLabel: 'காரணம்',
    reasonHint: '3 முதல் 500 எழுத்துகள் வரை. இது தணிக்கைப் பதிவில் வைக்கப்படும்.',
    sure: 'இதைச் செயல்தவிர்க்க முடியாது என்பதை நான் புரிந்துகொள்கிறேன்.',
    confirm: 'நீக்கு',
    working: 'நீக்குகிறது…',
    cancel: 'ரத்துசெய்',
    reasonShort: 'குறைந்தது 3 எழுத்துகளில் காரணம் எழுதவும்.',
    reasonLong: 'காரணம் அதிகபட்சம் 500 எழுத்துகள் இருக்கலாம்.',
    sureNeeded: 'உறுதிசெய்ய பெட்டியைத் தேர்வுசெய்யவும். பதிவை நீக்குவதைச் செயல்தவிர்க்க முடியாது.',
    done: (posting) => `“${posting}” நீக்கப்பட்டது. பள்ளிக்குத் தெரிவிக்கப்பட்டது.`,
  },
  reasons: {
    misleading: 'தவறாக வழிநடத்துகிறது',
    fake_job: 'போலி வேலை',
    asks_for_money: 'பணம் கேட்கிறது',
    discriminatory: 'பாகுபாடானது',
    inappropriate: 'பொருத்தமற்றது',
    other: 'மற்றவை',
  },
  reportsNote: 'புகாரை அனுப்பியவர் யார் என்பது இங்கேயோ பள்ளிக்கோ ஒருபோதும் காட்டப்படாது.',
  about: (posting) => posting,
  atSchool: (school) => `${school}-இல்`,
  reported: (day) => `${day} அன்று புகாரளிக்கப்பட்டது`,
  decided: (by, day) => `${day} அன்று ${by} முடித்தார்`,
  detailsIs: 'விண்ணப்பதாரர் எழுதியது',
  decisionIs: 'பதிவுசெய்யப்பட்ட குறிப்பு',
  postingState: { published: 'பதிவு நேரலையில் உள்ளது', closed: 'பதிவு முடிந்தது', taken_down: 'பதிவு நீக்கப்பட்டது' },
  closeReport: 'புகாரை முடி',
  closeForm: {
    title: 'இந்தப் புகாரை முடி',
    lead: 'இதன் முடிவு என்ன என்று குறிப்பிடவும். குறிப்பு தணிக்கைப் பதிவில் வைக்கப்படும்; பள்ளி அதைப் பார்க்காது.',
    outcomeLabel: 'முடிவு',
    outcomes: { dismissed: 'உறுதியாகவில்லை', actioned: 'நடவடிக்கை எடுக்கப்பட்டது' },
    outcomeHints: {
      dismissed: 'தவறு எதுவும் கண்டறியப்படவில்லை. பதிவு அப்படியே இருக்கும்.',
      actioned: 'பதிவு நீக்கப்பட்ட பிறகு மட்டுமே. முதலில் அதை நீக்கவும்.',
    },
    noteLabel: 'குறிப்பு',
    noteHint: '3 முதல் 1000 எழுத்துகள் வரை.',
    confirm: 'புகாரை முடி',
    working: 'முடிக்கிறது…',
    cancel: 'ரத்துசெய்',
    noteShort: 'குறைந்தது 3 எழுத்துகளில் குறிப்பு எழுதவும்.',
    noteLong: 'குறிப்பு அதிகபட்சம் 1000 எழுத்துகள் இருக்கலாம்.',
    done: { dismissed: 'புகார் நிராகரிக்கப்பட்டது.', actioned: 'நடவடிக்கை எடுக்கப்பட்டதாகப் புகார் முடிக்கப்பட்டது.' },
  },
  refused: 'செய்யப்படவில்லை.',
  conflict: 'இது ஏற்கெனவே முடிவுசெய்யப்பட்டது. பட்டியல் புதுப்பிக்கப்பட்டது.',
  actionFailed: 'அதைச் செய்ய முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
};
