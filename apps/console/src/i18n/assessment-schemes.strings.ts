/** Assessment scheme settings (S4-WEB-104). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export interface AssessmentSchemeStrings {
  title: string;
  lead: string;
  backToPlanner: string;
  fromAcademic: string;
  internalLink: string;
  year: string;
  term: string;
  failed: string;
  offline: string;
  offlineWrites: string;
  noTerms: (year: string) => string;
  noTermsLead: string;
  noClasses: string;
  noClassesLead: string;
  refresh: string;
  readerNote: string;
  noScheme: string;
  totalOf: (n: number) => string;
  subjectOverrides: (n: number) => string;
  edit: string;
  view: string;
  setUp: string;
  classLabel: string;
  schemeLabel: string;
  openScheme: (cls: string) => string;
  dialog: {
    title: (cls: string, term: string) => string;
    lead: string;
    readOnlyLead: string;
    subject: string;
    allSubjects: string;
    subjectNote: string;
    components: string;
    noComponents: string;
    label: string;
    labelPlaceholder: string;
    kind: string;
    kinds: { exam: string; attendance: string; homework: string; manual: string };
    maxMarks: string;
    examKind: string;
    examKinds: { unit_test: string; periodic_test: string; quarterly: string; half_yearly: string; annual: string; pre_board: string; other: string };
    combine: string;
    combines: { average: string; best: string };
    bestCount: string;
    attendanceRule: string;
    attendanceRules: { bands: string; proportional: string };
    bandFrom: string;
    bandMarks: string;
    addBand: string;
    removeBand: string;
    homeworkRule: string;
    homeworkRules: { completion: string; average: string };
    manualNote: string;
    addComponent: string;
    removeRow: (n: number) => string;
    moveUp: (n: number) => string;
    moveDown: (n: number) => string;
    total: (n: number) => string;
    preset: string;
    presetPlaceholder: string;
    presetLoaded: (name: string) => string;
    save: string;
    saving: string;
    saved: string;
    copy: string;
    removeScheme: string;
    close: string;
    cancel: string;
    problems: {
      noRows: string;
      label: (n: number) => string;
      max: (n: number) => string;
      bestCount: (n: number) => string;
      bands: (n: number) => string;
    };
    locked: string;
    offlineWrite: string;
    actionFailed: string;
  };
  copyDialog: {
    title: string;
    lead: (cls: string) => string;
    none: string;
    noOthers: string;
    confirm: string;
    working: string;
    cancel: string;
    done: (n: number) => string;
  };
  removeDialog: {
    title: string;
    lead: (cls: string) => string;
    confirm: string;
    working: string;
    cancel: string;
    done: string;
  };
}

export const assessmentSchemesEn: AssessmentSchemeStrings = {
  title: 'Assessment schemes',
  lead: 'How a term’s marks are put together for each class: exams, attendance, homework and activities, each with its own maximum.',
  backToPlanner: 'Exam planner',
  fromAcademic: 'Assessment schemes',
  internalLink: 'Internal assessment',
  year: 'Academic year',
  term: 'Term',
  failed: 'The assessment schemes could not be loaded.',
  offline: 'You are offline. Schemes show once the connection is back.',
  offlineWrites: 'You are offline: saving, copying and removing are off until the connection is back.',
  noTerms: (year) => `No terms are set up for ${year}`,
  noTermsLead: 'A scheme belongs to a term. Add the year’s terms in the exam planner first.',
  noClasses: 'No classes in this year',
  noClassesLead: 'Add classes under Settings, then come back to set their schemes.',
  refresh: 'Refresh',
  readerNote: 'You can read the schemes. Changing one needs full access to exams and grading.',
  noScheme: 'No scheme',
  totalOf: (n) => `${n} marks`,
  subjectOverrides: (n) => (n === 1 ? '1 subject has its own scheme' : `${n} subjects have their own scheme`),
  edit: 'Edit',
  view: 'View',
  setUp: 'Set up',
  classLabel: 'Class',
  schemeLabel: 'Scheme',
  openScheme: (cls) => `Open the scheme for ${cls}`,
  dialog: {
    title: (cls, term) => `${cls}: ${term}`,
    lead: 'Add the parts that make up the term’s marks. Nothing is saved until you press Save.',
    readOnlyLead: 'You can read this scheme but not change it.',
    subject: 'For one subject only',
    allSubjects: 'Every subject of the class',
    subjectNote: 'A subject’s own scheme replaces the class scheme for that subject.',
    components: 'Parts of the scheme',
    noComponents: 'No parts yet. Add one, or start from a preset.',
    label: 'Name',
    labelPlaceholder: 'For example Term exam',
    kind: 'Comes from',
    kinds: { exam: 'Exam marks', attendance: 'Attendance', homework: 'Homework', manual: 'Entered by hand' },
    maxMarks: 'Out of',
    examKind: 'Which exam',
    examKinds: {
      unit_test: 'Unit test',
      periodic_test: 'Periodic test',
      quarterly: 'Quarterly',
      half_yearly: 'Half-yearly',
      annual: 'Annual',
      pre_board: 'Pre-board',
      other: 'Other',
    },
    combine: 'If there are several',
    combines: { average: 'Average them', best: 'Average the best few' },
    bestCount: 'How many',
    attendanceRule: 'Marks by',
    attendanceRules: { bands: 'Bands of attendance', proportional: 'Share of days present' },
    bandFrom: 'From attendance %',
    bandMarks: 'Marks',
    addBand: 'Add a band',
    removeBand: 'Remove band',
    homeworkRule: 'Marks by',
    homeworkRules: { completion: 'Share handed in', average: 'Average of homework marks' },
    manualNote: 'The teacher types this mark for each child.',
    addComponent: 'Add a part',
    removeRow: (n) => `Remove part ${n}`,
    moveUp: (n) => `Move part ${n} up`,
    moveDown: (n) => `Move part ${n} down`,
    total: (n) => `Total ${n} marks`,
    preset: 'Start from a preset',
    presetPlaceholder: 'Choose a preset',
    presetLoaded: (name) => `${name} loaded into the form. Press Save to keep it.`,
    save: 'Save scheme',
    saving: 'Saving…',
    saved: 'Scheme saved.',
    copy: 'Copy to classes…',
    removeScheme: 'Remove scheme',
    close: 'Close',
    cancel: 'Cancel',
    problems: {
      noRows: 'Add at least one part.',
      label: (n) => `Part ${n} needs a name.`,
      max: (n) => `Part ${n} needs a maximum above zero.`,
      bestCount: (n) => `Part ${n} needs a whole number of exams to average.`,
      bands: (n) => `Part ${n} needs at least one band, each with a percentage and marks.`,
    },
    locked: 'Marks are already published under this scheme, so it is read-only.',
    offlineWrite: 'You are offline. Nothing was saved.',
    actionFailed: 'That did not work. Nothing was changed.',
  },
  copyDialog: {
    title: 'Copy to classes',
    lead: (cls) => `Copy the ${cls} scheme to the classes you tick. A class that already has a scheme for this term is replaced.`,
    none: 'Tick at least one class.',
    noOthers: 'There are no other classes in this year.',
    confirm: 'Copy',
    working: 'Copying…',
    cancel: 'Cancel',
    done: (n) => (n === 1 ? 'Copied to 1 class.' : `Copied to ${n} classes.`),
  },
  removeDialog: {
    title: 'Remove this scheme?',
    lead: (cls) => `${cls} will have no scheme for this term. This cannot be undone, and it is refused once marks were entered under it.`,
    confirm: 'Remove scheme',
    working: 'Removing…',
    cancel: 'Cancel',
    done: 'Scheme removed.',
  },
};

export const assessmentSchemesHi: AssessmentSchemeStrings = {
  title: 'मूल्यांकन योजनाएँ',
  lead: 'हर कक्षा के लिए सत्र के अंक कैसे बनते हैं: परीक्षा, उपस्थिति, गृहकार्य और गतिविधियाँ, हर एक के अपने अधिकतम अंक।',
  backToPlanner: 'परीक्षा योजना',
  fromAcademic: 'मूल्यांकन योजनाएँ',
  internalLink: 'आंतरिक मूल्यांकन',
  year: 'शैक्षणिक वर्ष',
  term: 'सत्र',
  failed: 'मूल्यांकन योजनाएँ लोड नहीं हो सकीं।',
  offline: 'आप ऑफ़लाइन हैं। कनेक्शन लौटने पर योजनाएँ दिखेंगी।',
  offlineWrites: 'आप ऑफ़लाइन हैं: कनेक्शन लौटने तक सहेजना, कॉपी करना और हटाना बंद है।',
  noTerms: (year) => `${year} के लिए कोई सत्र नहीं बना है`,
  noTermsLead: 'योजना किसी सत्र की होती है। पहले परीक्षा योजना में वर्ष के सत्र जोड़ें।',
  noClasses: 'इस वर्ष में कोई कक्षा नहीं',
  noClassesLead: 'सेटिंग्स में कक्षाएँ जोड़ें, फिर यहाँ उनकी योजनाएँ बनाएँ।',
  refresh: 'ताज़ा करें',
  readerNote: 'आप योजनाएँ पढ़ सकते हैं। बदलने के लिए परीक्षा और ग्रेडिंग की पूर्ण पहुँच चाहिए।',
  noScheme: 'कोई योजना नहीं',
  totalOf: (n) => `${n} अंक`,
  subjectOverrides: (n) => `${n} विषयों की अपनी योजना है`,
  edit: 'बदलें',
  view: 'देखें',
  setUp: 'बनाएँ',
  classLabel: 'कक्षा',
  schemeLabel: 'योजना',
  openScheme: (cls) => `${cls} की योजना खोलें`,
  dialog: {
    title: (cls, term) => `${cls}: ${term}`,
    lead: 'सत्र के अंकों के हिस्से जोड़ें। सहेजें दबाने तक कुछ सहेजा नहीं जाता।',
    readOnlyLead: 'आप यह योजना पढ़ सकते हैं, बदल नहीं सकते।',
    subject: 'केवल एक विषय के लिए',
    allSubjects: 'कक्षा के सभी विषय',
    subjectNote: 'किसी विषय की अपनी योजना उस विषय के लिए कक्षा की योजना की जगह लेती है।',
    components: 'योजना के हिस्से',
    noComponents: 'अभी कोई हिस्सा नहीं। एक जोड़ें, या किसी प्रीसेट से शुरू करें।',
    label: 'नाम',
    labelPlaceholder: 'जैसे सत्र परीक्षा',
    kind: 'स्रोत',
    kinds: { exam: 'परीक्षा के अंक', attendance: 'उपस्थिति', homework: 'गृहकार्य', manual: 'हाथ से दर्ज' },
    maxMarks: 'अधिकतम',
    examKind: 'कौन सी परीक्षा',
    examKinds: {
      unit_test: 'इकाई परीक्षा',
      periodic_test: 'आवधिक परीक्षा',
      quarterly: 'त्रैमासिक',
      half_yearly: 'अर्धवार्षिक',
      annual: 'वार्षिक',
      pre_board: 'प्री-बोर्ड',
      other: 'अन्य',
    },
    combine: 'एक से अधिक होने पर',
    combines: { average: 'सबका औसत', best: 'सर्वश्रेष्ठ कुछ का औसत' },
    bestCount: 'कितनी',
    attendanceRule: 'अंक का आधार',
    attendanceRules: { bands: 'उपस्थिति के स्तर', proportional: 'उपस्थित दिनों का अनुपात' },
    bandFrom: 'उपस्थिति % से',
    bandMarks: 'अंक',
    addBand: 'स्तर जोड़ें',
    removeBand: 'स्तर हटाएँ',
    homeworkRule: 'अंक का आधार',
    homeworkRules: { completion: 'जमा किए गए का अनुपात', average: 'गृहकार्य अंकों का औसत' },
    manualNote: 'शिक्षक हर बच्चे के लिए यह अंक खुद दर्ज करते हैं।',
    addComponent: 'हिस्सा जोड़ें',
    removeRow: (n) => `हिस्सा ${n} हटाएँ`,
    moveUp: (n) => `हिस्सा ${n} ऊपर करें`,
    moveDown: (n) => `हिस्सा ${n} नीचे करें`,
    total: (n) => `कुल ${n} अंक`,
    preset: 'प्रीसेट से शुरू करें',
    presetPlaceholder: 'प्रीसेट चुनें',
    presetLoaded: (name) => `${name} फ़ॉर्म में भर गया। रखने के लिए सहेजें दबाएँ।`,
    save: 'योजना सहेजें',
    saving: 'सहेज रहे हैं…',
    saved: 'योजना सहेज ली गई।',
    copy: 'कक्षाओं में कॉपी करें…',
    removeScheme: 'योजना हटाएँ',
    close: 'बंद करें',
    cancel: 'रद्द करें',
    problems: {
      noRows: 'कम से कम एक हिस्सा जोड़ें।',
      label: (n) => `हिस्सा ${n} को नाम चाहिए।`,
      max: (n) => `हिस्सा ${n} का अधिकतम शून्य से ऊपर होना चाहिए।`,
      bestCount: (n) => `हिस्सा ${n} में औसत के लिए परीक्षाओं की पूर्ण संख्या चाहिए।`,
      bands: (n) => `हिस्सा ${n} में कम से कम एक स्तर चाहिए, प्रतिशत और अंक के साथ।`,
    },
    locked: 'इस योजना के अंतर्गत अंक प्रकाशित हो चुके हैं, इसलिए यह केवल पढ़ने के लिए है।',
    offlineWrite: 'आप ऑफ़लाइन हैं। कुछ सहेजा नहीं गया।',
    actionFailed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
  },
  copyDialog: {
    title: 'कक्षाओं में कॉपी करें',
    lead: (cls) => `${cls} की योजना चुनी हुई कक्षाओं में कॉपी करें। जिस कक्षा की इस सत्र की योजना पहले से है, वह बदल जाएगी।`,
    none: 'कम से कम एक कक्षा चुनें।',
    noOthers: 'इस वर्ष में कोई और कक्षा नहीं है।',
    confirm: 'कॉपी करें',
    working: 'कॉपी हो रही है…',
    cancel: 'रद्द करें',
    done: (n) => `${n} कक्षाओं में कॉपी हुई।`,
  },
  removeDialog: {
    title: 'यह योजना हटाएँ?',
    lead: (cls) => `${cls} की इस सत्र के लिए कोई योजना नहीं रहेगी। यह वापस नहीं होगा, और अंक दर्ज हो चुके हों तो हटाना मना है।`,
    confirm: 'योजना हटाएँ',
    working: 'हटा रहे हैं…',
    cancel: 'रद्द करें',
    done: 'योजना हटा दी गई।',
  },
};

export const assessmentSchemesTa: TamilOf<AssessmentSchemeStrings> = {
  title: 'மதிப்பீட்டுத் திட்டங்கள்',
  lead: 'ஒவ்வொரு வகுப்புக்கும் ஒரு பருவத்தின் மதிப்பெண்கள் எப்படி அமைகின்றன: தேர்வுகள், வருகைப்பதிவு, வீட்டுப்பாடம், செயல்பாடுகள் — ஒவ்வொன்றுக்கும் அதன் சொந்த அதிகபட்ச மதிப்பெண்.',
  backToPlanner: 'தேர்வுத் திட்டமிடல்',
  fromAcademic: 'மதிப்பீட்டுத் திட்டங்கள்',
  internalLink: 'அக மதிப்பீடு',
  year: 'கல்வியாண்டு',
  term: 'பருவம்',
  failed: 'மதிப்பீட்டுத் திட்டங்களை ஏற்ற முடியவில்லை.',
  offline: 'இணைப்பு இல்லை. இணைப்பு திரும்பியதும் திட்டங்கள் காட்டப்படும்.',
  offlineWrites: 'இணைப்பு இல்லை: இணைப்பு திரும்பும் வரை சேமித்தல், நகலெடுத்தல், நீக்குதல் முடக்கப்பட்டுள்ளன.',
  noTerms: (year) => `${year}-க்கு பருவங்கள் எதுவும் அமைக்கப்படவில்லை`,
  noTermsLead: 'ஒரு திட்டம் ஒரு பருவத்துக்கு உரியது. முதலில் தேர்வுத் திட்டமிடலில் ஆண்டின் பருவங்களைச் சேர்க்கவும்.',
  noClasses: 'இந்த ஆண்டில் வகுப்புகள் இல்லை',
  noClassesLead: 'அமைப்புகளில் வகுப்புகளைச் சேர்த்து, பின்னர் இங்கு வந்து அவற்றின் திட்டங்களை அமைக்கவும்.',
  refresh: 'புதுப்பி',
  readerNote: 'நீங்கள் திட்டங்களைப் படிக்கலாம். ஒன்றை மாற்ற தேர்வுகள் மற்றும் தர மதிப்பீட்டில் முழு அணுகல் தேவை.',
  noScheme: 'திட்டம் இல்லை',
  totalOf: (n) => `${n} மதிப்பெண்கள்`,
  subjectOverrides: (n) => (n === 1 ? '1 பாடத்துக்குச் சொந்தத் திட்டம் உள்ளது' : `${n} பாடங்களுக்குச் சொந்தத் திட்டம் உள்ளது`),
  edit: 'திருத்து',
  view: 'பார்',
  setUp: 'அமை',
  classLabel: 'வகுப்பு',
  schemeLabel: 'திட்டம்',
  openScheme: (cls) => `${cls}-இன் திட்டத்தைத் திற`,
  dialog: {
    title: (cls, term) => `${cls}: ${term}`,
    lead: 'பருவ மதிப்பெண்களை உருவாக்கும் பகுதிகளைச் சேர்க்கவும். சேமி என்பதை அழுத்தும் வரை எதுவும் சேமிக்கப்படாது.',
    readOnlyLead: 'இந்தத் திட்டத்தை நீங்கள் படிக்கலாம், ஆனால் மாற்ற முடியாது.',
    subject: 'ஒரு பாடத்துக்கு மட்டும்',
    allSubjects: 'வகுப்பின் அனைத்துப் பாடங்களும்',
    subjectNote: 'ஒரு பாடத்தின் சொந்தத் திட்டம், அந்தப் பாடத்துக்கு வகுப்புத் திட்டத்துக்குப் பதிலாகப் பயன்படும்.',
    components: 'திட்டத்தின் பகுதிகள்',
    noComponents: 'இன்னும் பகுதிகள் இல்லை. ஒன்றைச் சேர்க்கவும், அல்லது ஒரு முன்னமைவிலிருந்து தொடங்கவும்.',
    label: 'பெயர்',
    labelPlaceholder: 'எ.கா. பருவத் தேர்வு',
    kind: 'எதிலிருந்து',
    kinds: { exam: 'தேர்வு மதிப்பெண்கள்', attendance: 'வருகைப்பதிவு', homework: 'வீட்டுப்பாடம்', manual: 'கைமுறையாக உள்ளிடப்பட்டது' },
    maxMarks: 'மொத்தம்',
    examKind: 'எந்தத் தேர்வு',
    examKinds: {
      unit_test: 'அலகுத் தேர்வு',
      periodic_test: 'பருவகாலத் தேர்வு',
      quarterly: 'காலாண்டு',
      half_yearly: 'அரையாண்டு',
      annual: 'ஆண்டு இறுதி',
      pre_board: 'முன்-பொதுத் தேர்வு',
      other: 'மற்றவை',
    },
    combine: 'பல இருந்தால்',
    combines: { average: 'சராசரி எடு', best: 'சிறந்த சிலவற்றின் சராசரி' },
    bestCount: 'எத்தனை',
    attendanceRule: 'மதிப்பெண் அடிப்படை',
    attendanceRules: { bands: 'வருகைப்பதிவு வரம்புகள்', proportional: 'வந்த நாட்களின் விகிதம்' },
    bandFrom: 'வருகைப்பதிவு % முதல்',
    bandMarks: 'மதிப்பெண்கள்',
    addBand: 'வரம்பைச் சேர்',
    removeBand: 'வரம்பை நீக்கு',
    homeworkRule: 'மதிப்பெண் அடிப்படை',
    homeworkRules: { completion: 'சமர்ப்பித்த விகிதம்', average: 'வீட்டுப்பாட மதிப்பெண்களின் சராசரி' },
    manualNote: 'ஆசிரியர் ஒவ்வொரு குழந்தைக்கும் இந்த மதிப்பெண்ணை உள்ளிடுவார்.',
    addComponent: 'பகுதியைச் சேர்',
    removeRow: (n) => `பகுதி ${n}-ஐ நீக்கு`,
    moveUp: (n) => `பகுதி ${n}-ஐ மேலே நகர்த்து`,
    moveDown: (n) => `பகுதி ${n}-ஐ கீழே நகர்த்து`,
    total: (n) => `மொத்தம் ${n} மதிப்பெண்கள்`,
    preset: 'முன்னமைவிலிருந்து தொடங்கு',
    presetPlaceholder: 'முன்னமைவைத் தேர்ந்தெடுக்கவும்',
    presetLoaded: (name) => `${name} படிவத்தில் ஏற்றப்பட்டது. வைத்துக்கொள்ள சேமி என்பதை அழுத்தவும்.`,
    save: 'திட்டத்தைச் சேமி',
    saving: 'சேமிக்கிறது…',
    saved: 'திட்டம் சேமிக்கப்பட்டது.',
    copy: 'வகுப்புகளுக்கு நகலெடு…',
    removeScheme: 'திட்டத்தை நீக்கு',
    close: 'மூடு',
    cancel: 'ரத்துசெய்',
    problems: {
      noRows: 'குறைந்தது ஒரு பகுதியைச் சேர்க்கவும்.',
      label: (n) => `பகுதி ${n}-க்கு ஒரு பெயர் தேவை.`,
      max: (n) => `பகுதி ${n}-க்கு பூஜ்ஜியத்தை விட அதிகமான அதிகபட்சம் தேவை.`,
      bestCount: (n) => `பகுதி ${n}-க்கு சராசரி எடுக்க வேண்டிய தேர்வுகளின் முழு எண்ணிக்கை தேவை.`,
      bands: (n) => `பகுதி ${n}-க்கு குறைந்தது ஒரு வரம்பு தேவை, ஒவ்வொன்றிலும் சதவீதமும் மதிப்பெண்களும்.`,
    },
    locked: 'இந்தத் திட்டத்தின் கீழ் மதிப்பெண்கள் ஏற்கெனவே வெளியிடப்பட்டுள்ளதால், இது படிக்க மட்டுமே.',
    offlineWrite: 'இணைப்பு இல்லை. எதுவும் சேமிக்கப்படவில்லை.',
    actionFailed: 'அது செயல்படவில்லை. எதுவும் மாற்றப்படவில்லை.',
  },
  copyDialog: {
    title: 'வகுப்புகளுக்கு நகலெடு',
    lead: (cls) => `${cls}-இன் திட்டத்தை நீங்கள் தேர்வுசெய்யும் வகுப்புகளுக்கு நகலெடுக்கவும். இந்தப் பருவத்துக்கு ஏற்கெனவே திட்டம் உள்ள வகுப்பில் அது மாற்றப்படும்.`,
    none: 'குறைந்தது ஒரு வகுப்பைத் தேர்வுசெய்யவும்.',
    noOthers: 'இந்த ஆண்டில் வேறு வகுப்புகள் இல்லை.',
    confirm: 'நகலெடு',
    working: 'நகலெடுக்கிறது…',
    cancel: 'ரத்துசெய்',
    done: (n) => (n === 1 ? '1 வகுப்புக்கு நகலெடுக்கப்பட்டது.' : `${n} வகுப்புகளுக்கு நகலெடுக்கப்பட்டது.`),
  },
  removeDialog: {
    title: 'இந்தத் திட்டத்தை நீக்கவா?',
    lead: (cls) => `${cls}-க்கு இந்தப் பருவத்துக்குத் திட்டம் இருக்காது. இதைத் திரும்பப் பெற முடியாது; இதன் கீழ் மதிப்பெண்கள் உள்ளிடப்பட்டிருந்தால் நீக்க அனுமதி இல்லை.`,
    confirm: 'திட்டத்தை நீக்கு',
    working: 'நீக்குகிறது…',
    cancel: 'ரத்துசெய்',
    done: 'திட்டம் நீக்கப்பட்டது.',
  },
};
