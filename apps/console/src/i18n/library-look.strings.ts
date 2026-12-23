/** The library screen's quick actions, switch and finders (S4-WEB-149). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';

export interface LibraryLookStrings {
  actionsLabel: string;
  actions: {
    issue: string;
    issueHint: string;
    takeBack: string;
    takeBackHint: string;
    addTitleHint: string;
    importHint: string;
    overdue: string;
    overdueHint: string;
    downloading: string;
    reports: string;
    reportsHint: string;
    stock: string;
    stockHint: string;
  };
  /** The switch between the loans and the holds beside the catalogue. */
  panels: { loans: string; holds: string };
  shelf: { all: string; available: string; allOut: string };
  shown: (shown: number, total: number) => string;
  shelfNone: string;
  edit: string;
  findBook: string;
  findBookLead: string;
  findBookLabel: string;
  findBookPlaceholder: string;
  noBooks: (q: string) => string;
  typeToFind: string;
  back: string;
  choose: string;
  hold: string;
  takeBackTitle: string;
  takeBackLead: string;
  takeBackLabel: string;
  takeBackPlaceholder: string;
  noOpenLoans: string;
  noLoanMatches: (q: string) => string;
  loadingLoans: string;
  loansFailed: string;
  downloaded: string;
  downloadFailed: string;
}

export const libraryLookEn: LibraryLookStrings = {
  actionsLabel: 'Library actions',
  actions: {
    issue: 'Issue a book',
    issueHint: 'Find it, pick the borrower',
    takeBack: 'Take a book back',
    takeBackHint: 'By accession no. or name',
    addTitleHint: 'A new book and its copies',
    importHint: 'From a spreadsheet',
    overdue: 'Overdue list',
    overdueHint: 'Download as a spreadsheet',
    downloading: 'Downloading…',
    reports: 'Reports',
    reportsHint: 'Borrowing and fines',
    stock: 'Stock check',
    stockHint: 'Find missing copies',
  },
  panels: { loans: 'Loans', holds: 'Holds' },
  shelf: { all: 'All', available: 'On the shelf', allOut: 'All out' },
  shown: (shown, total) => (shown === total ? `${total.toLocaleString('en-IN')} titles` : `${shown} of ${total.toLocaleString('en-IN')} titles`),
  shelfNone: 'No title here matches that filter. Choose All to see every title.',
  edit: 'Edit',
  findBook: 'Issue a book',
  findBookLead: 'Search by title, author or accession number, then choose the book.',
  findBookLabel: 'Book',
  findBookPlaceholder: 'Title, author or accession no.',
  noBooks: (q) => `No book matches “${q}”.`,
  typeToFind: 'Type at least two letters.',
  back: 'Back',
  choose: 'Issue',
  hold: 'Place hold',
  takeBackTitle: 'Take a book back',
  takeBackLead: 'Search the books out by accession number, title or borrower.',
  takeBackLabel: 'Book or borrower',
  takeBackPlaceholder: 'Accession no., title or name',
  noOpenLoans: 'No book is out right now.',
  noLoanMatches: (q) => `No book out matches “${q}”.`,
  loadingLoans: 'Loading the books out…',
  loansFailed: 'The books out could not be loaded. Try again.',
  downloaded: 'The overdue list was downloaded.',
  downloadFailed: 'The overdue list could not be downloaded.',
};

export const libraryLookHi: LibraryLookStrings = {
  actionsLabel: 'पुस्तकालय के काम',
  actions: {
    issue: 'किताब जारी करें',
    issueHint: 'किताब खोजें, लेने वाला चुनें',
    takeBack: 'किताब वापस लें',
    takeBackHint: 'परिग्रहण संख्या या नाम से',
    addTitleHint: 'नई किताब और उसकी प्रतियाँ',
    importHint: 'स्प्रेडशीट से',
    overdue: 'बकाया सूची',
    overdueHint: 'स्प्रेडशीट के रूप में डाउनलोड करें',
    downloading: 'डाउनलोड हो रहा है…',
    reports: 'रिपोर्ट',
    reportsHint: 'लेन-देन और जुर्माना',
    stock: 'स्टॉक जाँच',
    stockHint: 'गुम प्रतियाँ खोजें',
  },
  panels: { loans: 'उधार', holds: 'आरक्षण' },
  shelf: { all: 'सभी', available: 'शेल्फ़ पर', allOut: 'सब बाहर' },
  shown: (shown, total) => (shown === total ? `${total.toLocaleString('en-IN')} शीर्षक` : `${total.toLocaleString('en-IN')} में से ${shown} शीर्षक`),
  shelfNone: 'इस फ़िल्टर से कोई शीर्षक नहीं मिला। सभी शीर्षक देखने के लिए ‘सभी’ चुनें।',
  edit: 'बदलें',
  findBook: 'किताब जारी करें',
  findBookLead: 'शीर्षक, लेखक या परिग्रहण संख्या से खोजें, फिर किताब चुनें।',
  findBookLabel: 'किताब',
  findBookPlaceholder: 'शीर्षक, लेखक या परिग्रहण संख्या',
  noBooks: (q) => `“${q}” से कोई किताब नहीं मिली।`,
  typeToFind: 'कम से कम दो अक्षर लिखें।',
  back: 'वापस',
  choose: 'जारी करें',
  hold: 'आरक्षित करें',
  takeBackTitle: 'किताब वापस लें',
  takeBackLead: 'बाहर गई किताबें परिग्रहण संख्या, शीर्षक या लेने वाले के नाम से खोजें।',
  takeBackLabel: 'किताब या लेने वाला',
  takeBackPlaceholder: 'परिग्रहण संख्या, शीर्षक या नाम',
  noOpenLoans: 'अभी कोई किताब बाहर नहीं है।',
  noLoanMatches: (q) => `“${q}” से कोई बाहर गई किताब नहीं मिली।`,
  loadingLoans: 'बाहर गई किताबें लोड हो रही हैं…',
  loansFailed: 'बाहर गई किताबें लोड नहीं हो सकीं। फिर कोशिश करें।',
  downloaded: 'बकाया सूची डाउनलोड हो गई।',
  downloadFailed: 'बकाया सूची डाउनलोड नहीं हो सकी।',
};

export const libraryLookTa: TamilOf<LibraryLookStrings> = {
  actionsLabel: 'நூலகப் பணிகள்',
  actions: {
    issue: 'நூல் வழங்கு',
    issueHint: 'நூலைத் தேடி, பெறுபவரைத் தேர்வுசெய்க',
    takeBack: 'நூலைத் திரும்பப் பெறு',
    takeBackHint: 'சேர்க்கை எண் அல்லது பெயரால்',
    addTitleHint: 'புதிய நூலும் அதன் படிகளும்',
    importHint: 'விரிதாளிலிருந்து',
    overdue: 'தாமதப் பட்டியல்',
    overdueHint: 'விரிதாளாகப் பதிவிறக்கு',
    downloading: 'பதிவிறக்குகிறது…',
    reports: 'அறிக்கைகள்',
    reportsHint: 'இரவலும் அபராதமும்',
    stock: 'இருப்புச் சரிபார்ப்பு',
    stockHint: 'காணாத படிகளைக் கண்டறி',
  },
  panels: { loans: 'இரவல்கள்', holds: 'முன்பதிவுகள்' },
  shelf: { all: 'அனைத்தும்', available: 'அலமாரியில்', allOut: 'அனைத்தும் வெளியே' },
  shown: (shown, total) => (shown === total ? `${total.toLocaleString('en-IN')} தலைப்புகள்` : `${total.toLocaleString('en-IN')} இல் ${shown} தலைப்புகள்`),
  shelfNone: 'இந்த வடிகட்டியுடன் பொருந்தும் தலைப்பு இல்லை. எல்லாத் தலைப்புகளையும் காண ‘அனைத்தும்’ தேர்வுசெய்க.',
  edit: 'திருத்து',
  findBook: 'நூல் வழங்கு',
  findBookLead: 'தலைப்பு, ஆசிரியர் அல்லது சேர்க்கை எண்ணால் தேடி, நூலைத் தேர்வுசெய்க.',
  findBookLabel: 'நூல்',
  findBookPlaceholder: 'தலைப்பு, ஆசிரியர் அல்லது சேர்க்கை எண்',
  noBooks: (q) => `“${q}” உடன் பொருந்தும் நூல் இல்லை.`,
  typeToFind: 'குறைந்தது இரண்டு எழுத்துகளைத் தட்டச்சு செய்க.',
  back: 'பின்செல்',
  choose: 'வழங்கு',
  hold: 'முன்பதிவு செய்',
  takeBackTitle: 'நூலைத் திரும்பப் பெறு',
  takeBackLead: 'வெளியே உள்ள நூல்களைச் சேர்க்கை எண், தலைப்பு அல்லது பெறுபவரால் தேடுக.',
  takeBackLabel: 'நூல் அல்லது பெறுபவர்',
  takeBackPlaceholder: 'சேர்க்கை எண், தலைப்பு அல்லது பெயர்',
  noOpenLoans: 'இப்போது எந்த நூலும் வெளியே இல்லை.',
  noLoanMatches: (q) => `“${q}” உடன் பொருந்தும் வெளியே உள்ள நூல் இல்லை.`,
  loadingLoans: 'வெளியே உள்ள நூல்களை ஏற்றுகிறது…',
  loansFailed: 'வெளியே உள்ள நூல்களை ஏற்ற முடியவில்லை. மீண்டும் முயல்க.',
  downloaded: 'தாமதப் பட்டியல் பதிவிறக்கப்பட்டது.',
  downloadFailed: 'தாமதப் பட்டியலைப் பதிவிறக்க முடியவில்லை.',
};
