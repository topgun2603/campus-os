/** The seller review queues (S4-MKT-04), and uncollected orders (S4-MKT-22). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';
export interface VendorReviewStrings {
  title: string;
  subtitle: string;
  module: string;
  loadFailed: string;
  loadOffline: string;
  stats: { toPick: string; toPickNote: string; inReview: string; inReviewNote: string; bank: string; bankNote: string; uncollected: string; uncollectedNote: string };
  tabs: { kyc: string; bank: string; uncollected: string };
  searchKyc: string;
  searchBank: string;
  searchUncollected: string;
  show: string;
  filter: { waiting: string; approved: string; rejected: string; suspended: string; draft: string; all: string; pending: string; expired: string };
  emptyKyc: string;
  emptyBank: string;
  emptyUncollected: string;
  noMatch: string;
  col: { seller: string; gstin: string; contact: string; since: string; state: string; account: string; proposed: string; expires: string; linked: string; order: string; buyer: string; amount: string; ready: string };
  states: Record<'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'suspended', string>;
  bankStates: Record<'pending' | 'approved' | 'rejected' | 'withdrawn' | 'replaced' | 'expired', string>;
  refundStates: Record<'due' | 'processing' | 'failed', string>;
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
  refund: { start: string; tryAgain: string; confirm: string; title: string; intro: string; note: string; noteHint: string; startedBy: string; said: string; offline: string; failed: string };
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
  stats: { toPick: 'Waiting for review', toPickNote: 'Nobody has picked these up', inReview: 'In review', inReviewNote: 'Being checked now', bank: 'Bank changes', bankNote: 'Waiting for a decision', uncollected: 'Not collected', uncollectedNote: 'Paid, and waiting for a refund' },
  tabs: { kyc: 'KYC', bank: 'Bank changes', uncollected: 'Not collected' },
  searchKyc: 'Search sellers',
  searchBank: 'Search bank changes',
  searchUncollected: 'Search by order, seller or buyer',
  show: 'Show',
  filter: { waiting: 'To review', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended', draft: 'Still in draft', all: 'All', pending: 'To decide', expired: 'Lapsed' },
  emptyKyc: 'Nothing here. A seller appears once they submit their details.',
  emptyBank: 'No bank changes here. They appear when a seller proposes a new account.',
  emptyUncollected: 'Nothing to refund. An order appears here when a buyer has paid and not collected it within 7 days of it being ready.',
  noMatch: 'Nothing matches that.',
  col: { seller: 'Seller', gstin: 'GSTIN', contact: 'Contact', since: 'Since', state: 'State', account: 'New account', proposed: 'Proposed', expires: 'Lapses', linked: 'Linked account', order: 'Order', buyer: 'Buyer', amount: 'To refund', ready: 'Ready since' },
  states: { draft: 'Draft', submitted: 'Submitted', under_review: 'In review', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended' },
  bankStates: { pending: 'To decide', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn', replaced: 'Replaced', expired: 'Lapsed' },
  refundStates: { due: 'Waiting', processing: 'Refunding', failed: 'Stopped part way' },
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
  refund: { start: 'Refund', tryAgain: 'Carry on with the refund', confirm: 'Refund now', title: 'Refund {amount}?', intro: 'The buyer paid and did not collect. Ring them first: they may still want it. A refund returns their money with the platform fee, takes back only this seller’s share, and puts the stock back on sale. The shop cannot hand it over after this.', note: 'What happened', noteHint: 'For the audit trail: who you rang, and what they said.', startedBy: 'Started by', said: '{amount} is going back to {name}.', offline: 'You are offline. Nothing was sent.', failed: 'The refund did not finish. Try again, and it carries on from where it stopped.' },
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
  stats: { toPick: 'समीक्षा की प्रतीक्षा में', toPickNote: 'इन्हें अभी किसी ने नहीं लिया', inReview: 'समीक्षा में', inReviewNote: 'अभी जाँच हो रही है', bank: 'बैंक बदलाव', bankNote: 'निर्णय की प्रतीक्षा में', uncollected: 'नहीं लिया गया', uncollectedNote: 'भुगतान हुआ, रिफंड बाकी' },
  tabs: { kyc: 'KYC', bank: 'बैंक बदलाव', uncollected: 'नहीं लिया गया' },
  searchKyc: 'विक्रेता खोजें',
  searchBank: 'बैंक बदलाव खोजें',
  searchUncollected: 'ऑर्डर, विक्रेता या खरीदार से खोजें',
  show: 'दिखाएँ',
  filter: { waiting: 'समीक्षा करनी है', approved: 'मंज़ूर', rejected: 'अस्वीकृत', suspended: 'निलंबित', draft: 'अभी ड्राफ़्ट में', all: 'सभी', pending: 'निर्णय करना है', expired: 'समय समाप्त' },
  emptyKyc: 'यहाँ कुछ नहीं है। विवरण जमा करने पर विक्रेता यहाँ दिखेगा।',
  emptyBank: 'यहाँ कोई बैंक बदलाव नहीं है। विक्रेता के नया खाता देने पर यहाँ दिखेगा।',
  emptyUncollected: 'रिफंड के लिए कुछ नहीं है। ऑर्डर यहाँ तब दिखता है जब खरीदार ने भुगतान किया हो और तैयार होने के 7 दिन के भीतर न लिया हो।',
  noMatch: 'इससे कुछ मेल नहीं खाता।',
  col: { seller: 'विक्रेता', gstin: 'GSTIN', contact: 'संपर्क', since: 'कब से', state: 'स्थिति', account: 'नया खाता', proposed: 'प्रस्तावित', expires: 'समाप्ति', linked: 'लिंक्ड खाता', order: 'ऑर्डर', buyer: 'खरीदार', amount: 'वापसी राशि', ready: 'कब से तैयार' },
  states: { draft: 'ड्राफ़्ट', submitted: 'जमा किया', under_review: 'समीक्षा में', approved: 'मंज़ूर', rejected: 'अस्वीकृत', suspended: 'निलंबित' },
  bankStates: { pending: 'निर्णय करना है', approved: 'मंज़ूर', rejected: 'अस्वीकृत', withdrawn: 'वापस लिया', replaced: 'बदला गया', expired: 'समय समाप्त' },
  refundStates: { due: 'प्रतीक्षा में', processing: 'वापसी जारी', failed: 'बीच में रुका' },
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
  refund: { start: 'रिफंड करें', tryAgain: 'रिफंड जारी रखें', confirm: 'अभी रिफंड करें', title: '{amount} रिफंड करें?', intro: 'खरीदार ने भुगतान किया पर ऑर्डर नहीं लिया। पहले उन्हें फ़ोन करें: हो सकता है वे अब भी लेना चाहें। रिफंड से प्लेटफ़ॉर्म शुल्क सहित उनका पैसा लौटता है, केवल इस विक्रेता का हिस्सा वापस लिया जाता है, और स्टॉक फिर बिक्री पर आता है। इसके बाद दुकान ऑर्डर नहीं दे सकती।', note: 'क्या हुआ', noteHint: 'ऑडिट के लिए: आपने किसे फ़ोन किया और उन्होंने क्या कहा।', startedBy: 'शुरू किया', said: '{amount} {name} को वापस जा रहा है।', offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।', failed: 'रिफंड पूरा नहीं हुआ। फिर कोशिश करें, यह वहीं से जारी रहेगा जहाँ रुका था।' },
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

export const vendorReviewTa: TamilOf<VendorReviewStrings> = {
  title: 'விற்பனையாளர் மதிப்பாய்வுகள்',
  subtitle: 'ஒரு விற்பனையாளர் விற்கத் தொடங்கும் முன் அவரது விவரங்களையும், பணம் செல்லும் முன் புதிய வங்கிக் கணக்கையும் சரிபார்க்கவும். விவரங்களை உள்ளிட்டவர் அவற்றுக்கு ஒப்புதல் அளிக்க முடியாது.',
  module: 'விற்பனையாளர் மதிப்பாய்வுகள்',
  loadFailed: 'விற்பனையாளர் மதிப்பாய்வுகளை ஏற்ற முடியவில்லை.',
  loadOffline: 'இணைப்பு இல்லை, எனவே விற்பனையாளர் மதிப்பாய்வுகளை ஏற்ற முடியவில்லை.',
  stats: { toPick: 'மதிப்பாய்வுக்குக் காத்திருப்பவை', toPickNote: 'இவற்றை இன்னும் யாரும் எடுக்கவில்லை', inReview: 'மதிப்பாய்வில்', inReviewNote: 'இப்போது சரிபார்க்கப்படுகிறது', bank: 'வங்கி மாற்றங்கள்', bankNote: 'முடிவுக்குக் காத்திருக்கின்றன', uncollected: 'பெறப்படாதவை', uncollectedNote: 'பணம் செலுத்தப்பட்டது, பணத்திருப்பத்துக்குக் காத்திருக்கிறது' },
  tabs: { kyc: 'KYC', bank: 'வங்கி மாற்றங்கள்', uncollected: 'பெறப்படாதவை' },
  searchKyc: 'விற்பனையாளர்களைத் தேடு',
  searchBank: 'வங்கி மாற்றங்களைத் தேடு',
  searchUncollected: 'ஆர்டர், விற்பனையாளர் அல்லது வாங்குபவரால் தேடு',
  show: 'காட்டு',
  filter: { waiting: 'மதிப்பாய்வு செய்ய', approved: 'ஒப்புதல் பெற்றவை', rejected: 'நிராகரிக்கப்பட்டவை', suspended: 'இடைநீக்கப்பட்டவை', draft: 'இன்னும் வரைவில்', all: 'அனைத்தும்', pending: 'முடிவுசெய்ய', expired: 'காலாவதியானவை' },
  emptyKyc: 'இங்கே எதுவும் இல்லை. விற்பனையாளர் தனது விவரங்களைச் சமர்ப்பித்ததும் இங்கே தோன்றுவார்.',
  emptyBank: 'இங்கே வங்கி மாற்றங்கள் இல்லை. விற்பனையாளர் புதிய கணக்கைப் பரிந்துரைக்கும்போது அவை தோன்றும்.',
  emptyUncollected: 'பணத்திருப்பம் செய்ய எதுவும் இல்லை. வாங்குபவர் பணம் செலுத்தி, ஆர்டர் தயாரான 7 நாட்களுக்குள் பெற்றுக்கொள்ளாதபோது அது இங்கே தோன்றும்.',
  noMatch: 'எதுவும் பொருந்தவில்லை.',
  col: { seller: 'விற்பனையாளர்', gstin: 'GSTIN', contact: 'தொடர்பு', since: 'முதல்', state: 'நிலை', account: 'புதிய கணக்கு', proposed: 'பரிந்துரைக்கப்பட்டது', expires: 'காலாவதி', linked: 'இணைக்கப்பட்ட கணக்கு', order: 'ஆர்டர்', buyer: 'வாங்குபவர்', amount: 'திருப்ப வேண்டியது', ready: 'தயாரானது முதல்' },
  states: { draft: 'வரைவு', submitted: 'சமர்ப்பிக்கப்பட்டது', under_review: 'மதிப்பாய்வில்', approved: 'ஒப்புதல் பெற்றது', rejected: 'நிராகரிக்கப்பட்டது', suspended: 'இடைநீக்கப்பட்டது' },
  bankStates: { pending: 'முடிவுசெய்ய', approved: 'ஒப்புதல் பெற்றது', rejected: 'நிராகரிக்கப்பட்டது', withdrawn: 'திரும்பப் பெறப்பட்டது', replaced: 'மாற்றப்பட்டது', expired: 'காலாவதியானது' },
  refundStates: { due: 'காத்திருக்கிறது', processing: 'பணம் திருப்பப்படுகிறது', failed: 'பாதியில் நின்றது' },
  review: 'மதிப்பாய்வு செய்',
  notYet: 'இன்னும் இல்லை',
  by: 'செய்தவர்',
  detail: {
    business: 'வணிகம்',
    legalName: 'சட்டப்பூர்வப் பெயர்',
    pan: 'PAN',
    categories: 'விற்பவை',
    phone: 'தொலைபேசி',
    email: 'மின்னஞ்சல்',
    bank: 'பணம் செல்லும் இடம்',
    holder: 'கணக்கு வைத்திருப்பவர்',
    ifsc: 'IFSC',
    last4: 'கணக்கு முடியும் இலக்கங்கள்',
    route: 'இணைக்கப்பட்ட கணக்கு',
    enteredBy: 'விவரங்களை உள்ளிட்டவர்',
    selfSignup: 'விற்பனையாளரே, தாமாகப் பதிவுசெய்தவர்',
    missing: 'ஒப்புதலுக்கு முன் இன்னும் தேவை',
    history: 'நடந்தவை',
    loading: 'விற்பனையாளரின் வரலாறு ஏற்றப்படுகிறது…',
    loadFailed: 'வரலாற்றை ஏற்ற முடியவில்லை.',
    close: 'மூடு',
  },
  missing: { legalName: 'சட்டப்பூர்வப் பெயர்', gstin: 'GSTIN', pan: 'PAN', bank: 'வங்கி விவரங்கள்', bankAccountHolder: 'கணக்கு வைத்திருப்பவர்', bankIfsc: 'IFSC', bankAccountLast4: 'வங்கிக் கணக்கு', routeAccountId: 'இணைக்கப்பட்ட கணக்கு', categories: 'அவர்கள் விற்பவை' },
  actions: {
    pickUp: 'மதிப்பாய்வுக்கு எடு',
    approve: 'ஒப்புதல் அளி',
    reject: 'நிராகரி',
    suspend: 'இடைநீக்கு',
    reinstate: 'மீண்டும் அனுமதி',
    reopen: 'வரைவாக மீண்டும் திற',
    record: 'இணைக்கப்பட்ட கணக்கைப் பதிவுசெய்',
    recordFirst: 'முதலில் இணைக்கப்பட்ட கணக்கைப் பதிவுசெய்யவும்.',
    back: 'பின்செல்',
    reason: 'ஏன்',
    accountLabel: 'Route இணைக்கப்பட்ட கணக்கு',
    accountHint: 'இந்த விற்பனையாளருக்காக Razorpay-இல் உருவாக்கப்பட்டது. இது acc_ என்று தொடங்கும்.',
    accountInvalid: 'அது இணைக்கப்பட்ட கணக்கு அல்ல. அது acc_Abc123 போல இருக்கும்.',
    reasonHints: {
      reject: 'விற்பனையாளர் இதைப் படிப்பார், எனவே எதைச் சரிசெய்ய வேண்டும் என்று குறிப்பிடவும்.',
      suspend: 'அவர்களின் கடை உடனே விற்பனையை நிறுத்தும். ஏற்கெனவே செய்யப்பட்ட ஆர்டர்கள் தொடரும்.',
      reinstate: 'நீங்கள் உறுதிசெய்தவுடன் அவர்கள் மீண்டும் விற்கலாம்.',
      reopen: 'விற்பனையாளர் தனது விவரங்களை மீண்டும் திருத்தி மறுபடி சமர்ப்பிக்கலாம்.',
    },
  },
  bankDialog: { title: '{name}-க்கான வங்கி மாற்றம்', intro: 'நீங்கள் ஒப்புதல் அளித்த கணம் முதல் பணம் இந்தக் கணக்குக்குச் செல்லும். ஏற்கெனவே செய்யப்பட்ட ஆர்டர்கள் அவை குறிப்பிட்ட கணக்கையே வைத்துக்கொள்ளும்.', rejectTitle: 'இந்த மாற்றத்தை நிராகரி', recordedBy: 'இணைக்கப்பட்ட கணக்கைப் பதிவுசெய்தவர்' },
  refund: { start: 'பணத்திருப்பம்', tryAgain: 'பணத்திருப்பத்தைத் தொடர்', confirm: 'இப்போது பணத்தைத் திருப்பு', title: '{amount}-ஐத் திருப்பவா?', intro: 'வாங்குபவர் பணம் செலுத்தினார், ஆனால் பெற்றுக்கொள்ளவில்லை. முதலில் அவரை அழைக்கவும்: அவருக்கு இன்னும் தேவைப்படலாம். பணத்திருப்பம் தளக் கட்டணத்துடன் அவரது பணத்தைத் திருப்பித் தரும், இந்த விற்பனையாளரின் பங்கை மட்டும் திரும்பப் பெறும், பொருளை மீண்டும் விற்பனைக்கு வைக்கும். இதன் பிறகு கடை அதை ஒப்படைக்க முடியாது.', note: 'நடந்தது என்ன', noteHint: 'தணிக்கைப் பதிவுக்காக: யாரை அழைத்தீர்கள், அவர் என்ன சொன்னார்.', startedBy: 'தொடங்கியவர்', said: '{amount} {name}-க்குத் திருப்பப்படுகிறது.', offline: 'இணைப்பு இல்லை. எதுவும் அனுப்பப்படவில்லை.', failed: 'பணத்திருப்பம் முடியவில்லை. மீண்டும் முயலவும், நின்ற இடத்திலிருந்து அது தொடரும்.' },
  said: {
    picked: '{name} இப்போது மதிப்பாய்வில் உள்ளார்.',
    approved: '{name}-க்கு ஒப்புதல் அளிக்கப்பட்டது, விற்கலாம்.',
    rejected: '{name} நிராகரிக்கப்பட்டார். காரணத்தை அவர்கள் படிக்கலாம்.',
    suspended: '{name} இடைநீக்கப்பட்டார்.',
    reinstated: '{name} மீண்டும் விற்கலாம்.',
    reopened: '{name} மீண்டும் வரைவில் உள்ளார்.',
    recorded: '{name}-க்கான இணைக்கப்பட்ட கணக்கு பதிவுசெய்யப்பட்டது. இப்போது வேறொருவர் ஒப்புதல் அளிக்க வேண்டும்.',
    bankApproved: 'இனி {name}-க்கு புதிய கணக்கில் பணம் செலுத்தப்படும்.',
    bankRejected: '{name}-க்கான வங்கி மாற்றம் நிராகரிக்கப்பட்டது.',
  },
  offline: 'இணைப்பு இல்லை. எதுவும் மாற்றப்படவில்லை.',
  failed: 'அது நிறைவேறவில்லை. எதுவும் மாற்றப்படவில்லை. மீண்டும் முயலவும்.',
};
