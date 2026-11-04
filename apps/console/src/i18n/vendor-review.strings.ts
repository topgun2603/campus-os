/** The seller review queues (S4-MKT-04). Its own file, so these words sit together. */
export interface VendorReviewStrings {
  title: string;
  subtitle: string;
  module: string;
  loadFailed: string;
  loadOffline: string;
  stats: { toPick: string; toPickNote: string; inReview: string; inReviewNote: string; bank: string; bankNote: string };
  tabs: { kyc: string; bank: string };
  searchKyc: string;
  searchBank: string;
  show: string;
  filter: { waiting: string; approved: string; rejected: string; suspended: string; draft: string; all: string; pending: string; expired: string };
  emptyKyc: string;
  emptyBank: string;
  noMatch: string;
  col: { seller: string; gstin: string; contact: string; since: string; state: string; account: string; proposed: string; expires: string; linked: string };
  states: Record<'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'suspended', string>;
  bankStates: Record<'pending' | 'approved' | 'rejected' | 'withdrawn' | 'replaced' | 'expired', string>;
  review: string;
  notYet: string;
  by: string;
  detail: {
    business: string;
    legalName: string;
    pan: string;
    categories: string;
    phone: string;
    email: string;
    bank: string;
    holder: string;
    ifsc: string;
    last4: string;
    route: string;
    enteredBy: string;
    selfSignup: string;
    missing: string;
    history: string;
    loading: string;
    loadFailed: string;
    close: string;
  };
  missing: Record<string, string>;
  actions: {
    pickUp: string;
    approve: string;
    reject: string;
    suspend: string;
    reinstate: string;
    reopen: string;
    record: string;
    recordFirst: string;
    back: string;
    reason: string;
    accountLabel: string;
    accountHint: string;
    accountInvalid: string;
    reasonHints: Record<'reject' | 'suspend' | 'reinstate' | 'reopen', string>;
  };
  bankDialog: { title: string; intro: string; rejectTitle: string; recordedBy: string };
  said: {
    picked: string;
    approved: string;
    rejected: string;
    suspended: string;
    reinstated: string;
    reopened: string;
    recorded: string;
    bankApproved: string;
    bankRejected: string;
  };
  offline: string;
  failed: string;
}

export const vendorReviewEn: VendorReviewStrings = {
  title: 'Seller reviews',
  subtitle: 'Check a seller’s details before they can sell, and a new bank account before money goes to it. Whoever entered the details cannot approve them.',
  module: 'Seller reviews',
  loadFailed: 'The seller reviews could not be loaded.',
  loadOffline: 'You are offline, so the seller reviews could not be loaded.',
  stats: { toPick: 'Waiting for review', toPickNote: 'Nobody has picked these up', inReview: 'In review', inReviewNote: 'Being checked now', bank: 'Bank changes', bankNote: 'Waiting for a decision' },
  tabs: { kyc: 'KYC', bank: 'Bank changes' },
  searchKyc: 'Search sellers',
  searchBank: 'Search bank changes',
  show: 'Show',
  filter: { waiting: 'To review', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended', draft: 'Still in draft', all: 'All', pending: 'To decide', expired: 'Lapsed' },
  emptyKyc: 'Nothing here. A seller appears once they submit their details.',
  emptyBank: 'No bank changes here. They appear when a seller proposes a new account.',
  noMatch: 'Nothing matches that.',
  col: { seller: 'Seller', gstin: 'GSTIN', contact: 'Contact', since: 'Since', state: 'State', account: 'New account', proposed: 'Proposed', expires: 'Lapses', linked: 'Linked account' },
  states: { draft: 'Draft', submitted: 'Submitted', under_review: 'In review', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended' },
  bankStates: { pending: 'To decide', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn', replaced: 'Replaced', expired: 'Lapsed' },
  review: 'Review',
  notYet: 'Not yet',
  by: 'by',
  detail: {
    business: 'The business',
    legalName: 'Legal name',
    pan: 'PAN',
    categories: 'Sells',
    phone: 'Phone',
    email: 'Email',
    bank: 'Where the money goes',
    holder: 'Account holder',
    ifsc: 'IFSC',
    last4: 'Account ends',
    route: 'Linked account',
    enteredBy: 'Details entered by',
    selfSignup: 'The seller, signing up themselves',
    missing: 'Still needed before approval',
    history: 'What has happened',
    loading: 'Loading the seller’s history…',
    loadFailed: 'The history could not be loaded.',
    close: 'Close',
  },
  missing: { legalName: 'Legal name', gstin: 'GSTIN', pan: 'PAN', bank: 'Bank details', bankAccountHolder: 'Account holder', bankIfsc: 'IFSC', bankAccountLast4: 'Bank account', routeAccountId: 'Linked account', categories: 'What they sell' },
  actions: {
    pickUp: 'Pick up for review',
    approve: 'Approve',
    reject: 'Reject',
    suspend: 'Suspend',
    reinstate: 'Reinstate',
    reopen: 'Reopen as a draft',
    record: 'Record linked account',
    recordFirst: 'Record the linked account first.',
    back: 'Back',
    reason: 'Why',
    accountLabel: 'Route linked account',
    accountHint: 'Made in Razorpay for this seller. It starts with acc_.',
    accountInvalid: 'That is not a linked account. It looks like acc_Abc123.',
    reasonHints: {
      reject: 'The seller reads this, so say what to fix.',
      suspend: 'Their shop stops selling at once. Orders already placed stay.',
      reinstate: 'They can sell again as soon as you confirm.',
      reopen: 'The seller can edit their details again and resubmit.',
    },
  },
  bankDialog: { title: 'Bank change for {name}', intro: 'Money goes to this account from the moment you approve. Orders already placed keep the account they named.', rejectTitle: 'Reject this change', recordedBy: 'Linked account recorded by' },
  said: {
    picked: '{name} is now in review.',
    approved: '{name} is approved and can sell.',
    rejected: '{name} was rejected. They can read why.',
    suspended: '{name} is suspended.',
    reinstated: '{name} can sell again.',
    reopened: '{name} is back in draft.',
    recorded: 'The linked account is recorded for {name}. Someone else now has to approve.',
    bankApproved: '{name} is paid into the new account from now on.',
    bankRejected: 'The bank change for {name} was rejected.',
  },
  offline: 'You are offline. Nothing was changed.',
  failed: 'That did not go through. Nothing was changed. Try again.',
};

export const vendorReviewHi: VendorReviewStrings = {
  title: 'विक्रेता समीक्षा',
  subtitle: 'बेचने से पहले विक्रेता का विवरण जाँचें, और पैसा भेजने से पहले नया बैंक खाता। जिसने विवरण दर्ज किया है, वह उसे मंज़ूर नहीं कर सकता।',
  module: 'विक्रेता समीक्षा',
  loadFailed: 'विक्रेता समीक्षा लोड नहीं हो सकी।',
  loadOffline: 'आप ऑफ़लाइन हैं, इसलिए विक्रेता समीक्षा लोड नहीं हो सकी।',
  stats: { toPick: 'समीक्षा की प्रतीक्षा में', toPickNote: 'इन्हें अभी किसी ने नहीं लिया', inReview: 'समीक्षा में', inReviewNote: 'अभी जाँच हो रही है', bank: 'बैंक बदलाव', bankNote: 'निर्णय की प्रतीक्षा में' },
  tabs: { kyc: 'KYC', bank: 'बैंक बदलाव' },
  searchKyc: 'विक्रेता खोजें',
  searchBank: 'बैंक बदलाव खोजें',
  show: 'दिखाएँ',
  filter: { waiting: 'समीक्षा करनी है', approved: 'मंज़ूर', rejected: 'अस्वीकृत', suspended: 'निलंबित', draft: 'अभी ड्राफ़्ट में', all: 'सभी', pending: 'निर्णय करना है', expired: 'समय समाप्त' },
  emptyKyc: 'यहाँ कुछ नहीं है। विवरण जमा करने पर विक्रेता यहाँ दिखेगा।',
  emptyBank: 'यहाँ कोई बैंक बदलाव नहीं है। विक्रेता के नया खाता देने पर यहाँ दिखेगा।',
  noMatch: 'इससे कुछ मेल नहीं खाता।',
  col: { seller: 'विक्रेता', gstin: 'GSTIN', contact: 'संपर्क', since: 'कब से', state: 'स्थिति', account: 'नया खाता', proposed: 'प्रस्तावित', expires: 'समाप्ति', linked: 'लिंक्ड खाता' },
  states: { draft: 'ड्राफ़्ट', submitted: 'जमा किया', under_review: 'समीक्षा में', approved: 'मंज़ूर', rejected: 'अस्वीकृत', suspended: 'निलंबित' },
  bankStates: { pending: 'निर्णय करना है', approved: 'मंज़ूर', rejected: 'अस्वीकृत', withdrawn: 'वापस लिया', replaced: 'बदला गया', expired: 'समय समाप्त' },
  review: 'समीक्षा करें',
  notYet: 'अभी नहीं',
  by: 'द्वारा',
  detail: {
    business: 'व्यवसाय',
    legalName: 'कानूनी नाम',
    pan: 'PAN',
    categories: 'क्या बेचते हैं',
    phone: 'फ़ोन',
    email: 'ईमेल',
    bank: 'पैसा कहाँ जाएगा',
    holder: 'खाताधारक',
    ifsc: 'IFSC',
    last4: 'खाते के अंतिम अंक',
    route: 'लिंक्ड खाता',
    enteredBy: 'विवरण दर्ज किया',
    selfSignup: 'विक्रेता ने स्वयं साइन अप किया',
    missing: 'मंज़ूरी से पहले अभी चाहिए',
    history: 'अब तक क्या हुआ',
    loading: 'विक्रेता का इतिहास लोड हो रहा है…',
    loadFailed: 'इतिहास लोड नहीं हो सका।',
    close: 'बंद करें',
  },
  missing: { legalName: 'कानूनी नाम', gstin: 'GSTIN', pan: 'PAN', bank: 'बैंक विवरण', bankAccountHolder: 'खाताधारक', bankIfsc: 'IFSC', bankAccountLast4: 'बैंक खाता', routeAccountId: 'लिंक्ड खाता', categories: 'क्या बेचते हैं' },
  actions: {
    pickUp: 'समीक्षा के लिए लें',
    approve: 'मंज़ूर करें',
    reject: 'अस्वीकार करें',
    suspend: 'निलंबित करें',
    reinstate: 'फिर से चालू करें',
    reopen: 'ड्राफ़्ट के रूप में खोलें',
    record: 'लिंक्ड खाता दर्ज करें',
    recordFirst: 'पहले लिंक्ड खाता दर्ज करें।',
    back: 'वापस',
    reason: 'कारण',
    accountLabel: 'Route लिंक्ड खाता',
    accountHint: 'इस विक्रेता के लिए Razorpay में बनाया गया। यह acc_ से शुरू होता है।',
    accountInvalid: 'यह लिंक्ड खाता नहीं है। यह acc_Abc123 जैसा दिखता है।',
    reasonHints: {
      reject: 'विक्रेता इसे पढ़ेगा, इसलिए बताएँ कि क्या ठीक करना है।',
      suspend: 'दुकान की बिक्री तुरंत रुक जाएगी। पहले से दिए गए ऑर्डर बने रहेंगे।',
      reinstate: 'पुष्टि करते ही वे फिर से बेच सकेंगे।',
      reopen: 'विक्रेता अपना विवरण फिर से बदलकर जमा कर सकेगा।',
    },
  },
  bankDialog: { title: '{name} का बैंक बदलाव', intro: 'मंज़ूरी के बाद से पैसा इसी खाते में जाएगा। पहले से दिए गए ऑर्डर अपने खाते पर ही रहेंगे।', rejectTitle: 'यह बदलाव अस्वीकार करें', recordedBy: 'लिंक्ड खाता दर्ज किया' },
  said: {
    picked: '{name} अब समीक्षा में है।',
    approved: '{name} मंज़ूर हो गया और बेच सकता है।',
    rejected: '{name} अस्वीकृत हुआ। वे कारण पढ़ सकते हैं।',
    suspended: '{name} निलंबित है।',
    reinstated: '{name} फिर से बेच सकता है।',
    reopened: '{name} वापस ड्राफ़्ट में है।',
    recorded: '{name} का लिंक्ड खाता दर्ज हो गया। अब किसी और को मंज़ूरी देनी होगी।',
    bankApproved: '{name} को अब से नए खाते में भुगतान होगा।',
    bankRejected: '{name} का बैंक बदलाव अस्वीकृत हुआ।',
  },
  offline: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
  failed: 'यह पूरा नहीं हो सका। कुछ नहीं बदला। फिर से कोशिश करें।',
};
