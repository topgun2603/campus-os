/** Handing kits out on the inventory screen (S4-WEB-81). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export interface HandoutStrings {
  open: string;
  back: string;
  kit: string;
  section: string;
  allSections: string;
  lead: string;
  staffLead: (designation: string) => string;
  failed: string;
  offline: string;
  emptyClass: string;
  emptyStaff: string;
  refresh: string;
  noLines: string;
  progress: (done: number, people: number) => string;
  print: string;
  csv: string;
  csvFailed: string;
  close: string;
  cols: { person: string; status: string };
  perHead: (qty: number, unit: string) => string;
  price: (amount: string) => string;
  inStock: (n: number) => string;
  outOfStock: string;
  short: string;
  pendingTotal: (n: number) => string;
  handToAll: string;
  bulkNeedsSection: string;
  cell: (handed: number, entitled: number) => string;
  complete: string;
  handOver: string;
  received: string;
  rowActions: (name: string) => string;
  holderKinds: { student: string; staff: string };
  collectors: { self: string; guardian: string; other: string };
  csvHead: { name: string; label: string; section: string; item: string; pending: string };
  printSheet: {
    title: (kit: string) => string;
    sub: (where: string, date: string) => string;
    signature: string;
    no: string;
  };
  handDialog: {
    title: (name: string) => string;
    lead: string;
    has: (handed: number, entitled: number) => string;
    hasAll: string;
    qty: string;
    collectedBy: string;
    guardian: string;
    pickGuardian: string;
    noGuardians: string;
    guardiansDenied: string;
    otherName: string;
    otherPlaceholder: string;
    date: string;
    pickDate: string;
    partial: string;
    partialHint: string;
    note: string;
    save: string;
    done: (n: number, name: string) => string;
    doneShort: (name: string, items: string) => string;
    alreadyHad: (name: string) => string;
  };
  bulkDialog: {
    title: (item: string) => string;
    lead: (section: string) => string;
    collectedBy: string;
    pupils: string;
    named: string;
    namedPlaceholder: string;
    save: string;
    summary: (done: number, short: number, had: number) => string;
    statuses: { done: string; short: string; already_had: string };
    resultLabel: string;
  };
  receivedDialog: {
    title: (name: string) => string;
    lead: string;
    none: string;
    failed: string;
    item: (name: string, qty: number, unit: string) => string;
    on: (date: string) => string;
    by: (who: string) => string;
    dueBack: (date: string) => string;
    undone: (reason: string) => string;
    undo: string;
    undoTitle: (item: string) => string;
    undoLead: (item: string, name: string) => string;
    reason: string;
    reasonHint: string;
    undoSave: string;
    undoneDone: (item: string) => string;
  };
  problems: { lines: string; qty: (item: string, max: number) => string; guardian: string; name: string; date: string; reason: string };
  held: {
    title: string;
    lead: string;
    none: string;
    failed: string;
    denied: string;
    loading: string;
  };
}

export const handoutEn: HandoutStrings = {
  open: 'Hand out',
  back: 'Back to kits',
  kit: 'Kit',
  section: 'Section',
  allSections: 'Every section',
  lead: 'Each pupil against each item of the kit: what they have of what they are given. Hand over to one pupil, or one item to everyone still owed it.',
  staffLead: (d) => `Every ${d} at this campus against each item of the kit.`,
  failed: 'The hand-out sheet could not be loaded. Nothing has been changed.',
  offline: 'You are offline, so the hand-out sheet cannot be loaded. Nothing has been changed.',
  emptyClass: 'No pupils are in this section yet.',
  emptyStaff: 'Nobody at this campus has this role.',
  refresh: 'Refresh',
  noLines: 'This kit has no items yet. Add them from the kit card first.',
  progress: (done, people) => `${done} of ${people} have everything`,
  print: 'Print checklist',
  csv: 'Download pending (CSV)',
  csvFailed: 'The pending list could not be downloaded. Try again.',
  close: 'Close',
  cols: { person: 'Name', status: 'Status' },
  perHead: (qty, unit) => `${qty} ${unit} each`,
  price: (amount) => `${amount} each, charged`,
  inStock: (n) => `${n.toLocaleString('en-IN')} in stock`,
  outOfStock: 'Out of stock',
  short: 'Not enough for all',
  pendingTotal: (n) => `${n.toLocaleString('en-IN')} pending`,
  handToAll: 'Hand to everyone pending',
  bulkNeedsSection: 'Choose a section to hand an item to everyone.',
  cell: (handed, entitled) => `${handed}/${entitled}`,
  complete: 'All received',
  handOver: 'Hand over',
  received: 'Received',
  rowActions: (name) => `Actions for ${name}`,
  holderKinds: { student: 'Pupil', staff: 'Staff' },
  collectors: { self: 'Themselves', guardian: 'A parent', other: 'Someone else' },
  csvHead: { name: 'Name', label: 'Class or number', section: 'Section', item: 'Item', pending: 'Pending' },
  printSheet: {
    title: (kit) => `Hand-out checklist: ${kit}`,
    sub: (where, date) => `${where} · printed ${date}`,
    signature: 'Signature',
    no: 'No.',
  },
  handDialog: {
    title: (name) => `Hand over to ${name}`,
    lead: 'What is still pending is ticked. Hand over part now and the rest later; each line moves stock.',
    has: (handed, entitled) => `Has ${handed} of ${entitled}`,
    hasAll: 'Has all of it',
    qty: 'Quantity',
    collectedBy: 'Collected by',
    guardian: 'Parent',
    pickGuardian: 'Choose a parent',
    noGuardians: 'No parent is linked to this pupil. Choose Someone else and type the name.',
    guardiansDenied: 'Your access does not include the pupil’s parents. Choose Someone else and type the name.',
    otherName: 'Name',
    otherPlaceholder: 'Ravi, the uncle',
    date: 'Handed over on',
    pickDate: 'Choose a day',
    partial: 'Hand over what stock allows',
    partialHint: 'Otherwise, if any line is short, nothing is handed over.',
    note: 'Note',
    save: 'Hand over',
    done: (n, name) => `${n} item${n === 1 ? '' : 's'} handed to ${name}.`,
    doneShort: (name, items) => `Handed to ${name} as far as stock allowed. Short: ${items}.`,
    alreadyHad: (name) => `${name} already had everything.`,
  },
  bulkDialog: {
    title: (item) => `Hand ${item} to everyone pending`,
    lead: (section) => `Every pupil of ${section} still owed this item gets it. A pupil short of stock is reported and the rest go ahead.`,
    collectedBy: 'Collected by',
    pupils: 'Each pupil',
    named: 'One person for the class',
    namedPlaceholder: 'Mrs Iyer, class teacher',
    save: 'Hand to everyone',
    summary: (done, short, had) => `${done} handed, ${short} short of stock, ${had} already had it.`,
    statuses: { done: 'Handed', short: 'Short of stock', already_had: 'Already had it' },
    resultLabel: 'Result for each pupil',
  },
  receivedDialog: {
    title: (name) => `What ${name} has received`,
    lead: 'From kits, newest first. A hand-out made by mistake can be undone; the stock goes back.',
    none: 'Nothing received from kits yet.',
    failed: 'What was received could not be loaded.',
    item: (name, qty, unit) => `${name} × ${qty} ${unit}`,
    on: (date) => `on ${date}`,
    by: (who) => `collected by ${who}`,
    dueBack: (date) => `due back ${date}`,
    undone: (reason) => `Undone: ${reason}`,
    undo: 'Undo',
    undoTitle: (item) => `Undo ${item}`,
    undoLead: (item, name) => `${item} goes back to stock and is pending again for ${name}. The hand-out stays on record, marked undone.`,
    reason: 'Why',
    reasonHint: 'Kept with the hand-out and in the audit.',
    undoSave: 'Undo hand-out',
    undoneDone: (item) => `${item}: hand-out undone, back in stock.`,
  },
  problems: {
    lines: 'Tick at least one item to hand over.',
    qty: (item, max) => `${item}: hand over a whole number from 1 to ${max}.`,
    guardian: 'Choose the parent who collected it.',
    name: 'Type the name of the person who collected it.',
    date: 'The day cannot be in the future.',
    reason: 'Say why it is being undone.',
  },
  held: {
    title: 'Items held',
    lead: 'What this pupil has received from kits.',
    none: 'Nothing received from kits yet.',
    failed: 'Items held could not be loaded.',
    denied: 'Reading items held needs read access to inventory.',
    loading: 'Loading items held…',
  },
};

export const handoutHi: HandoutStrings = {
  open: 'वितरण',
  back: 'किट पर वापस',
  kit: 'किट',
  section: 'सेक्शन',
  allSections: 'सभी सेक्शन',
  lead: 'हर विद्यार्थी के सामने किट का हर सामान: जो मिलना है उसमें से कितना मिला। एक विद्यार्थी को दें, या एक सामान उन सबको जिन्हें अभी बाक़ी है।',
  staffLead: (d) => `इस कैंपस के हर ${d} के सामने किट का हर सामान।`,
  failed: 'वितरण शीट लोड नहीं हो सकी। कुछ नहीं बदला।',
  offline: 'आप ऑफ़लाइन हैं, इसलिए वितरण शीट लोड नहीं हो सकी। कुछ नहीं बदला।',
  emptyClass: 'इस सेक्शन में अभी कोई विद्यार्थी नहीं है।',
  emptyStaff: 'इस कैंपस में इस भूमिका का कोई नहीं है।',
  refresh: 'ताज़ा करें',
  noLines: 'इस किट में अभी कोई सामान नहीं है। पहले किट कार्ड से जोड़ें।',
  progress: (done, people) => `${people} में से ${done} को सब मिल गया`,
  print: 'चेकलिस्ट प्रिंट करें',
  csv: 'बाक़ी की सूची (CSV)',
  csvFailed: 'बाक़ी की सूची डाउनलोड नहीं हो सकी। फिर कोशिश करें।',
  close: 'बंद करें',
  cols: { person: 'नाम', status: 'स्थिति' },
  perHead: (qty, unit) => `हर एक को ${qty} ${unit}`,
  price: (amount) => `${amount} प्रति नग, शुल्क`,
  inStock: (n) => `स्टॉक में ${n.toLocaleString('en-IN')}`,
  outOfStock: 'स्टॉक ख़त्म',
  short: 'सबके लिए पर्याप्त नहीं',
  pendingTotal: (n) => `${n.toLocaleString('en-IN')} बाक़ी`,
  handToAll: 'सभी बाक़ी को दें',
  bulkNeedsSection: 'सबको एक सामान देने के लिए सेक्शन चुनें।',
  cell: (handed, entitled) => `${handed}/${entitled}`,
  complete: 'सब मिल गया',
  handOver: 'सौंपें',
  received: 'मिला सामान',
  rowActions: (name) => `${name} के विकल्प`,
  holderKinds: { student: 'विद्यार्थी', staff: 'स्टाफ़' },
  collectors: { self: 'स्वयं', guardian: 'अभिभावक', other: 'कोई और' },
  csvHead: { name: 'नाम', label: 'कक्षा या क्रमांक', section: 'सेक्शन', item: 'सामान', pending: 'बाक़ी' },
  printSheet: {
    title: (kit) => `वितरण चेकलिस्ट: ${kit}`,
    sub: (where, date) => `${where} · ${date} को प्रिंट`,
    signature: 'हस्ताक्षर',
    no: 'क्र.',
  },
  handDialog: {
    title: (name) => `${name} को सौंपें`,
    lead: 'जो बाक़ी है वह चुना हुआ है। अभी कुछ दें और बाक़ी बाद में; हर पंक्ति से स्टॉक घटता है।',
    has: (handed, entitled) => `${entitled} में से ${handed} मिले`,
    hasAll: 'सब मिल गया',
    qty: 'संख्या',
    collectedBy: 'किसने लिया',
    guardian: 'अभिभावक',
    pickGuardian: 'अभिभावक चुनें',
    noGuardians: 'इस विद्यार्थी से कोई अभिभावक जुड़ा नहीं है। कोई और चुनें और नाम लिखें।',
    guardiansDenied: 'आपकी अनुमति में विद्यार्थी के अभिभावक शामिल नहीं हैं। कोई और चुनें और नाम लिखें।',
    otherName: 'नाम',
    otherPlaceholder: 'रवि, चाचा',
    date: 'सौंपने की तारीख़',
    pickDate: 'दिन चुनें',
    partial: 'जितना स्टॉक है उतना दें',
    partialHint: 'नहीं तो, कोई पंक्ति कम पड़ी तो कुछ भी नहीं दिया जाएगा।',
    note: 'टिप्पणी',
    save: 'सौंपें',
    done: (n, name) => `${name} को ${n} सामान दिए गए।`,
    doneShort: (name, items) => `${name} को जितना स्टॉक था उतना दिया। कम पड़ा: ${items}।`,
    alreadyHad: (name) => `${name} के पास पहले से सब था।`,
  },
  bulkDialog: {
    title: (item) => `${item} सभी बाक़ी को दें`,
    lead: (section) => `${section} के हर उस विद्यार्थी को यह सामान मिलेगा जिसे अभी बाक़ी है। जिसके लिए स्टॉक कम पड़े उसकी सूचना मिलेगी, बाक़ी को मिल जाएगा।`,
    collectedBy: 'किसने लिया',
    pupils: 'हर विद्यार्थी ने',
    named: 'कक्षा के लिए एक व्यक्ति ने',
    namedPlaceholder: 'श्रीमती अय्यर, कक्षा अध्यापिका',
    save: 'सबको दें',
    summary: (done, short, had) => `${done} को दिया, ${short} के लिए स्टॉक कम, ${had} के पास पहले से था।`,
    statuses: { done: 'दिया गया', short: 'स्टॉक कम', already_had: 'पहले से था' },
    resultLabel: 'हर विद्यार्थी का परिणाम',
  },
  receivedDialog: {
    title: (name) => `${name} को क्या मिला`,
    lead: 'किट से, सबसे नया पहले। ग़लती से दिया गया सामान वापस किया जा सकता है; स्टॉक लौट आता है।',
    none: 'किट से अभी कुछ नहीं मिला।',
    failed: 'मिला सामान लोड नहीं हो सका।',
    item: (name, qty, unit) => `${name} × ${qty} ${unit}`,
    on: (date) => `${date} को`,
    by: (who) => `${who} ने लिया`,
    dueBack: (date) => `${date} तक वापसी`,
    undone: (reason) => `वापस लिया: ${reason}`,
    undo: 'वापस लें',
    undoTitle: (item) => `${item} वापस लें`,
    undoLead: (item, name) => `${item} स्टॉक में लौटेगा और ${name} के लिए फिर बाक़ी होगा। वितरण रिकॉर्ड में रहेगा, वापस लिया हुआ।`,
    reason: 'कारण',
    reasonHint: 'वितरण के साथ और ऑडिट में रखा जाता है।',
    undoSave: 'वितरण वापस लें',
    undoneDone: (item) => `${item}: वितरण वापस लिया, स्टॉक में लौटा।`,
  },
  problems: {
    lines: 'सौंपने के लिए कम से कम एक सामान चुनें।',
    qty: (item, max) => `${item}: 1 से ${max} तक की पूरी संख्या दें।`,
    guardian: 'वह अभिभावक चुनें जिसने लिया।',
    name: 'लेने वाले व्यक्ति का नाम लिखें।',
    date: 'तारीख़ भविष्य की नहीं हो सकती।',
    reason: 'बताएँ कि वापस क्यों लिया जा रहा है।',
  },
  held: {
    title: 'पास का सामान',
    lead: 'इस विद्यार्थी को किट से क्या मिला।',
    none: 'किट से अभी कुछ नहीं मिला।',
    failed: 'पास का सामान लोड नहीं हो सका।',
    denied: 'पास का सामान देखने के लिए इन्वेंटरी पढ़ने की अनुमति चाहिए।',
    loading: 'पास का सामान लोड हो रहा है…',
  },
};

export const handoutTa: TamilOf<HandoutStrings> = {
  open: 'வழங்கு',
  back: 'கிட்களுக்குத் திரும்பு',
  kit: 'கிட்',
  section: 'பிரிவு',
  allSections: 'அனைத்துப் பிரிவுகளும்',
  lead: 'ஒவ்வொரு மாணவருக்கும் கிட்டின் ஒவ்வொரு பொருளும்: கொடுக்க வேண்டியதில் எவ்வளவு பெற்றுள்ளனர். ஒரு மாணவருக்கு வழங்குங்கள், அல்லது ஒரு பொருளை இன்னும் பெற வேண்டிய அனைவருக்கும் வழங்குங்கள்.',
  staffLead: (d) => `இந்த வளாகத்தின் ஒவ்வொரு ${d}-க்கும் கிட்டின் ஒவ்வொரு பொருளும்.`,
  failed: 'வழங்கல் தாளை ஏற்ற முடியவில்லை. எதுவும் மாற்றப்படவில்லை.',
  offline: 'இணைப்பு இல்லை, எனவே வழங்கல் தாளை ஏற்ற முடியாது. எதுவும் மாற்றப்படவில்லை.',
  emptyClass: 'இந்தப் பிரிவில் இன்னும் மாணவர்கள் இல்லை.',
  emptyStaff: 'இந்த வளாகத்தில் இந்தப் பங்கில் யாரும் இல்லை.',
  refresh: 'புதுப்பி',
  noLines: 'இந்தக் கிட்டில் இன்னும் பொருட்கள் இல்லை. முதலில் கிட் அட்டையிலிருந்து சேர்க்கவும்.',
  progress: (done, people) => `${people} பேரில் ${done} பேருக்கு அனைத்தும் கிடைத்தது`,
  print: 'சரிபார்ப்புப் பட்டியலை அச்சிடு',
  csv: 'நிலுவையில் உள்ளவற்றைப் பதிவிறக்கு (CSV)',
  csvFailed: 'நிலுவைப் பட்டியலைப் பதிவிறக்க முடியவில்லை. மீண்டும் முயலவும்.',
  close: 'மூடு',
  cols: { person: 'பெயர்', status: 'நிலை' },
  perHead: (qty, unit) => `ஒவ்வொருவருக்கும் ${qty} ${unit}`,
  price: (amount) => `ஒன்றுக்கு ${amount}, கட்டணம் வசூலிக்கப்படும்`,
  inStock: (n) => `இருப்பில் ${n.toLocaleString('en-IN')}`,
  outOfStock: 'இருப்பு இல்லை',
  short: 'அனைவருக்கும் போதவில்லை',
  pendingTotal: (n) => `${n.toLocaleString('en-IN')} நிலுவையில்`,
  handToAll: 'நிலுவையில் உள்ள அனைவருக்கும் வழங்கு',
  bulkNeedsSection: 'ஒரு பொருளை அனைவருக்கும் வழங்க ஒரு பிரிவைத் தேர்ந்தெடுக்கவும்.',
  cell: (handed, entitled) => `${handed}/${entitled}`,
  complete: 'அனைத்தும் பெறப்பட்டது',
  handOver: 'ஒப்படை',
  received: 'பெற்றவை',
  rowActions: (name) => `${name}-க்கான செயல்கள்`,
  holderKinds: { student: 'மாணவர்', staff: 'பணியாளர்' },
  collectors: { self: 'தாமே', guardian: 'பெற்றோர்', other: 'வேறொருவர்' },
  csvHead: { name: 'பெயர்', label: 'வகுப்பு அல்லது எண்', section: 'பிரிவு', item: 'பொருள்', pending: 'நிலுவை' },
  printSheet: {
    title: (kit) => `வழங்கல் சரிபார்ப்புப் பட்டியல்: ${kit}`,
    sub: (where, date) => `${where} · ${date} அன்று அச்சிடப்பட்டது`,
    signature: 'கையொப்பம்',
    no: 'எண்',
  },
  handDialog: {
    title: (name) => `${name}-க்கு ஒப்படை`,
    lead: 'இன்னும் நிலுவையில் உள்ளவை தேர்வு செய்யப்பட்டுள்ளன. இப்போது ஒரு பகுதியும் மீதியைப் பின்னரும் வழங்கலாம்; ஒவ்வொரு வரியும் இருப்பைக் குறைக்கும்.',
    has: (handed, entitled) => `${entitled}-இல் ${handed} பெற்றுள்ளார்`,
    hasAll: 'அனைத்தும் பெற்றுள்ளார்',
    qty: 'அளவு',
    collectedBy: 'பெற்றுக்கொண்டவர்',
    guardian: 'பெற்றோர்',
    pickGuardian: 'பெற்றோரைத் தேர்ந்தெடு',
    noGuardians: 'இந்த மாணவருடன் பெற்றோர் யாரும் இணைக்கப்படவில்லை. வேறொருவர் என்பதைத் தேர்ந்தெடுத்துப் பெயரை உள்ளிடுக.',
    guardiansDenied: 'உங்கள் அணுகலில் மாணவரின் பெற்றோர் சேர்க்கப்படவில்லை. வேறொருவர் என்பதைத் தேர்ந்தெடுத்துப் பெயரை உள்ளிடுக.',
    otherName: 'பெயர்',
    otherPlaceholder: 'ரவி, மாமா',
    date: 'ஒப்படைத்த தேதி',
    pickDate: 'நாளைத் தேர்ந்தெடு',
    partial: 'இருப்பு அனுமதிக்கும் அளவு ஒப்படை',
    partialHint: 'இல்லையெனில், ஏதேனும் ஒரு வரிக்கு இருப்பு குறைந்தால், எதுவும் ஒப்படைக்கப்படாது.',
    note: 'குறிப்பு',
    save: 'ஒப்படை',
    done: (n, name) => `${name}-க்கு ${n} ${n === 1 ? 'பொருள்' : 'பொருட்கள்'} ஒப்படைக்கப்பட்டன.`,
    doneShort: (name, items) => `இருப்பு அனுமதித்த அளவு ${name}-க்கு ஒப்படைக்கப்பட்டது. குறைவு: ${items}.`,
    alreadyHad: (name) => `${name} ஏற்கனவே அனைத்தையும் பெற்றுள்ளார்.`,
  },
  bulkDialog: {
    title: (item) => `${item}-ஐ நிலுவையில் உள்ள அனைவருக்கும் வழங்கு`,
    lead: (section) => `${section}-இல் இந்தப் பொருளை இன்னும் பெற வேண்டிய ஒவ்வொரு மாணவருக்கும் இது வழங்கப்படும். இருப்பு குறைந்த மாணவர் குறிப்பிடப்படுவார், மற்றவர்களுக்கு வழங்கல் தொடரும்.`,
    collectedBy: 'பெற்றுக்கொண்டவர்',
    pupils: 'ஒவ்வொரு மாணவரும்',
    named: 'வகுப்புக்காக ஒருவர்',
    namedPlaceholder: 'திருமதி ஐயர், வகுப்பு ஆசிரியர்',
    save: 'அனைவருக்கும் வழங்கு',
    summary: (done, short, had) => `${done} வழங்கப்பட்டது, ${short} இருப்புக் குறைவு, ${had} ஏற்கனவே பெற்றுள்ளனர்.`,
    statuses: { done: 'வழங்கப்பட்டது', short: 'இருப்புக் குறைவு', already_had: 'ஏற்கனவே பெற்றுள்ளார்' },
    resultLabel: 'ஒவ்வொரு மாணவருக்குமான முடிவு',
  },
  receivedDialog: {
    title: (name) => `${name} பெற்றவை`,
    lead: 'கிட்களிலிருந்து, புதியவை முதலில். தவறுதலாக வழங்கியதைத் திரும்பப் பெறலாம்; இருப்பு மீண்டும் சேரும்.',
    none: 'கிட்களிலிருந்து இன்னும் எதுவும் பெறப்படவில்லை.',
    failed: 'பெற்றவற்றை ஏற்ற முடியவில்லை.',
    item: (name, qty, unit) => `${name} × ${qty} ${unit}`,
    on: (date) => `${date} அன்று`,
    by: (who) => `${who} பெற்றுக்கொண்டார்`,
    dueBack: (date) => `${date}-க்குள் திருப்ப வேண்டும்`,
    undone: (reason) => `திரும்பப் பெறப்பட்டது: ${reason}`,
    undo: 'திரும்பப் பெறு',
    undoTitle: (item) => `${item}-ஐ திரும்பப் பெறு`,
    undoLead: (item, name) => `${item} இருப்புக்குத் திரும்பும், ${name}-க்கு மீண்டும் நிலுவையாகும். வழங்கல் பதிவில் இருக்கும், திரும்பப் பெறப்பட்டதாகக் குறிக்கப்படும்.`,
    reason: 'காரணம்',
    reasonHint: 'வழங்கலுடனும் தணிக்கையிலும் வைக்கப்படும்.',
    undoSave: 'வழங்கலைத் திரும்பப் பெறு',
    undoneDone: (item) => `${item}: வழங்கல் திரும்பப் பெறப்பட்டது, இருப்புக்குத் திரும்பியது.`,
  },
  problems: {
    lines: 'ஒப்படைக்கக் குறைந்தது ஒரு பொருளைத் தேர்ந்தெடுக்கவும்.',
    qty: (item, max) => `${item}: 1 முதல் ${max} வரையிலான முழு எண்ணை ஒப்படைக்கவும்.`,
    guardian: 'பெற்றுக்கொண்ட பெற்றோரைத் தேர்ந்தெடுக்கவும்.',
    name: 'பெற்றுக்கொண்டவரின் பெயரை உள்ளிடுக.',
    date: 'நாள் எதிர்காலத்தில் இருக்க முடியாது.',
    reason: 'ஏன் திரும்பப் பெறப்படுகிறது என்று குறிப்பிடவும்.',
  },
  held: {
    title: 'வைத்திருக்கும் பொருட்கள்',
    lead: 'இந்த மாணவர் கிட்களிலிருந்து பெற்றவை.',
    none: 'கிட்களிலிருந்து இன்னும் எதுவும் பெறப்படவில்லை.',
    failed: 'வைத்திருக்கும் பொருட்களை ஏற்ற முடியவில்லை.',
    denied: 'வைத்திருக்கும் பொருட்களைப் பார்க்க சரக்கு இருப்பைப் படிக்கும் அனுமதி தேவை.',
    loading: 'வைத்திருக்கும் பொருட்கள் ஏற்றுகிறது…',
  },
};
