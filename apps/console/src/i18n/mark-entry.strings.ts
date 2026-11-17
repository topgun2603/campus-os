/** Mark entry (S4-WEB-103). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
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

export const markEntryTa: TamilOf<MarkEntryStrings> = {
  title: 'மதிப்பெண் உள்ளீடு',
  lead: 'ஒவ்வொரு மாணவரின் மதிப்பெண்ணையும் உள்ளிட்டு, கீழே செல்ல Enter அழுத்தி, சேமிக்கவும். ஒவ்வொரு மாணவருக்கும் மதிப்பெண் அல்லது வரவில்லை எனக் குறிக்கப்பட்டதும், குடும்பங்களுக்கு வெளியிடவும்.',
  backToPlanner: 'தேர்வுத் திட்டமிடலுக்குத் திரும்பு',
  forClass: (exam, className) => `${exam} · ${className}`,
  subject: 'பாடம்',
  section: 'பிரிவு',
  allSections: 'அனைத்துப் பிரிவுகளும்',
  notPublishedYet: 'தேர்வு அட்டவணையில் இன்னும் வெளியிடப்படவில்லை',
  subjectLocked: 'பாடத்தை மாற்றும் முன் உங்கள் மாற்றங்களைச் சேமிக்கவும் அல்லது கைவிடவும்.',
  failed: 'மதிப்பெண்களைப் படிக்க முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே இப்போது மதிப்பெண்களைப் படிக்க முடியாது.',
  offlineWrites: 'இணைப்பு இல்லை. பார்க்கலாம், ஆனால் இணைப்பு திரும்பும் வரை மதிப்பெண்களைச் சேமிக்கவோ வெளியிடவோ முடியாது.',
  refresh: 'புதுப்பி',
  noPapers: 'இந்தத் தேர்வின் எந்தத் தாளும் இன்னும் மதிப்பெண்களுக்குத் திறக்கப்படவில்லை',
  noPapersLead: 'வகுப்பின் தேர்வு அட்டவணை வெளியிடப்பட்டதும் மதிப்பெண் உள்ளீடு திறக்கும். தேர்வுத் திட்டமிடலில் அதை வெளியிட்டு, பிறகு இங்கே திரும்பவும்.',
  noExam: 'தேர்வுத் திட்டமிடலில் ஒரு வகுப்பிலிருந்து மதிப்பெண் உள்ளீட்டைத் திறக்கவும்.',
  noPermission: 'இந்த மதிப்பெண்களுக்கான அனுமதி உங்களுக்கு இல்லை.',
  columns: { roll: 'சேர்க்கை எண்', student: 'மாணவர்', marks: 'மதிப்பெண்கள்', absent: 'வரவில்லை', remark: 'குறிப்பு', result: 'முடிவு' },
  outOf: (total) => `${total}-க்கு`,
  absentLabel: (name) => `${name} வரவில்லை`,
  marksLabel: (name) => `${name}-இன் மதிப்பெண்கள்`,
  remarkLabel: (name) => `${name}-க்கான குறிப்பு`,
  remarkPlaceholder: 'விருப்பத்தேர்வு',
  overMax: (total) => `அதிகபட்சம் ${total}.`,
  notNumber: 'எண்கள் மட்டும், இரண்டு தசம இடங்கள் வரை.',
  unsaved: 'சேமிக்கப்படவில்லை',
  readOnlyRow: 'நீங்கள் மாற்ற முடியாது',
  noRows: 'இந்தப் பிரிவில் காட்ட மாணவர்கள் இல்லை.',
  passed: 'தேர்ச்சி',
  failedPaper: 'தோல்வி',
  absentChip: 'வரவில்லை',
  unsavedCount: (n) => `${n} வரிசைகள் சேமிக்கப்படவில்லை`,
  save: 'சேமி',
  saving: 'சேமிக்கிறது...',
  saved: (n) => `${n} வரிசைகள் சேமிக்கப்பட்டன.`,
  incomplete: 'மாற்றப்பட்ட ஒரு வரிசையில் மதிப்பெண்ணும் இல்லை, வரவில்லை எனவும் குறிக்கப்படவில்லை. மதிப்பெண்ணை உள்ளிடவும் அல்லது வரவில்லை எனக் குறிக்கவும்.',
  nothingToSave: 'எதுவும் மாறவில்லை.',
  readerNote: 'இந்த மதிப்பெண்களைப் பார்க்கலாம், மாற்ற முடியாது.',
  statuses: { entering: 'உள்ளிடப்படுகிறது', submitted: 'சமர்ப்பிக்கப்பட்டது', signed_off: 'சமர்ப்பிக்கப்பட்டது', published: 'வெளியிடப்பட்டது' },
  publish: 'பெற்றோருக்கு வெளியிடு',
  publishDialog: {
    title: 'இந்த மதிப்பெண்களைப் பெற்றோருக்கு வெளியிடவா?',
    lead: 'குடும்பங்கள் இப்போது இந்த மதிப்பெண்களைப் பார்ப்பார்கள்.',
    marked: (n) => `${n} மதிப்பெண் இடப்பட்டது`,
    absent: (n) => `${n} வரவில்லை`,
    blank: (n) => `${n} இன்னும் காலியாக உள்ளன`,
    blankBlock: 'வெளியிடும் முன் ஒவ்வொரு மாணவருக்கும் மதிப்பெண் அல்லது வரவில்லை எனக் குறிப்பு தேவை.',
    unsavedBlock: 'முதலில் உங்கள் மாற்றங்களைச் சேமிக்கவும். மேலே உள்ள எண்ணிக்கைகள் சேமிக்கப்பட்டவை மட்டுமே.',
    families: 'நீங்கள் வெளியிட்டவுடன் குடும்பங்கள் மதிப்பெண்களைப் பார்ப்பார்கள். ஏதேனும் தவறு இருந்தால் அவற்றைத் திரும்பப் பெற்று சரிசெய்யலாம்.',
    confirm: 'இப்போது வெளியிடு',
    working: 'வெளியிடுகிறது...',
    cancel: 'இப்போது வேண்டாம்',
    done: 'வெளியிடப்பட்டது. குடும்பங்கள் இப்போது இந்த மதிப்பெண்களைப் பார்க்கலாம்.',
  },
  published: {
    banner: (by, at) => `${at} அன்று ${by} வெளியிட்டார். குடும்பங்கள் இந்த மதிப்பெண்களைப் பார்க்கலாம்.`,
    bannerNoWho: (at) => `${at} அன்று வெளியிடப்பட்டது. குடும்பங்கள் இந்த மதிப்பெண்களைப் பார்க்கலாம்.`,
    readOnly: 'வெளியிடப்பட்ட மதிப்பெண்கள் பார்க்க மட்டுமே. தவறைத் திருத்த அவற்றைத் திரும்பப் பெறவும்.',
    recall: 'திருத்த திரும்பப் பெறு',
    recalled: 'திரும்பப் பெறப்பட்டது. குடும்பங்கள் இனி இந்த மதிப்பெண்களைப் பார்க்க மாட்டார்கள்.',
  },
  recallDialog: {
    title: 'இந்த மதிப்பெண்களைத் திரும்பப் பெறவா?',
    lead: 'நீங்கள் மீண்டும் வெளியிடும் வரை குடும்பங்கள் மதிப்பெண்களைப் பார்க்க மாட்டார்கள்.',
    reason: 'ஏன் திரும்பப் பெறுகிறீர்கள்?',
    placeholder: 'எ.கா: இரண்டு மாணவர்களின் மதிப்பெண்கள் இடம் மாறிவிட்டன',
    tooShort: 'குறைந்தது 3 எழுத்துகளில் காரணம் கொடுக்கவும்.',
    confirm: 'மதிப்பெண்களைத் திரும்பப் பெறு',
    working: 'திரும்பப் பெறுகிறது...',
    cancel: 'ரத்துசெய்',
  },
  actionFailed: 'அதைச் செய்ய முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offlineWrite: 'இணைப்பு இல்லை. எதுவும் மாற்றப்படவில்லை.',
};
