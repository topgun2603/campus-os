/** Reports and the stock check on the library screen (S4-WEB-147). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';

export interface LibraryReportStrings {
  tabs: { desk: string; reports: string; stock: string };

  reportsHeading: string;
  reportsLead: string;
  from: string;
  to: string;
  campus: string;
  everyCampus: string;
  badRange: string;
  figures: {
    issued: string;
    returned: string;
    returnedLate: string;
    lost: string;
    staffLoans: string;
    overdueNow: string;
  };
  mostBorrowed: string;
  loans: (n: number) => string;
  byClass: string;
  noClass: string;
  borrowers: (n: number) => string;
  fines: string;
  charged: string;
  settled: string;
  waived: string;
  owed: string;
  noBorrowing: string;
  download: string;
  downloading: string;
  downloaded: string;
  downloadNote: string;
  failed: string;
  offline: string;

  stockHeading: string;
  stockLead: string;
  pickCampus: string;
  start: string;
  starting: string;
  started: string;
  noCheck: string;
  openSince: (day: string, by: string) => string;
  counts: { seen: string; expected: string; onLoan: string; missing: string };
  scanLabel: string;
  scanPlaceholder: string;
  scanButton: string;
  scanning: string;
  results: {
    seen: (accessionNo: string, title: string) => string;
    again: (accessionNo: string) => string;
    on_loan: (accessionNo: string) => string;
    lost: (accessionNo: string) => string;
    withdrawn: (accessionNo: string) => string;
    unknown: (accessionNo: string) => string;
  };
  missingHeading: string;
  missingNone: string;
  missingMore: (n: number) => string;
  statuses: { available: string; on_hold: string };
  close: string;
  closeLead: (n: number) => string;
  markLost: string;
  markLostHint: string;
  note: string;
  closeConfirm: string;
  closing: string;
  keepOpen: string;
  closed: (missing: number, lost: number) => string;
  history: string;
  noHistory: string;
  historyRow: (day: string, seen: number, missing: number, lost: number) => string;
  readOnly: string;
  stockFailed: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const libraryReportsEn: LibraryReportStrings = {
  tabs: { desk: 'Desk', reports: 'Reports', stock: 'Stock check' },

  reportsHeading: 'Borrowing report',
  reportsLead: 'Loans, the titles borrowed most and fines, for the days you choose.',
  from: 'From',
  to: 'To',
  campus: 'Campus',
  everyCampus: 'Every campus',
  badRange: 'Choose a range of a year or less, with From before To.',
  figures: {
    issued: 'Issued',
    returned: 'Returned',
    returnedLate: 'Returned late',
    lost: 'Lost',
    staffLoans: 'To staff',
    overdueNow: 'Overdue today',
  },
  mostBorrowed: 'Borrowed most',
  loans: (n) => `${n} ${plural(n, 'loan', 'loans')}`,
  byClass: 'Pupils’ borrowing by class',
  noClass: 'No class',
  borrowers: (n) => `${n} ${plural(n, 'pupil', 'pupils')}`,
  fines: 'Fines on loans closed in these days',
  charged: 'Charged',
  settled: 'Settled',
  waived: 'Waived',
  owed: 'Still owed',
  noBorrowing: 'No books were issued or returned in these days.',
  download: 'Download overdue list',
  downloading: 'Preparing…',
  downloaded: 'The overdue list was downloaded.',
  downloadNote: 'Pupils’ names are in the file, so each download is recorded.',
  failed: 'The report could not be read. Try again.',
  offline: 'You are offline. The report needs the server.',

  stockHeading: 'Stock check',
  stockLead: 'Walk the shelves and scan every copy you find. A copy the records put on the shelf that nobody scans is missing.',
  pickCampus: 'Choose the campus whose shelves to check.',
  start: 'Start a stock check',
  starting: 'Starting…',
  started: 'The stock check has started. Scan the first copy.',
  noCheck: 'No stock check is open at this campus.',
  openSince: (day, by) => `Open since ${day}, started by ${by}`,
  counts: { seen: 'Seen', expected: 'On the shelf by the records', onLoan: 'Out on loan', missing: 'Missing' },
  scanLabel: 'Accession number',
  scanPlaceholder: 'Scan or type, then Enter',
  scanButton: 'Count it',
  scanning: 'Counting…',
  results: {
    seen: (a, title) => `Counted ${a}, “${title}”.`,
    again: (a) => `${a} was already counted.`,
    on_loan: (a) => `${a} counted, but the records say it is out on loan. Take its return at the desk.`,
    lost: (a) => `${a} counted, but it was recorded lost. Put it back on the shelf from its copies.`,
    withdrawn: (a) => `${a} counted, but it was withdrawn. Put it back from its copies if it should be lent.`,
    unknown: (a) => `${a} is no copy at this campus. Nothing was counted.`,
  },
  missingHeading: 'Still missing',
  missingNone: 'Nothing missing: every copy on the shelf by the records has been seen.',
  missingMore: (n) => `and ${n} more`,
  statuses: { available: 'On the shelf', on_hold: 'Set aside for a hold' },
  close: 'Close the check',
  closeLead: (n) => `${n} ${plural(n, 'copy is', 'copies are')} still missing. Closing is final.`,
  markLost: 'Record the missing copies as lost',
  markLostHint: 'A copy set aside for a hold is left alone: let the hold go first.',
  note: 'Note (optional)',
  closeConfirm: 'Close check',
  closing: 'Closing…',
  keepOpen: 'Keep it open',
  closed: (missing, lost) =>
    `The stock check is closed: ${missing} missing` + (lost ? `, ${lost} recorded lost.` : '.'),
  history: 'Earlier checks',
  noHistory: 'No stock check has been closed yet.',
  historyRow: (day, seen, missing, lost) =>
    `${day}: ${seen} seen, ${missing} missing` + (lost ? `, ${lost} recorded lost` : ''),
  readOnly: 'You can read stock checks. Running one needs write access to the library.',
  stockFailed: 'The stock check could not be read. Try again.',
};

export const libraryReportsHi: LibraryReportStrings = {
  tabs: { desk: 'डेस्क', reports: 'रिपोर्ट', stock: 'स्टॉक जाँच' },

  reportsHeading: 'किताबें लेने की रिपोर्ट',
  reportsLead: 'चुने हुए दिनों के लिए दी गई किताबें, सबसे ज़्यादा ली गई किताबें और जुर्माना।',
  from: 'से',
  to: 'तक',
  campus: 'कैंपस',
  everyCampus: 'हर कैंपस',
  badRange: 'एक साल या कम की अवधि चुनें, और "से" "तक" से पहले हो।',
  figures: {
    issued: 'दी गईं',
    returned: 'लौटाई गईं',
    returnedLate: 'देर से लौटाई गईं',
    lost: 'खोई हुई',
    staffLoans: 'स्टाफ़ को',
    overdueNow: 'आज देरी में',
  },
  mostBorrowed: 'सबसे ज़्यादा ली गईं',
  loans: (n) => `${n} बार`,
  byClass: 'कक्षा के अनुसार विद्यार्थियों ने ली गईं',
  noClass: 'कोई कक्षा नहीं',
  borrowers: (n) => `${n} विद्यार्थी`,
  fines: 'इन दिनों में बंद हुए लेन-देन का जुर्माना',
  charged: 'लगाया गया',
  settled: 'जमा हुआ',
  waived: 'माफ़ किया गया',
  owed: 'अभी बाकी',
  noBorrowing: 'इन दिनों में कोई किताब न दी गई, न लौटाई गई।',
  download: 'देरी वाली सूची डाउनलोड करें',
  downloading: 'तैयार हो रही है…',
  downloaded: 'देरी वाली सूची डाउनलोड हो गई।',
  downloadNote: 'फ़ाइल में विद्यार्थियों के नाम हैं, इसलिए हर डाउनलोड दर्ज होता है।',
  failed: 'रिपोर्ट नहीं पढ़ी जा सकी। फिर कोशिश करें।',
  offline: 'आप ऑफ़लाइन हैं। रिपोर्ट के लिए सर्वर चाहिए।',

  stockHeading: 'स्टॉक जाँच',
  stockLead: 'अलमारियों में जाकर मिली हर प्रति स्कैन करें। रिकॉर्ड के हिसाब से अलमारी में होनी चाहिए पर स्कैन नहीं हुई, वह गायब है।',
  pickCampus: 'वह कैंपस चुनें जिसकी अलमारियाँ जाँचनी हैं।',
  start: 'स्टॉक जाँच शुरू करें',
  starting: 'शुरू हो रही है…',
  started: 'स्टॉक जाँच शुरू हो गई। पहली प्रति स्कैन करें।',
  noCheck: 'इस कैंपस में कोई स्टॉक जाँच खुली नहीं है।',
  openSince: (day, by) => `${day} से खुली, ${by} ने शुरू की`,
  counts: { seen: 'मिलीं', expected: 'रिकॉर्ड के हिसाब से अलमारी में', onLoan: 'उधार पर', missing: 'गायब' },
  scanLabel: 'एक्सेशन नंबर',
  scanPlaceholder: 'स्कैन करें या लिखें, फिर Enter',
  scanButton: 'गिनें',
  scanning: 'गिनती हो रही है…',
  results: {
    seen: (a, title) => `${a}, “${title}” गिनी गई।`,
    again: (a) => `${a} पहले ही गिनी जा चुकी है।`,
    on_loan: (a) => `${a} गिनी गई, पर रिकॉर्ड के हिसाब से यह उधार पर है। डेस्क पर इसकी वापसी दर्ज करें।`,
    lost: (a) => `${a} गिनी गई, पर यह खोई हुई दर्ज थी। इसकी प्रतियों से इसे अलमारी में वापस रखें।`,
    withdrawn: (a) => `${a} गिनी गई, पर यह हटाई जा चुकी थी। देनी हो तो इसकी प्रतियों से वापस रखें।`,
    unknown: (a) => `${a} इस कैंपस की कोई प्रति नहीं है। कुछ नहीं गिना गया।`,
  },
  missingHeading: 'अभी गायब',
  missingNone: 'कुछ गायब नहीं: रिकॉर्ड के हिसाब से अलमारी की हर प्रति मिल गई।',
  missingMore: (n) => `और ${n}`,
  statuses: { available: 'अलमारी में', on_hold: 'होल्ड के लिए अलग रखी' },
  close: 'जाँच बंद करें',
  closeLead: (n) => `${n} प्रतियाँ अभी गायब हैं। बंद करना अंतिम है।`,
  markLost: 'गायब प्रतियों को खोई हुई दर्ज करें',
  markLostHint: 'होल्ड के लिए अलग रखी प्रति छोड़ दी जाती है: पहले होल्ड हटाएँ।',
  note: 'टिप्पणी (वैकल्पिक)',
  closeConfirm: 'जाँच बंद करें',
  closing: 'बंद हो रही है…',
  keepOpen: 'खुली रहने दें',
  closed: (missing, lost) => `स्टॉक जाँच बंद हुई: ${missing} गायब` + (lost ? `, ${lost} खोई हुई दर्ज।` : '।'),
  history: 'पिछली जाँचें',
  noHistory: 'अभी तक कोई स्टॉक जाँच बंद नहीं हुई।',
  historyRow: (day, seen, missing, lost) =>
    `${day}: ${seen} मिलीं, ${missing} गायब` + (lost ? `, ${lost} खोई हुई दर्ज` : ''),
  readOnly: 'आप स्टॉक जाँच पढ़ सकते हैं। जाँच चलाने के लिए लाइब्रेरी में लिखने की अनुमति चाहिए।',
  stockFailed: 'स्टॉक जाँच नहीं पढ़ी जा सकी। फिर कोशिश करें।',
};

export const libraryReportsTa: TamilOf<LibraryReportStrings> = {
  tabs: { desk: 'மேசை', reports: 'அறிக்கைகள்', stock: 'இருப்புச் சரிபார்ப்பு' },

  reportsHeading: 'இரவல் அறிக்கை',
  reportsLead: 'நீங்கள் தேர்ந்தெடுக்கும் நாட்களுக்கான இரவல்கள், அதிகம் எடுக்கப்பட்ட நூல்கள், அபராதங்கள்.',
  from: 'முதல்',
  to: 'வரை',
  campus: 'வளாகம்',
  everyCampus: 'எல்லா வளாகங்களும்',
  badRange: 'ஓராண்டு அல்லது குறைவான காலத்தைத் தேர்ந்தெடுக்கவும்; "முதல்" "வரை"க்கு முன் இருக்க வேண்டும்.',
  figures: {
    issued: 'வழங்கியவை',
    returned: 'திருப்பியவை',
    returnedLate: 'தாமதமாகத் திருப்பியவை',
    lost: 'தொலைந்தவை',
    staffLoans: 'பணியாளர்களுக்கு',
    overdueNow: 'இன்று தாமதத்தில்',
  },
  mostBorrowed: 'அதிகம் எடுக்கப்பட்டவை',
  loans: (n) => `${n} முறை`,
  byClass: 'வகுப்பு வாரியாக மாணவர்களின் இரவல்',
  noClass: 'வகுப்பு இல்லை',
  borrowers: (n) => `${n} மாணவர்`,
  fines: 'இந்நாட்களில் முடிந்த இரவல்களின் அபராதங்கள்',
  charged: 'விதிக்கப்பட்டது',
  settled: 'செலுத்தப்பட்டது',
  waived: 'தள்ளுபடி',
  owed: 'இன்னும் நிலுவை',
  noBorrowing: 'இந்நாட்களில் எந்த நூலும் வழங்கப்படவோ திருப்பப்படவோ இல்லை.',
  download: 'தாமதப் பட்டியலைப் பதிவிறக்கவும்',
  downloading: 'தயாராகிறது…',
  downloaded: 'தாமதப் பட்டியல் பதிவிறக்கப்பட்டது.',
  downloadNote: 'கோப்பில் மாணவர் பெயர்கள் உள்ளன; எனவே ஒவ்வொரு பதிவிறக்கமும் பதிவு செய்யப்படும்.',
  failed: 'அறிக்கையைப் படிக்க முடியவில்லை. மீண்டும் முயலவும்.',
  offline: 'நீங்கள் இணைப்பில் இல்லை. அறிக்கைக்கு சேவையகம் தேவை.',

  stockHeading: 'இருப்புச் சரிபார்ப்பு',
  stockLead: 'அலமாரிகளில் கிடைக்கும் ஒவ்வொரு பிரதியையும் ஸ்கேன் செய்யவும். பதிவுகளின்படி அலமாரியில் இருக்க வேண்டியதை யாரும் ஸ்கேன் செய்யாவிட்டால் அது காணவில்லை.',
  pickCampus: 'சரிபார்க்க வேண்டிய வளாகத்தைத் தேர்ந்தெடுக்கவும்.',
  start: 'இருப்புச் சரிபார்ப்பைத் தொடங்கவும்',
  starting: 'தொடங்குகிறது…',
  started: 'இருப்புச் சரிபார்ப்பு தொடங்கியது. முதல் பிரதியை ஸ்கேன் செய்யவும்.',
  noCheck: 'இந்த வளாகத்தில் திறந்த இருப்புச் சரிபார்ப்பு இல்லை.',
  openSince: (day, by) => `${day} முதல் திறந்துள்ளது, தொடங்கியவர் ${by}`,
  counts: { seen: 'கண்டவை', expected: 'பதிவுகளின்படி அலமாரியில்', onLoan: 'இரவலில்', missing: 'காணவில்லை' },
  scanLabel: 'சேர்க்கை எண்',
  scanPlaceholder: 'ஸ்கேன் செய்யவும் அல்லது தட்டச்சு செய்து Enter',
  scanButton: 'எண்ணவும்',
  scanning: 'எண்ணுகிறது…',
  results: {
    seen: (a, title) => `${a}, “${title}” எண்ணப்பட்டது.`,
    again: (a) => `${a} ஏற்கனவே எண்ணப்பட்டது.`,
    on_loan: (a) => `${a} எண்ணப்பட்டது, ஆனால் பதிவுகளின்படி அது இரவலில் உள்ளது. மேசையில் அதன் திருப்புதலைப் பதிவு செய்யவும்.`,
    lost: (a) => `${a} எண்ணப்பட்டது, ஆனால் அது தொலைந்ததாகப் பதிவாகியிருந்தது. அதன் பிரதிகளிலிருந்து அலமாரிக்குத் திருப்பவும்.`,
    withdrawn: (a) => `${a} எண்ணப்பட்டது, ஆனால் அது நீக்கப்பட்டிருந்தது. இரவல் தர வேண்டுமெனில் அதன் பிரதிகளிலிருந்து திருப்பவும்.`,
    unknown: (a) => `${a} இந்த வளாகத்தின் பிரதி அல்ல. எதுவும் எண்ணப்படவில்லை.`,
  },
  missingHeading: 'இன்னும் காணவில்லை',
  missingNone: 'எதுவும் காணாமல் இல்லை: பதிவுகளின்படி அலமாரியிலுள்ள ஒவ்வொரு பிரதியும் கண்டறியப்பட்டது.',
  missingMore: (n) => `மேலும் ${n}`,
  statuses: { available: 'அலமாரியில்', on_hold: 'முன்பதிவுக்காக ஒதுக்கப்பட்டது' },
  close: 'சரிபார்ப்பை முடிக்கவும்',
  closeLead: (n) => `${n} பிரதிகள் இன்னும் காணவில்லை. முடிப்பது இறுதியானது.`,
  markLost: 'காணாத பிரதிகளைத் தொலைந்தவையாகப் பதிவு செய்யவும்',
  markLostHint: 'முன்பதிவுக்காக ஒதுக்கிய பிரதி விடப்படும்: முதலில் முன்பதிவை விடுவிக்கவும்.',
  note: 'குறிப்பு (விருப்பம்)',
  closeConfirm: 'சரிபார்ப்பை முடி',
  closing: 'முடிக்கிறது…',
  keepOpen: 'திறந்தே வைக்கவும்',
  closed: (missing, lost) =>
    `இருப்புச் சரிபார்ப்பு முடிந்தது: ${missing} காணவில்லை` + (lost ? `, ${lost} தொலைந்தவையாகப் பதிவு.` : '.'),
  history: 'முந்தைய சரிபார்ப்புகள்',
  noHistory: 'இன்னும் எந்த இருப்புச் சரிபார்ப்பும் முடிக்கப்படவில்லை.',
  historyRow: (day, seen, missing, lost) =>
    `${day}: ${seen} கண்டவை, ${missing} காணவில்லை` + (lost ? `, ${lost} தொலைந்தவையாகப் பதிவு` : ''),
  readOnly: 'நீங்கள் இருப்புச் சரிபார்ப்புகளைப் படிக்கலாம். ஒன்றை நடத்த நூலகத்தில் எழுதும் அனுமதி வேண்டும்.',
  stockFailed: 'இருப்புச் சரிபார்ப்பைப் படிக்க முடியவில்லை. மீண்டும் முயலவும்.',
};
