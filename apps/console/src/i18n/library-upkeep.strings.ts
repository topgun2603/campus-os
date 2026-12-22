/** The library catalogue's upkeep (S4-WEB-145): add, correct, copies and the import. Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';

export interface LibraryUpkeepStrings {
  addTitle: string;
  importCatalogue: string;
  edit: string;
  copiesAction: (n: number) => string;
  rowActions: (title: string) => string;
  needs: { campus: string; title: string; isbn: string; accession: string; price: string; reason: string };
  title: {
    addTitle: string;
    addLead: string;
    editTitle: string;
    editLead: string;
    name: string;
    author: string;
    isbn: string;
    isbnHint: string;
    subject: string;
    language: string;
    accessionNos: string;
    accessionHint: string;
    price: string;
    priceHint: string;
    save: string;
    add: string;
    added: (title: string, copies: number) => string;
    saved: (title: string) => string;
  };
  copies: {
    title: string;
    lead: (title: string) => string;
    accession: string;
    status: string;
    price: string;
    noPrice: string;
    statuses: { available: string; on_loan: string; on_hold: string; lost: string; withdrawn: string };
    setPrice: string;
    savePrice: string;
    priceSaved: (accessionNo: string) => string;
    withdraw: string;
    withdrawAsk: (accessionNo: string) => string;
    withdrawReason: string;
    withdrawConfirm: string;
    withdrawn: (accessionNo: string) => string;
    reinstate: string;
    reinstateAsk: (accessionNo: string) => string;
    reinstateReason: string;
    reinstateConfirm: string;
    reinstated: (accessionNo: string) => string;
    lostFineStands: string;
    addCopies: string;
    addCopiesConfirm: string;
    copiesAdded: (n: number) => string;
    close: string;
    cancel: string;
    working: string;
  };
  import: {
    title: string;
    lead: string;
    file: string;
    fileHint: string;
    template: string;
    unreadable: string;
    noRows: string;
    tooMany: (max: number) => string;
    columns: string;
    columnFor: (header: string) => string;
    ignore: string;
    fields: {
      title: string;
      author: string;
      isbn: string;
      subject: string;
      language: string;
      accessionNo: string;
      price: string;
    };
    needColumns: string;
    check: string;
    checking: string;
    summary: (newTitles: number, copies: number) => string;
    refusedSummary: (n: number) => string;
    row: string;
    outcome: string;
    actions: { new_title: string; add_copy: string; refused: string };
    shownFirst: (shown: number, total: number) => string;
    run: (copies: number) => string;
    running: string;
    done: (copies: number, newTitles: number) => string;
    fixAndRetry: string;
  };
}

export const libraryUpkeepEn: LibraryUpkeepStrings = {
  addTitle: 'Add a title',
  importCatalogue: 'Import catalogue',
  edit: 'Edit',
  copiesAction: (n) => `Copies (${n})`,
  rowActions: (title) => `Actions for ${title}`,
  needs: {
    campus: 'Choose the campus library this goes into.',
    title: 'A title needs a name.',
    isbn: 'An ISBN is 10 to 17 digits, X and hyphens.',
    accession: 'Give at least one accession number: letters, digits and / . _ - only.',
    price: 'A price is in rupees, like 350 or 350.50.',
    reason: 'Say why, in three characters or more.',
  },
  title: {
    addTitle: 'Add a title',
    addLead: 'A book the library holds, with the number stamped inside each copy.',
    editTitle: 'Edit title',
    editLead: 'Correct how the book is listed. Its copies and loans stay as they are.',
    name: 'Title',
    author: 'Author',
    isbn: 'ISBN',
    isbnHint: 'Optional. Hyphens are fine.',
    subject: 'Subject',
    language: 'Language',
    accessionNos: 'Accession numbers',
    accessionHint: 'One per copy, separated by commas or new lines.',
    price: 'Price of each copy (₹)',
    priceHint: 'Optional. What replacing a lost copy costs.',
    save: 'Save',
    add: 'Add title',
    added: (title, copies) => `“${title}” was added with ${copies} ${copies === 1 ? 'copy' : 'copies'}.`,
    saved: (title) => `“${title}” was saved.`,
  },
  copies: {
    title: 'Copies',
    lead: (title) => `Every copy of “${title}”: price, and taking one off the shelf or putting it back.`,
    accession: 'Accession no.',
    status: 'Status',
    price: 'Price',
    noPrice: 'Not recorded',
    statuses: { available: 'On the shelf', on_loan: 'Out on loan', on_hold: 'Set aside for a hold', lost: 'Lost', withdrawn: 'Withdrawn' },
    setPrice: 'Price',
    savePrice: 'Save price',
    priceSaved: (accessionNo) => `The price of ${accessionNo} was saved.`,
    withdraw: 'Withdraw',
    withdrawAsk: (accessionNo) => `Take ${accessionNo} out of circulation?`,
    withdrawReason: 'Why (shown on the catalogue)',
    withdrawConfirm: 'Withdraw copy',
    withdrawn: (accessionNo) => `${accessionNo} was withdrawn.`,
    reinstate: 'Back on the shelf',
    reinstateAsk: (accessionNo) => `Put ${accessionNo} back on the shelf?`,
    reinstateReason: 'Why (for the audit trail)',
    reinstateConfirm: 'Put back',
    reinstated: (accessionNo) => `${accessionNo} is back on the shelf.`,
    lostFineStands: 'A fine charged when it was lost stays owed; waive it on the loan if it should be forgiven.',
    addCopies: 'Add copies',
    addCopiesConfirm: 'Add copies',
    copiesAdded: (n) => `${n} ${n === 1 ? 'copy was' : 'copies were'} added.`,
    close: 'Close',
    cancel: 'Cancel',
    working: 'Saving…',
  },
  import: {
    title: 'Import catalogue',
    lead: 'A spreadsheet with one row per copy. Rows for a book the library already holds add copies to it.',
    file: 'Spreadsheet (CSV or Excel)',
    fileHint: 'The first row names the columns.',
    template: 'Download a template',
    unreadable: 'This file could not be read. Save it as CSV or .xlsx and try again.',
    noRows: 'This sheet has no rows under its header.',
    tooMany: (max) => `A sheet holds at most ${max.toLocaleString('en-IN')} copies. Split it and import each part.`,
    columns: 'Columns',
    columnFor: (header) => `Column “${header}”`,
    ignore: 'Ignore',
    fields: {
      title: 'Title',
      author: 'Author',
      isbn: 'ISBN',
      subject: 'Subject',
      language: 'Language',
      accessionNo: 'Accession no.',
      price: 'Price (₹)',
    },
    needColumns: 'Choose which columns hold the title and the accession number.',
    check: 'Check the sheet',
    checking: 'Checking…',
    summary: (newTitles, copies) =>
      `${copies.toLocaleString('en-IN')} ${copies === 1 ? 'copy' : 'copies'}, ${newTitles.toLocaleString('en-IN')} of them new ${newTitles === 1 ? 'title' : 'titles'}.`,
    refusedSummary: (n) => `${n} ${n === 1 ? 'row needs' : 'rows need'} fixing before anything is imported.`,
    row: 'Row',
    outcome: 'What happens',
    actions: { new_title: 'New title', add_copy: 'Copy added', refused: 'Refused' },
    shownFirst: (shown, total) => `Showing the first ${shown} of ${total.toLocaleString('en-IN')} rows.`,
    run: (copies) => `Import ${copies.toLocaleString('en-IN')} ${copies === 1 ? 'copy' : 'copies'}`,
    running: 'Importing…',
    done: (copies, newTitles) =>
      `${copies.toLocaleString('en-IN')} ${copies === 1 ? 'copy was' : 'copies were'} imported, ${newTitles.toLocaleString('en-IN')} new ${newTitles === 1 ? 'title' : 'titles'}.`,
    fixAndRetry: 'Nothing was imported. Fix the rows marked refused in the sheet and choose it again.',
  },
};

export const libraryUpkeepHi: LibraryUpkeepStrings = {
  addTitle: 'किताब जोड़ें',
  importCatalogue: 'सूची आयात करें',
  edit: 'बदलें',
  copiesAction: (n) => `प्रतियाँ (${n})`,
  rowActions: (title) => `${title} के लिए कार्य`,
  needs: {
    campus: 'चुनें कि यह किस परिसर के पुस्तकालय में जाएगी।',
    title: 'किताब का नाम चाहिए।',
    isbn: 'ISBN में 10 से 17 अंक, X और हाइफ़न होते हैं।',
    accession: 'कम से कम एक परिग्रहण संख्या दें: केवल अक्षर, अंक और / . _ -',
    price: 'कीमत रुपयों में लिखें, जैसे 350 या 350.50।',
    reason: 'कारण लिखें, कम से कम तीन अक्षर।',
  },
  title: {
    addTitle: 'किताब जोड़ें',
    addLead: 'पुस्तकालय की एक किताब, हर प्रति के अंदर छपी संख्या के साथ।',
    editTitle: 'किताब बदलें',
    editLead: 'किताब का विवरण ठीक करें। उसकी प्रतियाँ और उधार वैसे ही रहेंगे।',
    name: 'नाम',
    author: 'लेखक',
    isbn: 'ISBN',
    isbnHint: 'वैकल्पिक। हाइफ़न चलेंगे।',
    subject: 'विषय',
    language: 'भाषा',
    accessionNos: 'परिग्रहण संख्याएँ',
    accessionHint: 'हर प्रति की एक, अल्पविराम या नई पंक्ति से अलग।',
    price: 'हर प्रति की कीमत (₹)',
    priceHint: 'वैकल्पिक। खोई प्रति को बदलने का खर्च।',
    save: 'सहेजें',
    add: 'किताब जोड़ें',
    added: (title, copies) => `“${title}” ${copies} प्रतियों के साथ जोड़ी गई।`,
    saved: (title) => `“${title}” सहेजी गई।`,
  },
  copies: {
    title: 'प्रतियाँ',
    lead: (title) => `“${title}” की हर प्रति: कीमत, और उसे शेल्फ़ से हटाना या वापस रखना।`,
    accession: 'परिग्रहण सं.',
    status: 'स्थिति',
    price: 'कीमत',
    noPrice: 'दर्ज नहीं',
    statuses: { available: 'शेल्फ़ पर', on_loan: 'उधार पर', on_hold: 'आरक्षण के लिए अलग रखी', lost: 'खोई हुई', withdrawn: 'हटाई गई' },
    setPrice: 'कीमत',
    savePrice: 'कीमत सहेजें',
    priceSaved: (accessionNo) => `${accessionNo} की कीमत सहेजी गई।`,
    withdraw: 'हटाएँ',
    withdrawAsk: (accessionNo) => `${accessionNo} को चलन से हटाएँ?`,
    withdrawReason: 'कारण (सूची में दिखेगा)',
    withdrawConfirm: 'प्रति हटाएँ',
    withdrawn: (accessionNo) => `${accessionNo} हटाई गई।`,
    reinstate: 'शेल्फ़ पर वापस',
    reinstateAsk: (accessionNo) => `${accessionNo} को शेल्फ़ पर वापस रखें?`,
    reinstateReason: 'कारण (ऑडिट के लिए)',
    reinstateConfirm: 'वापस रखें',
    reinstated: (accessionNo) => `${accessionNo} शेल्फ़ पर वापस है।`,
    lostFineStands: 'खोने पर लगा जुर्माना बकाया रहता है; माफ़ करना हो तो उधार पर माफ़ करें।',
    addCopies: 'प्रतियाँ जोड़ें',
    addCopiesConfirm: 'प्रतियाँ जोड़ें',
    copiesAdded: (n) => `${n} प्रतियाँ जोड़ी गईं।`,
    close: 'बंद करें',
    cancel: 'रद्द करें',
    working: 'सहेजा जा रहा है…',
  },
  import: {
    title: 'सूची आयात करें',
    lead: 'हर प्रति की एक पंक्ति वाली स्प्रेडशीट। पहले से रखी किताब की पंक्तियाँ उसमें प्रतियाँ जोड़ती हैं।',
    file: 'स्प्रेडशीट (CSV या Excel)',
    fileHint: 'पहली पंक्ति में कॉलमों के नाम हों।',
    template: 'नमूना डाउनलोड करें',
    unreadable: 'यह फ़ाइल पढ़ी नहीं जा सकी। इसे CSV या .xlsx में सहेजकर फिर आज़माएँ।',
    noRows: 'इस शीट में शीर्षक के नीचे कोई पंक्ति नहीं है।',
    tooMany: (max) => `एक शीट में अधिकतम ${max.toLocaleString('en-IN')} प्रतियाँ। इसे बाँटकर हर हिस्सा आयात करें।`,
    columns: 'कॉलम',
    columnFor: (header) => `कॉलम “${header}”`,
    ignore: 'छोड़ें',
    fields: {
      title: 'नाम',
      author: 'लेखक',
      isbn: 'ISBN',
      subject: 'विषय',
      language: 'भाषा',
      accessionNo: 'परिग्रहण सं.',
      price: 'कीमत (₹)',
    },
    needColumns: 'चुनें कि किन कॉलमों में नाम और परिग्रहण संख्या है।',
    check: 'शीट जाँचें',
    checking: 'जाँच हो रही है…',
    summary: (newTitles, copies) =>
      `${copies.toLocaleString('en-IN')} प्रतियाँ, जिनमें ${newTitles.toLocaleString('en-IN')} नई किताबें।`,
    refusedSummary: (n) => `कुछ भी आयात होने से पहले ${n} पंक्तियाँ ठीक करनी होंगी।`,
    row: 'पंक्ति',
    outcome: 'क्या होगा',
    actions: { new_title: 'नई किताब', add_copy: 'प्रति जुड़ेगी', refused: 'अस्वीकार' },
    shownFirst: (shown, total) => `${total.toLocaleString('en-IN')} में से पहली ${shown} पंक्तियाँ दिखाई गई हैं।`,
    run: (copies) => `${copies.toLocaleString('en-IN')} प्रतियाँ आयात करें`,
    running: 'आयात हो रहा है…',
    done: (copies, newTitles) =>
      `${copies.toLocaleString('en-IN')} प्रतियाँ आयात हुईं, ${newTitles.toLocaleString('en-IN')} नई किताबें।`,
    fixAndRetry: 'कुछ भी आयात नहीं हुआ। शीट में अस्वीकार पंक्तियाँ ठीक करके उसे फिर चुनें।',
  },
};

export const libraryUpkeepTa: TamilOf<LibraryUpkeepStrings> = {
  addTitle: 'நூலைச் சேர்',
  importCatalogue: 'பட்டியலை இறக்குமதி செய்',
  edit: 'திருத்து',
  copiesAction: (n) => `பிரதிகள் (${n})`,
  rowActions: (title) => `${title} க்கான செயல்கள்`,
  needs: {
    campus: 'இது எந்த வளாக நூலகத்துக்குச் செல்கிறது என்பதைத் தேர்ந்தெடுக்கவும்.',
    title: 'நூலுக்குப் பெயர் வேண்டும்.',
    isbn: 'ISBN என்பது 10 முதல் 17 இலக்கங்கள், X மற்றும் இணைப்புக்கோடுகள்.',
    accession: 'குறைந்தது ஒரு சேர்க்கை எண் தரவும்: எழுத்துகள், இலக்கங்கள், / . _ - மட்டும்.',
    price: 'விலையை ரூபாயில் எழுதவும், 350 அல்லது 350.50 போல.',
    reason: 'காரணத்தை மூன்று எழுத்துகளுக்கு மேல் எழுதவும்.',
  },
  title: {
    addTitle: 'நூலைச் சேர்',
    addLead: 'நூலகத்தில் உள்ள ஒரு நூல், ஒவ்வொரு பிரதியின் உள்ளே பதித்த எண்ணுடன்.',
    editTitle: 'நூலைத் திருத்து',
    editLead: 'நூல் பட்டியலிடப்பட்ட விதத்தைச் சரிசெய்யவும். அதன் பிரதிகளும் இரவல்களும் அப்படியே இருக்கும்.',
    name: 'தலைப்பு',
    author: 'ஆசிரியர்',
    isbn: 'ISBN',
    isbnHint: 'விருப்பத்தேர்வு. இணைப்புக்கோடுகள் பரவாயில்லை.',
    subject: 'பாடம்',
    language: 'மொழி',
    accessionNos: 'சேர்க்கை எண்கள்',
    accessionHint: 'ஒவ்வொரு பிரதிக்கும் ஒன்று, காற்புள்ளி அல்லது புதிய வரியால் பிரிக்கவும்.',
    price: 'ஒவ்வொரு பிரதியின் விலை (₹)',
    priceHint: 'விருப்பத்தேர்வு. தொலைந்த பிரதியை மாற்றும் செலவு.',
    save: 'சேமி',
    add: 'நூலைச் சேர்',
    added: (title, copies) => `“${title}” ${copies} பிரதிகளுடன் சேர்க்கப்பட்டது.`,
    saved: (title) => `“${title}” சேமிக்கப்பட்டது.`,
  },
  copies: {
    title: 'பிரதிகள்',
    lead: (title) => `“${title}” இன் ஒவ்வொரு பிரதியும்: விலை, அலமாரியிலிருந்து எடுப்பது அல்லது திரும்ப வைப்பது.`,
    accession: 'சேர்க்கை எண்',
    status: 'நிலை',
    price: 'விலை',
    noPrice: 'பதிவில்லை',
    statuses: { available: 'அலமாரியில்', on_loan: 'இரவலில்', on_hold: 'முன்பதிவுக்காக ஒதுக்கப்பட்டது', lost: 'தொலைந்தது', withdrawn: 'நீக்கப்பட்டது' },
    setPrice: 'விலை',
    savePrice: 'விலையைச் சேமி',
    priceSaved: (accessionNo) => `${accessionNo} இன் விலை சேமிக்கப்பட்டது.`,
    withdraw: 'நீக்கு',
    withdrawAsk: (accessionNo) => `${accessionNo} ஐப் புழக்கத்திலிருந்து நீக்கவா?`,
    withdrawReason: 'காரணம் (பட்டியலில் தெரியும்)',
    withdrawConfirm: 'பிரதியை நீக்கு',
    withdrawn: (accessionNo) => `${accessionNo} நீக்கப்பட்டது.`,
    reinstate: 'அலமாரிக்குத் திரும்ப',
    reinstateAsk: (accessionNo) => `${accessionNo} ஐ அலமாரிக்குத் திரும்ப வைக்கவா?`,
    reinstateReason: 'காரணம் (தணிக்கைக்காக)',
    reinstateConfirm: 'திரும்ப வை',
    reinstated: (accessionNo) => `${accessionNo} அலமாரிக்குத் திரும்பியது.`,
    lostFineStands: 'தொலைந்தபோது விதித்த அபராதம் நிலுவையில் இருக்கும்; மன்னிக்க வேண்டுமெனில் இரவலில் தள்ளுபடி செய்யவும்.',
    addCopies: 'பிரதிகளைச் சேர்',
    addCopiesConfirm: 'பிரதிகளைச் சேர்',
    copiesAdded: (n) => `${n} பிரதிகள் சேர்க்கப்பட்டன.`,
    close: 'மூடு',
    cancel: 'ரத்து செய்',
    working: 'சேமிக்கப்படுகிறது…',
  },
  import: {
    title: 'பட்டியலை இறக்குமதி செய்',
    lead: 'ஒவ்வொரு பிரதிக்கும் ஒரு வரி உள்ள விரிதாள். நூலகத்தில் ஏற்கெனவே உள்ள நூலின் வரிகள் அதற்குப் பிரதிகளைச் சேர்க்கும்.',
    file: 'விரிதாள் (CSV அல்லது Excel)',
    fileHint: 'முதல் வரி நெடுவரிசைகளின் பெயர்கள்.',
    template: 'மாதிரியைப் பதிவிறக்கு',
    unreadable: 'இந்தக் கோப்பைப் படிக்க முடியவில்லை. CSV அல்லது .xlsx ஆகச் சேமித்து மீண்டும் முயலவும்.',
    noRows: 'இந்தத் தாளில் தலைப்பின் கீழ் வரிகள் இல்லை.',
    tooMany: (max) => `ஒரு தாளில் அதிகபட்சம் ${max.toLocaleString('en-IN')} பிரதிகள். பிரித்து ஒவ்வொரு பகுதியையும் இறக்குமதி செய்யவும்.`,
    columns: 'நெடுவரிசைகள்',
    columnFor: (header) => `நெடுவரிசை “${header}”`,
    ignore: 'தவிர்',
    fields: {
      title: 'தலைப்பு',
      author: 'ஆசிரியர்',
      isbn: 'ISBN',
      subject: 'பாடம்',
      language: 'மொழி',
      accessionNo: 'சேர்க்கை எண்',
      price: 'விலை (₹)',
    },
    needColumns: 'தலைப்பும் சேர்க்கை எண்ணும் எந்த நெடுவரிசைகளில் உள்ளன என்பதைத் தேர்ந்தெடுக்கவும்.',
    check: 'தாளைச் சரிபார்',
    checking: 'சரிபார்க்கப்படுகிறது…',
    summary: (newTitles, copies) =>
      `${copies.toLocaleString('en-IN')} பிரதிகள், அவற்றில் ${newTitles.toLocaleString('en-IN')} புதிய நூல்கள்.`,
    refusedSummary: (n) => `எதுவும் இறக்குமதி ஆகும் முன் ${n} வரிகளைச் சரிசெய்ய வேண்டும்.`,
    row: 'வரி',
    outcome: 'என்ன நடக்கும்',
    actions: { new_title: 'புதிய நூல்', add_copy: 'பிரதி சேரும்', refused: 'மறுக்கப்பட்டது' },
    shownFirst: (shown, total) => `${total.toLocaleString('en-IN')} வரிகளில் முதல் ${shown} காட்டப்படுகின்றன.`,
    run: (copies) => `${copies.toLocaleString('en-IN')} பிரதிகளை இறக்குமதி செய்`,
    running: 'இறக்குமதி ஆகிறது…',
    done: (copies, newTitles) =>
      `${copies.toLocaleString('en-IN')} பிரதிகள் இறக்குமதி ஆயின, ${newTitles.toLocaleString('en-IN')} புதிய நூல்கள்.`,
    fixAndRetry: 'எதுவும் இறக்குமதி ஆகவில்லை. மறுக்கப்பட்ட வரிகளைத் தாளில் சரிசெய்து மீண்டும் தேர்ந்தெடுக்கவும்.',
  },
};
