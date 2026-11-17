/** Kits on the inventory screen (S4-WEB-80). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export interface KitStrings {
  tab: string;
  lead: string;
  year: string;
  failed: string;
  offline: string;
  empty: (year: string) => string;
  emptyLead: string;
  emptyReader: string;
  refresh: string;
  newKit: string;
  actions: { lines: string; edit: string; copy: string; rowActions: (name: string) => string };
  groups: { classes: string; staff: string; staffRole: (designation: string) => string };
  wholeYear: string;
  wholeClass: string;
  section: (name: string) => string;
  lineCount: (n: number) => string;
  free: string;
  chargedEach: (amount: string) => string;
  freeKit: string;
  chargedTotal: (amount: string) => string;
  active: string;
  off: string;
  noLines: string;
  structureDenied: string;
  newDialog: {
    title: string;
    lead: string;
    forLabel: string;
    forClass: string;
    forStaff: string;
    klass: string;
    pickClass: string;
    noClasses: (year: string) => string;
    section: string;
    wholeClassOption: string;
    designation: string;
    designationHint: string;
    term: string;
    termHint: string;
    name: string;
    namePlaceholder: string;
    note: string;
    save: string;
    added: (name: string) => string;
  };
  editDialog: {
    title: string;
    lead: (name: string) => string;
    status: string;
    saved: (name: string) => string;
  };
  linesDialog: {
    title: (name: string) => string;
    lead: string;
    readLead: string;
    item: string;
    pickItem: string;
    qty: string;
    charge: string;
    free: string;
    charged: string;
    price: string;
    priceHint: string;
    addLine: string;
    remove: string;
    up: string;
    down: string;
    total: (amount: string) => string;
    noItems: string;
    save: string;
    saved: (name: string) => string;
  };
  copyDialog: {
    title: (name: string) => string;
    lead: string;
    toYear: string;
    toClass: string;
    sameName: string;
    newName: string;
    newNameHint: string;
    save: string;
    copied: (name: string, year: string) => string;
  };
  problems: {
    item: (row: number) => string;
    duplicate: (row: number) => string;
    qty: (row: number) => string;
    price: (row: number) => string;
    klass: string;
    designation: string;
    name: string;
    campus: string;
    year: string;
  };
}

export const kitsEn: KitStrings = {
  tab: 'Kits',
  lead: 'What each standard, section and staff role is given this year. A class can have several kits - by term, or books apart from uniform. Each line is free or charged at the school’s own price; a kit moves no stock and makes no fee.',
  year: 'Academic year',
  failed: 'The kits could not be loaded. Nothing has been changed.',
  offline: 'You are offline, so the kits cannot be loaded. Nothing has been changed.',
  empty: (year) => `No kits for ${year} yet.`,
  emptyLead: 'Add a kit for a standard or a staff role, or copy last year’s kits into this one.',
  emptyReader: 'Nobody has set up kits for this year.',
  refresh: 'Refresh',
  newKit: 'New kit',
  actions: { lines: 'Items', edit: 'Edit', copy: 'Copy', rowActions: (name) => `Actions for ${name}` },
  groups: { classes: 'Standards', staff: 'Staff', staffRole: (d) => `Staff · ${d}` },
  wholeYear: 'Whole year',
  wholeClass: 'Whole class',
  section: (name) => `Section ${name}`,
  lineCount: (n) => `${n} item${n === 1 ? '' : 's'}`,
  free: 'Free',
  chargedEach: (amount) => `${amount} each`,
  freeKit: 'Free',
  chargedTotal: (amount) => `${amount} per head`,
  active: 'In use',
  off: 'Switched off',
  noLines: 'No items yet.',
  structureDenied: 'Your access does not include the class list, so kits for a standard cannot be added here. Staff kits can.',
  newDialog: {
    title: 'New kit',
    lead: 'For a standard (or one section of it) or for a staff role, this year. Add the items next.',
    forLabel: 'For',
    forClass: 'A standard',
    forStaff: 'A staff role',
    klass: 'Standard',
    pickClass: 'Choose a standard',
    noClasses: (year) => `No standards are set up for ${year} at this campus.`,
    section: 'Section',
    wholeClassOption: 'Every section',
    designation: 'Staff role',
    designationHint: 'As the staff list spells it, such as Teacher.',
    term: 'Term',
    termHint: 'Leave empty for the whole year. Only terms this campus already uses on a kit are listed.',
    name: 'Name',
    namePlaceholder: 'Term 1 - books and notebooks',
    note: 'Note',
    save: 'Add kit',
    added: (name) => `Kit ${name} added. Add its items next.`,
  },
  editDialog: {
    title: 'Edit kit',
    lead: (name) => `Rename ${name}, move it to another term, or switch it off. A switched-off kit is kept for the record.`,
    status: 'Status',
    saved: (name) => `Kit ${name} saved.`,
  },
  linesDialog: {
    title: (name) => `Items in ${name}`,
    lead: 'The whole list, in the order of the hand-out checklist. Each line is free, or charged at the school’s price.',
    readLead: 'What each pupil or member of staff is given.',
    item: 'Item',
    pickItem: 'Choose an item',
    qty: 'Quantity',
    charge: 'Free or charged',
    free: 'Free',
    charged: 'Charged',
    price: 'Price (₹)',
    priceHint: 'For one unit.',
    addLine: 'Add a line',
    remove: 'Remove',
    up: 'Move up',
    down: 'Move down',
    total: (amount) => `Charged per head: ${amount}`,
    noItems: 'This campus has no stock items yet. Add them on the Stock tab first.',
    save: 'Save items',
    saved: (name) => `Items of ${name} saved.`,
  },
  copyDialog: {
    title: (name) => `Copy ${name}`,
    lead: 'Into another year, or onto another standard. The items, quantities and prices come with it.',
    toYear: 'Year',
    toClass: 'Standard',
    sameName: 'The standard of the same name',
    newName: 'New name',
    newNameHint: 'Leave empty to keep the name.',
    save: 'Copy kit',
    copied: (name, year) => `Kit ${name} copied into ${year}.`,
  },
  problems: {
    item: (row) => `Choose the item on line ${row}.`,
    duplicate: (row) => `Line ${row} repeats an item already on the list.`,
    qty: (row) => `Line ${row} needs a whole number from 1.`,
    price: (row) => `Line ${row} is charged, so it needs a price in rupees, such as 250 or 250.50.`,
    klass: 'Choose the standard.',
    designation: 'Type the staff role.',
    name: 'Give the kit a name.',
    campus: 'Choose a campus.',
    year: 'Choose a year.',
  },
};

export const kitsHi: KitStrings = {
  tab: 'किट',
  lead: 'इस वर्ष हर कक्षा, सेक्शन और स्टाफ़ भूमिका को क्या दिया जाता है। एक कक्षा के कई किट हो सकते हैं - सत्र के अनुसार, या किताबें और यूनिफ़ॉर्म अलग। हर पंक्ति मुफ़्त है या स्कूल के अपने दाम पर; किट से न स्टॉक घटता है, न फ़ीस बनती है।',
  year: 'शैक्षणिक वर्ष',
  failed: 'किट लोड नहीं हो सके। कुछ नहीं बदला।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए किट लोड नहीं हो सके। कुछ नहीं बदला।',
  empty: (year) => `${year} के लिए अभी कोई किट नहीं है।`,
  emptyLead: 'किसी कक्षा या स्टाफ़ भूमिका के लिए किट जोड़ें, या पिछले वर्ष के किट इस वर्ष में कॉपी करें।',
  emptyReader: 'इस वर्ष के लिए किसी ने किट नहीं बनाए हैं।',
  refresh: 'ताज़ा करें',
  newKit: 'नया किट',
  actions: { lines: 'सामान', edit: 'बदलें', copy: 'कॉपी करें', rowActions: (name) => `${name} के विकल्प` },
  groups: { classes: 'कक्षाएँ', staff: 'स्टाफ़', staffRole: (d) => `स्टाफ़ · ${d}` },
  wholeYear: 'पूरा वर्ष',
  wholeClass: 'पूरी कक्षा',
  section: (name) => `सेक्शन ${name}`,
  lineCount: (n) => `${n} सामान`,
  free: 'मुफ़्त',
  chargedEach: (amount) => `${amount} प्रति नग`,
  freeKit: 'मुफ़्त',
  chargedTotal: (amount) => `${amount} प्रति व्यक्ति`,
  active: 'उपयोग में',
  off: 'बंद',
  noLines: 'अभी कोई सामान नहीं।',
  structureDenied: 'आपकी अनुमति में कक्षा-सूची शामिल नहीं है, इसलिए यहाँ कक्षा के किट नहीं जोड़े जा सकते। स्टाफ़ के किट जोड़े जा सकते हैं।',
  newDialog: {
    title: 'नया किट',
    lead: 'इस वर्ष किसी कक्षा (या उसके एक सेक्शन) या किसी स्टाफ़ भूमिका के लिए। सामान इसके बाद जोड़ें।',
    forLabel: 'किसके लिए',
    forClass: 'कक्षा',
    forStaff: 'स्टाफ़ भूमिका',
    klass: 'कक्षा',
    pickClass: 'कक्षा चुनें',
    noClasses: (year) => `इस कैंपस में ${year} के लिए कोई कक्षा नहीं बनी है।`,
    section: 'सेक्शन',
    wholeClassOption: 'सभी सेक्शन',
    designation: 'स्टाफ़ भूमिका',
    designationHint: 'जैसा स्टाफ़ सूची में लिखा है, जैसे Teacher।',
    term: 'सत्र',
    termHint: 'पूरे वर्ष के लिए खाली छोड़ें। केवल वही सत्र दिखते हैं जो इस कैंपस के किसी किट में पहले से हैं।',
    name: 'नाम',
    namePlaceholder: 'सत्र 1 - किताबें और कॉपियाँ',
    note: 'टिप्पणी',
    save: 'किट जोड़ें',
    added: (name) => `किट ${name} जुड़ गया। अब इसका सामान जोड़ें।`,
  },
  editDialog: {
    title: 'किट बदलें',
    lead: (name) => `${name} का नाम बदलें, इसे दूसरे सत्र में ले जाएँ, या बंद करें। बंद किट रिकॉर्ड के लिए रखा जाता है।`,
    status: 'स्थिति',
    saved: (name) => `किट ${name} सहेजा गया।`,
  },
  linesDialog: {
    title: (name) => `${name} का सामान`,
    lead: 'पूरी सूची, वितरण चेकलिस्ट के क्रम में। हर पंक्ति मुफ़्त है, या स्कूल के दाम पर।',
    readLead: 'हर विद्यार्थी या स्टाफ़ सदस्य को क्या दिया जाता है।',
    item: 'सामान',
    pickItem: 'सामान चुनें',
    qty: 'संख्या',
    charge: 'मुफ़्त या शुल्क',
    free: 'मुफ़्त',
    charged: 'शुल्क',
    price: 'दाम (₹)',
    priceHint: 'एक नग का।',
    addLine: 'पंक्ति जोड़ें',
    remove: 'हटाएँ',
    up: 'ऊपर करें',
    down: 'नीचे करें',
    total: (amount) => `प्रति व्यक्ति शुल्क: ${amount}`,
    noItems: 'इस कैंपस में अभी कोई स्टॉक सामान नहीं है। पहले स्टॉक टैब पर जोड़ें।',
    save: 'सामान सहेजें',
    saved: (name) => `${name} का सामान सहेजा गया।`,
  },
  copyDialog: {
    title: (name) => `${name} कॉपी करें`,
    lead: 'दूसरे वर्ष में, या दूसरी कक्षा पर। सामान, संख्या और दाम साथ आते हैं।',
    toYear: 'वर्ष',
    toClass: 'कक्षा',
    sameName: 'उसी नाम की कक्षा',
    newName: 'नया नाम',
    newNameHint: 'वही नाम रखने के लिए खाली छोड़ें।',
    save: 'किट कॉपी करें',
    copied: (name, year) => `किट ${name} ${year} में कॉपी हुआ।`,
  },
  problems: {
    item: (row) => `पंक्ति ${row} का सामान चुनें।`,
    duplicate: (row) => `पंक्ति ${row} में वही सामान दोबारा है।`,
    qty: (row) => `पंक्ति ${row} में 1 या अधिक की पूरी संख्या चाहिए।`,
    price: (row) => `पंक्ति ${row} पर शुल्क है, इसलिए रुपये में दाम चाहिए, जैसे 250 या 250.50।`,
    klass: 'कक्षा चुनें।',
    designation: 'स्टाफ़ भूमिका लिखें।',
    name: 'किट का नाम दें।',
    campus: 'कैंपस चुनें।',
    year: 'वर्ष चुनें।',
  },
};

export const kitsTa: TamilOf<KitStrings> = {
  tab: 'தொகுப்புகள்',
  lead: 'இந்த ஆண்டு ஒவ்வொரு வகுப்பு, பிரிவு மற்றும் பணியாளர் பங்குக்கும் என்ன வழங்கப்படுகிறது. ஒரு வகுப்புக்குப் பல தொகுப்புகள் இருக்கலாம் - பருவ வாரியாக, அல்லது சீருடையிலிருந்து தனியாகப் புத்தகங்கள். ஒவ்வொரு வரியும் இலவசம் அல்லது பள்ளியின் சொந்த விலையில் கட்டணம்; தொகுப்பு சரக்கு இருப்பைக் குறைக்காது, கட்டணமும் உருவாக்காது.',
  year: 'கல்வியாண்டு',
  failed: 'தொகுப்புகளை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே தொகுப்புகளை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  empty: (year) => `${year}-க்கு இன்னும் தொகுப்புகள் இல்லை.`,
  emptyLead: 'ஒரு வகுப்புக்கோ பணியாளர் பங்குக்கோ தொகுப்பைச் சேர்க்கவும், அல்லது கடந்த ஆண்டின் தொகுப்புகளை இந்த ஆண்டுக்கு நகலெடுக்கவும்.',
  emptyReader: 'இந்த ஆண்டுக்கு யாரும் தொகுப்புகளை அமைக்கவில்லை.',
  refresh: 'புதுப்பி',
  newKit: 'புதிய தொகுப்பு',
  actions: { lines: 'பொருட்கள்', edit: 'திருத்து', copy: 'நகலெடு', rowActions: (name) => `${name}-க்கான செயல்கள்` },
  groups: { classes: 'வகுப்புகள்', staff: 'பணியாளர்கள்', staffRole: (d) => `பணியாளர்கள் · ${d}` },
  wholeYear: 'முழு ஆண்டு',
  wholeClass: 'முழு வகுப்பு',
  section: (name) => `பிரிவு ${name}`,
  lineCount: (n) => `${n} பொருட்கள்`,
  free: 'இலவசம்',
  chargedEach: (amount) => `ஒன்றுக்கு ${amount}`,
  freeKit: 'இலவசம்',
  chargedTotal: (amount) => `ஒருவருக்கு ${amount}`,
  active: 'பயன்பாட்டில்',
  off: 'முடக்கப்பட்டது',
  noLines: 'இன்னும் பொருட்கள் இல்லை.',
  structureDenied: 'உங்கள் அணுகலில் வகுப்புப் பட்டியல் இல்லை, எனவே இங்கு வகுப்புக்கான தொகுப்புகளைச் சேர்க்க முடியாது. பணியாளர் தொகுப்புகளைச் சேர்க்கலாம்.',
  newDialog: {
    title: 'புதிய தொகுப்பு',
    lead: 'இந்த ஆண்டு ஒரு வகுப்புக்கு (அல்லது அதன் ஒரு பிரிவுக்கு) அல்லது ஒரு பணியாளர் பங்குக்கு. அடுத்து பொருட்களைச் சேர்க்கவும்.',
    forLabel: 'யாருக்கு',
    forClass: 'ஒரு வகுப்பு',
    forStaff: 'ஒரு பணியாளர் பங்கு',
    klass: 'வகுப்பு',
    pickClass: 'வகுப்பைத் தேர்ந்தெடுக்கவும்',
    noClasses: (year) => `இந்த வளாகத்தில் ${year}-க்கு வகுப்புகள் எதுவும் அமைக்கப்படவில்லை.`,
    section: 'பிரிவு',
    wholeClassOption: 'அனைத்துப் பிரிவுகளும்',
    designation: 'பணியாளர் பங்கு',
    designationHint: 'பணியாளர் பட்டியலில் உள்ளபடியே, எ.கா. Teacher.',
    term: 'பருவம்',
    termHint: 'முழு ஆண்டுக்கு காலியாக விடவும். இந்த வளாகம் ஏற்கெனவே ஒரு தொகுப்பில் பயன்படுத்திய பருவங்கள் மட்டுமே காட்டப்படும்.',
    name: 'பெயர்',
    namePlaceholder: 'பருவம் 1 - புத்தகங்கள் மற்றும் நோட்டுப் புத்தகங்கள்',
    note: 'குறிப்பு',
    save: 'தொகுப்பைச் சேர்',
    added: (name) => `தொகுப்பு ${name} சேர்க்கப்பட்டது. அடுத்து அதன் பொருட்களைச் சேர்க்கவும்.`,
  },
  editDialog: {
    title: 'தொகுப்பைத் திருத்து',
    lead: (name) => `${name}-இன் பெயரை மாற்றவும், வேறு பருவத்துக்கு நகர்த்தவும், அல்லது முடக்கவும். முடக்கப்பட்ட தொகுப்பு பதிவுக்காக வைக்கப்படும்.`,
    status: 'நிலை',
    saved: (name) => `தொகுப்பு ${name} சேமிக்கப்பட்டது.`,
  },
  linesDialog: {
    title: (name) => `${name}-இல் உள்ள பொருட்கள்`,
    lead: 'முழுப் பட்டியல், வழங்கல் சரிபார்ப்புப் பட்டியலின் வரிசையில். ஒவ்வொரு வரியும் இலவசம், அல்லது பள்ளியின் விலையில் கட்டணம்.',
    readLead: 'ஒவ்வொரு மாணவருக்கும் பணியாளருக்கும் என்ன வழங்கப்படுகிறது.',
    item: 'பொருள்',
    pickItem: 'பொருளைத் தேர்ந்தெடுக்கவும்',
    qty: 'அளவு',
    charge: 'இலவசம் அல்லது கட்டணம்',
    free: 'இலவசம்',
    charged: 'கட்டணம்',
    price: 'விலை (₹)',
    priceHint: 'ஒரு அலகுக்கு.',
    addLine: 'வரியைச் சேர்',
    remove: 'நீக்கு',
    up: 'மேலே நகர்த்து',
    down: 'கீழே நகர்த்து',
    total: (amount) => `ஒருவருக்கான கட்டணம்: ${amount}`,
    noItems: 'இந்த வளாகத்தில் இன்னும் சரக்குப் பொருட்கள் இல்லை. முதலில் சரக்கு தாவலில் அவற்றைச் சேர்க்கவும்.',
    save: 'பொருட்களைச் சேமி',
    saved: (name) => `${name}-இன் பொருட்கள் சேமிக்கப்பட்டன.`,
  },
  copyDialog: {
    title: (name) => `${name}-ஐ நகலெடு`,
    lead: 'வேறு ஆண்டுக்கு, அல்லது வேறு வகுப்புக்கு. பொருட்கள், அளவுகள், விலைகள் அனைத்தும் உடன் வரும்.',
    toYear: 'ஆண்டு',
    toClass: 'வகுப்பு',
    sameName: 'அதே பெயருள்ள வகுப்பு',
    newName: 'புதிய பெயர்',
    newNameHint: 'பெயரை மாற்றாமல் வைக்க காலியாக விடவும்.',
    save: 'தொகுப்பை நகலெடு',
    copied: (name, year) => `தொகுப்பு ${name} ${year}-க்கு நகலெடுக்கப்பட்டது.`,
  },
  problems: {
    item: (row) => `வரி ${row}-இல் பொருளைத் தேர்ந்தெடுக்கவும்.`,
    duplicate: (row) => `வரி ${row} பட்டியலில் ஏற்கெனவே உள்ள பொருளை மீண்டும் கொண்டுள்ளது.`,
    qty: (row) => `வரி ${row}-க்கு 1 அல்லது அதற்கு மேற்பட்ட முழு எண் தேவை.`,
    price: (row) => `வரி ${row} கட்டணத்துக்கு உரியது, எனவே ரூபாயில் விலை தேவை, எ.கா. 250 அல்லது 250.50.`,
    klass: 'வகுப்பைத் தேர்ந்தெடுக்கவும்.',
    designation: 'பணியாளர் பங்கை உள்ளிடவும்.',
    name: 'தொகுப்புக்கு ஒரு பெயர் கொடுக்கவும்.',
    campus: 'வளாகத்தைத் தேர்ந்தெடுக்கவும்.',
    year: 'ஆண்டைத் தேர்ந்தெடுக்கவும்.',
  },
};
