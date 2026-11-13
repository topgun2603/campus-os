/** Handing kits out on the inventory screen (S4-WEB-81). Its own file, so these words sit together. */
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
