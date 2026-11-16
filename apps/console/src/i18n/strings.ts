/**
 * The string layer.
 *
 * S1-WEB-04 built this and translated sign-in, because sign-in is the one
 * screen somebody meets before anybody has explained anything to them. This is
 * the rest of the console.
 *
 * Three things about the shape, and each of them is a decision rather than a
 * convention.
 *
 * **Namespaces, not one flat table.** A hundred and fifty keys in one object is
 * a table nobody can read, and the second language is written by somebody
 * reading it.
 *
 * **Parameterised strings are functions, not templates with placeholders.** A
 * template needs a parser, and worse, it needs every language to agree about
 * where the number goes and how the plural works. "1 person holds this" and "4
 * people hold this" are not one sentence with a variable in it, and Hindi does
 * not divide them where English does. A function lets each language decide.
 *
 * **Missing keys are a compile error.** The table is a Record keyed by a
 * literal type, so a language that has not been finished does not silently
 * render its own identifiers in front of a parent.
 *
 * What is deliberately not translated: item ids, the "not built yet" screens
 * that name them, and the component gallery. Those are for the one developer
 * who reads this repository, not for a school, and translating them would mean
 * maintaining Hindi for scaffolding.
 */
/** Reviews and doubts, moderated by the platform (S4-WEB-23). */
export interface CommunityModerationStrings {
  title: string;
  lead: string;
  module: string;
  sectionLabel: string;
  sections: Record<'reports' | 'reviews', string>;
  stats: { open: string; visible: string; hidden: string; waiting: string };
  search: string;
  reportStatusLabel: string;
  reportStatus: Record<'open' | 'actioned' | 'dismissed' | 'all', string>;
  reviewStatusLabel: string;
  reviewStatus: Record<'all' | 'visible' | 'hidden', string>;
  starsLabel: string;
  stars: (n: number) => string;
  repliedLabel: string;
  replied: Record<'any' | 'yes' | 'no', string>;
  col: {
    reported: string;
    reason: string;
    when: string;
    status: string;
    stars: string;
    review: string;
    course: string;
    written: string;
    actions: string;
  };
  kind: Record<'doubt' | 'reply', string>;
  reasons: Record<string, string>;
  by: (name: string) => string;
  courseOf: (title: string, seller: string) => string;
  noWords: string;
  reply: (seller: string) => string;
  hiddenBecause: (reason: string, by: string) => string;
  dismiss: string;
  hideDoubt: string;
  hideReply: string;
  hide: string;
  show: string;
  showing: string;
  dialog: Record<'dismiss' | 'hideDoubt' | 'hideReply' | 'hideReview', { title: string; lead: string; confirm: string }>;
  reasonLabel: string;
  reasonHint: string;
  reasonShort: string;
  cancel: string;
  working: string;
  done: Record<'dismissed' | 'hidden' | 'shown', string>;
  stale: string;
  offline: string;
  failed: string;
  offlineAction: string;
  decideFailed: string;
  emptyReports: Record<'open' | 'actioned' | 'dismissed' | 'all', string>;
  emptyReviews: string;
  emptyFiltered: string;
  emptyAction: string;
}
/** The platform's shorts queue (S4-WEB-21, ADR-0024). */
export interface ShortsReviewStrings {
  title: string;
  lead: string;
  module: string;
  filterLabel: string;
  tabs: Record<'pending' | 'listed' | 'rejected' | 'delisted' | 'withdrawn', string>;
  stats: { pending: string; live: string; reports: string; rejected: string; shown: string };
  by: (name: string) => string;
  course: (title: string) => string;
  noCourse: string;
  length: (seconds: number) => string;
  reports: (n: number) => string;
  submitted: (by: string, day: string) => string;
  decided: (by: string, day: string) => string;
  reasonIs: string;
  watch: string;
  approve: string;
  reject: string;
  delist: string;
  cancel: string;
  close: string;
  rejectTitle: (caption: string) => string;
  delistTitle: (caption: string) => string;
  reasonLabel: string;
  reasonHint: string;
  reasonShort: string;
  confirmReject: string;
  confirmDelist: string;
  approving: string;
  rejecting: string;
  delisting: string;
  done: Record<'approved' | 'rejected' | 'delisted', string>;
  stale: string;
  offline: string;
  failed: string;
  offlineAction: string;
  decideFailed: string;
  watchFailed: string;
  emptyWhat: Record<'pending' | 'listed' | 'rejected' | 'delisted' | 'withdrawn', string>;
  emptyAction: string;
  noThumb: string;
}
/** White-label brands for the LMS operator (S4-PLT-08, ADR-0026). */
export interface BrandsStrings {
  title: string;
  lead: string;
  module: string;
  stats: { brands: string; live: string; waiting: string; paused: string };
  statsNote: { live: string; waiting: string; paused: string };
  col: { brand: string; seller: string; domain: string; shows: string; actions: string };
  states: { live: string; waiting: string; noDomain: string; paused: string };
  showsMarketplace: string;
  showsOwn: string;
  add: string;
  edit: string;
  check: string;
  pause: string;
  resume: string;
  formNew: string;
  formEdit: (name: string) => string;
  seller: string;
  sellerHint: string;
  sellerPick: string;
  sellerNone: string;
  /** A school opened for its brand, with nothing on sale yet. */
  sellerUnsold: (name: string) => string;
  newCustomer: string;
  newCustomerLead: string;
  name: string;
  logo: string;
  logoHint: string;
  colours: string;
  colour: { primary: string; deep: string; cta: string; ink: string };
  colourHint: { primary: string; deep: string; cta: string; ink: string };
  pickColour: (label: string) => string;
  domain: string;
  domainHint: string;
  showMarketplace: string;
  showMarketplaceHint: string;
  preview: string;
  previewCta: string;
  previewLead: string;
  record: string;
  recordLead: string;
  recordName: string;
  recordValue: string;
  copy: string;
  copied: string;
  proven: (day: string) => string;
  save: string;
  saving: string;
  cancel: string;
  checking: string;
  invalidHex: (label: string) => string;
  nameMissing: string;
  sellerMissing: string;
  created: (name: string) => string;
  saved: (name: string) => string;
  provenNow: (domain: string) => string;
  pausedNow: (name: string) => string;
  resumedNow: (name: string) => string;
  conflict: string;
  offline: string;
  failed: string;
  offlineAction: string;
  saveFailed: string;
  emptyWhat: string;
  emptyAction: string;
}

/** Reported courses on the marketplace (S4-WEB-17, ADR-0020). */
export interface ReportedCoursesStrings {
  title: string;
  lead: string;
  module: string;
  filterLabel: string;
  tabs: Record<'open' | 'actioned' | 'dismissed', string>;
  stats: { open: string; courses: string; actioned: string; dismissed: string };
  reasons: Record<'misleading' | 'inappropriate' | 'copyright' | 'unsafe_for_children' | 'spam' | 'other', string>;
  sellerKind: Record<'school' | 'creator', string>;
  entryStatus: Record<'listed' | 'under_review' | 'withdrawn' | 'delisted', string>;
  by: (name: string) => string;
  reported: (day: string) => string;
  decided: (by: string, day: string) => string;
  detailsIs: string;
  decisionIs: string;
  open: string;
  detailTitle: (course: string) => string;
  onCourse: (n: number) => string;
  reportsLabel: string;
  onShelf: string;
  suspended: string;
  history: string;
  historyEmpty: string;
  revision: (n: number, decision: string) => string;
  detailFailed: string;
  dismiss: string;
  delist: string;
  suspend: string;
  cancel: string;
  actionTitle: Record<'dismiss' | 'delist' | 'suspend', (name: string) => string>;
  actionLead: Record<'dismiss' | 'delist' | 'suspend', string>;
  reasonLabel: string;
  reasonShort: string;
  confirmLabel: Record<'delist' | 'suspend', string>;
  confirmNeeded: string;
  confirm: Record<'dismiss' | 'delist' | 'suspend', string>;
  working: string;
  done: { dismissed: string; delisted: string; suspended: (n: number) => string };
  stale: string;
  offline: string;
  failed: string;
  offlineAction: string;
  decideFailed: string;
  emptyWhat: Record<'open' | 'actioned' | 'dismissed', string>;
  emptyAction: { open: string; other: string };
}
/** Creators' payouts, across the marketplace (S4-WEB-17, ADR-0020). */
export interface CreatorPayoutsStrings {
  title: string;
  lead: string;
  module: string;
  filterLabel: string;
  tabs: Record<'all' | 'failed' | 'reversed' | 'pending' | 'settled', string>;
  stats: { attention: string; pending: string; settled: string; flagged: string };
  statsNote: { attention: (flagged: number) => string; pending: (n: number) => string; settled: (n: number) => string };
  states: Record<'pending' | 'settled' | 'failed' | 'reversed', string>;
  col: { creator: string; state: string; orders: string; sales: string; commission: string; refunds: string; net: string; settled: string; follow: string };
  statement: (name: string) => string;
  statementLead: string;
  statementBack: string;
  openStatement: (name: string) => string;
  short: (diff: string) => string;
  ref: (ref: string) => string;
  flagged: (by: string, day: string) => string;
  flag: string;
  flagTitle: (name: string) => string;
  flagLead: string;
  noteLabel: string;
  noteShort: string;
  confirmFlag: string;
  flagging: string;
  cancel: string;
  done: string;
  stale: string;
  offline: string;
  failed: string;
  offlineAction: string;
  flagFailed: string;
  emptyWhat: Record<'all' | 'failed' | 'reversed' | 'pending' | 'settled', string>;
  emptyAction: { all: string; filtered: string };
}

/** Selling products to a school, on the Schools page (S4-PLT-07). */
export interface ProductSalesStrings {
  title: string;
  lead: string;
  module: string;
  names: Record<'school_erp' | 'lms' | 'transport' | 'marketplace' | 'careers', string>;
  blurbs: Record<'school_erp' | 'lms' | 'transport' | 'marketplace' | 'careers', string>;
  mrrTitle: string;
  perMonth: string;
  perYearLabel: string;
  schoolsWithProducts: string;
  byProduct: string;
  schoolsCount: (n: number) => string;
  studentsCount: (n: number) => string;
  monthlyOf: (amount: string) => string;
  notPriced: string;
  perStudentMonth: string;
  statSchools: string;
  statStudents: string;
  statMonthly: string;
  setPrice: string;
  priceLabel: string;
  priceHint: string;
  priceProblem: string;
  savePrice: string;
  priceSaved: (product: string) => string;
  schoolsTitle: string;
  schoolsLead: string;
  onPlan: string;
  heldSince: (day: string) => string;
  startsOn: (day: string) => string;
  endsOn: (day: string) => string;
  add: string;
  end: string;
  addTitle: (product: string, school: string) => string;
  endTitle: (product: string, school: string) => string;
  addLead: string;
  endLead: string;
  fromLabel: string;
  fromHint: string;
  reasonLabel: string;
  closesTitle: string;
  closesNote: string;
  confirmClose: string;
  added: (product: string, school: string) => string;
  ended: (product: string, school: string) => string;
  problems: { start: string; reason: string };
  working: string;
  cancel: string;
  already: string;
  mayNotWrite: string;
  offlineAction: string;
  failed: string;
  offline: string;
  loadFailed: string;
  emptyWhat: string;
  emptyAction: string;
}

/** A school's plug-in modules as tiles: the operator's and the school's own (S4-PLT-09). */
export interface ModuleTilesStrings {
  title: (school: string) => string;
  lead: string;
  open: string;
  close: string;
  module: string;
  names: Record<'administrative' | 'academics' | 'examinations' | 'accounts' | 'library' | 'inventory' | 'hostel' | 'events' | 'sports' | 'communication' | 'learning' | 'transport' | 'store' | 'careers', string>;
  states: Record<'included' | 'on' | 'off' | 'not_held' | 'coming', string>;
  modulesCount: (n: number) => string;
  perStudent: string;
  monthly: string;
  studentsLabel: string;
  onPlanNote: string;
  inBase: string;
  notPriced: string;
  priceAdd: (amount: string) => string;
  needs: (names: string) => string;
  needsWhenFees: (names: string) => string;
  neededBy: (names: string) => string;
  scheduledOn: (day: string) => string;
  scheduledOff: (day: string) => string;
  switchOn: string;
  switchOff: string;
  switchTitleOn: (module: string, school: string) => string;
  switchTitleOff: (module: string, school: string) => string;
  switchLeadOn: string;
  switchLeadOff: string;
  priceNow: string;
  priceAfterLabel: string;
  perStudentMonth: string;
  fromLabel: string;
  fromHint: string;
  reasonLabel: string;
  closesNote: string;
  switchedOn: (module: string) => string;
  switchedOff: (module: string) => string;
  neededByRefusal: (needing: string, module: string) => string;
  needsRefusal: (module: string, missing: string) => string;
  problems: { start: string; reason: string };
  working: string;
  cancel: string;
  mayNotWrite: string;
  offlineAction: string;
  failed: string;
  offline: string;
  loadFailed: string;
  emptyWhat: string;
  emptyAction: string;
  myTitle: string;
  myLead: string;
  statOn: string;
  statOff: string;
  statOffNote: string;
  statComing: string;
  coreNote: string;
  optionalNote: string;
  ask: string;
  askTitle: (module: string) => string;
  askLead: string;
  noteLabel: string;
  sendAsk: string;
  asked: (module: string, ticket: number) => string;
  mayNotAsk: string;
}

/** The quote builder and the printed quote (S4-PLT-36). */
export interface QuotesStrings {
  title: string;
  lead: string;
  module: string;
  statSaved: string;
  statOpen: string;
  statOpenValue: string;
  statOpenValueNote: string;
  statExpired: string;
  stepProducts: string;
  stepModules: string;
  modulesLead: string;
  pickProductFirst: string;
  noOptional: string;
  unpriced: string;
  perStudent: (amount: string) => string;
  stepFor: string;
  studentsLabel: string;
  languageLabel: string;
  forLabel: string;
  forLead: string;
  forSchool: string;
  leadLabel: string;
  schoolLabel: string;
  pick: string;
  noneToPick: string;
  validLabel: string;
  validHint: string;
  noteLabel: string;
  summaryTitle: string;
  perMonthBeforeGst: string;
  nothingPicked: string;
  perStudentLabel: string;
  studentsTimes: (n: number) => string;
  gst: string;
  monthWithGst: string;
  yearWithGst: string;
  save: string;
  working: string;
  basis: string;
  saved: (number: string) => string;
  savedTitle: string;
  noQuotes: string;
  validTill: (day: string) => string;
  expiredOn: (day: string) => string;
  monthFor: (students: number) => string;
  print: string;
  printNow: string;
  closeSheet: string;
  problems: { products: string; students: string; recipient: string };
  mayNotWrite: string;
  offlineAction: string;
  failed: string;
  offline: string;
  loadFailed: string;
  emptyWhat: string;
  emptyAction: string;
  sheet: {
    title: string;
    from: string;
    to: string;
    dated: (day: string) => string;
    valid: (day: string) => string;
    forStudents: (n: number) => string;
    item: string;
    perStudent: string;
    monthly: string;
    includes: (modules: string) => string;
    optional: string;
    monthBeforeGst: string;
    terms: string;
  };
}

/** Module usage per school, under adoption health (S4-PLT-40). */
export interface ModuleUsageStrings {
  title: string;
  lead: string;
  module: string;
  statUnused: string;
  statUnusedNote: string;
  statDaily: string;
  statDailyNote: string;
  statSchools: string;
  filterLabel: string;
  filterAll: string;
  filterUnused: string;
  filterDaily: string;
  search: string;
  noMatch: string;
  signIns: (signedIn: number, accounts: number) => string;
  notHeld: (n: number) => string;
  unusedCount: (n: number) => string;
  allInUse: string;
  flagUnused: string;
  flagDaily: string;
  actions: string;
  weekly: (n: number) => string;
  days: (active: number, window: number, last: string) => string;
  never: (window: number) => string;
  offline: string;
  failed: string;
  emptyWhat: string;
  emptyAction: string;
}

import { vendorReviewEn, vendorReviewHi, type VendorReviewStrings } from './vendor-review.strings.js';
import { promoteEn, promoteHi, type PromoteStrings } from './promote.strings.js';
import { kitsEn, kitsHi, type KitStrings } from './kits.strings.js';
import { plannerEn, plannerHi, type PlannerStrings } from './exam-planner.strings.js';
import { markEntryEn, markEntryHi, type MarkEntryStrings } from './mark-entry.strings.js';
import { assessmentSchemesEn, assessmentSchemesHi, type AssessmentSchemeStrings } from './assessment-schemes.strings.js';
import { internalEn, internalHi, type InternalStrings } from './internal-assessment.strings.js';
import { readingReviewEn, readingReviewHi, type ReadingReviewStrings } from './readings.strings.js';
import { handoutEn, handoutHi, type HandoutStrings } from './handout.strings.js';
import { profileEn, profileHi, type ProfileStrings } from './profile.strings.js';
import { careersEn, careersHi, type CareersStrings } from './careers.strings.js';
import { careersOversightEn, careersOversightHi, type CareersOversightStrings } from './careers-oversight.strings.js';

export const LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  // In its own script. A language menu that lists "Hindi" in English is a menu
  // for people who already read English.
  hi: 'हिन्दी',
};

export interface Strings {
  formDialogs: {
    raiseTicket: string;
    ticketThread: string;
    gstCampus: string;
    calendarEntry: string;
    alumniDonation: string;
    alumniCampaign: string;
    alumniRefund: string;
    alumniRegistration: string;
    alumniAlumnus: string;
    alumniGiveBack: string;
    appraisalOpen: string;
    hostelBlock: string;
    maintenanceRaise: string;
    spaceAdd: string;
    spaceBook: string;
    campusAdd: string;
    paperEdit: string;
    transportRoute: string;
    transportVehicle: string;
    transportCrew: string;
    parentAccessGrant: string;
    doubtsGroup: string;
    courseNew: string;
  };
  vendorReview: VendorReviewStrings;
  promote: PromoteStrings;
  kits: KitStrings;
  examPlanner: PlannerStrings;
  markEntry: MarkEntryStrings;
  assessmentSchemes: AssessmentSchemeStrings;
  internal: InternalStrings;
  readingReview: ReadingReviewStrings;
  handout: HandoutStrings;
  profile: ProfileStrings;
  careers: CareersStrings;
  careersOversight: CareersOversightStrings;
  signIn: {
    title: string;
    lead: string;
    /** The mono line under the wordmark. Says which of the three apps this is. */
    console: string;
    /** What the product is, in one sentence, before the form asks for anything. */
    pitch: string;
    /**
     * Three things a school is owed an answer to before it types a password.
     * Each is a lead-in phrase and the sentence that follows it, because the
     * two are set differently and a translator must be able to move the break.
     */
    points: {
      one: { lead: string; text: string };
      two: { lead: string; text: string };
      three: { lead: string; text: string };
    };
    /** "Welcome to", above the Campus OS name (2026-11-01 login). */
    welcomeTo: string;
    /** Four things the platform does, beside the form. */
    features: {
      students: { title: string; text: string };
      academics: { title: string; text: string };
      reports: { title: string; text: string };
      ai: { title: string; text: string };
    };
    emailHint: string;
    passwordHint: string;
    remember: string;
    forgot: string;
    ssoGoogle: string;
    school: string;
    schoolHint: string;
    email: string;
    password: string;
    signIn: string;
    signingIn: string;
    /** The two ways in, as a choice made before typing rather than a link under the form. */
    waysLabel: string;
    wayPassword: string;
    wayCode: string;
    showPassword: string;
    hidePassword: string;
    phone: string;
    needPhone: string;
    sendCode: string;
    code: string;
    codeSent: string;
    /**
     * The line under "sent".
     *
     * It is also the answer to a school name nobody recognises: that case
     * cannot be reported differently without turning this box into a way to
     * ask which schools exist, so the same sentence has to leave a person who
     * mistyped it something to do.
     */
    codeLate: string;
    verify: string;
    ssoTitle: string;
    googleFailed: string;
    /** A Google account whose email is not one of this school's people. */
    googleNotHere: string;
    languageLabel: string;
    wrongDetails: string;
    wrongCode: string;
    unreachable: string;
    /** 5xx. Ours, said as ours, and clear that nothing was sent anywhere. */
    ourFault: string;
    /** 429 on the code path. The one throttle worth telling the truth about. */
    tooManyCodes: string;
    /** 403: the details are right and the console still does not open. */
    noAccess: string;
    needSchool: string;
    offline: string;
    help: string;
    resuming: string;
    /** Said by the loader between signing in and the console (owner, 2026-11-01). */
    opening: string;
    contextFailed: string;
    contextFailedLead: string;
    tryAgain: string;
    /** Above the form when the session ran out under somebody's hands (S4-WEB-31). */
    sessionEnded: string;
    sessionEndedLead: string;
    /** The platform code typed on the schools' sign-in: the team has its own address (S4-PLT-53). */
    platformElsewhere: (address: string) => string;
    /** The platform team's own sign-in, on campus-admin (S4-PLT-53). */
    platform: {
      badge: string;
      title: string;
      lead: string;
      /** No school in it: the only accounts here are the team's. */
      wrongDetails: string;
      googleNotHere: string;
      /** 403: an account in the platform tenant that holds no platform role. */
      noAccess: string;
      help: string;
      schoolStaff: string;
      schoolStaffLink: string;
      opening: string;
      /** Beside the card, from a laptop's width: what this console is for. */
      eyebrow: string;
      headline: string;
      headlineAccent: string;
      pitch: string;
      features: {
        schools: { title: string; text: string };
        money: { title: string; text: string };
        safety: { title: string; text: string };
      };
      restricted: string;
      /** Between the password and Google: the team has no school account to name. */
      or: string;
    };
    twoFactor: {
      enrolTitle: string;
      enrolLead: string;
      enterTitle: string;
      enterLead: string;
      qrLabel: string;
      manual: string;
      codeLabel: string;
      codeOrRecovery: string;
      needCode: string;
      wrong: string;
      expired: string;
      failed: string;
      setupFailed: string;
      submit: string;
      back: string;
      savedTitle: string;
      savedLead: string;
      copy: string;
      copied: string;
      savedDone: string;
    };
  };
  shell: {
    campus: string;
    allCampuses: string;
    term: string;
    noTerms: string;
    /**
     * The one control the campus and term pickers fold into on a narrow bar.
     * Its name carries both values, because the icons beside them say
     * "where" and "when" only to somebody who can see them.
     */
    changeContext: (campus: string, term: string) => string;
    signOut: string;
    password: {
      menu: string;
      title: string;
      lead: string;
      current: string;
      currentHint: string;
      next: string;
      nextHint: string;
      confirm: string;
      save: string;
      saving: string;
      cancel: string;
      done: string;
      changed: string;
      errors: {
        too_short: string;
        mismatch: string;
        same: string;
        wrong_current: string;
        offline: string;
        generic: string;
      };
    };
    language: string;
    noRole: string;
    awaiting: (count: number) => string;
    sections: string;
    /** Shown across the top while a platform operator is inside a school. */
    supportBand: (school: string) => string;
    leaveSupport: string;
    /** The rail's toggle, named for what pressing it does rather than for its state. */
    /** The rail's search box (Campus OS rail, 2026-11-01). */
    searchMenu: string;
    searchNone: string;
    /** Folding a group of the rail. */
    theme: string;
    themeSystem: string;
    themeLight: string;
    themeDark: string;
    /** The accessible name of the avatar. Carries the person, because on a shared machine that is the question. */
    account: (name: string) => string;
  };
  nav: {
    pillars: Record<string, string>;
    items: Record<string, string>;
  };
  states: {
    loading: string;
    retry: string;
    askAdmin: string;
    cannotOpen: (module: string) => string;
    /** Mid-sentence, so not the header's capitalised label reused in prose. */
    noRoleHeld: string;
    signedInAs: (roles: string) => string;
    schoolDecides: string;
    wroteNothing: string;
    wrotePartial: string;
    wroteUnknown: string;
    copyTrace: string;
    copied: string;
    /** "Reference fees-401", the small print under an error (S4-WEB-31). */
    reference: string;
    /** The second way out of an error: somewhere that works. */
    goHome: string;
    offline: (at: string) => string;
    offlineQueued: (count: number) => string;
    offlineNothing: string;
    importFrom: string;
  };
  /** The reference look (S4-WEB-20): colour themes, the header bell, cards and charts. */
  look: {
    colourTheme: string;
    colourThemeLead: string;
    /** The first choice in the header's palette: follow whatever the school chose. */
    followSchool: (name: string) => string;
    accents: Record<'navy' | 'indigo' | 'teal' | 'emerald' | 'violet' | 'plum' | 'amber' | 'slate', string>;
    /** A metric with nothing behind it yet. Never a zero. */
    unavailable: string;
    unavailableNote: string;
    notifications: string;
    notificationsWaiting: (count: number) => string;
    notificationsNone: string;
    notificationsUnknown: string;
    noticesUnread: (count: number) => string;
    noticesMarkAll: string;
    noticesCaughtUp: string;
    noticesFailed: string;
    noticesRetry: string;
    noticesLoading: string;
    noticesUnreadMark: string;
    noticesNotMarked: string;
    noticesHealthDown: string;
    noticesAgo: (minutes: number) => string;
    nothingToChart: string;
    total: string;
    viewAll: string;
    isNew: string;
    noNotices: string;
    noEvents: string;
    rowActions: string;
    /** The share of a whole, for a ring or a donut segment read aloud. */
    percentOf: (part: string, whole: string) => string;
  };
  students: {
    title: string;
    search: string;
    classFilter: string;
    allClasses: string;
    sectionFilter: string;
    allSections: string;
    /** Table or cards. Named for what is shown, not for the widget. */
    view: string;
    viewTable: string;
    viewGrid: string;
    colStudent: string;
    colClass: string;
    colStatus: string;
    colActions: string;
    /** The card's footer link. The row's equivalent is the click itself. */
    viewProfile: string;
    notPlaced: string;
    /** The per-row button. Short: it sits in a table cell. */
    edit: string;
    /** The row's delete icon button. Named, because an icon alone is not a label. */
    deleteFor: (name: string) => string;
    deleteTitle: (name: string) => string;
    deleteBody: (admissionNo: string) => string;
    deleteReason: string;
    deleteConfirm: string;
    deleting: string;
    deleted: (name: string) => string;
    deleteForbidden: string;
    deleteFailed: string;
    /** Heading over the list of what keeps a student on the register. */
    historyTitle: string;
    historyLine: (count: number, kind: string) => string;
    /** Server kind (English) to the school's language; unknown kinds are shown as sent. */
    historyKinds: Record<string, string>;
    withdrawInstead: string;
    addTitle: string;
    editTitle: string;
    /** One line under the dialog title, saying what the form does. */
    addLead: string;
    editLead: string;
    changePhoto: string;
    addPhoto: string;
    editStudent: (name: string) => string;
    fieldName: string;
    fieldAdmissionNo: string;
    admissionHint: string;
    fieldBranch: string;
    fieldDob: string;
    fieldGender: string;
    chooseGender: string;
    genderMale: string;
    genderFemale: string;
    fieldSection: string;
    sectionHint: string;
    fieldStatus: string;
    statusHint: string;
    fieldPhoto: string;
    photoHint: string;
    photoFailed: string;
    fieldMedical: string;
    fieldCounsellor: string;
    withheldFromYou: (fields: string) => string;
    /** The record's sections and the details beyond the register line. S4-WEB-93. */
    formSectionsLabel: string;
    formSections: Record<'personal' | 'contact' | 'health' | 'ids' | 'background', string>;
    sectionHasError: string;
    detailField: Record<
      | 'addressLine' | 'city' | 'state' | 'pinCode' | 'emergencyContactName' | 'emergencyContactPhone'
      | 'bloodGroup' | 'allergies' | 'aadhaar' | 'apaarId' | 'pen' | 'rollNumber'
      | 'religion' | 'socialCategory' | 'motherTongue' | 'nationality' | 'previousSchool',
      string
    >;
    detailProblem: Record<'pin' | 'phone' | 'aadhaar' | 'apaar' | 'category' | 'tooLong', string>;
    socialCategories: Record<'General' | 'OBC' | 'SC' | 'ST' | 'EWS', string>;
    pinHint: string;
    phoneHint: string;
    aadhaarHint: string;
    chooseOne: string;
    hiddenFromRole: string;
    aadhaarMaskedNote: string;
    nameRequired: string;
    admissionRequired: string;
    statuses: Record<'enrolled' | 'suspended' | 'withdrawn' | 'alumni', string>;
    admit: string;
    save: string;
    saving: string;
    cancel: string;
    saveFailed: string;
    counted: (from: number, to: number, total: number) => string;
    countedAll: (total: number) => string;
    loadingRoll: string;
    nothingToShow: string;
    noMatch: (query: string) => string;
    noneInClass: string;
    clearSearch: string;
    emptyRoll: string;
    emptyRollNote: string;
    addStudent: string;
    /** Importing a spreadsheet of students. S1-WEB-27. */
    importShort: string;
    importTitle: string;
    importLead: string;
    importDoneLead: string;
    importDrop: string;
    importFormats: string;
    /** What happened to a photograph, and why it was refused. */
    photoResizing: string;
    photoResized: (from: string, to: string) => string;
    photoTooBig: string;
    photoWrongType: string;
    photoNotAllowed: string;
    /** Opening one record from the roster, when it does not open. S1-API-25. */
    openNotAllowed: string;
    openFailed: string;
    importChoose: string;
    importTemplate: string;
    importNoClasses: string;
    importEmpty: string;
    importUnreadable: string;
    importFailed: string;
    importRowCount: (n: number) => string;
    importColumn: string;
    importFirstValue: string;
    importIsA: string;
    importIgnore: string;
    importNeedsBoth: string;
    importField: Record<
      'admissionNo' | 'fullName' | 'dateOfBirth' | 'gender' | 'campus' | 'className' | 'section',
      string
    >;
    importCheck: string;
    importCommit: (n: number) => string;
    importClean: (n: number) => string;
    importReadTitle: string;
    importReadNote: string;
    importNotPlaced: string;
    importNoDate: string;
    importProblems: (n: number) => string;
    importLine: (n: number) => string;
    importLanded: (n: number) => string;
    importNext: string;
    importBack: string;
    importClose: string;
    withheld: (fields: string) => string;
    failed: string;

    /** The link back to the application this child came from. */
    admittedVia: string;
    openApplication: string;
    tookDays: (days: number) => string;
    cameFrom: (source: string) => string;
  };
  /** Settings: the lists a school picks from. S1-WEB-24. */
  settings: {
    title: string;
    lead: string;
    optionCount: (n: number) => string;
    label: string;
    value: string;
    addOption: string;
    retire: string;
    restore: string;
    retired: string;
    retireNote: string;
    moveUp: string;
    moveDown: string;
    save: string;
    saving: string;
    saved: string;
    saveFailed: string;
    loadFailed: string;
    /** The school's colour. S1-WEB-28. */
    accentTitle: string;
    accentLead: string;
    systemCode: string;
    status: string;
    actions: string;
    active: string;
    reorder: string;
    addTo: (list: string) => string;
    editOption: (label: string) => string;
    retireOption: (label: string) => string;
    restoreOption: (label: string) => string;
    /** The drag handle. Says how to use it, since an icon cannot. */
    dragOption: (label: string) => string;
    newOption: string;
    /** Deleting a list the school added. The only irreversible thing here. */
    deleteList: (name: string) => string;
    deleteTitle: string;
    deleteBody: (name: string) => string;
    typeToConfirm: (name: string) => string;
    deleteConfirm: string;
    deleteFailed: string;
    /** Deleting one option, as opposed to retiring it. */
    deleteOption: (label: string) => string;
    deleteOptionTitle: string;
    deleteOptionBody: (label: string) => string;
    deleteOptionConfirm: string;
  };
  /**
   * Classes, sections and subjects: the structure a school authors. S1-WEB-24.
   *
   * Its own block rather than more keys under `settings`, because none of it is
   * about a lookup list and a reader of this file should not have to work out
   * which half of `settings` a key belongs to.
   */
  academic: {
    title: string;
    lead: string;
    year: string;
    /** Only drawn where a school has more than one. */
    campus: string;
    allCampuses: string;
    classes: string;
    sections: string;
    sectionsLead: string;
    subjects: string;
    subjectsLead: string;
    classDetails: string;
    searchClasses: string;
    noMatch: (query: string) => string;
    /** The drag handle. Says how to use it, since an icon cannot. */
    dragClass: (name: string) => string;
    dragNeedsCampus: string;
    studentsWord: string;
    sortOrder: string;
    status: string;
    active: string;
    onRoll: string;
    actions: string;
    deleteWord: string;
    optional: string;
    done: string;
    manageSubjects: string;
    manageSubjectsLead: string;
    /** The whole-row switch in the mapping grid. */
    everyClass: string;
    selectAll: string;
    clear: string;
    ofTotal: (on: number, total: number) => string;
    tickEveryClass: (subject: string) => string;
    clearEveryClass: (subject: string) => string;
    noClassesToTeach: string;
    subjectCodePlaceholder: string;
    addClassLead: (year: string) => string;
    addSectionLead: (klass: string) => string;
    editSection: string;
    editSectionLead: (section: string) => string;
    roomHint: string;
    addClass: string;
    className: string;
    classHint: string;
    addSection: string;
    sectionName: string;
    sectionHint: string;
    room: string;
    capacity: string;
    noCapacity: string;
    addSubject: string;
    subjectCode: string;
    subjectCodeHint: string;
    subjectName: string;
    taughtTo: string;
    taughtToNobody: string;
    classCount: (n: number) => string;
    subjectCount: (n: number) => string;
    sectionCount: (n: number) => string;
    studentCount: (n: number) => string;
    seats: (taken: number, capacity: number) => string;
    pickClass: string;
    noClasses: string;
    noClassesLead: string;
    noSections: string;
    noSubjects: string;
    noSubjectsLead: string;
    retire: string;
    restore: string;
    retired: string;
    rename: string;
    save: string;
    cancel: string;
    saving: string;
    deleteClass: (name: string) => string;
    deleteClassTitle: string;
    deleteClassBody: (name: string) => string;
    deleteClassConfirm: string;
    deleteSection: (name: string) => string;
    deleteSectionTitle: string;
    deleteSectionBody: (name: string) => string;
    deleteSectionConfirm: string;
    deleteSubject: (name: string) => string;
    deleteSubjectTitle: string;
    deleteSubjectBody: (name: string) => string;
    deleteSubjectConfirm: string;
    typeToConfirm: (name: string) => string;
    readOnly: string;
    loadFailed: string;
  };
  certificates: {
    title: string;
    lead: string;
    issueTitle: string;
    type: string;
    chooseType: string;
    meansLeaving: string;
    noTypes: string;
    noSeries: (type: string) => string;
    year: string;
    chooseYear: string;
    student: string;
    findStudent: string;
    particulars: string;
    particularsHint: string;
    willBeNumbered: (number: string) => string;
    issue: string;
    issuing: string;
    noSeriesForYear: string;
    noSuchStudent: string;
    cannotIssue: string;
    issueFailed: string;
    documentLabel: string;
    nothingToShow: string;
    documentFailed: string;
    documentNotAllowed: string;
    cancelled: string;
    registerTitle: string;
    noneIssued: string;
    refresh: string;
    registerFailed: string;
    cancelledFor: (reason: string) => string;
    view: string;
    cancelIt: string;
    whyCancel: string;
    confirmCancel: string;
    cancel: string;
    alreadyCancelled: string;
    cannotCancel: string;
    cancelFailed: string;
  };
  hr: {
    title: string;
    tabRegister: string;
    tabPayroll: string;
    tabLeave: string;
    search: string;
    statusFilter: string;
    everybody: string;
    /** The staff statuses, in words. Keyed by the API's own value. */
    staffStatus: Record<string, string>;
    colPerson: string;
    colRole: string;
    colJoined: string;
    colLogin: string;
    colStatus: string;
    notRecorded: string;
    hasLogin: string;
    noLogin: string;
    nobodyMatches: string;
    nobodyOnRegister: string;
    clear: string;
    refresh: string;
    registerFailed: string;
    pickACampus: string;
    openFor: (campus: string) => string;
    openRun: string;
    opening: string;
    runExists: string;
    noRuns: string;
    runsFailed: string;
    payslipCount: (n: number) => string;
    /** The run statuses, in words. Keyed by the API's own value. */
    runStatus: Record<string, string>;
    nobodyOnRun: string;
    payslipsCaption: string;
    colGross: string;
    colDeductions: string;
    colNet: string;
    lop: (days: number) => string;
    totals: (gross: string, deductions: string, net: string) => string;
    approveRun: string;
    markPaid: string;
    cancelRun: string;
    runSealed: string;
    sealedExplained: string;
    decisionFailed: string;
    addSomebody: string;
    whoToAdd: string;
    chooseSomebody: string;
    noComponents: string;
    deduction: string;
    statutory: string;
    lopDays: string;
    addToRun: string;
    alreadyOnRun: string;
    everyRequest: string;
    leavePending: string;
    leaveApproved: string;
    leaveRejected: string;
    noLeavePending: string;
    noLeaveAtAll: string;
    leaveFailed: string;
    leaveDates: (from: string, to: string, days: number) => string;
    /** The leave statuses, in words. Keyed by the API's own value. */
    leaveStatus: Record<string, string>;
    approve: string;
    reject: string;
    noteOptional: string;
    confirmApprove: string;
    confirmReject: string;
    cancel: string;
    deciding: string;
    leaveClash: string;
    /**
     * A 403 on one person, leave request or run: it is on a campus the
     * caller's role does not cover. S2-API-15.
     */
    outOfReach: string;
    runOutOfReach: string;
    runFailed: string;
    addStaff: string;
    editStaff: string;
    markStatus: string;
    deleteStaff: string;
    rowActions: (name: string) => string;
    addTitle: string;
    addLead: string;
    editTitle: (name: string) => string;
    fldName: string;
    fldEmpNo: string;
    fldDesignation: string;
    fldCategory: string;
    fldDepartment: string;
    fldPhone: string;
    fldEmail: string;
    fldJoined: string;
    colDepartment: string;
    colDesignation: string;
    colCategory: string;
    colActions: string;
    anyOption: string;
    categoryFilter: string;
    departmentFilter: string;
    designationFilter: string;
    loginFilter: string;
    pay: {
      lead: string;
      none: string;
      noComponents: string;
      earning: string;
      deduction: string;
      since: (from: string) => string;
      between: (from: string, to: string) => string;
      end: string;
      endConfirm: string;
      lastDay: string;
      remove: string;
      removeAsk: string;
      raiseHow: string;
      component: string;
      choose: string;
      amount: string;
      from: string;
      note: string;
      notePlaceholder: string;
      add: string;
      history: string;
      failed: string;
      loadFailed: string;
      noPermission: string;
      retry: string;
    };
    draft: {
      button: string;
      drafting: string;
      lead: string;
      summary: (added: number, already: number) => string;
      skipped: (n: number) => string;
      omitted: string;
      failed: string;
    };
    tabComponents: string;
    sc: {
      lead: string;
      earnings: string;
      deductions: string;
      add: string;
      addTitle: string;
      editTitle: (name: string) => string;
      name: string;
      nameNeeded: string;
      kind: string;
      earning: string;
      deduction: string;
      statutory: string;
      fixedNote: string;
      save: string;
      saving: string;
      usual: string;
      usualLead: string;
      none: string;
      noneOfKind: string;
      failed: string;
      writeFailed: string;
      edit: string;
      retire: string;
      restore: string;
      del: string;
      up: (name: string) => string;
      down: (name: string) => string;
      actions: (name: string) => string;
      statutoryBadge: string;
      inUseBadge: string;
      retiredBadge: string;
      deleteTitle: (name: string) => string;
      deleteBody: string;
      typePrompt: string;
    };
    categories: Record<string, string>;
    save: string;
    saving: string;
    staffDuplicate: string;
    staffInvalid: string;
    markTitle: (name: string) => string;
    markLead: string;
    markNewStatus: string;
    markLeftOn: string;
    markReason: string;
    markSave: string;
    deleteTitle: (name: string) => string;
    deleteBody: string;
    deleteReason: string;
    deleteConfirm: string;
    noWrite: string;
    /** The staff add and edit dialog (S4-WEB-71). */
    sd: {
      addTitle: string;
      sections: string;
      tabs: Record<'personal' | 'job' | 'contact' | 'quals' | 'docs' | 'salary', string>;
      tabHasError: string;
      choose: string;
      tooBig: string;
      wrongType: string;
      errName: string;
      errEmpNo: string;
      errDesignation: string;
      errJoined: string;
      errPan: string;
      errAadhaar: string;
      errExperience: string;
      errEmail: string;
      listGender: string;
      listBlood: string;
      listDesignation: string;
      listDepartment: string;
      listEmpType: string;
      listDocType: string;
      addInSettings: (list: string) => string;
      reloadLists: string;
      optionsFailed: string;
      photoTitle: string;
      photoHint: string;
      photoChoose: string;
      photoReplace: string;
      photoRemove: string;
      photoWrongType: string;
      fldGender: string;
      fldDob: string;
      fldBlood: string;
      fldFather: string;
      fldAddress: string;
      fldCampus: string;
      fldEmpType: string;
      fldExperience: string;
      hintExperience: string;
      fldAltPhone: string;
      emergency: string;
      fldEmergencyName: string;
      fldEmergencyPhone: string;
      fldQualification: string;
      fldSpecialization: string;
      fldPan: string;
      fldUan: string;
      fldAadhaar: string;
      hintAadhaar: string;
      docType: string;
      docTitle: string;
      docTitleHint: string;
      docFile: string;
      docChoose: string;
      docLimits: string;
      docUpload: string;
      docQueueAdd: string;
      docQueueNote: string;
      docsFailed: string;
      docsEmpty: string;
      docsEmptyLine: string;
      docsEmptyRead: string;
      docsTitle: string;
      docRemove: string;
      docQueued: string;
      docFailed: string;
      preview: string;
      previewFailed: string;
      download: string;
      close: string;
      failedFile: (name: string, why: string) => string;
      savedButFiles: string;
      fixTheMarked: string;
    };
    statTotal: string;
    statTotalNote: (n: number) => string;
    statOnLeave: string;
    statOnLeaveNote: string;
    statLeaveWaiting: string;
    statLeaveWaitingNote: string;
    statLastRun: string;
    leaveAll: string;
    daysChip: (n: number) => string;
    rejectTitle: (name: string) => string;
    rejectReason: string;
    noLeaveTitle: string;
    noLeaveTitleAll: string;
    colMonth: string;
    colStaffCount: string;
    colRunStatus: string;
    openRunTitle: string;
    openRunLead: string;
    viewRun: string;
    emptyRegisterTitle: string;
    emptyRegisterLine: string;
    emptyRunsTitle: string;
    emptyRunsLine: string;
    loginYes: string;
    loginNo: string;
    joinedOn: (name: string) => string;
    tabCount: (n: number) => string;
  };
  admissions: {
    title: string;
    inFunnel: (n: number) => string;
    loadingFunnel: string;
    search: string;
    stripLabel: string;
    everyStage: string;
    /** The tiles, the lead and the getting-started panel. S1-WEB-26. */
    lead: string;
    newApplication: string;
    everyStageNote: string;
    stageNotes: Record<string, string>;
    applications: string;
    applicationsLead: string;
    viewAll: string;
    noneYet: string;
    noneYetLead: string;
    addFirst: string;
    startedTitle: string;
    startedLead: string;
    step1: string;
    step1Detail: string;
    step2: string;
    step2Detail: string;
    step3: string;
    step3Detail: string;
    step4: string;
    step4Detail: string;
    /** The new-application form. S1-WEB-29. */
    newTitle: string;
    newLead: string;
    theChild: string;
    theGuardian: string;
    theApplication: string;
    childName: string;
    dob: string;
    gender: string;
    choose: string;
    seekingClass: string;
    seekingHint: string;
    notDecided: string;
    campus: string;
    guardianName: string;
    guardianPhone: string;
    phoneHint: string;
    guardianEmail: string;
    /**
     * The form's label for where a family came from.
     *
     * `source` was already taken by the detail panel's "Came from", which
     * labels the same idea in the other direction - reading a record rather
     * than filling one in. One key cannot be both sentences.
     */
    sourceLabel: string;
    sources: Record<'walk_in' | 'phone' | 'website' | 'referral' | 'event', string>;
    startAt: string;
    startHint: string;
    stages: Record<'enquiry' | 'applied', string>;
    notes: string;
    createIt: string;
    creating: string;
    createFailed: string;
    listLabel: string;
    colApplicant: string;
    colSeeking: string;
    colGuardian: string;
    colStage: string;
    noClassNamed: string;
    detailLabel: string;
    pickSomebody: string;
    detailFailed: string;
    close: string;
    seeking: string;
    guardian: string;
    phone: string;
    source: string;
    unknownSource: string;
    moveTo: string;
    /** Enrolling: the application becomes a student. S2-WEB-13. */
    enrolTitle: string;
    enrolLead: (name: string) => string;
    enrolAction: string;
    enrolNote: string;
    enrolFailed: string;
    /** A 403 on enrolling: the section or the campus is outside the role's reach. */
    enrolNotAllowed: string;
    admissionNo: string;
    admissionNoHint: string;
    placeIn: string;
    placeInHint: string;
    appliedForHint: (klass: string) => string;
    decideLater: string;
    /** The enrol form while it asks which sections the caller may place into. */
    placeLoading: string;
    /** None at this campus the caller may place into (S2-WEB-16). */
    placeNone: string;
    placeFailed: string;
    nowhereToGo: (stage: string) => string;
    whyRequired: (stage: string) => string;
    whyOptional: (stage: string) => string;
    reasonPlaceholder: string;
    confirmMove: (stage: string) => string;
    cancel: string;
    moving: (stage: string) => string;
    noLongerAllowed: (stage: string) => string;
    reasonRequired: string;
    cannotMove: string;
    moveFailed: string;
    timelineLabel: string;
    movedFromTo: (from: string, to: string) => string;
    started: (stage: string) => string;
    noneHere: string;
    nobodyYet: string;
    clear: string;
    refresh: string;
    listFailed: string;

    /** The link to the child this application became. */
    onTheRoll: string;
    openOnRoster: string;
  };
  ops: {
    title: string;
    lead: string;
    open: string;
    resume: string;
    alreadyOpen: string;
    openTitle: (school: string) => string;
    openLead: string;
    reasonLabel: string;
    reasonPlaceholder: string;
    reasonTooShort: string;
    confirm: (school: string) => string;
    opening: string;
    cancel: string;
    openFailed: string;
    noSchools: string;
    noSchoolsAction: string;
    failed: string;
  };
  /** The platform's shorts queue (S4-WEB-21). */
  shorts: ShortsReviewStrings;
  reported: ReportedCoursesStrings;
  payouts: CreatorPayoutsStrings;
  /** Selling products to a school (S4-PLT-07). */
  productSales: ProductSalesStrings;
  /** A school's modules as tiles (S4-PLT-09). */
  moduleTiles: ModuleTilesStrings;
  /** The quote builder (S4-PLT-36). */
  quotes: QuotesStrings;
  /** Module usage per school (S4-PLT-40). */
  moduleUsage: ModuleUsageStrings;
  brands: BrandsStrings;
  /** Reviews and doubts, moderated by the platform (S4-WEB-23). */
  community: CommunityModerationStrings;
  /** The platform's course review queue (S3-WEB-14). */
  reviews: {
    title: string;
    lead: string;
    filterLabel: string;
    tabs: Record<'pending' | 'approved' | 'rejected', string>;
    seller: (name: string) => string;
    meta: (lessons: number, revision: number) => string;
    submitted: (by: string, at: string) => string;
    decidedBy: (by: string, at: string) => string;
    noteIs: string;
    preview: string;
    approve: string;
    reject: string;
    previewTitle: (course: string) => string;
    previewLead: (minutes: number) => string;
    previewReasonLabel: string;
    previewReason: (course: string, revision: number) => string;
    previewReasonShort: string;
    previewOpen: string;
    previewOpening: string;
    previewFailed: string;
    /** A preview refused with 409: the review was decided, or the course withdrawn or changed. */
    previewClosed: string;
    /** The lesson player, over a preview (S3-API-53). */
    previewPlayerLead: string;
    previewBack: string;
    /** 410: the preview ran out. */
    previewEnded: string;
    approveTitle: (course: string) => string;
    approveNoteLabel: string;
    approveNoteHint: string;
    confirmApprove: string;
    approving: string;
    rejectTitle: (course: string) => string;
    rejectNoteLabel: string;
    rejectNoteHint: string;
    noteRequired: string;
    confirmReject: string;
    rejecting: string;
    cancel: string;
    stale: string;
    decideFailed: string;
    offlineAction: string;
    decided: Record<'approved' | 'rejected', string>;
    emptyWhat: Record<'pending' | 'approved' | 'rejected', string>;
    emptyAction: string;
    failed: string;
    offline: string;
    module: string;
    /** The seller-kind filter (S4-WEB-14): schools, independent creators, or both. */
    sellerFilterLabel: string;
    sellerTabs: Record<'all' | 'school' | 'creator', string>;
    creatorBadge: string;
    /** A creator's KYC state beside their course, e.g. "KYC: active". */
    kyc: (state: string) => string;
    kycHint: string;
    openCreator: string;
  };
  /** The platform's refund dispute queue (S3-WEB-16). */
  disputes: {
    title: string;
    lead: string;
    refusal: Record<'not_paid' | 'window_closed' | 'watched_too_much', string>;
    paidOn: string;
    refundUntil: string;
    watched: string;
    askedOn: string;
    reasonIs: string;
    approve: string;
    refuse: string;
    approveTitle: (course: string) => string;
    approveNoteLabel: string;
    approveNoteHint: (amount: string) => string;
    confirmApprove: string;
    approving: string;
    refuseTitle: (course: string) => string;
    refuseNoteLabel: string;
    refuseNoteHint: string;
    noteRequired: string;
    confirmRefuse: string;
    refusing: string;
    cancel: string;
    stale: string;
    decideFailed: string;
    aggregator: string;
    offlineAction: string;
    decided: Record<'approved' | 'refused', string>;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Creators and their KYC in the platform console (S4-WEB-14, ADR-0020). */
  creators: {
    title: string;
    lead: string;
    filterLabel: string;
    states: Record<'draft' | 'submitted' | 'active' | 'needs_info' | 'rejected' | 'suspended', string>;
    pan: string;
    bank: string;
    /** The bank account as the API returns it: its last four digits only. */
    bankLast4: (last4: string) => string;
    ifsc: string;
    route: string;
    routeNone: string;
    submittedOn: (at: string) => string;
    changedOn: (at: string) => string;
    notYet: string;
    openProfile: string;
    canSell: string;
    cannotSell: string;
    emptyWhat: Record<'draft' | 'submitted' | 'active' | 'needs_info' | 'rejected' | 'suspended', string>;
    emptyAction: string;
    failed: string;
    offline: string;
    module: string;
    back: string;
    profileLead: string;
    factsTitle: string;
    legalName: string;
    stateCode: string;
    revision: string;
    submitted: string;
    changed: string;
    masked: string;
    routeTitle: string;
    routeAccount: string;
    routeStatus: string;
    routeError: string;
    routeNotOpened: string;
    routeReady: string;
    routePending: string;
    reasonIs: string;
    actionsTitle: string;
    noActions: (state: string) => string;
    decisions: Record<'approve' | 'ask_for_info' | 'reject' | 'suspend', string>;
    decisionTitle: Record<'approve' | 'ask_for_info' | 'reject' | 'suspend', (name: string) => string>;
    reasonLabel: Record<'ask_for_info' | 'reject' | 'suspend', string>;
    reasonHint: string;
    reasonRequired: string;
    approveHint: string;
    approveNeedsRoute: string;
    confirm: Record<'approve' | 'ask_for_info' | 'reject' | 'suspend', string>;
    deciding: string;
    cancel: string;
    decided: Record<'approve' | 'ask_for_info' | 'reject' | 'suspend', string>;
    stale: string;
    decideFailed: string;
    offlineAction: string;
    coursesTitle: string;
    coursesLead: string;
    coursesEmpty: string;
    coursesHidden: string;
    coursesFailed: string;
    openReviews: string;
    notFound: string;
    notFoundAction: string;
    profileFailed: string;
    detailsTitle: string;
    detailsLead: string;
    revealDetails: string;
    hideDetails: string;
    revealTitle: (name: string) => string;
    revealWarning: string;
    revealConfirm: string;
    revealing: string;
    revealFailed: string;
    detailsNotKept: string;
    needsAccess: string;
    email: string;
    accountNumber: string;
    address: string;
    routeNotSetUp: string;
    connectTitle: string;
    connectLead: string;
    connectSend: string;
    connecting: string;
    connected: string;
    connectRefused: string;
    connectSilent: string;
    profileOffline: string;
  };
  /** The network commission rate, set by two platform operators (S2-PAY-16). */
  commission: {
    title: string;
    lead: string;
    inForce: string;
    noneInForce: string;
    terms: (gst: string, account: string, from: string) => string;
    noAccount: string;
    pendingTitle: (rate: string, from: string) => string;
    proposedBy: (by: string, at: string, expires: string) => string;
    waitingOnAnother: string;
    state: Record<'pending', string>;
    approve: string;
    withdraw: string;
    working: string;
    approved: string;
    withdrawn: string;
    proposed: string;
    stale: string;
    ownProposal: string;
    mayNotPropose: string;
    actFailed: string;
    offlineAction: string;
    proposeTitle: string;
    proposeLead: string;
    rateLabel: string;
    rateHint: string;
    gstLabel: string;
    accountLabel: string;
    accountHint: string;
    startLabel: string;
    startHint: string;
    noteLabel: string;
    propose: string;
    problems: Record<'rate' | 'gst' | 'account' | 'needsAccount' | 'start' | 'note' | 'target' | 'end', string>;
    // Rules beyond the default (S4-WEB-15).
    stats: Record<'schools' | 'creators' | 'overrides' | 'promos', string>;
    statNone: string;
    kindLabel: string;
    kinds: Record<'school' | 'creator', string>;
    scopeLabel: string;
    scopes: Record<'default' | 'category' | 'creator' | 'course', string>;
    scopeShort: Record<'default' | 'category' | 'creator' | 'course', string>;
    defaultName: (kind: 'school' | 'creator') => string;
    targetLabel: string;
    targetSearch: string;
    targetPick: string;
    targetNone: string;
    targetFailed: string;
    endLabel: string;
    endHint: string;
    promoLabel: string;
    pastSales: string;
    colAppliesTo: string;
    colUntil: string;
    runsOn: string;
    overlaps: string;
    filterAll: string;
    filterScope: string;
    filterStatus: string;
    previewTitle: string;
    previewLead: string;
    previewCourse: string;
    previewAt: string;
    previewAtHint: string;
    previewWins: string;
    previewOffers: string;
    previewNothing: string;
    previewNone: string;
    previewFailed: string;
    previewPick: string;

    historyTitle: string;
    colRate: string;
    colFrom: string;
    colStatus: string;
    colDecided: string;
    rateStatus: Record<'scheduled' | 'in_force' | 'ended' | 'past', string>;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** The platform's marketplace numbers (S4-WEB-16). */
  marketplace: {
    title: string;
    lead: string;
    module: string;
    rangeLabel: string;
    ranges: Record<'d7' | 'd30' | 'd90' | 'year', string>;
    periodLabel: string;
    periods: Record<'day' | 'week' | 'month', string>;
    kpi: Record<'gmv' | 'commission' | 'refunds' | 'orders', string>;
    kpiNote: { gmv: (net: string) => string; commission: (gst: string) => string; refunds: (n: number) => string; orders: (school: number, creator: number) => string };
    salesTitle: string;
    seriesGmv: string;
    seriesCommission: string;
    seriesRefunds: string;
    sellersTitle: string;
    sellers: Record<'school' | 'creator', string>;
    sellersCentre: string;
    signupsTitle: string;
    signups: Record<'adults' | 'children' | 'creators', string>;
    withheld: string;
    withheldNote: (n: number) => string;
    completionTitle: string;
    completionLabel: string;
    completionNote: (learners: string) => string;
    completionWithheld: string;
    topSalesTitle: string;
    topCompletionTitle: string;
    orders: (n: number) => string;
    completed: (pct: string) => string;
    noCourses: string;
    noCompletion: string;
    refundsTitle: string;
    refundPolicy: string;
    refundDispute: string;
    refundOpen: string;
    refundDeclined: string;
    creatorsTitle: string;
    colCreator: string;
    colOrders: string;
    colSales: string;
    colCommission: string;
    noCreators: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
  };
  /** The school's Claude add-on: model and monthly cap (S4-WEB-12). */
  claudeAddon: {
    title: string;
    lead: string;
    module: string;
    chooseTitle: string;
    estimateNote: string;
    defaultNote: string;
    tierName: Record<'haiku' | 'sonnet' | 'opus' | 'auto', string>;
    tierBlurb: Record<'haiku' | 'sonnet' | 'opus' | 'auto', string>;
    perStudent: (cost: string) => string;
    modelIs: (model: string) => string;
    autoModel: string;
    capLabel: string;
    capHint: string;
    capApprox: (inr: string, rate: string) => string;
    noCap: string;
    problems: Record<'notNumber' | 'negative' | 'zero' | 'tooHigh' | 'cents', string>;
    spendTitle: (since: string) => string;
    spendNoCap: (inr: string) => string;
    spendOfCap: (cap: string, inr: string) => string;
    capReached: string;
    save: string;
    working: string;
    saved: string;
    stale: string;
    mayNotChange: string;
    actFailed: string;
    offlineAction: string;
    off: string;
    askTitle: string;
    askBody: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
  };
  /** The school's side of the support desk (S4-PLT-02). */
  schoolSupport: {
    title: string;
    lead: string;
    module: string;
    raise: string;
    colNumber: string;
    colSubject: string;
    colStatus: string;
    colUpdated: string;
    status: { open: string; inProgress: string; waitingOnSchool: string; closed: string };
    categoryLabel: string;
    category: { billing: string; bug: string; howTo: string; data: string; other: string };
    priorityLabel: string;
    priority: { low: string; normal: string; urgent: string };
    subjectLabel: string;
    bodyLabel: string;
    send: string;
    cancel: string;
    back: string;
    ticketTitle: (n: number) => string;
    fromSchool: string;
    fromSupport: string;
    replyLabel: string;
    replySend: string;
    closedNote: string;
    rateTitle: string;
    rateStar: (n: number) => string;
    rateComment: string;
    rateSend: string;
    rated: (n: number, comment: string) => string;
    rateFailed: string;
    raised: string;
    replied: string;
    closedConflict: string;
    sendFailed: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
    threadFailed: string;
    listSearch: string;
    raisedFrom: string;
    raisedTo: string;
    filterAll: string;
    listNoMatch: string;
    clearFilters: string;
  };
  /** Images on a support message, on both sides of the desk (S4-WEB-79). */
  supportImages: {
    attach: string;
    hint: (count: number, max: number) => string;
    remove: (name: string) => string;
    tooMany: string;
    notImage: (name: string) => string;
    tooBig: (name: string) => string;
    offline: string;
    imageFailed: string;
    retry: string;
    open: (name: string) => string;
    messageImages: string;
    refused: string;
  };
  /** The platform's support desk (S4-PLT-02). */
  supportDesk: {
    /** Desk actions (S4-PLT-35). */
    priorityLabel: string;
    internalTag: string;
    addNote: string;
    noteAdded: string;
    savedReplies: string;
    noSavedReplies: string;
    manageReplies: string;
    repliesTitle: string;
    repliesLead: string;
    replyTitle: string;
    replyBody: string;
    newReply: string;
    saveReply: string;
    editReply: string;
    deleteReply: string;
    assignTo: string;
    assignedTo: (name: string) => string;
    markWaiting: string;
    markedWaiting: string;
    reopen: string;
    reopenReason: string;
    reopenNeedsReason: string;
    reopened: string;
    priorityChanged: string;
    late: string;
    lateNoReply: (over: string) => string;
    lateUnresolved: (over: string) => string;
    lateOnly: string;
    /** The desk's list: search, filters and pages (S4-WEB-48). */
    listSearch: string;
    priorityAll: string;
    priorities: Record<'urgent' | 'normal' | 'low', string>;
    assigneeAny: string;
    assigneeMine: string;
    assigneeNone: string;
    raisedFrom: string;
    raisedTo: string;
    colPriority: string;
    colRaised: string;
    listNoMatch: string;
    title: string;
    lead: string;
    module: string;
    filterAll: string;
    colSchool: string;
    colNumber: string;
    colSubject: string;
    colStatus: string;
    colAssigned: string;
    colUpdated: string;
    unassigned: string;
    open: string;
    assignToMe: string;
    assigned: string;
    replyLabel: string;
    replySend: string;
    closeTicket: string;
    closeNoteLabel: string;
    closed: (by: string) => string;
    closedConflict: string;
    actionFailed: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
    threadFailed: string;
    counts: (open: number, inProgress: number, waiting: number) => string;
  };
  /** Adoption health and the sandbox reset (S4-PLT-02). */
  adoption: {
    /** Reading the score, and the list (S4-WEB-49). */
    howTitle: string;
    howLead: (days: number) => string;
    bandRange: Record<'healthy' | 'watch' | 'atRisk' | 'noData', string>;
    signal: Record<'logins' | 'attendance' | 'online_fees' | 'homework', { what: string; low: string }>;
    averageScore: string;
    colWeakest: string;
    weakest: (name: string, score: number) => string;
    allStrong: string;
    search: string;
    bandFilter: Record<'all' | 'healthy' | 'watch' | 'at_risk' | 'no_data', string>;
    noMatch: string;
    title: string;
    lead: string;
    module: string;
    window: (days: number) => string;
    colSchool: string;
    colScore: string;
    colBand: string;
    colComponents: string;
    band: { healthy: string; watch: string; atRisk: string; noData: string };
    component: { logins: string; attendance: string; onlineFees: string; homework: string };
    share: (numerator: number, denominator: number) => string;
    noMeasure: string;
    noScore: string;
    sandboxBadge: string;
    resetButton: string;
    resetTitle: (name: string) => string;
    resetLead: string;
    resetConfirmLabel: (slug: string) => string;
    resetDo: string;
    cancel: string;
    resetDone: (rows: number) => string;
    mismatch: string;
    notSandbox: string;
    blocked: string;
    resetFailed: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
  };
  /** The platform's Claude add-on switch per school (S4-WEB-12). */
  platformAddon: {
    title: string;
    lead: string;
    module: string;
    colSchool: string;
    colState: string;
    colSince: string;
    manage: string;
    on: string;
    off: string;
    neverSwitched: string;
    /** The switch, revamped (owner, 2026-11-01). */
    sumOn: string;
    sumOff: string;
    sumScheduled: string;
    sumSpend: string;
    sumSpendHint: string;
    tierLabel: string;
    sinceLabel: string;
    seeUsage: string;
    close: string;
    rowFailed: string;
    scheduledAt: (on: boolean, at: string) => string;
    scheduledBadge: string;
    spendNoCap: (spent: string) => string;
    spendOfCap: (spent: string, cap: string) => string;
    capReached: string;
    historyTitle: string;
    noHistory: string;
    colFrom: string;
    colSwitch: string;
    colReason: string;
    colBy: string;
    formTitle: string;
    formLead: string;
    optOn: string;
    optOff: string;
    fromLabel: string;
    fromHint: string;
    reasonLabel: string;
    apply: string;
    working: string;
    problems: Record<'reason' | 'date' | 'past' | 'far', string>;
    switched: (school: string) => string;
    stale: string;
    mayNotSwitch: string;
    actFailed: string;
    offlineAction: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
  };
  /** Schools, plans and MRR in the platform console (S4-PLT-01). */
  platformTenants: {
    title: string;
    lead: string;
    mrrTitle: string;
    mrrNow: string;
    mrrAfter: string;
    mrrOnPlan: (n: number) => string;
    mrrNoPlan: (n: number) => string;
    tenantsTitle: string;
    /** The plans page of its own (owner, 2026-11-01). */
    plansPageTitle: string;
    plansLead: string;
    /** Finding a school or a plan once the lists grow. */
    searchSchools: string;
    searchPlans: string;
    planFilterLabel: string;
    planFilterAll: string;
    planFilterNone: string;
    noMatch: string;
    clearFilters: string;
    /** Dates on the lists, and filtering by them (owner, 2026-11-01). */
    colJoined: string;
    colCreated: string;
    colUpdated: string;
    joinedFrom: string;
    joinedTo: string;
    createdFrom: string;
    createdTo: string;
    viewCards: string;
    viewTable: string;
    perStudentYearUnit: string;
    perMonthUnit: string;
    modulesCount: (n: number) => string;
    schoolsCount: (n: number) => string;
    campusesCount: (n: number) => string;
    closedCampuses: (n: number) => string;
    colCampuses: string;
    capShort: string;
    moreModules: (n: number) => string;
    /** The schools page, revamped (owner, 2026-11-01). */
    kpiSchools: string;
    kpiOnPlan: string;
    kpiNoPlan: string;
    kpiNoPlanHint: string;
    byPlan: string;
    noRevenueYet: string;
    perMonthShort: string;
    joinedOn: (day: string) => string;
    modulesMeter: string;
    colSchool: string;
    colPlan: string;
    colModules: string;
    colScheduled: string;
    noPlan: string;
    modulesOpen: (open: number, closed: number) => string;
    /** After the first few closed modules on a school's card: how many more. */
    closedMore: (n: number) => string;
    scheduledAt: (plan: string, at: string) => string;
    since: (at: string) => string;
    changePlan: string;
    /** Before a package change is confirmed: what it adds and what it closes (S4-PLT-61). */
    productsAdded: string;
    productsClosed: string;
    modulesOpened: string;
    modulesClosed: string;
    changeTitle: (plan: string) => string;
    changeNone: string;
    assignTitle: (school: string) => string;
    assignLeadOn: (plan: string) => string;
    assignLeadNone: string;
    planLabel: string;
    planPick: string;
    fromLabel: string;
    fromHint: string;
    reasonLabel: string;
    assign: string;
    confirmClose: string;
    closesData: (modules: string) => string;
    assigned: string;
    already: string;
    cancel: string;
    plansTitle: string;
    newPlan: string;
    editPlan: string;
    colKey: string;
    colName: string;
    colPrice: string;
    colCap: string;
    colSchools: string;
    uncapped: string;
    retired: string;
    planFormTitle: (editing: boolean) => string;
    /** Under the dialog's title (S4-PLT-62). */
    planFormLead: string;
    pricingLabel: string;
    basisShortStudent: string;
    basisShortSchool: string;
    unitPerStudentYear: string;
    unitPerSchoolMonth: string;
    summaryTitle: string;
    summaryProducts: (n: number) => string;
    summaryOptional: (n: number) => string;
    /** What a school of this many students would pay a year, on a per-student price. */
    summaryExample: (students: number, amount: string) => string;
    summaryNoPrice: string;
    keyLabel: string;
    keyHint: string;
    nameLabel: string;
    priceLabel: string;
    /** Per student per year (owner, 2026-11-01). */
    basisLabel: string;
    basisPerSchool: string;
    basisPerStudent: string;
    pricePerStudentLabel: string;
    perStudentYear: (rupees: string) => string;
    perMonth: (rupees: string) => string;
    capLabel: string;
    capHint: string;
    modulesLabel: string;
    /** The plan form picks a package (ADR-0033, S4-PLT-60). */
    packageLabel: string;
    packageHint: string;
    coreIncluded: (n: number) => string;
    optionalIncluded: (n: number) => string;
    colProducts: string;
    /** A package schools are on can be edited; the change applies to each of them (S4-API-62). */
    planAppliesTo: (schools: number) => string;
    packageClosesLead: string;
    packageClosesConfirm: string;
    savedApplied: (schools: number, scheduled: number) => string;
    retireLabel: string;
    save: string;
    saved: string;
    working: string;
    problems: Record<'key' | 'name' | 'price' | 'cap' | 'products' | 'reason' | 'plan' | 'start', string>;
    offlineAction: string;
    mayNotWrite: string;
    actFailed: string;
    emptyWhat: string;
    emptyAction: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Acting as one user of a school, from the platform console, and its banner (S4-PLT-03). */
  actingAs: {
    act: string;
    stop: string;
    formTitle: (school: string) => string;
    lead: string;
    loginLabel: string;
    loginHint: string;
    reasonLabel: string;
    minutesLabel: string;
    minutes: (n: number) => string;
    start: (school: string) => string;
    working: string;
    cancel: string;
    problems: Record<'login' | 'reason', string>;
    refused: Record<
      'notFound' | 'noRole' | 'conflict' | 'schoolRefuses' | 'platformUser' | 'mayNot' | 'offline' | 'failed',
      string
    >;
    stopped: (ended: number) => string;
    banner: (user: string, school: string) => string;
    bannerReadOnly: string;
    bannerUntil: (time: string) => string;
    bannerStop: string;
  };
  /** A course's network state, on the school's side (S3-WEB-14). */
  network: {
    heading: string;
    lead: string;
    state: Record<'not_submitted' | 'pending' | 'approved' | 'rejected' | 'changed' | 'withdrawn', string>;
    badge: Record<'not_submitted' | 'pending' | 'approved' | 'rejected' | 'changed' | 'withdrawn', string>;
    revision: (n: number) => string;
    submittedAt: (at: string) => string;
    reviewedAt: (at: string) => string;
    noteHeading: string;
    offer: string;
    resubmit: string;
    working: string;
    withdraw: string;
    withdrawing: string;
    needsPrice: string;
    needsApprover: string;
    failed: string;
    offline: string;
    notSentOffline: string;
    refused: string;
    conflict: string;
    module: string;
  };
  /** A course's sales and their GST documents, on the seller's side (S2-PAY-17). */
  courseSales: {
    heading: string;
    lead: string;
    taxInvoice: (number: string) => string;
    billOfSupply: (number: string) => string;
    notInvoiced: string;
    kind: Record<'self' | 'student' | 'section' | 'class' | 'network', string>;
    status: Record<'pending' | 'paid' | 'failed' | 'refunded', string>;
    seats: (n: number) => string;
    creditNote: (number: string, on: string, amount: string) => string;
    exemptNoNote: string;
    awaitingNote: string;
    more: (shown: number, total: number) => string;
    empty: string;
    failed: string;
    offline: string;
    module: string;
  };
  fees: {
    title: string;
    lead: string;
    plansTitle: string;
    statusFilter: string;
    anyStatus: string;
    /** The three statuses in words, keyed by the API's own value. */
    statusOf: Record<string, string>;
    campusDefault: string;
    plan: (name: string, year: string) => string;
    nothingChosen: string;
    chooseOne: string;
    gridTitle: (name: string) => string;
    gridCaption: (name: string) => string;
    gridMeta: (instalments: number, year: string) => string;
    instalment: (n: number) => string;
    cellLabel: (head: string, instalment: number) => string;
    colHead: string;
    colYear: string;
    colTotal: string;
    notWaivable: string;
    save: string;
    saving: string;
    activate: string;
    reopen: string;
    bulkOpen: (drafts: number) => string;
    bulkTitle: string;
    bulkLead: string;
    bulkAll: string;
    bulkNothingPriced: string;
    bulkConfirm: (ticked: number) => string;
    bulkDone: (count: number) => string;
    bulkSkipped: (count: number) => string;
    bulkNoneWent: string;
    bulkNotAllowed: string;
    archive: string;
    frozen: (status: string) => string;
    nothingToSave: string;
    nothingToBill: string;
    closedForEditing: string;
    saveFailed: string;
    noPlans: string;
    noPlansAction: string;
    failedPlans: string;

    // --------------------------------------------------- the screen itself

    /** The four figures across the top. */
    statPriced: string;
    statPricedNote: (priced: number, classes: number) => string;
    statYear: string;
    statYearNote: (year: string) => string;
    statAverage: string;
    statAverageNote: (n: number) => string;
    statSchemes: string;
    statSchemesNote: (granted: number) => string;

    tabClasses: string;
    tabHeads: string;
    tabSchemes: string;

    searchLabel: string;
    searchPlaceholder: string;
    addStructure: string;
    nothingFound: string;
    nothingFoundAction: string;

    colNo: string;
    colClass: string;
    colTotalFee: string;
    colInstalments: string;
    colHeads: string;
    colStatus: string;
    colActions: string;
    instalmentCount: (n: number) => string;
    moreHeads: (n: number) => string;
    unpriced: string;
    edit: string;
    duplicate: string;
    remove: string;
    backToList: string;

    /** Adding one. */
    addTitle: string;
    addLead: string;
    fieldName: string;
    fieldNameHint: string;
    fieldClass: string;
    fieldClassHint: string;
    campusWide: string;
    alreadyPriced: string;
    fieldYear: string;
    fieldInstalments: string;
    fieldInstalmentsHint: string;
    create: string;
    cancel: string;
    nameTaken: string;

    /** Copying one. */
    duplicateTitle: (name: string) => string;
    duplicateLead: string;
    fieldUplift: string;
    fieldUpliftHint: string;
    upliftPreview: (from: string, to: string) => string;
    noClassLeft: string;

    /** Deleting one. */
    deleteTitle: string;
    deleteBody: (name: string) => string;
    deleteConfirm: string;
    typeToConfirm: (name: string) => string;
    onlyDraftsGo: string;

    /** The heads tab. */
    headsLead: string;
    colKey: string;
    colWaivable: string;
    colInUse: string;
    addHead: string;
    headKey: string;
    headKeyHint: string;
    headName: string;
    mayBeWaived: string;
    mayNotBeWaived: string;
    charged: (n: number) => string;
    chargedByNothing: string;
    noHeads: string;
    noHeadsAction: string;
    keyTaken: string;

    /** The discounts tab. */
    schemesLead: string;
    addScheme: string;
    editScheme: string;
    colScheme: string;
    colKind: string;
    colTakesOff: string;
    colAppliesTo: string;
    colGranted: string;
    wholeBill: string;
    offered: string;
    retired: string;
    grantedTo: (n: number) => string;
    grantedToNobody: string;
    noSchemes: string;
    noSchemesAction: string;
    schemeName: string;
    schemeKind: string;
    schemeKindHint: string;
    schemeAbout: string;
    schemeMeasure: string;
    measurePercent: string;
    measureAmount: string;
    schemePercent: string;
    schemeAmount: string;
    schemeHead: string;
    schemeHeadHint: string;
    schemeOffered: string;
    schemeOfferedHint: string;
    saveScheme: string;
    failedSchemes: string;
    deleteSchemeTitle: string;
    deleteSchemeBody: (name: string) => string;
    retireInstead: string;
  };
  finance: {
    title: string;
    scope: (campus: string, year: string) => string;
    everyCampus: string;
    collectionTitle: string;
    billed: string;
    collected: string;
    outstanding: string;
    donutLabel: (percent: number, collected: string, billed: string) => string;
    invoiceCount: (n: number, year: string) => string;
    nothingBilled: string;
    failedCollection: string;
    settlementsTitle: string;
    inEscrow: string;
    settledSoFar: (amount: string) => string;
    paymentCount: (n: number) => string;
    latest: (date: string) => string;
    noPayments: string;
    through: (provider: string) => string;
    noProviderYet: string;
    failedSettlements: string;
    /** The escrow states, in words. Keyed by the API's own value. */
    escrow: Record<string, string>;
    owingTitle: string;
    owedBy: (amount: string, students: number) => string;
    colStudent: string;
    colOwed: string;
    colOverdue: string;
    colInvoices: string;
    unplaced: string;
    notYetDue: string;
    daysLate: (days: number) => string;
    nobodyOwes: string;
    pastTheEnd: string;
    refresh: string;
    failedOwing: string;
  };
  approvals: {
    title: string;
    counted: (n: number) => string;
    andMore: (n: number) => string;
    askedBy: (who: string) => string;
    approve: string;
    reject: string;
    whyApprove: string;
    whyReject: string;
    reasonPlaceholder: string;
    confirmApprove: string;
    confirmReject: string;
    cancel: string;
    oncePressed: string;
    approving: string;
    rejecting: string;
    approved: string;
    rejected: string;
    alreadyDecided: (who: string) => string;
    somebody: string;
    didNotSend: string;
    tryAgain: string;
    allClear: string;
    refresh: string;
    failed: string;
    /** The permission modules, in the school's words. Keyed by module key. */
    modules: Record<string, string>;
  };
  /** The plan form's module cards (owner, 2026-11-01). */
  /** Claude usage and insights across the schools (owner, 2026-11-01). */
  claudeUsage: {
    title: string;
    lead: string;
    module: string;
    window: (days: number) => string;
    windowLabel: string;
    custom: string;
    customFrom: string;
    customTo: string;
    clearDate: string;
    spend: string;
    proposals: string;
    acceptance: string;
    tokens: string;
    approxInr: (rupees: string) => string;
    vsBefore: (pct: number, days: number) => string;
    noBefore: string;
    acceptedOfDecided: (accepted: number, decided: number) => string;
    tokensSplit: (input: string, output: string) => string;
    dailyTitle: string;
    dailyLegendAccepted: string;
    dailyLegendRejected: string;
    dailyLegendPending: string;
    dailyLegendCost: string;
    dayTip: (day: string, proposals: number, cost: string) => string;
    insightsTitle: string;
    noInsights: string;
    byKindTitle: string;
    byModelTitle: string;
    schoolsTitle: string;
    colSchool: string;
    colState: string;
    colTier: string;
    colProposals: string;
    colAccepted: string;
    colSpend: string;
    colMonth: string;
    colLastUsed: string;
    on: string;
    off: string;
    noCap: string;
    capOf: (spent: string, cap: string) => string;
    never: string;
    shareOfSpend: (pct: number) => string;
    proposalsCount: (n: number) => string;
    acceptedPct: (pct: number) => string;
    kinds: Record<string, string>;
    insight: {
      spendUp: (pct: number, days: number) => string;
      spendDown: (pct: number, days: number) => string;
      pace: (usd: string, inr: string) => string;
      opus: (proposalPct: number, spendPct: number, saving: string) => string;
      lowAccept: (kind: string, pct: number) => string;
      highAccept: (kind: string, pct: number) => string;
      pending: (n: number) => string;
      nearCap: (school: string, pct: number, cap: string) => string;
      capReached: (school: string) => string;
      idle: (n: number, days: number) => string;
      topSchool: (school: string, pct: number) => string;
    };
    empty: string;
    emptyAction: string;
    failed: string;
    offline: string;
  };
  /** Opening a school and its page, for the platform (S4-PLT-10, 11, 12). */
  /** Selling products to a school (S4-PLT-07, on S4-API-37). */
  platformProducts: {
    title: string;
    lead: string;
    names: Record<'school_erp' | 'lms' | 'transport' | 'marketplace' | 'careers', string>;
    blurbs: Record<'school_erp' | 'lms' | 'transport' | 'marketplace' | 'careers', string>;
    soldBy: Record<'products' | 'plan' | 'none', string>;
    students: (n: number) => string;
    perStudentMonth: (rupees: string) => string;
    monthly: (rupees: string) => string;
    yearly: (rupees: string) => string;
    noPrice: string;
    notOnSale: string;
    since: (day: string) => string;
    notHeld: string;
    scheduledAdd: (day: string) => string;
    scheduledEnd: (day: string) => string;
    modulesCount: (n: number) => string;
    add: string;
    end: string;
    formTitle: (action: 'add' | 'end', product: string) => string;
    fromLabel: string;
    fromHint: string;
    reasonLabel: string;
    review: string;
    reviewing: string;
    opens: string;
    closes: string;
    opensNothing: string;
    closesNothing: string;
    holdsData: string;
    acknowledgeLead: string;
    acknowledge: (module: string) => string;
    confirm: (action: 'add' | 'end') => string;
    cancel: string;
    working: string;
    done: (action: 'add' | 'end', product: string, day: string) => string;
    problems: { reason: string; ack: string };
    already: string;
    mayNotWrite: string;
    offlineAction: string;
    actFailed: string;
    monthTotal: string;
    yearTotal: string;
    shared: (modules: string) => string;
    historyTitle: string;
    historyEmpty: string;
    searchHistory: string;
    filterAll: string;
    filterAdded: string;
    filterEnded: string;
    colProduct: string;
    colAction: string;
    colFrom: string;
    colReason: string;
    colBy: string;
    actionAdd: string;
    actionEnd: string;
    fromDay: string;
    toDay: string;
    acknowledged: (modules: string) => string;
    byProduct: string;
    onProducts: (n: number) => string;
    colProducts: string;
    noProducts: string;
    planReplaced: string;
    pricesTitle: string;
    pricesLead: string;
    editPrice: string;
    priceLabel: string;
    priceHint: string;
    savePrice: string;
    priceSaved: (product: string) => string;
    priceInvalid: string;
    schoolsHolding: (n: number) => string;
    module: string;
    failed: string;
    offline: string;
  };
  platformSchool: {
    tabsLabel: string;
    tabs: { overview: string; people: string; roles: string };
    applyTemplate: string;
    add: string;
    formTitle: string;
    formLead: string;
    name: string;
    slug: string;
    slugHint: string;
    board: string;
    boards: Record<'cbse' | 'icse' | 'state' | 'ib' | 'igcse' | 'other', string>;
    city: string;
    stateCode: string;
    stateCodeHint: string;
    campus: string;
    adminName: string;
    adminPhone: string;
    adminPhoneHint: string;
    adminEmail: string;
    adminEmailHint: string;
    plan: string;
    packageNone: string;
    /** On the package a school is on now, in the change-package dialog. */
    packageCurrent: string;
    /** The school card's name for a screen reader: the whole card opens the school. */
    openSchool: (name: string) => string;
    noPlan: string;
    trialDays: string;
    trialHint: string;
    open: string;
    opening: string;
    cancel: string;
    problems: { name: string; slug: string; admin: string; phone: string; email: string; plan: string };
    taken: string;
    failed: string;
    /** The caller may not open a school: tenants below A. */
    notAllowed: string;
    offline: string;
    openedTitle: (name: string) => string;
    openedLead: string;
    login: string;
    password: string;
    passwordNote: string;
    phoneOnly: string;
    copy: string;
    copied: string;
    view: string;
    done: string;
    back: string;
    status: Record<'active' | 'suspended' | 'closed', string>;
    trialUntil: (day: string) => string;
    trialOver: string;
    sandbox: string;
    created: string;
    lastActivity: string;
    never: string;
    counts: { students: string; staff: string; users: string; campuses: string; classes: string };
    principals: string;
    noPrincipal: string;
    planCard: string;
    noPlanYet: string;
    claudeCard: string;
    claudeOn: string;
    claudeOff: string;
    spendMonth: (spent: string) => string;
    manageClaude: string;
    managePlans: string;
    dangerTitle: string;
    suspendLead: string;
    reopenLead: string;
    suspend: string;
    reopen: string;
    reason: string;
    suspended: (name: string) => string;
    reopened: (name: string) => string;
    already: string;
    reasonShort: string;
    notFound: string;
    exportTitle: string;
    exportLead: string;
    exportButton: string;
    exporting: string;
    exported: string;
    module: string;
  };
  /** The platform home (S4-PLT-13). */
  platformHome: {
    title: string;
    greeting: (name: string) => string;
    lead: string;
    mrr: string;
    perMonth: string;
    schools: string;
    active: string;
    trialling: string;
    suspended: string;
    newThisMonth: (n: number) => string;
    claude: string;
    claudeSub: (proposals: number, pct: number) => string;
    support: string;
    supportSub: (waiting: number, inProgress: number) => string;
    alerts: string;
    noAlerts: string;
    alert: {
      trialEnding: (school: string, days: number) => string;
      trialOver: (school: string) => string;
      suspended: (school: string) => string;
      noPlan: (n: number) => string;
      capReached: (school: string) => string;
      accountFailures: (person: string, school: string, n: number) => string;
      schoolFailures: (school: string, n: number) => string;
      newCountry: (person: string, school: string, country: string) => string;
      manyDevices: (person: string, school: string, n: number) => string;
      openTickets: (n: number) => string;
    };
    quick: string;
    addSchool: string;
    plans: string;
    usage: string;
    desk: string;
    recent: string;
    joined: (day: string) => string;
    open: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** The platform's audit trail (S4-PLT-14). */
  platformAudit: {
    title: string;
    lead: string;
    window: (days: number) => string;
    windowLabel: string;
    search: string;
    signIns: string;
    kinds: Record<'all' | 'schools' | 'plans' | 'claude' | 'access' | 'team' | 'signins' | 'other', string>;
    platformTrail: string;
    schoolTrail: string;
    by: (actor: string) => string;
    count: (n: number) => string;
    none: string;
    today: string;
    yesterday: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** The platform team (S4-PLT-15). */
  /** People and access (S4-WEB-61). */
  /** Date range, paging and download on the Governance lists (S4-WEB-76). */
  govList: {
    from: string;
    to: string;
    clearDate: string;
    clear: string;
    download: string;
    downloading: string;
    downloadFailed: string;
    tooMany: string;
    offline: string;
    forbidden: string;
    pages: string;
    previous: string;
    next: string;
    pageN: (page: number) => string;
    pageOf: (page: number, pages: number) => string;
    perPage: string;
    total: (n: number) => string;
    nothingInRange: string;
    searchRoles: string;
  };
  people: {
    title: string;
    lead: string;
    add: string;
    search: string;
    module: string;
    offline: string;
    failed: string;
    emptyTitle: string;
    emptyLine: string;
    noMatch: (q: string) => string;
    loadMore: string;
    lastSignIn: (when: string) => string;
    neverSignedIn: string;
    disabled: string;
    giveRole: string;
    noRoles: string;
    removeRole: (role: string) => string;
    wholeSchool: string;
    classesCount: (n: number) => string;
    ownSections: string;
    until: (day: string) => string;
    giveTitle: (name: string) => string;
    giveLead: string;
    rolesLabel: string;
    rolesLoading: string;
    reachLabel: string;
    reachWhole: string;
    reachCampus: string;
    reachClasses: string;
    campusLabel: string;
    classesLabel: string;
    noClasses: string;
    endLabel: string;
    endHint: string;
    give: string;
    giving: string;
    cancel: string;
    chooseRole: string;
    chooseCampus: string;
    chooseClasses: string;
    given: (role: string, name: string) => string;
    removeTitle: (role: string, name: string) => string;
    removeBody: string;
    remove: string;
    removing: string;
    removed: (role: string, name: string) => string;
    addTitle: string;
    addLead: string;
    name: string;
    phone: string;
    email: string;
    contactHint: string;
    nameNeeded: string;
    contactNeeded: string;
    firstRole: string;
    firstRoleHint: string;
    create: string;
    creating: string;
    created: (name: string) => string;
    personExists: string;
    giveToExisting: string;
    editDetails: string;
    editTitle: (name: string) => string;
    editLead: string;
    editSignOutNote: string;
    phoneHint: string;
    nameLength: string;
    nothingChanged: string;
    save: string;
    saving: string;
    saved: (name: string) => string;
    moreActions: (name: string) => string;
    resetPassword: string;
    resetTitle: (name: string) => string;
    resetBody: string;
    resetNoEmail: string;
    resetting: string;
    resetDone: (name: string) => string;
    resetDoneLead: string;
    disableLogin: string;
    disableTitle: (name: string) => string;
    disableBody: string;
    disabling: string;
    disabledDone: (name: string) => string;
    enableLogin: string;
    enableTitle: (name: string) => string;
    enableBody: string;
    enabling: string;
    enabledDone: (name: string) => string;
    disabledNote: string;
    handoverTitle: (name: string) => string;
    handoverLead: string;
    handoverOnce: string;
    handoverAddress: string;
    handoverCode: string;
    handoverLogin: string;
    handoverPassword: string;
    handoverMustChange: string;
    copy: string;
    copied: string;
    copyAll: string;
    copiedAll: string;
    copyFailed: string;
    handoverMessage: (name: string, address: string, code: string, login: string, password: string) => string;
    done: string;
    editErrors: {
      phone_taken: string;
      email_taken: string;
      needs_phone_or_email: string;
      above_your_own: string;
      not_editable_here: string;
      bad_format: string;
      gone: string;
    };
    errors: {
      above_your_own: string;
      already_granted: string;
      bad_reach: string;
      last_admin: string;
      own_admin: string;
      no_email: string;
      use_change_password: string;
      not_yourself: string;
      forbidden: string;
      staff_has_login: string;
      pupil_login: string;
      not_grantable_here: string;
      past_end: string;
      gone: string;
      offline: string;
      generic: string;
    };
  };
  platformTeam: {
    title: string;
    lead: string;
    add: string;
    formTitle: string;
    name: string;
    email: string;
    phone: string;
    phoneHint: string;
    roles: string;
    roleText: Record<'platform_operator' | 'lms_operator', string>;
    invite: string;
    inviting: string;
    cancel: string;
    invited: (name: string) => string;
    passwordOnce: string;
    copy: string;
    copied: string;
    done: string;
    you: string;
    status: Record<'invited' | 'active' | 'disabled', string>;
    lastSignIn: (when: string) => string;
    neverSignedIn: string;
    joined: (day: string) => string;
    editRoles: string;
    saveRoles: string;
    disable: string;
    enable: string;
    reason: string;
    reasonShort: string;
    pickRole: string;
    problems: { name: string; email: string; phone: string };
    taken: string;
    yourself: string;
    stale: string;
    failed: string;
    offline: string;
    saved: (name: string) => string;
    disabledSaid: (name: string) => string;
    twoFactorOn: string;
    twoFactorOff: string;
    resetTwoFactor: string;
    resetTwoFactorLead: string;
    resetTwoFactorSaid: (name: string) => string;
    enabledSaid: (name: string) => string;
    counts: (active: number, disabled: number) => string;
    module: string;
  };
  /** Announcements from the platform (S4-PLT-17). */
  announcements: {
    title: string;
    lead: string;
    newTitle: string;
    heading: string;
    body: string;
    tone: string;
    tones: Record<'info' | 'maintenance' | 'feature', string>;
    toneText: Record<'info' | 'maintenance' | 'feature', string>;
    starts: string;
    startsHint: string;
    ends: string;
    endsHint: string;
    preview: string;
    publish: string;
    publishing: string;
    published: string;
    withdraw: string;
    withdrawn: string;
    states: Record<'scheduled' | 'live' | 'ended' | 'withdrawn', string>;
    by: (who: string) => string;
    onlySchool: (school: string) => string;
    until: (when: string) => string;
    from: (when: string) => string;
    none: string;
    problems: { heading: string; body: string; ends: string };
    failed: string;
    offline: string;
    dismiss: string;
    module: string;
  };
  /** Integrations and system health (S4-PLT-16, S4-PLT-18). */
  platformSystem: {
    integrationsTitle: string;
    integrationsLead: string;
    healthTitle: string;
    healthLead: string;
    integration: Record<'connected' | 'log_only' | 'not_set', string>;
    check: Record<'ok' | 'warn' | 'down' | 'unknown', string>;
    summary: (connected: number, total: number) => string;
    healthSummary: (ok: number, total: number) => string;
    checkedAt: (when: string) => string;
    environment: (env: string, version: string) => string;
    refresh: string;
    secretsNote: string;
    inUse: string;
    rotated: (when: string) => string;
    rotationUnknown: string;
    lastTest: (when: string, by: string) => string;
    neverTested: string;
    working: string;
    failing: string;
    test: string;
    testing: string;
    pause: string;
    resume: string;
    pausing: string;
    paused: string;
    pausedDetail: string;
    pauseHint: string;
    note: string;
    notePlaceholder: string;
    noNote: string;
    editNote: string;
    saveNote: string;
    cancel: string;
    mayNotChange: string;
    changeFailed: string;
    changeOffline: string;
    alertsTitle: (n: number) => string;
    downSince: (when: string) => string;
    vitalsTitle: string;
    vitalsLead: (minutes: number) => string;
    requests: string;
    failed5xx: string;
    p50: string;
    p95: string;
    perMinuteTip: (when: string, requests: number, errors: number, p95: string) => string;
    noTraffic: string;
    databaseTitle: string;
    size: string;
    connections: (used: number, max: number) => string;
    migration: string;
    jobsTitle: string;
    jobsLead: string;
    every: (text: string) => string;
    lastRun: (ago: string) => string;
    neverRan: string;
    runsFailures: (runs: number, failures: number) => string;
    jobState: Record<'ok' | 'warn' | 'down', string>;
    noJobs: string;
    workTitle: string;
    workLead: string;
    stuck: string;
    failedToday: string;
    nothingStuck: string;
    atSchools: string;
    historyTitle: string;
    historyLead: string;
    periods: Record<'day' | 'week' | 'month' | 'custom', string>;
    customFrom: string;
    customTo: string;
    uptime: (pct: string) => string;
    noData: string;
    outages: (n: number) => string;
    segmentTip: (state: string, from: string, to: string, detail: string) => string;
    historyFailed: string;
    historyEmpty: string;
    recordedSince: (when: string) => string;
    failed: string;
    offline: string;
    module: string;
  };
  /** The platform's billing (S4-PLT-21). */
  billing: {
    title: string;
    lead: string;
    periods: Record<'month' | 'quarter' | 'year' | 'custom', string>;
    customFrom: string;
    customTo: string;
    billed: string;
    collected: string;
    outstanding: string;
    overdue: string;
    overdueSchools: (n: number) => string;
    gst: string;
    invoicesCount: (n: number) => string;
    run: string;
    runMonth: string;
    running: string;
    ran: (made: number, already: number, trial: number, noPlan: number, nothingDue: number) => string;
    download: string;
    search: string;
    filters: Record<'all' | 'unpaid' | 'overdue' | 'paid' | 'void', string>;
    col: {
      number: string;
      school: string;
      month: string;
      plan: string;
      students: string;
      taxable: string;
      tax: string;
      total: string;
      status: string;
      due: string;
    };
    status: Record<'issued' | 'paid' | 'void' | 'overdue', string>;
    dueOn: (day: string) => string;
    paidOn: (day: string) => string;
    perStudent: string;
    perMonth: string;
    markPaid: string;
    reference: string;
    referenceHint: string;
    save: string;
    voidIt: string;
    reason: string;
    cancel: string;
    paidSaid: (number: string) => string;
    voidSaid: (number: string) => string;
    none: string;
    noMatch: string;
    razorpayNote: string;
    problems: { reference: string; reason: string };
    stale: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Feature flags per school (S4-PLT-19). */
  flags: {
    title: string;
    lead: string;
    add: string;
    key: string;
    keyHint: string;
    name: string;
    description: string;
    defaultOn: string;
    create: string;
    cancel: string;
    onFor: (n: number, of: number) => string;
    byDefault: string;
    on: string;
    off: string;
    settings: Record<'default' | 'on' | 'off', string>;
    none: string;
    problems: { key: string; name: string };
    taken: string;
    failed: string;
    offline: string;
    saved: string;
    module: string;
  };
  /** Parents' DPDP data requests (S4-PLT-20). */
  dataRequests: {
    /** What the page explains, and its list (S4-WEB-48). */
    explainTitle: string;
    explain: Record<'access' | 'correct' | 'erase', string>;
    explainClock: string;
    dueSoon: string;
    refusedCount: string;
    averageDays: string;
    averageDaysValue: (n: number | null) => string;
    listSearch: string;
    kindAll: string;
    schoolAll: string;
    raisedFrom: string;
    raisedTo: string;
    colRaised: string;
    colSchool: string;
    colChild: string;
    colKind: string;
    colAskedBy: string;
    colDue: string;
    colStatus: string;
    view: string;
    daysLeft: (n: number) => string;
    daysOver: (n: number) => string;
    answeredIn: (n: number) => string;
    detailAsked: string;
    detailAnswer: string;
    noAnswerYet: string;
    timeline: (raised: string, due: string, closed: string | null) => string;
    platformTitle: string;
    platformLead: string;
    schoolTitle: string;
    schoolLead: string;
    kinds: Record<'access' | 'correct' | 'erase', string>;
    status: Record<'open' | 'in_progress' | 'done' | 'refused' | 'overdue', string>;
    counts: { open: string; overdue: string; done: string };
    about: (child: string) => string;
    by: (who: string) => string;
    due: (day: string) => string;
    closed: (day: string) => string;
    start: string;
    done: string;
    refuse: string;
    answer: string;
    answerHint: string;
    cancel: string;
    filters: Record<'open' | 'overdue' | 'closed' | 'all', string>;
    none: string;
    noMatch: string;
    problems: { answer: string };
    saved: string;
    stale: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** A school's campuses (owner, 2026-11-02). */
  campuses: {
    title: string;
    lead: string;
    add: string;
    formTitle: string;
    name: string;
    code: string;
    codeHint: string;
    address: string;
    stateCode: string;
    stateCodeHint: string;
    save: string;
    saving: string;
    cancel: string;
    edit: string;
    close: string;
    reopen: string;
    closed: string;
    open: string;
    students: string;
    staff: string;
    classes: string;
    count: (open: number, closed: number) => string;
    added: (name: string) => string;
    changed: (name: string) => string;
    closedSaid: (name: string) => string;
    reopenedSaid: (name: string) => string;
    problems: { name: string; code: string; state: string };
    taken: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** App versions across schools, and the floor that forces an update (S4-PLT-25). */
  appVersions: {
    title: string;
    lead: string;
    apps: Record<'parent' | 'student' | 'teacher' | 'learn', string>;
    devicesAll: string;
    belowAll: string;
    devices: string;
    active: string;
    newest: string;
    noFloor: string;
    floor: (build: number) => string;
    noDevices: string;
    older: string;
    buildTip: (build: string, devices: number, active: number) => string;
    retired: string;
    served: string;
    retiredLegend: string;
    setTitle: string;
    buildPlaceholder: string;
    storePlaceholder: string;
    set: string;
    saving: string;
    confirm: (n: number) => string;
    wouldStop: (devices: number, active: number) => string;
    stopsNone: string;
    saved: (app: string, build: number) => string;
    badBuild: string;
    badStore: string;
    mayNotChange: string;
    failedSave: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** New schools' setup checklist (S4-PLT-26). */
  onboarding: {
    title: string;
    lead: string;
    stuckCount: string;
    stuckHint: (days: number) => string;
    settingUp: string;
    settingUpHint: string;
    live: string;
    liveHint: string;
    median: string;
    medianHint: string;
    days: (n: number) => string;
    search: string;
    filters: Record<'all' | 'stuck' | 'setting_up' | 'live', string>;
    openedFrom: string;
    openedTo: string;
    noneMatch: string;
    demo: string;
    opened: (when: string, days: number) => string;
    stepsDone: (done: number, total: number) => string;
    steps: Record<'profile' | 'classes' | 'students' | 'staff' | 'fees' | 'parents_linked' | 'parents_active', string>;
    isLive: string;
    stuckAt: (step: string, days: number) => string;
    nextUp: (step: string, days: number) => string;
    emptyTitle: string;
    emptyBody: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Renewals and trial ends, with risk and outreach (S4-PLT-27). */
  renewals: {
    title: string;
    lead: string;
    periods: Record<'d30' | 'd90' | 'year' | 'custom', string>;
    from: string;
    to: string;
    buckets: Record<'lapsed' | 'd30' | 'd60' | 'd90' | 'later', string>;
    perYear: string;
    atRisk: string;
    ofTotal: (total: string) => string;
    search: string;
    riskFilter: Record<'all' | 'high' | 'medium' | 'low', string>;
    risk: Record<'high' | 'medium' | 'low', string>;
    noConcern: string;
    kinds: Record<'renewal' | 'trial_end', string>;
    noPlan: string;
    daysUntil: (n: number) => string;
    touched: (outcome: string, by: string, when: string, note: string) => string;
    untouched: string;
    remindedOn: (when: string) => string;
    outcomes: Record<'contacted' | 'committed' | 'at_risk' | 'lost' | 'note' | 'reminded', string>;
    logOutreach: string;
    remind: string;
    notePlaceholder: string;
    noteNeedsWords: string;
    remindHow: (school: string) => string;
    messagePlaceholder: string;
    sendRemind: string;
    save: string;
    saving: string;
    cancel: string;
    noneMatch: string;
    empty: string;
    wider: string;
    mayNotChange: string;
    failedSave: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** NPS: the quarter's question in a school's console, and the platform's view (S4-PLT-41). */
  nps: {
    question: string;
    questionHint: string;
    unlikely: string;
    likely: string;
    notNow: string;
    commentPlaceholder: string;
    mayContact: string;
    send: string;
    thanks: string;
    title: string;
    lead: string;
    period: string;
    months: (n: number) => string;
    kpi: Record<'all' | 'staff' | 'parents' | 'detractors', string>;
    answers: (n: number) => string;
    split: (promoters: number, passives: number, detractors: number) => string;
    noAnswers: string;
    toCall: (n: number) => string;
    trend: string;
    splitTitle: string;
    parts: Record<'promoters' | 'passives' | 'detractors', string>;
    bySchool: string;
    columns: Record<'all' | 'staff' | 'parents', string>;
    none: string;
    last: (when: string) => string;
    detractorsTitle: string;
    noDetractors: string;
    commentsTitle: string;
    noComments: string;
    audiences: Record<'staff' | 'parent', string>;
    callable: (name: string, phone: string) => string;
    noPhone: string;
    anonymous: string;
    empty: string;
    wider: string;
    failedSave: string;
    failed: string;
    offline: string;
    offlineRead: string;
    module: string;
  };
  /** Board templates and state holiday calendars (S4-PLT-38). */
  templates: {
    title: string;
    lead: string;
    kpi: Record<'boards' | 'classes' | 'subjects' | 'states', string>;
    kpiNote: { edited: (n: number) => string; states: (year: string) => string };
    board: string;
    boards: Record<'cbse' | 'icse' | 'state' | 'ib' | 'igcse' | 'other', string>;
    editedBy: (by: string) => string;
    builtIn: string;
    matrix: string;
    matrixHint: string;
    classCol: string;
    removeSubject: (code: string) => string;
    removeClass: (name: string) => string;
    newCode: string;
    newSubject: string;
    addSubject: string;
    newClass: string;
    addClass: string;
    grading: string;
    gradingName: string;
    band: string;
    from: string;
    to: string;
    point: string;
    passes: string;
    terms: string;
    termsNote: string;
    removeTerm: (term: string) => string;
    newTerm: string;
    addTerm: string;
    saved: string;
    unsaved: string;
    noChanges: string;
    undo: string;
    save: string;
    saving: string;
    holidays: (year: string) => string;
    state: string;
    holidaysFailed: string;
    national: string;
    removeHoliday: (title: string) => string;
    date: string;
    holidayTitle: string;
    addHoliday: string;
    applyTitle: string;
    applyLead: string;
    school: string;
    pickSchool: string;
    noSchools: string;
    nationalOnly: string;
    preview: string;
    apply: string;
    appliedHead: string;
    nothingToAdd: string;
    previewHead: (campuses: number) => string;
    classesLine: (add: number, kept: number) => string;
    subjectsLine: (add: number, kept: number) => string;
    linksLine: (n: number) => string;
    gradingAdd: (name: string) => string;
    gradingKept: string;
    holidaysLine: (add: number, kept: number) => string;
    termsNotApplied: (terms: string) => string;
    empty: string;
    reload: string;
    mayNotChange: string;
    mayNotApply: string;
    failedSave: string;
    failed: string;
    offline: string;
    offlineRead: string;
    module: string;
  };
  /** The sales pipeline: leads from enquiry to won (S4-PLT-37). */
  sales: {
    title: string;
    lead: string;
    views: Record<'board' | 'list', string>;
    add: string;
    addTitle: string;
    addLead: string;
    addSave: string;
    kpi: Record<'open' | 'trials' | 'winRate' | 'stale', string>;
    kpiNote: { open: (students: string) => string; trials: string; winRate: (won: number, lost: number) => string; stale: string };
    conversion: string;
    enquiryToWon: string;
    timeInStage: string;
    medianDays: (days: number, samples: number) => string;
    noMoves: string;
    search: string;
    owner: string;
    everyOwner: string;
    unowned: string;
    stageFilter: string;
    openOnly: string;
    all: string;
    stages: Record<'enquiry' | 'demo_booked' | 'demo_done' | 'trial' | 'won' | 'lost', string>;
    sources: Record<'website' | 'referral' | 'event' | 'call' | 'partner' | 'other', string>;
    boards: Record<'cbse' | 'icse' | 'state' | 'ib' | 'igcse' | 'other', string>;
    lostReasons: Record<'price' | 'timing' | 'competitor' | 'no_response' | 'not_a_fit' | 'other', string>;
    students: (n: number) => string;
    days: (n: number) => string;
    closedOn: (when: string) => string;
    noNextStep: string;
    noneHere: string;
    noneMatch: string;
    open: string;
    fields: Record<'schoolName' | 'city' | 'board' | 'students' | 'contactName' | 'contactPhone' | 'contactEmail' | 'source' | 'nextStep' | 'nextStepOn', string>;
    nextStepHint: string;
    problems: Record<'name' | 'students' | 'phone' | 'email', string>;
    staleBadge: string;
    trialSchool: string;
    contact: string;
    noContact: string;
    edit: string;
    saveChanges: string;
    moveTo: string;
    markLost: string;
    whyLost: string;
    notePlaceholder: string;
    trialHow: string;
    history: string;
    moved: (from: string, to: string) => string;
    added: string;
    saving: string;
    cancel: string;
    empty: string;
    mayNotChange: string;
    failedSave: string;
    failed: string;
    offlineRead: string;
    offline: string;
    module: string;
  };
  /** Moving every school to the next academic year (S4-PLT-28). */
  rollover: {
    title: string;
    lead: string;
    closing: (year: string) => string;
    moving: (year: string, next: string) => string;
    startsOn: (when: string) => string;
    countdown: (days: number) => string;
    childrenMoved: (moved: number, enrolled: number) => string;
    states: Record<'not_started' | 'classes_ready' | 'in_progress' | 'done' | 'no_students', string>;
    search: string;
    legend: { moved: (year: string) => string; waiting: (year: string) => string; unplaced: string };
    classesNext: (year: string) => string;
    sections: (n: number) => string;
    moved: string;
    waiting: string;
    unplaced: string;
    owing: (year: string) => string;
    barLabel: (moved: number, waiting: number, unplaced: number) => string;
    noneMatch: string;
    toolNote: string;
    empty: string;
    checkAgain: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** The platform's import centre (S4-PLT-29). */
  importCentre: {
    title: string;
    lead: string;
    step1: string;
    school: string;
    pickSchool: string;
    reasonPlaceholder: string;
    visitNote: string;
    reasonLabel: string;
    reasonShort: string;
    guideTitle: string;
    guideSteps: string[];
    requiredNote: string;
    templateFor: (school: string) => string;
    campusesAre: string;
    classesAre: (year: string) => string;
    noClassesYet: string;
    step2: string;
    kinds: Record<'students' | 'staff' | 'parents', string>;
    needsWho: string;
    chooseFile: string;
    chooseAnother: string;
    template: string;
    formats: string;
    emptyFile: string;
    unreadable: string;
    fileSummary: (name: string, rows: number) => string;
    unnamed: string;
    mapTo: (header: string) => string;
    ignore: string;
    fields: Record<
      'admissionNo' | 'fullName' | 'dateOfBirth' | 'gender' | 'campus' | 'className' | 'section' | 'employeeNo' | 'joinedOn' | 'category' | 'designation' | 'department' | 'phone' | 'email',
      string
    >;
    missingColumns: (fields: string) => string;
    preview: string;
    checking: string;
    importN: (n: number, kind: string, school: string) => string;
    importing: string;
    cleanPreview: (n: number) => string;
    problems: (n: number) => string;
    line: (n: number) => string;
    imported: (n: number, kind: string, school: string) => string;
    parentsLead: (school: string) => string;
    sendWelcome: string;
    giveAccess: string;
    parentsResult: (children: number, created: number, linked: number, existing: number, noPhone: number) => string;
    historyTitle: string;
    from: string;
    to: string;
    historyEmpty: string;
    historyFailed: string;
    createdOf: (created: number, rows: number) => string;
    mayNotImport: string;
    failedRun: string;
    noSchools: string;
    checkAgain: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Texts and WhatsApp per school against plan allowances (S4-PLT-30). */
  messageUsage: {
    title: string;
    lead: string;
    periods: Record<'month' | 'last' | 'quarter' | 'custom', string>;
    from: string;
    to: string;
    texts: string;
    whatsapp: string;
    push: string;
    failedMessages: string;
    schoolsOver: string;
    overage: string;
    basis: (days: number) => string;
    bySchool: string;
    noPlan: string;
    usedOf: (used: number, allowance: number) => string;
    usedUnlimited: (used: number) => string;
    overBy: (n: number) => string;
    allowancesTitle: string;
    allowancesLead: string;
    textsMonth: string;
    whatsappMonth: string;
    textRate: string;
    whatsappRate: string;
    unlimited: string;
    save: string;
    saving: string;
    saved: (plan: string) => string;
    badNumbers: string;
    mayNotChange: string;
    failedSave: string;
    empty: string;
    checkAgain: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Find a person across schools (S4-PLT-31). */
  findPerson: {
    title: string;
    lead: string;
    termPlaceholder: string;
    reasonPlaceholder: string;
    find: string;
    finding: string;
    rules: string;
    badTerm: string;
    needReason: string;
    found: (n: number, searched: string) => string;
    none: string;
    kinds: Record<'staff' | 'pupil' | 'other', string>;
    parentOf: (n: number) => string;
    noRoles: string;
    status: (s: string) => string;
    lastSignIn: (when: string) => string;
    neverSignedIn: string;
    audited: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Overdue platform invoices and their follow-up (S4-PLT-32). */
  overdue: {
    title: string;
    lead: string;
    cancel: string;
    owed: string;
    remindDue: string;
    proposed: string;
    policyTitle: string;
    policyBy: (who: string) => string;
    policyDefault: string;
    remindAfter: string;
    remindEvery: string;
    suspendAfter: string;
    auto: string;
    neverSuspends: string;
    wholeDays: string;
    suspendAfterRemind: string;
    save: string;
    saving: string;
    noneOwed: string;
    invoicesCount: (n: number) => string;
    daysLate: (n: number) => string;
    lastReminded: (when: string, automatic: boolean) => string;
    neverReminded: string;
    states: Record<'grace' | 'remind_due' | 'reminded' | 'propose_suspension' | 'snoozed' | 'suspended', string>;
    snoozedUntil: (when: string, note: string) => string;
    remind: string;
    snooze: string;
    suspend: string;
    remindHow: (school: string) => string;
    messagePlaceholder: string;
    sendRemind: string;
    snoozeFor: string;
    daysWord: string;
    snoozePlaceholder: string;
    snoozeDays: string;
    snoozeWhy: string;
    suspendWarn: (school: string) => string;
    suspendPlaceholder: string;
    suspendWhy: string;
    confirmSuspend: (school: string) => string;
    mayNotChange: string;
    failedSave: string;
    failed: string;
    offline: string;
    module: string;
  };
  /** Support response times and satisfaction (S4-PLT-33). */
  supportTimes: {
    title: string;
    lead: string;
    periods: Record<'week' | 'month' | 'quarter' | 'custom', string>;
    from: string;
    to: string;
    tickets: string;
    answeredResolved: (answered: number, resolved: number) => string;
    firstReply: string;
    p90: (v: string) => string;
    replyOnTarget: string;
    ofAnswered: string;
    resolve: string;
    median: string;
    resolveOnTarget: string;
    ofResolved: string;
    satisfaction: string;
    ratingsCount: (n: number) => string;
    breachesTitle: (n: number) => string;
    noBreaches: string;
    priorities: Record<'urgent' | 'normal' | 'low', string>;
    noReplyOver: (v: string) => string;
    unresolvedOver: (v: string) => string;
    unassigned: string;
    byOperator: string;
    noTickets: string;
    ticketsN: (n: number) => string;
    resolvedN: (n: number) => string;
    ratingsTitle: string;
    noRatings: string;
    starsTip: (stars: number, n: number) => string;
    targetsTitle: string;
    targetsLead: string;
    replyWithin: string;
    resolveWithin: string;
    timeHint: string;
    badTime: string;
    resolveAfterReply: (priority: string) => string;
    save: string;
    saving: string;
    mayNotChange: string;
    failedSave: string;
    failed: string;
    offline: string;
    module: string;
  };
  planModules: {
    selectedCount: (n: number, of: number) => string;
    groupCount: (n: number, of: number) => string;
    selectAll: string;
    clearAll: string;
    selectGroup: string;
    clearGroup: string;
    groups: Record<'people' | 'academics' | 'learning' | 'money' | 'operations' | 'community' | 'admin' | 'other', string>;
    items: Record<string, { name: string; text: string }>;
  };
  dash: {
    asAt: (date: string) => string;
    today: string;
    failed: string;
    attendanceTitle: (days: number) => string;
    noRegisters: string;
    notYours: string;
    notBought: string;
    notBuilt: (item: string) => string;
    /** The hero, the panels and the quick actions. S1-WEB-25. */
    welcomeBack: string;
    tagline: string;
    welcomeName: (name: string) => string;
    yearLabel: (year: string) => string;
    waitingClear: string;
    waitingLeave: (name: string, days: number) => string;
    waitingPayroll: (period: string) => string;
    waitingLeaveKind: string;
    waitingPayrollKind: string;
    badgePending: string;
    badgeDraft: string;
    review: string;
    feeTitle: string;
    feeCollected: string;
    feeBilled: string;
    feeOutstanding: string;
    feeInvoices: (n: number) => string;
    eventsTitle: string;
    noticesTitle: string;
    admissionsTitle: string;
    admissionsConversion: string;
    admissionsNone: string;
    attendanceSeries: string;
    panelUnavailable: string;
    panelRetry: string;
    openAll: string;
    quote: string;
    liveAttendance: string;
    markAttendance: string;
    noRegistersLead: string;
    quickActions: string;
    addStudent: string;
    addStudentWhy: string;
    addStaff: string;
    addStaffWhy: string;
    generateReport: string;
    generateReportWhy: string;
    schoolSettings: string;
    schoolSettingsWhy: string;
    announcements: string;
    noAnnouncements: string;
    noAnnouncementsLead: string;
    createAnnouncement: string;
    viewAll: string;
    recentActivity: string;
    noActivity: string;
    noActivityLead: string;
    /** Attendance with no register taken today, and the last day that was. S1-WEB-40. */
    notMarkedToday: (lastMarked: string | null) => string;
    /** A panel nobody has built, when the API names no item for it. */
    notYet: string;
    /** Recent activity, from the audit trail. S1-WEB-40. */
    activityFailed: string;
    activityOffline: string;
    activityRefresh: string;
    activityOpen: (what: string, who: string) => string;
    someone: string;
  };
  register: {
    title: string;
    everyone: string;
    classLabel: string;
    present: (n: number) => string;
    absent: (n: number) => string;
    late: (n: number) => string;
    submit: string;
    sent: string;
    waiting: (count: number) => string;
    nobodyHere: string;
    openStudents: string;
    failed: string;
    statePresent: string;
    stateAbsent: string;
    stateLate: string;
    colStudent: string;
    colMark: string;
    search: string;
    showing: string;
    everybody: string;
    /** The three marks as words, keyed by the state. */
    stateName: Record<string, string>;
    showEveryone: string;
    /** The header and the four tiles. S1-WEB-27. */
    lead: string;
    take: string;
    presentLabel: string;
    absentLabel: string;
    lateLabel: string;
    totalLabel: string;
    rateNote: (rate: number) => string;
    ofRoll: (percent: number) => string;
    forSelection: string;
    colAdmission: string;
    colClass: string;
    colStatus: string;
    colRemarks: string;
    notPlaced: string;
    addRemark: string;
    remarkFor: (name: string) => string;
    remarkSaved: string;
    /** The remark's own save, said out loud. S1-WEB-26. */
    remarkSaving: string;
    remarkFailed: string;
    remarkRetry: string;
    /** A remark for a child with no mark yet, waiting for the register. S1-API-21. */
    remarkHeld: string;
    /** What is already on file for the day, under the heading. */
    dayNotTaken: string;
    dayRecorded: (marked: number, of: number) => string;
    marksUnread: string;
    noneMatch: string;
    sendingAll: (n: number) => string;
  };
  audit: {
    title: string;
    lead: string;
    exportTitle: string;
    exportLead: string;
    exportAction: string;
    exportStarted: string;
    kind: string;
    everything: string;
    kindStudents: string;
    kindAttendance: string;
    kindPeople: string;
    kindRoles: string;
    colWhat: string;
    colWhen: string;
    colWho: string;
    showOlder: string;
    nothingYet: string;
    noMatch: string;
    clearFilters: string;
    failed: string;
    close: string;
    reasonGiven: string;
    noValues: string;
    noReader: string;
    nothingRecorded: string;
    colField: string;
    colBefore: string;
    colAfter: string;
    empty: string;
    hidden: (fields: string, plural: boolean) => string;
    impersonated: string;
    system: string;
    dateFrom: string;
    dateTo: string;
    today: string;
    last7: string;
    last30: string;
    rangeLabel: string;
    previous: string;
    next: string;
    page: (n: number) => string;
    rowsPerPage: string;
    download: string;
    downloading: string;
    downloadFailed: string;
    downloadOffline: string;
  };
  roles: {
    title: string;
    /** The four levels in words (owner, 2026-11-12: the letters N R W A said nothing). */
    levels: Record<'N' | 'R' | 'W' | 'A', string>;
    levelHints: Record<'N' | 'R' | 'W' | 'A', string>;
    legendTitle: string;
    legendHidden: string;
    lead: string;
    /** How far approve rights go until chains exist (S4-API-92). */
    approvals: string;
    heldByNobody: string;
    heldBy: (count: number) => string;
    opensNothing: string;
    without: (fields: string) => string;
    edit: (role: string) => string;
    affects: (count: number) => string;
    affectsNobody: string;
    colModule: string;
    colLevel: string;
    colHidden: string;
    why: string;
    whyPlaceholder: string;
    save: string;
    saving: string;
    cancel: string;
    noRoles: string;
    askPresets: string;
    failed: string;
  };
  /** Smart LMS: the content library and the classroom channel (S3-WEB-03). */
  lms: {
    title: string;
    lead: string;
    library: string;
    tabsLabel: string;
    tabs: { all: string; network: string; school: string; premium: string };
    search: string;
    kinds: { video: string; notes: string; question_bank: string; pack: string; checkpoint: string; text: string; quiz: string; assignment: string };
    visibility: { school: string; network: string; premium: string };
    aiNotes: string;
    awaitingReview: string;
    turnedDown: string;
    minutes: (n: number) => string;
    libraryFailed: string;
    libraryOffline: string;
    libraryModule: string;
    libraryEmpty: string;
    libraryEmptyLead: string;
    tabEmpty: (tab: string) => string;
    searchEmpty: (q: string) => string;
    showAll: string;
    refresh: string;
    shown: (from: number, to: number, total: number) => string;
    previous: string;
    next: string;
    channel: string;
    channelPick: string;
    channelKinds: { section: string; group: string; announcement: string; direct: string };
    members: (n: number) => string;
    noChannels: string;
    noChannelsLead: string;
    channelFailed: string;
    channelOffline: string;
    noMessages: string;
    placeholder: (name: string) => string;
    messageLabel: string;
    send: string;
    sending: string;
    queued: string;
    held: (time: string) => string;
    withdrawn: (reason: string) => string;
    withdrawnText: string;
    withdrawnHidden: string;
    withdraw: string;
    withdrawReason: string;
    withdrawPlaceholder: string;
    withdrawConfirm: string;
    cancel: string;
    pendingModerator: string;
    archived: string;
    observer: string;
    notSent: (why: string) => string;
    notSentPlain: string;
    rules: string;
    quick: readonly string[];
    earlier: string;
    replyingTo: (name: string) => string;
    you: string;
    unread: (n: number) => string;
  };
  /** Doubts and study groups, teacher-moderated (S3-WEB-05). */
  doubts: {
    title: string;
    lead: string;
    filtersLabel: string;
    filters: { open: string; answered: string; escalated: string };
    listLabel: string;
    replies: (n: number) => string;
    classmate: string;
    teacher: string;
    answerPlaceholder: string;
    answerNote: (channel: string) => string;
    noDoubts: string;
    noDoubtsLead: string;
    noneOpen: string;
    noneAnswered: string;
    noneEscalated: string;
    seeAnswered: string;
    seeOpen: string;
    refresh: string;
    failed: string;
    offline: string;
    module: string;
    escalated: string;
    needsTeacher: string;
    needsTeacherLead: string;
    takeOn: string;
    takingOn: string;
    groups: string;
    groupsLead: string;
    noGroups: string;
    newGroup: string;
    groupName: string;
    groupNamePlaceholder: string;
    groupTopic: string;
    groupTopicPlaceholder: string;
    create: string;
    cancel: string;
    archive: string;
    states: { open: string; pending_moderator: string; archived: string };
    moderatedBy: (name: string) => string;
    requestedBy: string;
    refused: (why: string) => string;
    refusedPlain: string;
    pick: string;
  };
  /** App logins for guardians and staff, made from their records (S3-API-13). */
  appAccess: {
    title: string;
    lead: string;
    module: string;
    loadFailed: string;
    offline: string;
    none: string;
    noneLead: string;
    add: string;
    name: string;
    phone: string;
    phoneHint: string;
    relationship: string;
    primary: string;
    sendWelcome: string;
    prefilled: string;
    save: string;
    saving: string;
    cancel: string;
    status: { invited: string; signed_in: string; disabled: string };
    primaryTag: string;
    noParentRole: string;
    lastSignIn: (when: string) => string;
    resend: string;
    resending: string;
    remove: string;
    removeConfirm: (name: string) => string;
    removing: string;
    welcome: {
      sent: string;
      failed: (why: string) => string;
      not_sent: (why: string) => string;
      skipped: string;
    };
    granted: (name: string) => string;
    removed: (name: string) => string;
    revoked: string;
    refused: (why: string) => string;
    refusedPlain: string;
    bulk: string;
    bulkTitle: string;
    bulkLead: (scope: string) => string;
    bulkSchool: string;
    bulkWelcome: string;
    bulkRun: string;
    bulkRunning: string;
    bulkResult: (r: {
      students: number;
      created: number;
      linked: number;
      existing: number;
      skippedNoPhone: number;
      skippedDisabled: number;
      welcomed: number;
    }) => string;
    close: string;
    staffTitle: string;
    staffLead: (name: string) => string;
    staffNone: string;
    staffCurrent: (phone: string) => string;
    staffSave: string;
    staffSaved: (phone: string) => string;
    staffLoadFailed: string;
    staffModule: string;
    staffSet: string;
  };
  /** Courses and their moderated discussions (S3-WEB-08). */
  gst: {
    title: string;
    lead: string;
    module: string;
    schoolTitle: string;
    schoolLead: string;
    gstin: string;
    gstinHint: string;
    state: string;
    stateHint: string;
    stateNone: string;
    stateFrom: (code: string, name: string) => string;
    save: string;
    saving: string;
    saved: string;
    notRegistered: string;
    campusesTitle: string;
    campusesLead: string;
    campus: string;
    registration: string;
    covers: string;
    canInvoice: string;
    cannotInvoice: string;
    schoolsOwn: string;
    ownRegistration: string;
    edit: string;
    cancel: string;
    useSchools: string;
    readOnly: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    saveFailed: string;
    empty: string;
    emptyLead: string;
    refresh: string;
    problems: {
      length: (n: number) => string;
      shape: string;
      state: (code: string) => string;
      check: string;
    };
  };
  /** Library and inventory: catalogue, issue and return, overdue fines, non-book stock (S4-WEB-03). */
  library: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    empty: string;
    emptyLead: string;
    stats: { titles: string; onLoan: string; overdue: string; accruing: string; owed: string };
    finesNote: string;
    searchLabel: string;
    searchPlaceholder: string;
    noMatches: (query: string) => string;
    catalogue: string;
    copies: (available: number, total: number) => string;
    standing: { available: string; allOut: string; none: string };
    issue: string;
    issueTitle: (title: string) => string;
    copyLabel: string;
    pupilLabel: string;
    pupilPlaceholder: string;
    noPupils: string;
    searchingPupils: string;
    staffLabel: string;
    staffPlaceholder: string;
    noStaff: string;
    staffDenied: string;
    borrowerKind: string;
    confirmIssue: string;
    issuing: string;
    issued: (name: string, due: string) => string;
    cancel: string;
    loansHeading: string;
    filters: { open: string; overdue: string; owed: string; returned: string; all: string };
    noLoans: string;
    filteredLoans: string;
    dueOn: (day: string) => string;
    lateBy: (days: number) => string;
    returnedOn: (day: string) => string;
    lostOn: (day: string) => string;
    returnBook: string;
    returning: string;
    markLost: string;
    lostAsk: (title: string) => string;
    confirmLost: string;
    keep: string;
    returnedDone: (title: string) => string;
    lostDone: (title: string) => string;
    fineSoFar: (amount: string) => string;
    fineDue: (amount: string) => string;
    fineSettled: (amount: string) => string;
    fineWaived: (amount: string, why: string) => string;
    settle: string;
    settling: string;
    waive: string;
    waiveReason: string;
    waiveConfirm: string;
    waiving: string;
    movedToInventory: string;
    actionFailed: string;
  };
  /** Inventory: stock, receive, issue and return, reorder alerts, suppliers (S4-WEB-36). */
  inventory: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    empty: string;
    emptyLead: string;
    actionFailed: string;
    cancel: string;
    saving: string;
    campus: string;
    pickCampus: string;
    stats: { items: string; lowStock: string; out: string; writtenOff: string; overdue: string };
    statNotes: {
      items: string;
      lowStock: string;
      out: string;
      writtenOff: (lostOrDamaged: number) => string;
      overdue: string;
    };
    tabs: { label: string; stock: string; issued: string; reorder: string; suppliers: string; movements: string };
    actions: {
      addItem: string;
      receive: string;
      issue: string;
      edit: string;
      writeOff: string;
      correct: string;
      returnIt: string;
      addSupplier: string;
      rowActions: (name: string) => string;
    };
    kinds: { consumable: string; returnable: string };
    stock: {
      searchPlaceholder: string;
      categoryLabel: string;
      anyCategory: string;
      kindLabel: string;
      anyKind: string;
      lowOnly: string;
      tableLabel: string;
      cols: { name: string; category: string; kind: string; unit: string; onHand: string; out: string; reorder: string; status: string };
      low: string;
      ok: string;
      outOfUse: string;
      noMatches: string;
      noItems: string;
    };
    issued: {
      filters: { held: string; overdue: string; all: string };
      tableLabel: string;
      cols: { holder: string; item: string; qty: string; issuedOn: string; due: string; state: string };
      holderKinds: { student: string; staff: string; room: string };
      stillOut: (outstanding: number, qty: number) => string;
      dueOn: (day: string) => string;
      lateBy: (days: number) => string;
      forGood: string;
      held: string;
      closed: string;
      none: string;
    };
    reorder: {
      lead: string;
      tableLabel: string;
      cols: { item: string; campus: string; onHand: string; level: string; shortBy: string };
      none: string;
    };
    suppliers: {
      tableLabel: string;
      cols: { name: string; phone: string; email: string; gstin: string; status: string };
      active: string;
      outOfUse: string;
      none: string;
    };
    movements: {
      tableLabel: string;
      cols: { date: string; item: string; kind: string; qty: string; by: string; detail: string };
      kinds: {
        received: string;
        issued: string;
        returned: string;
        lost: string;
        damaged: string;
        written_off: string;
        corrected: string;
      };
      none: string;
      previous: string;
      next: string;
      page: (n: number) => string;
      rowsPerPage: string;
      bill: (ref: string) => string;
      from: (supplier: string) => string;
      cost: (each: string) => string;
    };
    itemDialog: {
      addTitle: string;
      editTitle: string;
      addLead: string;
      editLead: string;
      name: string;
      category: string;
      categoryHint: string;
      unit: string;
      unitHint: string;
      kind: string;
      kindHint: string;
      kindFixed: string;
      reorderLevel: string;
      reorderHint: string;
      inUse: string;
      save: string;
      added: (name: string) => string;
      saved: (name: string) => string;
    };
    receiveDialog: {
      title: string;
      lead: string;
      item: string;
      qty: string;
      supplier: string;
      noSupplier: string;
      billRef: string;
      unitCost: string;
      unitCostHint: string;
      date: string;
      pickDate: string;
      save: string;
      done: (qty: number, name: string) => string;
    };
    issueDialog: {
      title: string;
      lead: string;
      item: string;
      onShelf: (n: number, unit: string) => string;
      qty: string;
      issueTo: string;
      pupil: string;
      staff: string;
      room: string;
      pupilPlaceholder: string;
      staffPlaceholder: string;
      roomPlaceholder: string;
      noPupils: string;
      noStaff: string;
      searching: string;
      staffDenied: string;
      dueOn: string;
      dueHintReturnable: string;
      dueHintConsumable: string;
      pickDate: string;
      note: string;
      save: string;
      done: (qty: number, name: string, holder: string) => string;
    };
    returnDialog: {
      title: string;
      lead: (holder: string, item: string) => string;
      stillOut: (n: number) => string;
      returned: string;
      lost: string;
      damaged: string;
      reason: string;
      reasonHint: string;
      noCharge: string;
      save: string;
      done: (item: string) => string;
      problems: { none: string; tooMany: (n: number) => string; needsReason: string; invalid: string };
    };
    writeOffDialog: {
      title: string;
      lead: (name: string, onHand: number) => string;
      qty: string;
      reason: string;
      reasonHint: string;
      save: string;
      done: (qty: number, name: string) => string;
    };
    correctDialog: {
      title: string;
      lead: (name: string, onHand: number) => string;
      counted: string;
      countedHint: string;
      reason: string;
      reasonHint: string;
      save: string;
      done: (name: string) => string;
    };
    supplierDialog: {
      addTitle: string;
      editTitle: string;
      lead: string;
      name: string;
      phone: string;
      email: string;
      gstin: string;
      gstinHint: string;
      address: string;
      notes: string;
      inUse: string;
      save: string;
      added: (name: string) => string;
      saved: (name: string) => string;
    };
    needs: {
      campus: string;
      name: string;
      item: string;
      qty: string;
      cost: string;
      holder: string;
      due: string;
      reason: string;
      count: string;
      level: string;
    };
  };
  /** Events and the calendar: publish to the parent and student apps (S4-WEB-05). */
  /** Calendars and schedules: the date picker, day panel and timetable cells (S4-WEB-27). */
  calendarsUi: {
    pickDate: string;
    clearDate: string;
    dayPanel: string;
    pickDay: string;
    nothingOnDay: string;
    addOnDay: string;
    legend: { event: string; holiday: string; closure: string; exam: string };
    daysOff: string;
    forWhom: (who: string) => string;
    moreChips: (n: number) => string;
    tt: {
      allSectionsHint: string;
      drillDown: (label: string) => string;
      lessonsInCell: (n: number) => string;
      statLessons: string;
      statSections: string;
      statTeachers: string;
      statGaps: string;
      sectionsNote: string;
      teachersNote: string;
      gapsNote: string;
      lessonsNote: string;
      subjectLegend: string;
    };
  };
  events: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    empty: string;
    emptyLead: string;
    campus: string;
    allCampuses: string;
    previousMonth: string;
    nextMonth: string;
    thisMonth: string;
    weekdays: string[];
    gridLabel: string;
    moreOnDay: (n: number) => string;
    newEvent: string;
    addHoliday: string;
    /** Somebody with attendance but no events: the holidays are shown, the events are not (S4-WEB-90). */
    eventsHidden: string;
    tally: { published: string; draft: string; cancelled: string; holidays: string };
    status: { draft: string; published: string; cancelled: string };
    agenda: string;
    noneThisMonth: string;
    closedDay: string;
    holidayKinds: { holiday: string; non_working: string; exam: string; event: string };
    allDay: string;
    wholeCampus: string;
    audience: { campus: string; class: string; section: string };
    audienceFor: (who: string) => string;
    locationAt: (where: string) => string;
    dateRange: (from: string, to: string) => string;
    form: {
      newTitle: string;
      editTitle: string;
      eventTitle: string;
      description: string;
      location: string;
      campus: string;
      startsOn: string;
      endsOn: string;
      endsHint: string;
      startsAt: string;
      endsAt: string;
      timesHint: string;
      audience: string;
      classLabel: string;
      sectionLabel: string;
      pickClass: string;
      pickSection: string;
      noClasses: string;
      createDraft: string;
      save: string;
      saving: string;
      cancel: string;
      saveFailed: string;
    };
    holidayForm: {
      title: string;
      lead: string;
      kind: string;
      name: string;
      add: string;
      adding: string;
      added: (title: string) => string;
      failed: string;
      editTitle: string;
      editLead: string;
      save: string;
      saving: string;
      saved: (title: string) => string;
      saveFailed: string;
      editLabel: (title: string) => string;
      removeLabel: (title: string) => string;
      removeTitle: string;
      removeAsk: (title: string) => string;
      remove: string;
      removing: string;
      removeKeep: string;
      removed: (title: string) => string;
      removeFailed: string;
    };
    edit: string;
    publish: string;
    publishing: string;
    publishAsk: (title: string, who: string) => string;
    publishNote: string;
    publishConfirm: string;
    keep: string;
    published: (title: string) => string;
    cancelEvent: string;
    cancelAsk: (title: string, published: boolean) => string;
    cancelReason: string;
    cancelConfirm: string;
    cancelling: string;
    cancelledDone: (title: string) => string;
    calledOff: (reason: string) => string;
    saved: (title: string) => string;
    actionFailed: string;
    problems: {
      title: string;
      campus: string;
      start: string;
      end: string;
      order: string;
      span: string;
      times: string;
      timeOrder: string;
      audience: string;
    };
  };
  /** Teacher appraisal: ERP evidence, five competencies, self-review and acknowledgement (S4-WEB-07). */
  appraisal: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    actionFailed: string;
    cancel: string;
    saving: string;
    hrNotice: string;
    noAi: string;
    empty: string;
    emptyLead: string;
    list: {
      heading: string;
      mine: string;
      status: { open: string; finalised: string };
      scored: (n: number) => string;
      overall: (score: number) => string;
      selfReviewed: string;
      acknowledged: string;
      open: string;
      period: (from: string, to: string) => string;
      appraiser: (name: string) => string;
    };
    opening: {
      heading: string;
      teacher: string;
      pickTeacher: string;
      appraiser: string;
      pickAppraiser: string;
      titleLabel: string;
      from: string;
      to: string;
      submit: string;
      opened: (name: string) => string;
      noLogin: string;
    };
    detail: {
      back: string;
      loading: string;
      notYours: string;
      evidenceHeading: string;
      evidenceLead: string;
      evidenceUnlinked: string;
      frozen: string;
      live: string;
      computedAt: (when: string) => string;
      source: string;
      ratio: (count: number, of: number) => string;
      nothingToMeasure: string;
      unattributed: (n: number) => string;
      competenciesHeading: string;
      score: string;
      scoreOf: (n: number) => string;
      comment: string;
      saveScore: string;
      saved: (what: string) => string;
      notScored: string;
      scoredBy: (name: string) => string;
      selfHeading: string;
      selfLead: string;
      selfPlaceholder: string;
      selfSave: string;
      selfSaved: string;
      selfNone: string;
      summaryHeading: string;
      summaryLabel: string;
      finalise: string;
      finaliseNeeds: string;
      finalised: (name: string) => string;
      locked: string;
      acknowledgeHeading: string;
      acknowledgeLead: string;
      acknowledgeNote: string;
      acknowledge: string;
      acknowledgedOn: (when: string) => string;
      overall: string;
      meanSoFar: (score: number) => string;
    };
    evidence: {
      attendance_on_time: string;
      homework_set: string;
      homework_checked: string;
      marks_on_time: string;
    };
    competency: {
      subject_knowledge: { name: string; hint: string };
      lesson_delivery: { name: string; hint: string };
      assessment_feedback: { name: string; hint: string };
      student_care: { name: string; hint: string };
      professionalism: { name: string; hint: string };
    };
  };
  /** Consolidated finance: the group P&L per campus and consolidated, by month (S4-GRP-02). */
  groupFinance: {
    title: string; lead: string; module: string; loading: string; offline: string; failed: string; badPeriod: string;
    noCampuses: string; nothingInPeriod: string; reload: string; widen: string; periodLabel: string; scopeLabel: string;
    consolidated: string; exportCsv: string; exporting: string; exportFailed: string;
    span: (months: number) => string; period: (from: string, to: string) => string;
    consolidatedOver: (campuses: number) => string; oneCampus: string;
    kpis: { income: string; expenses: string; net: string; owed: string };
    groupPnl: string; campusPnl: string; pnlNote: string; periodTotal: string;
    columns: { line: string; campus: string };
    sections: { income: string; expense: string; restricted_funds: string };
    lines: {
      fees_collected: string; course_sales: string; other_income: string; payroll: string;
      platform_commission: string; other_expenses: string; donations_campaign: string; donations_general: string;
    };
    totalIncome: string; totalExpenses: string; net: string; notRecorded: string; byCampus: string;
    ageingTitle: string; asOf: (day: string) => string; noBills: string; owedTotal: string;
    buckets: { notDuePaise: string; days1To30Paise: string; days31To60Paise: string; days61To90Paise: string; over90Paise: string };
    noEliminations: string; eliminationsApplied: string; notRecordedNote: string; restrictedNote: string;
  };
  /** Group benchmarking: campuses side by side by metric, small cells withheld (S4-GRP-01). */
  groupBenchmark: {
    title: string; lead: string; module: string; loading: string; offline: string; failed: string; badPeriod: string;
    noCampuses: string; nothingInPeriod: string; reload: string; widen: string; metricLabel: string; periodLabel: string;
    metrics: { attendance: string; feeCollection: string; marksAverage: string };
    span: (months: number) => string; byCampus: (metric: string) => string;
    groupFigure: (value: string, campuses: number) => string; groupWithheld: string;
    period: (from: string, to: string) => string; vsGroup: (delta: string) => string;
    tooFew: (minimum: number) => string; noData: string;
    columns: { campus: string; pupils: string };
    suppression: (minimum: number) => string;
  };
  /** Fee-default risk: reasons, channel and time, confirm or reject each reminder (S4-WEB-10). */
  feeRisk: {
    title: string; lead: string; module: string; loading: string; offline: string; offlineWrite: string; failed: string;
    notAllowed: string; serviceDown: string; actionFailed: string; empty: string;
    run: string; running: string; runResult: (asked: number, proposed: number, replayed: number, limit: number) => string;
    count: (n: number) => string; invoice: (n: string) => string; due: (d: string) => string;
    bands: { low: string; medium: string; high: string };
    score: (n: number) => string; points: (n: string) => string; total: string;
    reasonsHeading: string; noReasons: string; recipientsHeading: string; guardian: string;
    channels: { push: string; whatsapp: string; sms: string };
    optedOut: string; nobodyReachable: string; sendAfter: (when: string) => string; sendAnytime: string;
    expiresOn: (d: string) => string; expired: string; stale: string; refresh: string;
    nothingSent: string; confirm: string; reject: string; rejectReason: string; reasonRequired: string; rejectSend: string;
    cancel: string; saving: string; confirmed: (name: string) => string; rejected: (name: string) => string;
  };
  /** Answer-sheet scans and the review queue of what Claude read from them (S4-WEB-18). */
  sheets: {
    title: string;
    lead: string;
    module: string;
    examLabel: string;
    paperLabel: string;
    sectionLabel: string;
    allSections: string;
    pickExam: string;
    pickPaper: string;
    noExams: string;
    noPapers: string;
    noSignedOff: string;
    loadFailed: string;
    loadOffline: string;
    offlineBanner: string;
    noWrite: string;
    addonOffTitle: string;
    uploadTitle: string;
    uploadLead: string;
    noPupils: string;
    chooseScan: string;
    replaceScan: string;
    scanFor: (name: string) => string;
    progress: (done: number, total: number) => string;
    status: Record<'waiting' | 'uploading' | 'uploaded' | 'failed' | 'read' | 'skipped', string>;
    readAll: string;
    reading: string;
    readLead: string;
    readNothing: string;
    readDone: (read: number, skipped: number) => string;
    remaining: (n: number) => string;
    skippedTitle: string;
    queueTitle: string;
    queueCounts: (open: number, flagged: number, unread: number) => string;
    queueEmpty: string;
    queueEmptyHint: string;
    refresh: string;
    flagged: string;
    clear: string;
    confidence: (pct: number) => string;
    readBy: (model: string) => string;
    scanLoading: string;
    scanFailed: string;
    scanNone: string;
    scanPdf: string;
    regionOn: (question: string, page: number) => string;
    noRegion: string;
    questionN: (n: string) => string;
    aiMark: (marks: string) => string;
    yourMark: string;
    outOf: (max: number) => string;
    unreadMark: string;
    needsCheck: string;
    markMissing: string;
    markInvalid: (max: number) => string;
    totalTitle: string;
    writtenTotal: (n: number) => string;
    questionsSum: (n: number) => string;
    mismatch: (written: number, sum: number) => string;
    agrees: string;
    noWritten: string;
    confirm: string;
    confirming: string;
    confirmed: string;
    confirmBlocked: string;
    reject: string;
    rejectTitle: string;
    reasonLabel: string;
    reasonRequired: string;
    rejectSend: string;
    cancel: string;
    rejected: string;
    consentLink: string;
    refusals: Record<
      | 'noConsent'
      | 'consentWithdrawn'
      | 'addonOff'
      | 'capReached'
      | 'modelFailed'
      | 'stale'
      | 'expired'
      | 'notSignedOff'
      | 'notInClass'
      | 'tooLarge'
      | 'unsupported'
      | 'alreadyConfirmed'
      | 'permission'
      | 'offline'
      | 'plain',
      string
    >;
    studio: { value: string; note: string; link: string };
  };
  /** Parental consent evidence: the gap list, a pupil's history, record a grant or a withdrawal (S4-WEB-11). */
  consent: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    actionFailed: string;
    cancel: string;
    saving: string;
    purposes: Record<string, string>;
    purposeTabs: string;
    classFilter: string;
    allClasses: string;
    registerHeading: (purpose: string) => string;
    registerCount: (total: number) => string;
    stateFilter: string;
    stateFilters: Record<string, string>;
    search: string;
    classOption: (label: string, missing: number) => string;
    noGaps: (purpose: string) => string;
    noMatches: string;
    colPupil: string;
    colAdmission: string;
    colClass: string;
    colGuardian: string;
    colState: string;
    noGuardian: string;
    stateNone: string;
    stateGranted: (since: string) => string;
    stateWithdrawn: (since: string) => string;
    open: (name: string) => string;
    tickPage: string;
    tickPupil: (name: string) => string;
    ticked: (n: number) => string;
    tickLimit: string;
    clearTicks: string;
    bulkStart: (n: number) => string;
    bulkTitle: (n: number, purpose: string) => string;
    bulkLead: string;
    bulkWho: (first: string[], n: number) => string;
    bulkNoGuardian: (n: number) => string;
    bulkEvidenceHint: string;
    bulkRecord: (n: number) => string;
    bulkDone: (n: number) => string;
    bulkReplayed: (n: number) => string;
    bulkSkipped: (n: number) => string;
    skipReasons: Record<string, string>;
    unknownPupil: string;
    done: string;
    back: string;
    pupilFailed: string;
    pupilLoading: string;
    standing: string;
    states: Record<string, string>;
    historyHeading: string;
    historyEmpty: string;
    recordGranted: string;
    recordWithdrawn: string;
    recordLine: (by: string, relationship: string) => string;
    recordMeta: (method: string, evidence: string, notice: string, recordedBy: string) => string;
    noEvidence: string;
    methods: Record<string, string>;
    grantHeading: string;
    grantLead: string;
    purpose: string;
    guardian: string;
    relationship: string;
    method: string;
    evidence: string;
    evidenceHint: string;
    notice: string;
    noticeHint: string;
    date: string;
    dateHint: string;
    note: string;
    recordGrant: string;
    granted: (name: string, purpose: string) => string;
    withdrawHeading: string;
    withdrawLead: string;
    withdrawStart: string;
    confirmTitle: (purpose: string) => string;
    confirmBody: string;
    confirmAction: string;
    withdrawn: (name: string, purpose: string) => string;
    required: string;
    badDate: string;
    refused: string;
    conflict: string;
    notAllowed: string;
  };
  /** Facilities and hostel: the bed grid, maintenance jobs and bookable spaces (S4-WEB-04). */
  alumni: {
    title: string;
    lead: string;
    module: string;
    alumniModule: string;
    donationsModule: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    actionFailed: string;
    cancel: string;
    saving: string;
    campus: string;
    tabs: { giving: string; register: string };
    giving: {
      empty: string;
      emptyLead: string;
      stats: { raised: string; donors: string; campaigns: string; pending: string };
      footnote: string;
      campaigns: string;
      noCampaigns: string;
      of: (goal: string) => string;
      donors: (n: number) => string;
      daysLeft: (n: number) => string;
      noEnd: string;
      closed: string;
      closeCampaign: string;
      campaignClosed: (name: string) => string;
      addCampaign: string;
      campaignName: string;
      purpose: string;
      goal: string;
      startsOn: string;
      endsOn: string;
      donationType: string;
      types: { corpus: string; specific_grant: string; others: string };
      saveCampaign: string;
      campaignAdded: (name: string) => string;
      recent: string;
      noDonations: string;
      status: { pending: string; received: string; failed: string; refunded: string };
      modes: { online: string; cash: string; cheque: string; bank_transfer: string };
      receipt80g: string;
      receiptNo80g: string;
      record: string;
      recordOnline: string;
      generalFund: string;
      campaign: string;
      donorName: string;
      donorPan: string;
      panHint: string;
      panMasked: string;
      panNeeded: string;
      panInvalid: string;
      cashNo80g: string;
      amount: string;
      amountInvalid: string;
      mode: string;
      instrument: string;
      receivedOn: string;
      wants80g: string;
      address: string;
      email: string;
      phone: string;
      saveDonation: string;
      openCheckout: string;
      recorded: (number: string) => string;
      checkoutOpened: (order: string) => string;
      viewReceipt: string;
      hideReceipt: string;
      refund: string;
      refundNote: string;
      confirmRefund: string;
      refunded: (number: string) => string;
      receipt: {
        title: string;
        number: string;
        issuedOn: string;
        donor: string;
        pan: string;
        amount: string;
        words: string;
        mode: string;
        trust: string;
        registration: string;
        validity: (from: string, until: string) => string;
        eligible: string;
        notEligible: string;
        cancelled: (note: string) => string;
      };
      registration: {
        heading: string;
        none: string;
        valid: (from: string, until: string) => string;
        expired: (from: string, until: string) => string;
        edit: string;
        trustName: string;
        trustPan: string;
        trustAddress: string;
        number: string;
        validFrom: string;
        validUntil: string;
        save: string;
        saved: string;
      };
      form10bd: { heading: string; lead: string; year: string; download: string; downloaded: (fy: string) => string };
    };
    register: {
      empty: string;
      emptyLead: string;
      stats: { onRecord: string; newThisYear: string; contactable: string; mentors: string };
      optInOnly: string;
      heading: string;
      search: string;
      noAlumni: string;
      batch: (year: number) => string;
      add: string;
      fullName: string;
      batchYear: string;
      optInSource: string;
      sources: { form: string; email: string; event: string; in_person: string; phone: string; other: string };
      contactConsent: string;
      contactHint: string;
      email: string;
      phone: string;
      city: string;
      occupation: string;
      save: string;
      added: (name: string) => string;
      contactable: string;
      notContactable: string;
      giveConsent: string;
      withdrawConsent: string;
      consentChanged: (name: string) => string;
      optOut: string;
      optOutAsk: (name: string) => string;
      confirmOptOut: string;
      optedOut: (name: string) => string;
      giveBack: {
        heading: string;
        kinds: { career_talk: string; mentorship: string; internship: string; content: string; other: string };
        entries: (entries: number, alumni: number) => string;
        none: string;
        add: string;
        kind: string;
        note: string;
        happenedOn: string;
        save: string;
        added: (name: string) => string;
      };
    };
  };
  transportLive: {
    title: string;
    lead: string;
    module: string;
    openLive: string;
    back: string;
    routes: string;
    connecting: string;
    reconnecting: string;
    refused: string;
    live: string;
    updated: (seconds: number) => string;
    offline: string;
    offlineLead: string;
    failed: string;
    emptyRoutes: string;
    emptyRoutesLead: string;
    openRoutes: string;
    notRunning: string;
    notRunningLead: string;
    noFixYet: string;
    toSchool: string;
    fromSchool: string;
    startedAt: (time: string) => string;
    speed: (kmh: number) => string;
    stopsTitle: string;
    passed: string;
    here: string;
    next: string;
    pickup: (time: string) => string;
    geofence: (m: number) => string;
    driver: string;
    attendant: string;
    unassigned: string;
    seats: string;
    riders: (riders: number, capacity: number | null) => string;
    signalsTitle: string;
    allClear: string;
    stale: (minutes: number) => string;
    staleLead: string;
    overspeed: (kmh: number) => string;
    overspeedLead: (limit: number) => string;
    lateStart: (minutes: number) => string;
    lateStartLead: string;
    laterSignals: string;
    mapLabel: (code: string) => string;
  };
  transport: {
    title: string;
    lead: string;
    module: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    actionFailed: string;
    cancel: string;
    saving: string;
    campus: string;
    childSafety: string;
    tabs: { routes: string; vehicles: string; crew: string; manifest: string; preTrip: string; requests: string; papers: string; fleetLog: string };
    papers: {
      lead: string;
      expired: string;
      dueSoon: string;
      missing: string;
      showAll: string;
      search: string;
      everyone: string;
      vehicles: string;
      crew: string;
      colWho: string;
      colPaper: string;
      colNumber: string;
      colExpires: string;
      colState: string;
      colScan: string;
      names: Record<'fitness' | 'insurance' | 'permit' | 'puc' | 'road_tax' | 'licence' | 'police_verification' | 'medical' | 'first_aid', string>;
      states: { expired: string; due_soon: string; missing: string; ok: string };
      open: string;
      noScan: string;
      update: string;
      record: string;
      editHeading: (paper: string, who: string) => string;
      number: string;
      expires: string;
      scan: string;
      scanHint: string;
      save: string;
      cancel: string;
      saved: (paper: string, who: string) => string;
      savedNoScan: string;
      empty: string;
      emptyLead: string;
      noAccess: string;
      failed: string;
    };
    fleetLog: {
      lead: string;
      vehicle: string;
      noVehicles: string;
      from: string;
      to: string;
      km: string;
      fuel: string;
      cost: string;
      perKm: string;
      noDistance: string;
      lastReading: string;
      nextService: string;
      noService: string;
      serviceDue: string;
      add: string;
      kind: string;
      kinds: { odometer: string; fuel: string; service: string };
      date: string;
      odometer: string;
      litres: string;
      amount: string;
      note: string;
      nextOn: string;
      nextKm: string;
      added: string;
      badNumber: string;
      colDate: string;
      colKind: string;
      colOdometer: string;
      colDetail: string;
      colCost: string;
      colBy: string;
      kmValue: (km: number) => string;
      litresValue: (litres: number) => string;
      empty: string;
      emptyLead: string;
      failed: string;
    };
    requests: {
      heading: string;
      lead: string;
      waiting: (n: number) => string;
      all: string;
      from: string;
      to: string;
      colPupil: string;
      colMove: string;
      colWhen: string;
      colSeats: string;
      colReason: string;
      colStatus: string;
      colDays: string;
      colSession: string;
      colBy: string;
      askedBy: (name: string) => string;
      fromDate: string;
      everyWeek: (days: string) => string;
      seats: (n: number) => string;
      noBus: string;
      approve: string;
      decline: string;
      end: string;
      keep: string;
      approved: (name: string) => string;
      declined: (name: string) => string;
      ended: (name: string) => string;
      declineHeading: (name: string) => string;
      declineLead: string;
      declineReason: string;
      status: { pending: string; approved: string; rejected: string; withdrawn: string; ended: string };
      session: { morning: string; evening: string; both: string };
      calledOff: string;
      emptyWaiting: string;
      empty: string;
      emptyLead: string;
      notRidingHeading: string;
      notRidingLead: string;
      notRidingEmpty: string;
      phonedHeading: string;
      phonedPupil: string;
      phonedFrom: string;
      phonedTo: string;
      phonedSave: string;
      phonedSaved: (name: string) => string;
      callOff: string;
      ridingAfterAll: (name: string) => string;
      noAccess: string;
      failed: string;
    };
    preTrip: {
      heading: string;
      from: string;
      to: string;
      failedOnly: string;
      colWhen: string;
      colRoute: string;
      colBy: string;
      colResult: string;
      colPhoto: string;
      openPhoto: string;
      noPhoto: string;
      allPassed: string;
      byItem: string;
      failedCount: (n: number) => string;
      passedCount: (n: number) => string;
      empty: string;
      emptyLead: string;
      emptyFailed: string;
      emptyFailedLead: string;
      noAccess: string;
      failed: string;
      listHeading: string;
      listPreset: string;
      listOwn: string;
      itemLabel: (n: number) => string;
      remove: string;
      add: string;
      addLabel: string;
      addPlaceholder: string;
      duplicate: string;
      save: string;
      saving: string;
      saved: string;
    };
    emptyRoutes: string;
    emptyRoutesLead: string;
    stats: { routes: string; vehicles: string; riders: string; attention: string };
    routes: {
      heading: string;
      add: string;
      code: string;
      name: string;
      vehicle: string;
      noVehicle: string;
      driver: string;
      attendant: string;
      unassigned: string;
      pick: string;
      riders: (riders: number, capacity: number | null) => string;
      full: string;
      seatsLeft: (n: number) => string;
      warnings: { fitness_expired: string; licence_expired: string };
      added: (code: string) => string;
      changed: string;
      stopsHeading: string;
      noStops: string;
      addStop: string;
      stopPlace: string;
      stopName: string;
      lat: string;
      lng: string;
      radius: string;
      pickupAt: string;
      dropAt: string;
      numberEntry: string;
      geofence: (m: number) => string;
      stopAdded: (name: string) => string;
      stopProblems: { name: string; seq: string; lat: string; lng: string; radius: string; time: string };
      crewHeading: string;
      assignHeading: string;
      findPupil: string;
      noPupil: string;
      stopChoice: string;
      assign: string;
      assigned: (pupil: string, stop: string) => string;
      refused: string;
      retired: string;
    };
    vehicles: {
      heading: string;
      empty: string;
      emptyLead: string;
      add: string;
      registration: string;
      kind: string;
      kinds: { bus: string; van: string; car: string };
      capacity: string;
      seats: (n: number) => string;
      papers: { fitness: string; permit: string; insurance: string };
      expired: string;
      dueSoon: string;
      ok: string;
      on: (date: string) => string;
      daysLeft: (n: number) => string;
      daysOver: (n: number) => string;
      attention: (n: number) => string;
      added: (reg: string) => string;
    };
    crew: {
      heading: string;
      lead: string;
      none: string;
      add: string;
      findStaff: string;
      noStaff: string;
      duty: string;
      duties: { driver: string; attendant: string };
      licenceNo: string;
      licenceExpiresOn: string;
      added: (name: string) => string;
      onRoute: (code: string) => string;
    };
    manifest: {
      heading: string;
      pick: string;
      today: (date: string) => string;
      empty: string;
      emptyLead: string;
      pupils: (n: number) => string;
      noPupils: string;
      state: { none: string; board: string; alight: string };
      notRiding: { morning: string; evening: string; both: string };
      outside: string;
      remove: string;
      removed: (name: string) => string;
    };
  };
  facilities: {
    title: string;
    lead: string;
    module: string;
    hostelModule: string;
    facilitiesModule: string;
    refresh: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    readOnly: string;
    actionFailed: string;
    cancel: string;
    close: string;
    saving: string;
    campus: string;
    tabs: { hostel: string; maintenance: string; spaces: string };
    hostel: {
      empty: string;
      emptyLead: string;
      childSafety: string;
      stats: { beds: string; occupied: string; free: string; maintenance: string };
      legend: { occupied: string; free: string; maintenance: string; retired: string };
      blockKind: { boys: string; girls: string; mixed: string };
      room: (label: string) => string;
      floor: (floor: number) => string;
      inMaintenance: string;
      noRooms: string;
      bedAria: (bed: string, state: string, who: string | null) => string;
      pickHint: string;
      pickHintRead: string;
      roomClosed: string;
      addBlock: string;
      blockName: string;
      blockKindLabel: string;
      saveBlock: string;
      blockAdded: (name: string) => string;
      addRoom: string;
      roomLabel: string;
      floorLabel: string;
      bedsLabel: string;
      saveRoom: string;
      roomAdded: (label: string) => string;
      allotLead: (kind: string) => string;
      pupilLabel: string;
      pupilPlaceholder: string;
      searching: string;
      noPupils: string;
      wrongBlock: string;
      confirmAllot: string;
      allotting: string;
      allotted: (name: string, bed: string) => string;
      since: (day: string) => string;
      vacate: string;
      vacateAsk: (name: string) => string;
      vacateNote: string;
      confirmVacate: string;
      vacating: string;
      keep: string;
      vacated: (name: string) => string;
    };
    maintenance: {
      empty: string;
      emptyLead: string;
      heading: string;
      stats: { open: string; urgent: string; closedRooms: string };
      filters: { active: string; closed: string; all: string };
      noTickets: string;
      priority: { low: string; normal: string; urgent: string };
      status: { open: string; assigned: string; closed: string };
      closesRoom: string;
      assignedTo: (name: string) => string;
      resolution: (text: string) => string;
      raise: string;
      target: string;
      pickTarget: string;
      roomsGroup: string;
      spacesGroup: string;
      priorityLabel: string;
      titleLabel: string;
      detailLabel: string;
      closesRoomLabel: string;
      saveTicket: string;
      raising: string;
      raised: (title: string) => string;
      assign: string;
      staffLabel: string;
      staffPlaceholder: string;
      noStaff: string;
      confirmAssign: string;
      assigning: string;
      assigned: (name: string) => string;
      closeJob: string;
      resolutionLabel: string;
      confirmClose: string;
      closing: string;
      closed: (title: string) => string;
    };
    spaces: {
      empty: string;
      emptyLead: string;
      heading: string;
      upcoming: (count: number) => string;
      capacity: (count: number) => string;
      notBookable: string;
      bookingsHeading: string;
      noBookings: string;
      addSpace: string;
      spaceName: string;
      kindLabel: string;
      capacityLabel: string;
      bookableLabel: string;
      saveSpace: string;
      spaceAdded: (name: string) => string;
      book: string;
      spaceLabel: string;
      dateLabel: string;
      startLabel: string;
      endLabel: string;
      purposeLabel: string;
      badTimes: string;
      confirmBook: string;
      booking: string;
      booked: (space: string) => string;
      cancelBooking: string;
      cancelling: string;
      cancelled: (space: string) => string;
    };
  };
  /** The school calendar: holidays, closures, exam days and events (S3-WEB-11). */
  calendar: {
    title: string;
    lead: string;
    module: string;
    campus: string;
    allCampuses: string;
    kinds: { holiday: string; non_working: string; exam: string; event: string };
    closed: string;
    open: string;
    range: (from: string, to: string) => string;
    days: (n: number) => string;
    addTitle: string;
    addLead: string;
    kind: string;
    entryTitle: string;
    note: string;
    startsOn: string;
    endsOn: string;
    endsHint: string;
    add: string;
    save: string;
    saving: string;
    saved: string;
    cancel: string;
    edit: string;
    remove: string;
    removing: string;
    removeAsk: (title: string) => string;
    removeKeep: string;
    readOnly: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    saveFailed: string;
    removeFailed: string;
    empty: string;
    emptyLead: string;
    refresh: string;
    filteredEmpty: string;
    problems: { title: string; start: string; end: string; order: string; span: string };
  };
  /** The timetable: grid, gaps, covers and re-solve (S3-WEB-01). */
  timetable: {
    title: string;
    lead: string;
    module: string;
    campus: string;
    section: string;
    allSections: string;
    teacher: string;
    allTeachers: string;
    gridTitle: string;
    gridLead: string;
    lessons: (n: number) => string;
    gaps: (n: number) => string;
    gapBadge: string;
    breakRow: string;
    free: string;
    gapsTitle: string;
    gapsLead: string;
    noGaps: string;
    gapRow: (section: string, subject: string, day: string, period: string) => string;
    noSubject: string;
    coversTitle: string;
    coversLead: string;
    coversDate: string;
    noCovers: string;
    coverBadDate: string;
    coverOf: (absent: string) => string;
    status: { unassigned: string; assigned: string; cancelled: string };
    coveredBy: (name: string) => string;
    findCover: string;
    hideCover: string;
    ranking: string;
    rankedNote: string;
    noCandidates: string;
    rankFailed: string;
    fit: { subject: string; section: string; none: string };
    load: (weekly: number, covers: number) => string;
    assign: string;
    assigning: string;
    cancelCover: string;
    cancelling: string;
    coverFailed: string;
    resolveTitle: string;
    resolveLead: string;
    resolve: string;
    resolving: string;
    outcome: { optimal: string; feasible: string };
    summary: (lessons: number, moved: number, gaps: number) => string;
    unchanged: string;
    commit: string;
    committing: string;
    discard: string;
    discarding: string;
    notYet: string;
    commitAsk: string;
    committed: string;
    discarded: string;
    waiting: string;
    infeasible: string;
    timeout: string;
    solverDown: string;
    conflicts: string;
    resolveFailed: string;
    readOnly: string;
    noCoverAccess: string;
    offline: string;
    offlineWrite: string;
    failed: string;
    empty: string;
    emptyLead: string;
    refresh: string;
  };
  /** The timetable creator: the day, the curriculum, the teachers, generate and review (S4-WEB-51). */
  timetableCreator: {
    title: string;
    lead: string;
    open: string;
    back: string;
    steps: { day: string; curriculum: string; teachers: string; generate: string; review: string };
    stepOf: (n: number, of: number) => string;
    next: string;
    previous: string;
    saving: string;
    saved: string;
    failed: string;
    offline: string;
    readOnly: string;
    module: string;
    dayTitle: string;
    dayLead: string;
    startsAt: string;
    periods: string;
    periodMinutes: string;
    periodName: (n: number) => string;
    breaksTitle: string;
    addBreak: string;
    breakAfter: string;
    breakMinutes: string;
    breakName: string;
    breakDefault: string;
    removeBreak: string;
    preview: string;
    campus: string;
    dropLessons: (n: number) => string;
    dropLessonsAction: (n: number) => string;
    applyDay: string;
    dayApplied: string;
    dayTooLong: string;
    dayStats: { teaching: string; breaks: string; ends: string; week: string };
    weekSlots: (perDay: number, days: number) => string;
    workingDays: (days: string) => string;
    curriculumTitle: string;
    curriculumLead: string;
    notTaken: (className: string, subject: string) => string;
    classCol: string;
    sectionsOf: (n: number) => string;
    total: string;
    fits: (n: number, cap: number) => string;
    over: (n: number, cap: number) => string;
    saveClass: string;
    sectionsDiffer: (n: number) => string;
    sectionsButton: string;
    sectionsTitle: (className: string) => string;
    sectionsLead: string;
    sectionCol: string;
    takesLabel: (section: string, subject: string) => string;
    differsFromClass: string;
    sameAsClassAll: string;
    saveSections: string;
    closeDialog: string;
    askTitle: (className: string) => string;
    askLead: (n: number) => string;
    applyToAll: string;
    keepOwn: string;
    noClasses: string;
    teachersTitle: string;
    teachersLead: string;
    subjects: string;
    perWeek: string;
    perDay: string;
    inARow: string;
    noCap: string;
    load: (planned: number, cap: number | null) => string;
    saveTeacher: string;
    noTeachers: string;
    showStaff: (n: number) => string;
    hideStaff: string;
    balanceTitle: string;
    balanceLead: string;
    balance: (need: number, supply: number) => string;
    uncovered: (classes: string) => string;
    takesClasses: string;
    allClasses: string;
    classesButton: string;
    classesTitle: (teacher: string) => string;
    classesLead: string;
    anyClass: string;
    classCount: (n: number) => string;
    selectAll: string;
    clear: string;
    cancel: string;
    applyClasses: string;
    short: string;
    enough: string;
    generateTitle: string;
    generateLead: string;
    planStats: { lessons: string; periods: string; teachers: string; unstaffed: string };
    unstaffedTitle: string;
    unstaffedRow: (section: string, subject: string, periods: number) => string;
    generate: string;
    generating: string;
    nothingToPlan: string;
    infeasible: string;
    timeout: string;
    reviewTitle: string;
    reviewLead: string;
    outcome: { optimal: string; feasible: string };
    solvedIn: (ms: number) => string;
    byClass: string;
    byTeacher: string;
    pickSection: string;
    pickTeacher: string;
    free: string;
    gap: string;
    breakBand: string;
    publish: string;
    publishing: string;
    discard: string;
    published: string;
    legend: string;
  };
  /** Course authoring: sections, lessons, price and review (S3-WEB-06). */
  authoring: {
    title: string;
    lead: string;
    module: string;
    listTitle: string;
    newCourse: string;
    learnersLink: string;
    editLink: string;
    empty: string;
    emptyLead: string;
    refresh: string;
    offline: string;
    failed: string;
    courseFailed: string;
    gone: string;
    pickOne: string;
    /** The one line under an empty list, beside the one button that fills it. */
    emptyLine: string;
    /** For somebody who may read courses but not write them. */
    browseCourses: string;
    more: (shown: number, total: number) => string;
    status: { draft: string; published: string; archived: string };
    newForm: {
      courseTitle: string;
      summary: string;
      year: string;
      yearHint: string;
      noCampus: string;
      create: string;
      creating: string;
      cancel: string;
      titleNeeded: string;
      yearInvalid: string;
    };
    outline: {
      heading: string;
      lead: string;
      empty: string;
      emptyLead: string;
      unsectioned: string;
      sectionName: string;
      sectionNamePlaceholder: string;
      moveSectionUp: (title: string) => string;
      moveSectionDown: (title: string) => string;
      moveUp: (title: string) => string;
      moveDown: (title: string) => string;
      remove: (title: string) => string;
      rename: string;
      renameTaken: string;
      moveTo: string;
      required: string;
      optional: string;
      locked: string;
      minutes: (n: number) => string;
      save: string;
      saving: string;
      saved: string;
      unsaved: string;
      discard: string;
      split: (title: string) => string;
      readOnly: string;
      kind: { video: string; notes: string; question_bank: string; pack: string; checkpoint: string; text: string; quiz: string; assignment: string };
    };
    add: {
      heading: string;
      none: string;
      failed: string;
      add: string;
      toSection: string;
    };
    newLesson: {
      heading: string;
      title: string;
      kind: string;
      seconds: string;
      language: string;
      english: string;
      hindi: string;
      create: string;
      creating: string;
      titleNeeded: string;
      secondsNeeded: string;
      mediaNote: string;
      created: string;
    };
    review: {
      heading: string;
      lead: string;
      pending: string;
      approved: string;
      rejected: string;
      approve: string;
      reject: string;
      reason: string;
      reasonNeeded: string;
      reviewerOnly: string;
      nothingWaiting: string;
      publish: string;
      publishing: string;
      published: string;
      publishNeedsReviewer: string;
      publishEmpty: string;
      publishUnsaved: string;
    };
    price: {
      heading: string;
      lead: string;
      price: string;
      priceHint: string;
      gst: string;
      gstHint: string;
      sac: string;
      sacHint: string;
      creator: string;
      share: string;
      shareHint: string;
      you: (name: string) => string;
      preview: (price: string, tax: string, total: string) => string;
      save: string;
      saving: string;
      saved: string;
      onSale: string;
      offSale: string;
      takeOff: string;
      needsReviewer: string;
      notPublished: string;
      errors: {
        empty: string;
        format: string;
        range: string;
        rate: string;
        sac: string;
        share: string;
      };
    };
    refused: (said: string) => string;
    refusedPlain: string;
    notSentOffline: string;
  };
  courses: {
    title: string;
    lead: string;
    listTitle: string;
    module: string;
    status: { draft: string; published: string; archived: string };
    learners: (n: number) => string;
    items: (n: number) => string;
    more: (shown: number, total: number) => string;
    by: (name: string) => string;
    discussion: string;
    discussionLead: string;
    notOpened: string;
    discussionStatus: { open: string; archived: string };
    moderatedBy: (name: string) => string;
    moderatorUnnamed: string;
    yourSeat: (seat: string) => string;
    seats: { member: string; moderator: string; observer: string };
    noSeat: string;
    noDiscussion: string;
    noDiscussionReader: string;
    seatingRule: string;
    open: string;
    moderator: string;
    you: (name: string) => string;
    colleaguesNote: string;
    colleaguesFailed: string;
    name: string;
    topic: string;
    topicPlaceholder: string;
    /** The name the server gives it when none is typed - in English, because the server's default is. */
    defaultName: (title: string) => string;
    cancel: string;
    opening: string;
    confirmOpen: string;
    notSentOffline: string;
    refused: (why: string) => string;
    refusedPlain: string;
    notSeated: string;
    seated: string;
    count: (n: number) => string;
    seatGroups: { moderators: string; staff: string; learners: string; guardians: string };
    unnamed: string;
    noLearnersSeated: string;
    waiting: string;
    learnersUnavailable: string;
    noneWaiting: string;
    noLogin: string;
    guardianReads: string;
    noGuardian: string;
    waitingNote: string;
    offline: string;
    failed: string;
    empty: string;
    emptyLead: string;
    refresh: string;
    gone: string;
    courseFailed: string;
    rosterOffline: string;
    rosterFailed: string;
  };
  player: {
    title: string;
    lead: string;
    module: string;
    backToCourses: string;
    chapters: string;
    chaptersLead: string;
    chapterCount: (n: number) => string;
    chapterOf: (n: number, total: number) => string;
    nowPlaying: string;
    locked: string;
    lockedWhy: string;
    done: string;
    inProgress: (pct: number) => string;
    required: string;
    kindNames: { video: string; notes: string; question_bank: string; pack: string; checkpoint: string; text: string; quiz: string; assignment: string };
    notAVideo: (kind: string) => string;
    noMedia: string;
    hlsUnsupported: string;
    mediaFailed: string;
    renewing: string;
    controls: string;
    play: string;
    pause: string;
    mute: string;
    unmute: string;
    back10: string;
    forward10: string;
    seek: string;
    speed: string;
    captions: string;
    captionsOn: string;
    captionsOff: string;
    noCaptions: string;
    fullscreen: string;
    position: (now: string, total: string) => string;
    keys: string;
    recordFor: string;
    preview: string;
    previewNote: string;
    learnersFailed: string;
    saveSaved: string;
    saveQueued: (offline: boolean) => string;
    saveRefused: string;
    saveNoPermission: string;
    resumed: (at: string) => string;
    transcript: string;
    transcriptLead: string;
    search: string;
    searchPlaceholder: string;
    clearSearch: string;
    searching: string;
    matches: (n: number, total: number) => string;
    noMatch: (q: string, total: number) => string;
    noTranscript: string;
    noTranscriptLead: string;
    transcriptFailed: string;
    transcriptOffline: string;
    retry: string;
    jumpTo: (time: string) => string;
    machineLine: (pct: number) => string;
    nowSaying: string;
    offline: string;
    failed: string;
    gone: string;
    emptyCourse: string;
    emptyCourseLead: string;
    refresh: string;
  };
  /** AI Exam Studio: the five-step wizard, lock and swap (S3-WEB-02). */
  exams: {
    title: string;
    lead: string;
    module: string;
    paperModule: string;
    listFailed: string;
    listOffline: string;
    paperFailed: string;
    paperOffline: string;
    noExams: string;
    noExamsNote: string;
    noExamsReader: string;
    refresh: string;
    schedule: string;
    scheduleLead: string;
    loadingClasses: string;
    klass: string;
    examName: string;
    examNameHint: string;
    termLabel: string;
    termHint: string;
    startsOn: string;
    endsOn: string;
    endsBeforeStarts: string;
    exam: string;
    window: (from: string, to: string) => string;
    papersLabel: string;
    paperChip: (subject: string, set: string, version: number) => string;
    status: { draft: string; in_review: string; signed_off: string; withdrawn: string };
    newPaper: string;
    stepsLabel: string;
    steps: Record<'blueprint' | 'draft' | 'review' | 'approve' | 'grade', { title: string; short: string; blurb: string }>;
    stepOf: (n: number, of: number) => string;
    back: string;
    next: string;
    blueprintFirst: string;
    noPaperReader: string;
    blueprintFor: (exam: string, klass: string) => string;
    subject: string;
    noSubjects: string;
    pickSubject: string;
    loadingSubjects: string;
    setLabel: string;
    setHint: string;
    set: (label: string) => string;
    setTaken: (label: string) => string;
    totalMarks: string;
    duration: string;
    mixLegend: string;
    mixTotal: (n: number) => string;
    weightageLegend: string;
    weightageNone: string;
    chapter: string;
    chapterPlaceholder: string;
    percent: string;
    removeChapter: string;
    addChapter: string;
    typesLegend: string;
    problems: Record<
      'subject' | 'marks' | 'duration' | 'mixRange' | 'mixSum' | 'chapterName' | 'chapterSum' | 'types',
      string
    >;
    createPaper: string;
    difficulty: { easy: string; medium: string; hard: string };
    difficultyLabel: string;
    types: { mcq: string; short: string; long: string; case: string };
    bloom: (level: number) => string;
    marks: (n: number) => string;
    marksLabel: string;
    marksOf: (have: number, of: number) => string;
    minutes: (n: number) => string;
    items: (n: number) => string;
    setVersion: (set: string, version: number) => string;
    chaptersWeighted: (n: number) => string;
    anyChapter: string;
    anyDifficulty: string;
    rows: {
      classSubject: string;
      chapters: string;
      chaptersFree: string;
      marksDuration: string;
      types: string;
      typesNote: string;
      fromBank: string;
      fromBankNote: string;
      fromModel: string;
      fromModelNote: (unconfirmed: number) => string;
      fromModelNone: string;
      typed: string;
      typedNote: string;
      match: string;
      matchNote: string;
      matchNone: string;
      locked: string;
      lockedNote: string;
      unconfirmed: string;
      unconfirmedNote: string;
      unapproved: string;
      unapprovedNote: string;
      marks: string;
      marksNote: string;
      hod: string;
      hodNote: string;
      hodSigned: (name: string) => string;
      sealed: string;
      sealedNote: string;
      sets: string;
      setsNote: string;
      ready: string;
      readyYes: string;
      readyNo: (n: number) => string;
      readyNote: string;
      marksSheet: string;
      marksSheetNote: string;
      marksAfterSeal: string;
      notStarted: string;
      entered: (entered: number, of: number) => string;
      marksSigned: string;
      marksSignedNote: string;
      published: string;
      publishedNote: string;
      notYet: string;
      ocr: string;
      ocrNote: string;
      notBuilt: string;
    };
    marksStatus: { entering: string; submitted: string; signed_off: string; published: string };
    aiTitle: string;
    aiLead: string;
    draft: {
      lead: string;
      frame: (marks: number, minutes: number) => string;
      mix: (easy: number, medium: number, hard: number) => string;
      chapters: string;
      noChapters: string;
      request: string;
      requestAgain: string;
      working: string;
      addonOffTitle: string;
      noPermission: string;
      offline: string;
      lockedStay: (n: number) => string;
      reviewTitle: string;
      summary: (fromBank: number, generated: number) => string;
      skipped: (n: number) => string;
      match: (pct: number, gap: number | null) => string;
      usage: (model: string, cost: string, input: number | null, output: number | null) => string;
      fromBank: string;
      aiWritten: string;
      bankText: string;
      noOptions: string;
      answerKey: string;
      evidence: string;
      confirm: string;
      reject: string;
      rejectTitle: string;
      reasonLabel: string;
      reasonRequired: string;
      rejectSend: string;
      cancel: string;
      confirmed: string;
      rejected: string;
      refusals: Record<
        'addonOff' | 'capReached' | 'bankTooSmall' | 'modelFailed' | 'notDraft' | 'stale' | 'expired' | 'permission' | 'offline' | 'plain',
        string
      >;
    };
    lockedNote: string;
    unlockedNote: string;
    addFromBank: string;
    addLead: string;
    addConfirm: string;
    typeQuestion: string;
    typeLead: string;
    question: string;
    answerKey: string;
    answerKeyHint: string;
    bankLabel: string;
    bankEmpty: string;
    bankNoneMatch: string;
    paperLabel: string;
    paperTitle: (klass: string, subject: string, marks: number) => string;
    /** The prototype's "2 locked · 1 swapped · 6 of 30 items shown". */
    paperSummary: (locked: number, swapped: number, shown: number, total: number) => string;
    filtersLabel: string;
    filters: { all: string; model: string; hard: string; locked: string };
    noItems: string;
    noneMatch: (filter: string) => string;
    sourceBank: string;
    sourceModel: string;
    sourceTyped: string;
    unconfirmed: string;
    awaitingApproval: string;
    lock: string;
    locked: string;
    swap: string;
    remove: string;
    approve: string;
    notConnected: string;
    lockedNoSwap: string;
    lockSwapUnconnected: (item: string) => string;
    swapTitle: (ordinal: number) => string;
    swapLead: string;
    swapConfirm: string;
    submit: string;
    awaitingHod: string;
    signOff: string;
    signOffLead: string;
    sealedUntil: string;
    sealedHint: string;
    gateUnconfirmed: (n: number) => string;
    gateUnapproved: (n: number) => string;
    gateMarks: (gap: number) => string;
    returnPaper: string;
    returnLead: string;
    reason: string;
    cancel: string;
    sealed: (by: string, until: string) => string;
    inReview: string;
    withdrawn: string;
    mixTitle: string;
    chaptersTitle: string;
    wanted: (target: number) => string;
    gotOf: (actual: number, target: number) => string;
    unknownMarks: (marks: number) => string;
    outputsTitle: string;
    outputSets: (sets: readonly string[]) => string;
    outputs: readonly string[];
    outputsNote: string;
    offlineWrite: string;
    refused: (why: string) => string;
    refusedPermission: string;
    refusedPlain: string;
  };
}

const en: Strings = {
  formDialogs: {
    raiseTicket: 'Tell the support desk what you need. A person reads it and replies in this thread.',
    ticketThread: 'The conversation on this ticket. Your reply goes to the support desk.',
    gstCampus: 'The registration this campus invoices under. Leave it empty to use the school\'s own.',
    calendarEntry: 'Change the dates, the kind or the note. Parents and staff see the change on the calendar.',
    alumniDonation: 'Record a gift received. A receipt is issued for it once it is saved.',
    alumniCampaign: 'Start a fund-raising campaign donors can give to.',
    alumniRefund: 'Refund this gift. The reason is kept with the receipt.',
    alumniRegistration: 'The trust\'s 80G registration printed on every donation receipt.',
    alumniAlumnus: 'Add a former student to the register. Contact is by consent only.',
    alumniGiveBack: 'Note how this alumnus gave back: a talk, mentoring, an internship.',
    appraisalOpen: 'Open an appraisal cycle for one teacher and name who appraises them.',
    hostelBlock: 'Add a hostel block, then rooms and beds to it.',
    maintenanceRaise: 'Report a fault in a room or a space. Mark it urgent or closing the room if it must be.',
    spaceAdd: 'Add a room or hall that can be booked.',
    spaceBook: 'Reserve a space for a date and time. A clash is refused.',
    campusAdd: 'Add a campus to this school. Its own fees, classes and staff are set up after.',
    paperEdit: 'Change the papers this vehicle is held to. Expiry dates drive the reminders.',
    transportRoute: 'Add a route and give it a vehicle and stops.',
    transportVehicle: 'Add a vehicle with its registration and seats.',
    transportCrew: 'Add a driver or an attendant to the crew.',
    parentAccessGrant: 'Give a parent or guardian access to this pupil\'s records.',
    doubtsGroup: 'Start a discussion group for a class or a subject.',
    courseNew: 'Start a new course. Add lessons to it once it exists.',
  },
  vendorReview: vendorReviewEn,
  promote: promoteEn,
  kits: kitsEn,
  examPlanner: plannerEn,
  markEntry: markEntryEn,
  assessmentSchemes: assessmentSchemesEn,
  internal: internalEn,
  readingReview: readingReviewEn,
  handout: handoutEn,
  profile: profileEn,
  careers: careersEn,
  careersOversight: careersOversightEn,
  signIn: {
    title: 'Sign in',
    lead: 'Your campus, connected. Use your account to access Campus OS.',
    console: 'School console',
    pitch: 'The complete campus management system for students, staff and administrators.',
    welcomeTo: 'Welcome to',
    features: {
      students: { title: 'Student Management', text: 'Admissions, attendance & more' },
      academics: { title: 'Academic Management', text: 'Classes, homework & exams' },
      reports: { title: 'Reports & Analytics', text: 'Real-time insights' },
      ai: { title: 'AI Assistance', text: 'Save time, work smarter' },
    },
    emailHint: 'Enter your email',
    passwordHint: 'Enter your password',
    remember: 'Remember me',
    forgot: 'Forgot your password?',
    ssoGoogle: 'Continue with Google',
    points: {
      one: {
        lead: 'One place.',
        text: 'Admissions, attendance, homework, exams and fees, across every campus.',
      },
      two: {
        lead: 'Works without signal.',
        text: 'A register taken in a corridor sends itself when the phone finds a network.',
      },
      three: {
        lead: 'Nothing happens unseen.',
        text: 'Every change is kept with the name of whoever made it.',
      },
    },
    school: 'School',
    schoolHint: 'The part before .campus-os.example',
    email: 'Email',
    password: 'Password',
    signIn: 'Sign in',
    signingIn: 'Signing in',
    waysLabel: 'How do you sign in?',
    wayPassword: 'With a password',
    wayCode: 'With a code on my phone',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    phone: 'Mobile number',
    needPhone: 'Which number? The one your school has for you.',
    sendCode: 'Send me a code',
    code: 'The six digits we sent',
    codeSent: 'Sent. It is valid for five minutes.',
    codeLate: 'Nothing after a minute? Check the school name and the number, then ask again.',
    verify: 'Continue',
    ssoTitle: 'Or use your school account',
    googleFailed: 'Google sign-in could not start. Try again, or use your password.',
    googleNotHere: 'That Google account is not on this school’s records. Ask your school office to add your email.',
    languageLabel: 'Language',
    wrongDetails: 'That school, email and password do not go together. Nothing else is wrong.',
    wrongCode: 'That code does not match. Ask for a new one if it has been more than five minutes.',
    unreachable: 'We cannot reach Campus OS from here. Your details have not been sent.',
    ourFault: 'Something on our side did not answer. Your details have not been sent — try again in a moment.',
    tooManyCodes: 'Several codes have gone to that number already. Wait a few minutes, then ask again.',
    noAccess: 'These details are right, but this login does not open the console. Ask your school office to give you a role.',
    needSchool: 'Which school? Type the name from your web address.',
    offline: 'This device has no connection. Sign-in needs one; what you have typed stays on the screen.',
    help: 'Forgotten your password? Your school office can reset it — we cannot.',
    resuming: 'Signing you back in',
    opening: 'Opening your console',
    contextFailed: 'We could not load your school',
    contextFailedLead:
      'You are signed in; something on our side did not answer. Nothing has been changed.',
    tryAgain: 'Try again',
    sessionEnded: 'Your session has ended',
    sessionEndedLead:
      'For safety, the console signs you out after a while. Sign in again and you will come straight back to where you were.',
    platformElsewhere: (address) => `The platform team signs in at its own address: ${address}`,
    platform: {
      badge: 'Platform team',
      title: 'Team sign-in',
      lead: 'For the team that runs Campus OS. Schools, sellers and creators do not sign in here.',
      wrongDetails: 'That email and password do not go together. Nothing else is wrong.',
      googleNotHere: 'That Google account is not on the platform team. Ask a platform admin to invite you.',
      noAccess: 'These details are right, but this account holds no platform role. Ask a platform admin to give you one.',
      help: 'Forgotten your password? Ask a platform admin to reset it.',
      schoolStaff: 'Work at a school?',
      schoolStaffLink: 'Go to the school sign-in',
      opening: 'Opening the platform console',
      eyebrow: 'Platform console',
      headline: 'Every school,',
      headlineAccent: 'one control room.',
      pitch: 'Open schools, set their plans and modules, settle the marketplace and keep every campus safe.',
      features: {
        schools: { title: 'Schools and plans', text: 'Open a school, choose its modules, follow its trial.' },
        money: { title: 'Marketplace and payouts', text: 'Sellers, creators, commission and settlements.' },
        safety: { title: 'Security and support', text: 'Sign-in alerts, data requests and help for schools.' },
      },
      restricted: 'For the Campus OS platform team only. Sign-ins here are monitored.',
      or: 'or',
    },
    twoFactor: {
      enrolTitle: 'Protect your account',
      enrolLead: 'A platform account reaches every school, so it needs a second step. Scan this with an authenticator app such as Google Authenticator, then enter the code it shows.',
      enterTitle: 'Enter your code',
      enterLead: 'Open your authenticator app and enter the six digits it shows for Campus OS.',
      qrLabel: 'QR code to scan with an authenticator app',
      manual: 'Cannot scan it? Type this into the app:',
      codeLabel: 'Six-digit code',
      codeOrRecovery: 'Six-digit code, or a recovery code',
      needCode: 'Enter the code first.',
      wrong: 'That code is not right. Check the time on your phone and try the next one.',
      expired: 'That sign-in has expired. Go back and sign in again.',
      failed: 'That did not work, and nothing changed. Try again.',
      setupFailed: 'The setup could not be started. Go back and sign in again.',
      submit: 'Continue',
      back: 'Back to sign in',
      savedTitle: 'Save your recovery codes',
      savedLead: 'If you lose your phone, each of these signs you in once. They will not be shown again, so keep them somewhere safe.',
      copy: 'Copy the codes',
      copied: 'Copied',
      savedDone: 'I have saved them',
    },
  },
  shell: {
    campus: 'Campus',
    allCampuses: 'All campuses',
    term: 'Term',
    noTerms: 'No terms yet',
    changeContext: (campus, term) => `Campus: ${campus}. Term: ${term}. Change`,
    signOut: 'Sign out',
    password: {
      menu: 'Change password',
      title: 'Change your password',
      lead: 'Choose a new password. You stay signed in here; every other device is signed out.',
      current: 'Current password',
      currentHint: 'Leave blank if you have never set a password.',
      next: 'New password',
      nextHint: 'At least 10 characters.',
      confirm: 'Type the new password again',
      save: 'Change password',
      saving: 'Changing...',
      cancel: 'Cancel',
      done: 'Done',
      changed: 'Password changed. Other devices are signed out.',
      errors: {
        too_short: 'The new password needs at least 10 characters.',
        mismatch: 'The two new passwords are not the same.',
        same: 'The new password has to be different from the current one.',
        wrong_current: 'The current password is not right.',
        offline: 'You are offline. Your password was not changed.',
        generic: 'That did not work and your password was not changed. Try again.',
      },
    },
    language: 'Language',
    noRole: 'No role',
    awaiting: (count) => `${count} awaiting you`,
    sections: 'Sections',
    leaveSupport: 'Leave this school',
    supportBand: (school) => `Support session — you are inside ${school}, and everything you do is in their audit trail.`,
    searchMenu: 'Search menu...',
    searchNone: 'Nothing in the menu matches.',
    theme: 'Theme',
    // "System" rather than "Auto": it names what it follows, so somebody who
    // does not want it knows what to change instead.
    themeSystem: 'System',
    themeLight: 'Light',
    themeDark: 'Dark',
    account: (name) => `${name} — account and sign out`,
  },
  nav: {
    pillars: {
      Today: 'Today',
      People: 'People',
      Academics: 'Academics',
      Money: 'Money',
      Operations: 'Operations',
      Group: 'Group',
      Governance: 'Governance',
      Platform: 'Platform',
      Schools: 'Schools',
      Revenue: 'Revenue',
      Support: 'Support',
      System: 'System',
      Marketplace: 'Marketplace',
      'Learn marketplace': 'Learn marketplace',
    },
    items: {
      Dashboard: 'Dashboard',
      Students: 'Students',
      Attendance: 'Attendance',
      'AI readings to review': 'AI readings to review',
      Exams: 'Exams',
      Learning: 'Learning',
      'Doubts & groups': 'Doubts & groups',
      Courses: 'Courses',
      'Author courses': 'Author courses',
      'Fee structure': 'Fee structure',
      Invoices: 'Invoices',
      'GST registration': 'GST registration',
      'School calendar': 'School calendar',
      Events: 'Events',
      Timetable: 'Timetable',
      Library: 'Library',
      Inventory: 'Inventory',
      'Facilities & hostel': 'Facilities & hostel',
      'Alumni & donations': 'Alumni & donations',
      Consent: 'Consent',
      'Fee risk': 'Fee risk',
      Benchmarking: 'Benchmarking',
      'Consolidated finance': 'Consolidated finance',
      'Teacher appraisal': 'Teacher appraisal',
      Transport: 'Transport',
      'Roles & permissions': 'Roles & permissions',
      'People & access': 'People & access',
      Schools: 'Schools',
      Plans: 'Plans',
      'Course reviews': 'Course reviews',
      'Network commission': 'Network commission',
      'Refund disputes': 'Refund disputes',
      'Careers oversight': 'Careers oversight',
      Creators: 'Creators',
      'White-label brands': 'White-label brands',
      'Claude add-on': 'Claude add-on',
      'Claude add-on switch': 'Claude add-on switch',
      'Claude usage': 'Claude usage',
      Home: 'Home',
      'Audit trail': 'Audit trail',
      'Platform team': 'Platform team',
      Announcements: 'Announcements',
      Integrations: 'Integrations',
      Billing: 'Billing',
      'Feature flags': 'Feature flags',
      'Data requests': 'Data requests',
      'Support response times': 'Support response times',
      'Overdue follow-up': 'Overdue follow-up',
      'Find a person': 'Find a person',
      'Message usage': 'Message usage',
      'Import centre': 'Import centre',
      'Year rollover': 'Year rollover',
      'Promote a class': 'Promote a class',
      Careers: 'Careers',
      Renewals: 'Renewals',
      Onboarding: 'Onboarding',
      'App versions': 'App versions',
      Campuses: 'Campuses',
      Modules: 'Modules',
      Quotes: 'Quotes',
      'System health': 'System health',
    },
  },
  states: {
    loading: 'Loading',
    retry: 'Try again',
    askAdmin: 'Ask your school admin',
    cannotOpen: (module) => `You cannot open ${module}`,
    noRoleHeld: 'no role',
    signedInAs: (roles) => `You are signed in as ${roles}, and this is not part of that.`,
    schoolDecides: 'Your school decides this, not us — ask them and they can change it today.',
    wroteNothing: 'Nothing was saved. It is safe to try again.',
    wrotePartial: 'Some of this was saved. Check before trying again.',
    wroteUnknown: 'We cannot tell whether this was saved. Check before trying again.',
    copyTrace: 'Copy',
    copied: 'Copied',
    reference: 'Reference',
    goHome: 'Go to dashboard',
    offline: (at) => `Offline. Showing what we had at ${at}.`,
    offlineQueued: (count) =>
      count === 1
        ? '1 change is saved on this device and will send when you are back.'
        : `${count} changes are saved on this device and will send when you are back.`,
    offlineNothing: 'Anything you do now is saved here and sent when you are back.',
    importFrom: 'Import from a spreadsheet',
  },
  look: {
    colourTheme: 'Colour theme',
    colourThemeLead: 'Yours only. Everybody else keeps the school colour.',
    followSchool: (name) => `School colour (${name})`,
    accents: {
      navy: 'Navy',
      indigo: 'Indigo',
      teal: 'Teal',
      emerald: 'Green',
      violet: 'Purple',
      plum: 'Plum',
      amber: 'Amber',
      slate: 'Slate',
    },
    unavailable: 'Unavailable',
    unavailableNote: 'Not measured yet',
    notifications: 'Notifications',
    notificationsWaiting: (count) =>
      count === 1 ? '1 approval waiting on you' : `${count} approvals waiting on you`,
    notificationsNone: 'Nothing waiting on you',
    notificationsUnknown: 'Notifications could not be checked',
    noticesUnread: (count) => (count === 1 ? '1 unread notice' : `${count} unread notices`),
    noticesMarkAll: 'Mark all read',
    noticesCaughtUp: "You're all caught up",
    noticesFailed: 'Notifications could not be loaded.',
    noticesRetry: 'Retry',
    noticesLoading: 'Loading notifications',
    noticesUnreadMark: 'Unread',
    noticesNotMarked: 'Could not mark that as read. It stays unread.',
    noticesHealthDown: 'Health checks are down',
    noticesAgo: (minutes) =>
      minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} d ago`,
    nothingToChart: 'Nothing to chart yet',
    total: 'Total',
    viewAll: 'View all',
    isNew: 'New',
    noNotices: 'No notices right now',
    noEvents: 'Nothing coming up',
    rowActions: 'Actions',
    percentOf: (part, whole) => `${part} of ${whole}`,
  },
  students: {
    title: 'Student records',
    search: 'Search name or admission number',
    classFilter: 'Class',
    allClasses: 'All classes',
    sectionFilter: 'Section',
    allSections: 'All sections',
    view: 'View',
    viewTable: 'Table',
    viewGrid: 'Cards',
    colStudent: 'Student',
    colClass: 'Class',
    colStatus: 'Status',
    colActions: 'Actions',
    viewProfile: 'View profile',
    notPlaced: 'Not placed yet',
    edit: 'Edit',
    deleteFor: (name) => `Delete ${name}`,
    deleteTitle: (name) => `Delete ${name}?`,
    deleteBody: (admissionNo) =>
      `Admission number ${admissionNo}. Delete an entry made by mistake. A student who has attended, been billed or been marked cannot be deleted - withdraw them instead.`,
    deleteReason: 'Why is this entry being deleted?',
    deleteConfirm: 'Delete student',
    deleting: 'Deleting…',
    deleted: (name) => `${name} was deleted.`,
    deleteForbidden: 'Your role may read student records but not change them.',
    deleteFailed: 'That did not go through. Nothing was deleted; try again.',
    historyTitle: 'This student has records, so they cannot be deleted:',
    historyLine: (count, kind) => `${count} ${kind}`,
    historyKinds: {},
    withdrawInstead: 'Withdraw instead',
    addTitle: 'Admit a student',
    editTitle: 'Correct this record',
    addLead: 'The register beside the admissions pipeline. A school moving in has a roll already.',
    editLead: 'Anything you leave alone stays as it is.',
    changePhoto: 'Change photograph',
    addPhoto: 'Add a photograph',
    editStudent: (name) => `Edit ${name}`,
    fieldName: 'Full name',
    fieldAdmissionNo: 'Admission number',
    admissionHint: "Your school's own number. It cannot be changed afterwards.",
    fieldBranch: 'Campus',
    fieldDob: 'Date of birth',
    fieldGender: 'Gender',
    chooseGender: 'Choose',
    genderMale: 'Male',
    genderFemale: 'Female',
    fieldSection: 'Class and section',
    sectionHint: 'Leave empty for a student not yet placed.',
    fieldStatus: 'Status',
    statusHint: 'A student who leaves keeps their record. Nothing is deleted.',
    fieldPhoto: 'Photograph',
    photoHint: 'JPEG, PNG or WebP, up to 2 MB.',
    photoFailed: 'The record saved, but the photograph did not upload.',
    fieldMedical: 'Medical notes',
    fieldCounsellor: 'Counsellor notes',
    withheldFromYou: (fields) => `Your role does not include ${fields}, so it is not shown here.`,
    formSectionsLabel: 'Parts of the record',
    formSections: {
      personal: 'Personal',
      contact: 'Contact',
      health: 'Health',
      ids: 'IDs',
      background: 'Background',
    },
    sectionHasError: 'Something here needs correcting',
    detailField: {
      addressLine: 'Address',
      city: 'City or town',
      state: 'State',
      pinCode: 'PIN code',
      emergencyContactName: 'Emergency contact',
      emergencyContactPhone: 'Emergency contact phone',
      bloodGroup: 'Blood group',
      allergies: 'Allergies',
      aadhaar: 'Aadhaar number',
      apaarId: 'APAAR ID',
      pen: 'PEN (UDISE+)',
      rollNumber: 'Roll number',
      religion: 'Religion',
      socialCategory: 'Social category',
      motherTongue: 'Mother tongue',
      nationality: 'Nationality',
      previousSchool: 'Previous school',
    },
    detailProblem: {
      pin: 'A PIN code is six digits and does not start with 0.',
      phone: 'Give an Indian phone number: ten digits, with or without +91.',
      aadhaar: 'That is not an Aadhaar number: twelve digits, and the last is a check digit this one does not match. Copy it from the card again.',
      apaar: 'An APAAR ID is twelve digits.',
      category: 'Choose General, OBC, SC, ST or EWS.',
      tooLong: 'That is longer than this field holds.',
    },
    socialCategories: { General: 'General', OBC: 'OBC', SC: 'SC', ST: 'ST', EWS: 'EWS' },
    pinHint: 'Six digits, as 600040.',
    phoneHint: 'Ten digits; +91 is added for you.',
    aadhaarHint: 'All twelve digits, from the card.',
    chooseOne: 'Choose',
    hiddenFromRole: 'Hidden from your role',
    aadhaarMaskedNote: 'Only the last four are shown to your role, and you cannot change it.',
    nameRequired: 'Give the student’s name.',
    admissionRequired: 'Give the admission number.',
    statuses: {
      enrolled: 'Enrolled',
      suspended: 'Suspended',
      withdrawn: 'Withdrawn',
      alumni: 'Alumni',
    },
    admit: 'Admit',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    saveFailed: 'That did not save.',
    counted: (from, to, total) => `${from}–${to} of ${total} · click a row to open the profile`,
    countedAll: (total) => `${total} · click a row to open the profile`,
    loadingRoll: 'Loading the roll',
    nothingToShow: 'Nothing to show',
    noMatch: (query) => `No student matches “${query}”.`,
    noneInClass: 'No student in that class.',
    clearSearch: 'Clear the search',
    emptyRoll: 'No students on the roll yet',
    emptyRollNote:
      'A spreadsheet needs an admission number and a name in each row. Class and section are matched by the names your school already uses.',
    addStudent: 'Add a student',
    importShort: 'Import',
    importTitle: 'Import students from a spreadsheet',
    importLead:
      'Nothing is saved until you have seen what will happen. The check below is the real import, run and rolled back.',
    importDoneLead: 'They are on the roll.',
    importDrop: 'Drop a file here',
    importFormats:
      'CSV or tab-separated. If you have an Excel file, use File → Save As and choose CSV — a .xlsx reader would add more to this page than it is worth.',
    photoResizing: 'Resizing…',
    photoResized: (from, to) => `Resized for upload — ${from} → ${to}`,
    photoTooBig:
      'The record saved. The photograph is too large to upload, even after resizing — try one under 5 MB.',
    photoWrongType:
      'The record saved. That file is not a JPEG, PNG or WebP, so it was not uploaded.',
    photoNotAllowed: 'The record saved. Your role may not change a student’s photograph.',
    openNotAllowed:
      'That student is outside the sections your role covers, so their record cannot be opened here.',
    openFailed: 'That record could not be opened. Try again.',
    importChoose: 'Choose a file',
    importTemplate: 'Download a template',
    importNoClasses:
      'The template has no class or section filled in, because this school has none yet. Students can still be imported and placed later, or add your classes in Academic settings first.',
    importEmpty: 'That file has no rows in it.',
    importUnreadable: 'That file could not be read as text.',
    importFailed: 'The import could not be checked.',
    importRowCount: (n) => (n === 1 ? '1 row' : `${n} rows`),
    importColumn: 'Column in your file',
    importFirstValue: 'First value',
    importIsA: 'Is the',
    importIgnore: 'Ignore this column',
    importNeedsBoth: 'Match a column to the admission number and one to the name to continue.',
    importField: {
      admissionNo: 'Admission number',
      fullName: 'Name',
      dateOfBirth: 'Date of birth',
      gender: 'Gender',
      campus: 'Campus',
      className: 'Class',
      section: 'Section',
    },
    importCheck: 'Check the file',
    importCommit: (n) => (n === 1 ? 'Import 1 student' : `Import ${n} students`),
    importClean: (n) =>
      n === 1 ? '1 student is ready to import.' : `All ${n} students are ready to import.`,
    importReadTitle: 'As read from your file',
    importReadNote: 'Check the dates and classes before you import. Dates are read day first: 12-06-2014 is 12 June 2014.',
    importNotPlaced: 'No class yet',
    importNoDate: '—',
    importProblems: (n) =>
      n === 1
        ? '1 row needs fixing. Nothing will be imported until it is.'
        : `${n} rows need fixing. Nothing will be imported until they are.`,
    importLine: (n) => `Line ${n}`,
    importLanded: (n) => (n === 1 ? '1 student added' : `${n} students added`),
    importNext: 'Photographs and guardians can be added to each record afterwards.',
    importBack: 'Choose another file',
    importClose: 'Done',
    withheld: (fields) =>
      `${fields} hidden by your role, not empty. Your school admin can change that.`,
    failed: 'Students could not be loaded.',

    admittedVia: 'Admitted through',
    openApplication: 'Open the application',
    tookDays: (days) =>
      days === 0 ? 'enrolled the same day' : days === 1 ? 'took a day' : `took ${days} days`,
    cameFrom: (source) => `from ${source}`,
  },
  settings: {
    title: 'Settings',
    lead: 'The lists your school picks from. Changing one changes every form that uses it.',
    optionCount: (n) => (n === 1 ? '1 option' : `${n} options`),
    label: 'Label',
    value: 'Stored as',
    addOption: 'Add an option',
    retire: 'Retire',
    restore: 'Restore',
    retired: 'Retired',
    retireNote:
      'A retired option leaves the dropdown and stays on every record that already holds it. Nothing is deleted.',
    moveUp: 'Move up',
    moveDown: 'Move down',
    save: 'Save list',
    saving: 'Saving…',
    saved: 'Saved',
    saveFailed: 'That did not save.',
    loadFailed: 'The settings could not be loaded.',
    systemCode: 'System code',
    status: 'Status',
    actions: 'Actions',
    active: 'Active',
    reorder: 'Reorder',
    addTo: (list) => `Add ${list}`,
    editOption: (label) => `Rename ${label}`,
    retireOption: (label) => `Retire ${label}`,
    restoreOption: (label) => `Restore ${label}`,
    dragOption: (label) => `Reorder ${label}. Press space to lift, arrows to move, space to drop.`,
    newOption: 'this option',
    deleteList: (name) => `Delete the ${name} list`,
    deleteTitle: 'Delete this list',
    deleteBody: (name) =>
      `“${name}” and all of its options are removed for good. Records that already hold one of its values keep the value, but nothing will show a label for it again.`,
    typeToConfirm: (name) => `Type “${name}” to confirm`,
    deleteConfirm: 'Delete list',
    deleteFailed: 'That could not be deleted.',
    deleteOption: (label) => `Delete ${label} for good`,
    deleteOptionTitle: 'Delete this option',
    deleteOptionBody: (label) =>
      `“${label}” is removed for good. Retiring it instead takes it out of the dropdown and keeps every record that holds it readable — this does not. Any record still holding this value will show the raw code afterwards.`,
    deleteOptionConfirm: 'Delete option',
    accentTitle: 'School colour',
    accentLead:
      'Used for buttons, links and the nav rail, for everybody at this school. Light and dark stay each reader’s own choice.',
  },
  academic: {
    title: 'Academic',
    lead: 'Manage your classes, sections and subjects for the selected academic year. A class belongs to one year — next year’s Grade 8 is a different set of children, not this row edited.',
    year: 'Academic year',
    campus: 'Campus',
    allCampuses: 'All campuses',
    classes: 'Classes',
    sections: 'Sections',
    subjects: 'Subjects',
    addClass: 'Add a class',
    className: 'Class name',
    classHint: 'Whatever your school calls it: Grade 8, VIII, Std 8.',
    addSection: 'Add a section',
    sectionName: 'Section',
    sectionHint: 'A, B, Rose — whatever is written on the door.',
    room: 'Room',
    capacity: 'Seats',
    noCapacity: 'Not capped',
    addSubject: 'Add a subject',
    subjectCode: 'Code',
    subjectCodeHint: 'What gets printed where the full name will not fit: MATH, SCI-8.',
    subjectName: 'Subject',
    taughtTo: 'Taught to',
    taughtToNobody: 'No class yet',
    classCount: (n) => (n === 1 ? '1 class' : `${n} classes`),
    subjectCount: (n) => (n === 1 ? '1 subject' : `${n} subjects`),
    sectionCount: (n) => (n === 1 ? '1 section' : `${n} sections`),
    studentCount: (n) => (n === 1 ? '1 student' : `${n} students`),
    seats: (taken, capacity) => `${taken} of ${capacity} seats`,
    pickClass: 'Choose a class to see its sections.',
    noClasses: 'No classes yet',
    noClassesLead:
      'Add the classes your school runs this year. Sections, subjects and every class filter in the console read from here.',
    noSections: 'No sections in this class yet.',
    noSubjects: 'No subjects yet',
    noSubjectsLead: 'Start by adding subjects to this academic year.',
    sectionsLead: 'Add and manage sections for this class.',
    subjectsLead: 'Add the subjects taught this year, then tick which classes take each one.',
    classDetails: 'Class details',
    searchClasses: 'Search classes…',
    noMatch: (query) => `No class matches “${query}”.`,
    dragClass: (name) =>
      `Reorder ${name}. Press space to lift, arrows to move, space to drop.`,
    dragNeedsCampus: 'Choose a campus to drag classes into order — each campus has its own.',
    studentsWord: 'students',
    sortOrder: 'Sort order',
    status: 'Status',
    active: 'Active',
    onRoll: 'On roll',
    actions: 'Actions',
    deleteWord: 'Delete',
    optional: 'Optional',
    done: 'Done',
    manageSubjects: 'Manage subjects',
    manageSubjectsLead:
      'Tick the classes that take each subject, or use All to do a whole row at once. Every change saves on its own, so you can close this whenever you like.',
    everyClass: 'Every class',
    selectAll: 'All',
    clear: 'Clear',
    ofTotal: (on, total) => `${on} of ${total}`,
    tickEveryClass: (subject) => `Give ${subject} to every class shown`,
    clearEveryClass: (subject) => `Take ${subject} off every class shown`,
    noClassesToTeach: 'Add a class first — a subject has to be taught to somebody.',
    subjectCodePlaceholder: 'Subject code (e.g. MATH)',
    addClassLead: (year) => `A new class in ${year}. Sections come next, once it exists.`,
    addSectionLead: (klass) => `A new section of ${klass}.`,
    editSection: 'Edit section',
    editSectionLead: (section) => `Name, room and seats for ${section}.`,
    roomHint: 'Optional. One section per room.',
    retire: 'Retire',
    restore: 'Restore',
    retired: 'Retired',
    rename: 'Rename',
    save: 'Save',
    cancel: 'Cancel',
    saving: 'Saving…',
    deleteClass: (name) => `Delete ${name}`,
    deleteClassTitle: 'Delete this class',
    deleteClassBody: (name) =>
      `“${name}” is removed for good. This only works while the class has no sections — retiring it instead takes it out of every picker and keeps its history.`,
    deleteClassConfirm: 'Delete class',
    deleteSection: (name) => `Delete ${name}`,
    deleteSectionTitle: 'Delete this section',
    deleteSectionBody: (name) =>
      `“${name}” is removed for good. This only works while no student record names it — including a leaver’s, which keeps the section they left.`,
    deleteSectionConfirm: 'Delete section',
    deleteSubject: (name) => `Delete ${name}`,
    deleteSubjectTitle: 'Delete this subject',
    deleteSubjectBody: (name) =>
      `“${name}” is removed for good. This only works while no class takes it — retiring it instead keeps every timetable and mark sheet readable.`,
    deleteSubjectConfirm: 'Delete subject',
    typeToConfirm: (name) => `Type “${name}” to confirm`,
    readOnly: 'You can read the school’s classes and subjects here. Changing them is the principal’s.',
    loadFailed: 'The academic settings could not be loaded.',
  },
  certificates: {
    title: 'Certificates',
    lead: 'Numbers run consecutively and are never reused. A mistake is cancelled, never deleted.',
    issueTitle: 'Issue one',
    type: 'Kind',
    chooseType: 'Choose a certificate',
    meansLeaving: 'Issuing this records that the child is leaving the school.',
    noTypes: 'This school has no certificate types set up yet, so nothing can be issued.',
    noSeries: (type) =>
      `No numbering series has been opened for ${type}. Your office sets one up per year, with its prefix and width.`,
    year: 'Academic year',
    chooseYear: 'Choose a year',
    student: 'Student',
    findStudent: 'Search by name or admission number',
    particulars: 'What it says',
    particularsHint: 'Class: Grade 8 A\nPurpose: Passport application',
    willBeNumbered: (number) => `This one will be numbered ${number}.`,
    issue: 'Issue the certificate',
    issuing: 'Issuing…',
    noSeriesForYear:
      'There is no numbering series for that year at this campus. The prefix and the width are your school’s to choose.',
    noSuchStudent: 'That student could not be found.',
    cannotIssue:
      'Your role cannot issue this certificate: it may only read the register, or this student is outside the sections it covers.',
    issueFailed: 'That did not reach the server.',
    documentLabel: 'The document',
    nothingToShow: 'Issue one, or open a certificate from the register, to read it here.',
    documentFailed: 'The document could not be loaded.',
    documentNotAllowed:
      'This certificate is about a student outside the sections your role covers, so it cannot be opened here.',
    cancelled: 'Cancelled',
    registerTitle: 'The register',
    noneIssued: 'Nothing has been issued yet.',
    refresh: 'Check again',
    registerFailed: 'The register could not be loaded.',
    cancelledFor: (reason) => `Cancelled — ${reason}`,
    view: 'Read it',
    cancelIt: 'Cancel it',
    whyCancel: 'Why it is being cancelled',
    confirmCancel: 'Confirm cancellation',
    cancel: 'Never mind',
    alreadyCancelled: 'That certificate is already cancelled.',
    cannotCancel:
      'Your role cannot cancel this certificate: it may only read the register, or the student is outside the sections it covers.',
    cancelFailed: 'That did not reach the server.',
  },
  hr: {
    title: 'Staff and payroll',
    tabRegister: 'Register',
    tabPayroll: 'Payroll',
    tabLeave: 'Leave',
    search: 'Name or employee number',
    statusFilter: 'Status',
    everybody: 'Everybody',
    staffStatus: {
      active: 'Active',
      on_leave: 'On leave',
      suspended: 'Suspended',
      left: 'Left',
    },
    colPerson: 'Person',
    colRole: 'Role',
    colJoined: 'Joined',
    colLogin: 'Login',
    colStatus: 'Status',
    notRecorded: 'Not recorded',
    hasLogin: 'Has one',
    noLogin: 'None',
    nobodyMatches: 'Nobody matches that.',
    nobodyOnRegister: 'Nobody is on the register yet.',
    clear: 'Clear the filters',
    refresh: 'Check again',
    registerFailed: 'The register could not be loaded.',
    pickACampus: 'Choose a campus in the header to open a payroll run for it.',
    openFor: (campus) => `Open a run for ${campus}`,
    openRun: 'Open the run',
    opening: 'Opening…',
    runExists: 'That month already has a run for this campus.',
    noRuns: 'No payroll has been run yet.',
    runsFailed: 'The payroll runs could not be loaded.',
    payslipCount: (n) => (n === 1 ? '1 payslip' : `${n} payslips`),
    runStatus: {
      draft: 'Draft',
      approved: 'Approved',
      paid: 'Paid',
      cancelled: 'Cancelled',
    },
    nobodyOnRun: 'Nobody is on this run yet.',
    payslipsCaption: 'Payslips on this run',
    colGross: 'Gross',
    colDeductions: 'Deductions',
    colNet: 'Net',
    lop: (days) => (days === 1 ? '1 day loss of pay' : `${days} days loss of pay`),
    totals: (gross, deductions, net) => `${gross} gross · ${deductions} deducted · ${net} net`,
    approveRun: 'Approve the run',
    markPaid: 'Mark it paid',
    cancelRun: 'Cancel the run',
    runSealed: 'This run was paid while you were looking at it, and a paid run cannot be changed.',
    sealedExplained: 'A paid run is sealed and cannot be edited, un-paid or deleted.',
    decisionFailed: 'That did not reach the server.',
    addSomebody: 'Add somebody to this run',
    whoToAdd: 'Who',
    chooseSomebody: 'Choose a member of staff',
    noComponents: 'This school has no salary components set up, so nobody can be paid yet. Add them on the Salary components tab.',
    deduction: 'deduction',
    statutory: 'statutory',
    lopDays: 'Days of loss of pay',
    addToRun: 'Add to the run',
    alreadyOnRun: 'That person is already on this run.',
    everyRequest: 'Every request',
    leavePending: 'Waiting',
    leaveApproved: 'Approved',
    leaveRejected: 'Rejected',
    noLeavePending: 'No leave is waiting on you.',
    noLeaveAtAll: 'Nobody has asked for leave.',
    leaveFailed: 'The leave requests could not be loaded.',
    leaveDates: (from, to, days) =>
      days === 1 ? `${from} · 1 day` : `${from} to ${to} · ${days} days`,
    leaveStatus: {
      pending: 'Waiting',
      approved: 'Approved',
      rejected: 'Rejected',
    },
    approve: 'Approve',
    reject: 'Reject',
    noteOptional: 'A note, if you want one on the record',
    confirmApprove: 'Confirm approval',
    confirmReject: 'Confirm rejection',
    cancel: 'Cancel',
    deciding: 'Recording…',
    leaveClash: 'Approved leave already covers some of those days for this person.',
    outOfReach:
      'That is on a campus your role does not cover, so nothing was changed. Your principal can widen the role.',
    runOutOfReach: 'This run is for a campus your role does not cover.',
    runFailed: 'This run could not be opened.',
    addStaff: 'Add staff',
    editStaff: 'Edit',
    markStatus: 'Mark left or on leave',
    deleteStaff: 'Delete entry',
    rowActions: (name) => `Actions for ${name}`,
    addTitle: 'Add a member of staff',
    addLead: 'They join the register of the campus chosen in the header.',
    editTitle: (name) => `Edit ${name}`,
    fldName: 'Full name',
    fldEmpNo: 'Employee number',
    fldDesignation: 'Role / designation',
    fldCategory: 'Category',
    fldDepartment: 'Department',
    fldPhone: 'Phone',
    fldEmail: 'Email',
    fldJoined: 'Joined on',
    colDepartment: 'Department',
    colDesignation: 'Designation',
    colCategory: 'Category',
    colActions: 'Actions',
    anyOption: 'Any',
    categoryFilter: 'Category',
    departmentFilter: 'Department',
    designationFilter: 'Designation',
    loginFilter: 'App login',
    pay: {
      lead: 'What this person is paid each month, per component. A payroll run is drafted from the figures standing on the 1st of its month.',
      none: 'No salary yet. Add the components they are paid below, or they will be left out when a run puts everyone on.',
      noComponents: 'This school has no salary components yet. Add them on Staff → Salary components first.',
      earning: 'Earning',
      deduction: 'Deduction',
      since: (from: string) => `from ${from}`,
      between: (from: string, to: string) => `${from} to ${to}`,
      end: 'End',
      endConfirm: 'End it',
      lastDay: 'Last day',
      remove: 'Remove',
      removeAsk: 'Entered by mistake?',
      raiseHow: 'A raise: end the old figure the day before, then add the new one from that date. The old figure stays as history.',
      component: 'Component',
      choose: 'Choose',
      amount: 'Amount a month (₹)',
      from: 'From',
      note: 'Note',
      notePlaceholder: 'Annual increment, 10%',
      add: 'Add to salary',
      history: 'Earlier figures',
      failed: 'That did not save. Try again.',
      loadFailed: 'The salary could not be loaded.',
      noPermission: 'Your role cannot see salaries. The principal can change that in Roles & permissions.',
      retry: 'Try again',
    },
    draft: {
      button: 'Put everyone on the run',
      drafting: 'Adding everyone…',
      lead: 'From what each person is paid on the 1st of the month. Anyone already on the run is left as they are.',
      summary: (added: number, already: number) =>
        `${added} ${added === 1 ? 'payslip' : 'payslips'} added${already ? `; ${already} already on the run` : ''}.`,
      skipped: (n: number) => `${n} ${n === 1 ? 'person has' : 'people have'} no salary, so nobody drafted them at zero. Add their salary, or put them on by hand:`,
      omitted: 'Left off because the component is retired:',
      failed: 'Nobody was added. Try again.',
    },
    tabComponents: 'Salary components',
    sc: {
      lead: 'What a payslip is made of. Earnings add to pay, deductions come out of it; statutory deductions are the ones the law requires: PF, ESI, professional tax, TDS.',
      earnings: 'Earnings',
      deductions: 'Deductions',
      add: 'Add a component',
      addTitle: 'Add a salary component',
      editTitle: (name: string) => `Edit ${name}`,
      name: 'Name',
      nameNeeded: 'Give the component a name.',
      kind: 'Adds or deducts',
      earning: 'Earning: adds to pay',
      deduction: 'Deduction: comes out of pay',
      statutory: 'Statutory deduction (PF, ESI, professional tax, TDS)',
      fixedNote: 'This is already on a payslip or a salary, so whether it adds or deducts, and whether it is statutory, cannot change: paid payslips were added up that way. Retire it and add a new one instead.',
      save: 'Save',
      saving: 'Saving…',
      usual: 'Start with the usual set',
      usualLead: 'Basic, HRA, DA, conveyance and special allowance; PF, ESI, professional tax and TDS. Only the ones you do not have are added.',
      none: 'No salary components yet, so nobody can be paid.',
      noneOfKind: 'None yet.',
      failed: 'the salary components',
      writeFailed: 'That did not save. Try again.',
      edit: 'Edit',
      retire: 'Retire',
      restore: 'Restore',
      del: 'Delete',
      up: (name: string) => `Move ${name} up`,
      down: (name: string) => `Move ${name} down`,
      actions: (name: string) => `Actions for ${name}`,
      statutoryBadge: 'Statutory',
      inUseBadge: 'In use',
      retiredBadge: 'Retired',
      deleteTitle: (name: string) => `Delete ${name}?`,
      deleteBody: 'Nothing uses it yet, so it can be removed for good.',
      typePrompt: 'Type its name to confirm',
    },
    categories: { teaching: 'Teaching', administration: 'Administration', support: 'Support', transport: 'Transport' },
    save: 'Save',
    saving: 'Saving…',
    staffDuplicate: 'That employee number is already on the register.',
    staffInvalid: 'Check the highlighted details: a date or a reason is missing or wrong.',
    markTitle: (name) => `Mark ${name}`,
    markLead: 'A leaver stays on the register so past payroll keeps reconciling, and their app login ends.',
    markNewStatus: 'New status',
    markLeftOn: 'Left on',
    markReason: 'Reason',
    markSave: 'Record it',
    deleteTitle: (name) => `Delete ${name}?`,
    deleteBody: 'Only an entry made by mistake can be deleted, and only while no payslip, leave or timetable refers to it. Anyone else should be marked as left.',
    deleteReason: 'Why is it being deleted?',
    deleteConfirm: 'Delete the entry',
    noWrite: 'Your role can read the register but not change it.',
    sd: {
      addTitle: 'Add a member of staff',
      sections: 'Sections of the record',
      tabs: {
        personal: 'Personal',
        job: 'Job',
        contact: 'Contact',
        quals: 'Qualifications & IDs',
        docs: 'Documents',
        salary: 'Salary',
      },
      tabHasError: 'Something here needs fixing',
      choose: 'Choose',
      tooBig: 'That file is too large. Images may be up to 10 MB and PDFs up to 20 MB.',
      wrongType: 'That file type is not accepted. Use a PDF, or a JPEG, PNG or WebP image.',
      errName: 'Enter their full name.',
      errEmpNo: 'Enter an employee number.',
      errDesignation: 'Choose a designation.',
      errJoined: 'Enter the date they joined.',
      errPan: 'A PAN looks like ABCDE1234F.',
      errAadhaar: 'Enter the last four digits, or all twelve.',
      errExperience: 'Years of experience is a number from 0 to 60.',
      errEmail: 'That email address does not look right.',
      listGender: 'Gender',
      listBlood: 'Blood group',
      listDesignation: 'designations',
      listDepartment: 'departments',
      listEmpType: 'employment types',
      listDocType: 'document types',
      addInSettings: (list) => `Add ${list} in Settings`,
      reloadLists: 'Reload lists',
      optionsFailed: 'The lists this form chooses from could not be loaded.',
      photoTitle: 'Photograph',
      photoHint: 'JPEG, PNG or WebP, up to 10 MB. Saved when you save the record.',
      photoChoose: 'Upload photo',
      photoReplace: 'Replace photo',
      photoRemove: 'Remove photo',
      photoWrongType: 'A photograph must be a JPEG, PNG or WebP image.',
      fldGender: 'Gender',
      fldDob: 'Date of birth',
      fldBlood: 'Blood group',
      fldFather: 'Father or spouse name',
      fldAddress: 'Address',
      fldCampus: 'Campus',
      fldEmpType: 'Employment type',
      fldExperience: 'Experience before joining (years)',
      hintExperience: 'For example 6.5. Between 0 and 60.',
      fldAltPhone: 'Alternate phone',
      emergency: 'In an emergency',
      fldEmergencyName: 'Emergency contact name',
      fldEmergencyPhone: 'Emergency contact phone',
      fldQualification: 'Highest qualification',
      fldSpecialization: 'Specialization',
      fldPan: 'PAN',
      fldUan: 'UAN (provident fund)',
      fldAadhaar: 'Aadhaar number',
      hintAadhaar: 'Only the last four digits are kept.',
      docType: 'Document type',
      docTitle: 'Title (optional)',
      docTitleHint: 'B.Ed., Madras University, 2012',
      docFile: 'Document file',
      docChoose: 'Choose file',
      docLimits: 'PDF up to 20 MB, or an image up to 10 MB',
      docUpload: 'Upload',
      docQueueAdd: 'Add to list',
      docQueueNote: 'Documents added now are uploaded when you save the record.',
      docsFailed: 'The documents could not be loaded.',
      docsEmpty: 'No documents yet',
      docsEmptyLine: 'Choose a type and a file above to add a certificate.',
      docsEmptyRead: 'Nothing has been uploaded for this person.',
      docsTitle: 'Documents',
      docRemove: 'Remove',
      docQueued: 'Waiting to upload',
      docFailed: 'Not uploaded',
      preview: 'Preview',
      previewFailed: 'This file could not be opened.',
      download: 'Download',
      close: 'Close',
      failedFile: (name, why) => `${name}: ${why}`,
      savedButFiles: 'The record is saved, but these files were not uploaded:',
      fixTheMarked: 'Fix the sections marked in red.',
    },
    statTotal: 'Total staff',
    statTotalNote: (n) => `${n} active`,
    statOnLeave: 'On leave today',
    statOnLeaveNote: 'Approved leave covering today',
    statLeaveWaiting: 'Leave waiting',
    statLeaveWaitingNote: 'Requests to decide',
    statLastRun: 'Last payroll run',
    leaveAll: 'All',
    daysChip: (n) => (n === 1 ? '1 day' : `${n} days`),
    rejectTitle: (name) => `Reject ${name}'s leave`,
    rejectReason: 'Reason, shown with the decision',
    noLeaveTitle: 'Nothing is waiting on you',
    noLeaveTitleAll: 'No leave requests',
    colMonth: 'Month',
    colStaffCount: 'Staff',
    colRunStatus: 'Status',
    openRunTitle: 'Run payroll',
    openRunLead: 'Pick the month. One run per campus per month; you add payslips to it afterwards.',
    viewRun: 'Open the run',
    emptyRegisterTitle: 'Your register is empty',
    emptyRegisterLine: 'Add the first member of staff to start payroll and leave.',
    emptyRunsTitle: 'No payroll runs yet',
    emptyRunsLine: 'Run payroll for a month to see it here.',
    loginYes: 'Has an app login',
    loginNo: 'No app login',
    joinedOn: (date) => `Joined ${date}`,
    tabCount: (n) => `${n} need action`,
  },
  admissions: {
    title: 'Admissions',
    inFunnel: (n) =>
      n === 1 ? '1 application in the funnel' : `${n.toLocaleString('en-IN')} applications in the funnel`,
    loadingFunnel: 'Counting the funnel…',
    search: 'Name, reference or phone',
    stripLabel: 'Filter by stage',
    everyStage: 'Every stage',
    lead: 'Manage applications, track progress and onboard new students',
    newApplication: 'New application',
    everyStageNote: 'Total applications',
    stageNotes: {
      enquiry: 'Initial interest',
      applied: 'Applications received',
      assessment: 'Under review',
      waitlisted: 'On hold',
      offered: 'Offer letters sent',
      accepted: 'Confirmed admissions',
      enrolled: 'Completed',
      rejected: 'Not selected',
      withdrawn: 'Cancelled by applicant',
    },
    applications: 'Applications',
    applicationsLead: 'Recent applications in the admission funnel',
    viewAll: 'View all',
    noneYet: 'No applications yet',
    noneYetLead: 'They appear here once parents start submitting.',
    addFirst: 'Add your first application',
    startedTitle: 'Get started with admissions',
    startedLead: "Here's what you can do next",
    step1: 'Share the admission form',
    step1Detail: 'Publish the form link on your website, or send it to parents.',
    step2: 'Review applications',
    step2Detail: 'Assess applicants and move them through the stages.',
    step3: 'Send offers',
    step3Detail: 'Issue offer letters to the candidates you select.',
    step4: 'Complete enrolment',
    step4Detail: 'Confirm admissions and move the students onto the roll.',
    newTitle: 'New application',
    newLead: 'For a family who telephoned, walked in, or sent a form. The website form writes to the same place.',
    theChild: 'The child',
    theGuardian: 'The guardian',
    theApplication: 'The application',
    childName: 'Full name',
    dob: 'Date of birth',
    gender: 'Gender',
    choose: 'Choose',
    seekingClass: 'Applying for',
    seekingHint: 'Leave empty if the family has not decided.',
    notDecided: 'Not decided yet',
    campus: 'Campus',
    guardianName: 'Guardian name',
    guardianPhone: 'Guardian phone',
    phoneHint: 'With the country code, as +91…',
    guardianEmail: 'Guardian email',
    sourceLabel: 'How they reached us',
    sources: {
      walk_in: 'Walked in',
      phone: 'Telephoned',
      website: 'Website',
      referral: 'Referral',
      event: 'School event',
    },
    startAt: 'Start at',
    startHint: 'Later stages are decisions, and are made on the application itself.',
    stages: { enquiry: 'Enquiry', applied: 'Applied' },
    notes: 'Notes',
    createIt: 'Create application',
    creating: 'Creating…',
    createFailed: 'That application could not be created.',
    listLabel: 'Applications',
    colApplicant: 'Applicant',
    colSeeking: 'Seeking',
    colGuardian: 'Guardian',
    colStage: 'Stage',
    noClassNamed: 'No class named',
    detailLabel: 'Application',
    pickSomebody: 'Choose an applicant to see their history and move them along.',
    detailFailed: 'That application could not be loaded.',
    close: 'Close',
    seeking: 'Seeking',
    guardian: 'Guardian',
    phone: 'Phone',
    source: 'Came from',
    unknownSource: 'Not recorded',
    moveTo: 'Move to',
    enrolTitle: 'Enrol this child',
    enrolLead: (name) => `${name} joins the school. Everything else is already on the application.`,
    enrolAction: 'Enrol',
    enrolNote:
      'This creates their student record. They appear on the roster straight away, and the application keeps its history.',
    enrolFailed: 'That enrolment did not go through.',
    enrolNotAllowed:
      'Your role cannot enrol this child there: the section, or this application’s campus, is outside what it covers. Choose one of your own sections, or ask somebody who covers the whole campus.',
    admissionNo: 'Admission number',
    admissionNoHint: 'Your school’s own number. It has to be one nobody else has.',
    placeIn: 'Place in',
    placeInHint: 'Optional — a child can be enrolled before anyone decides where they sit.',
    appliedForHint: (klass) => `They applied for ${klass}.`,
    decideLater: 'Decide later',
    placeLoading: 'Finding the sections you can place a child in…',
    placeNone:
      'No section at this campus is one your role can place a child in. Enrol them without a section if your role covers the whole campus, or ask somebody who does.',
    placeFailed: 'The sections could not be loaded. You can enrol now and place them later.',
    nowhereToGo: (stage) => `Nothing moves out of ${stage}.`,
    // The stage's label is the server's word and may be anything a school
    // writes, so every sentence sets it rather than bending it into
    // grammar. "Confirm rejected" was what bending it produced.
    whyRequired: (stage) => `Why — required to move to ${stage}`,
    whyOptional: (stage) => `Why — optional for ${stage}`,
    reasonPlaceholder: 'Assessed on 14 September; no place in this year group…',
    confirmMove: (stage) => `Confirm: ${stage}`,
    cancel: 'Cancel',
    moving: (stage) => `Moving to ${stage}…`,
    noLongerAllowed: (stage) =>
      `Somebody else moved this application, so ${stage} is no longer one of its options.`,
    reasonRequired: 'That move needs a reason.',
    cannotMove: 'You may read admissions but not move anybody along.',
    moveFailed: 'That did not reach the server.',
    timelineLabel: 'History',
    movedFromTo: (from, to) => `${from} → ${to}`,
    started: (stage) => `Entered as ${stage}`,
    noneHere: 'Nobody matches that.',
    nobodyYet: 'Nobody has applied yet.',
    clear: 'Clear the filters',
    refresh: 'Check again',
    listFailed: 'The applications could not be loaded.',

    onTheRoll: 'On the roll as',
    openOnRoster: 'Open this child on the roster',
  },
  ops: {
    title: 'Schools',
    lead: 'Open a school to help with it. The school is told who you are and why, and sees everything you do.',
    open: 'Open',
    resume: 'Resume',
    alreadyOpen: 'session open',
    openTitle: (school) => `Open ${school}`,
    openLead:
      'The reason below goes into this school’s own audit trail, where their head teacher can read it. The session lasts an hour unless you close it sooner.',
    reasonLabel: 'Why you are opening it',
    reasonPlaceholder: 'Fee structure showing the wrong total, ticket 412.',
    reasonTooShort: 'A reason is a sentence, not a word.',
    confirm: (school) => `Open ${school}`,
    opening: 'Opening…',
    cancel: 'Cancel',
    openFailed: 'That did not open. Nothing has been recorded.',
    noSchools: 'No schools on this deployment yet',
    noSchoolsAction: 'They appear here as they are created',
    failed: 'The list of schools could not be loaded.',
  },
  community: {
    title: 'Reviews and doubts',
    lead: 'What learners write on a course. Reported doubts and replies wait here for a decision; every review is listed, and one that breaks the rules can be hidden with a reason.',
    module: 'Reviews and doubts',
    sectionLabel: 'Show',
    sections: { reports: 'Reported doubts', reviews: 'Reviews' },
    stats: { open: 'Open reports', visible: 'Reviews on courses', hidden: 'Hidden reviews', waiting: 'Waiting for a teacher reply' },
    search: 'Search the words, the course or the teacher',
    reportStatusLabel: 'Reports that are',
    reportStatus: { open: 'Open', actioned: 'Acted on', dismissed: 'Dismissed', all: 'All' },
    reviewStatusLabel: 'Reviews that are',
    reviewStatus: { all: 'All', visible: 'Visible', hidden: 'Hidden' },
    starsLabel: 'Stars',
    stars: (n) => `${n} ★`,
    repliedLabel: 'Teacher reply',
    replied: { any: 'Any', yes: 'Replied', no: 'Waiting' },
    col: { reported: 'What was reported', reason: 'Why', when: 'Reported', status: 'Status', stars: 'Stars', review: 'Review', course: 'Course', written: 'Written', actions: '' },
    kind: { doubt: 'Doubt', reply: 'Reply' },
    reasons: { inappropriate: 'Inappropriate', spam: 'Spam', unsafe_for_children: 'Unsafe for children', off_topic: 'Off topic', other: 'Other' },
    by: (name) => `by ${name}`,
    courseOf: (title, seller) => `${title} · ${seller}`,
    noWords: 'Stars only, no words',
    reply: (seller) => `Reply from ${seller}`,
    hiddenBecause: (reason, by) => `Hidden by ${by}: ${reason}`,
    dismiss: 'Dismiss',
    hideDoubt: 'Hide doubt',
    hideReply: 'Hide reply',
    hide: 'Hide',
    show: 'Show again',
    showing: 'Showing…',
    dialog: {
      dismiss: { title: 'Dismiss this report', lead: 'The doubt stays as it is. The reason is kept with the report.', confirm: 'Dismiss report' },
      hideDoubt: { title: 'Hide this doubt', lead: 'The doubt and its replies leave the course. Every open report on it is closed as acted on.', confirm: 'Hide doubt' },
      hideReply: { title: 'Hide this reply', lead: 'Only this reply leaves the thread. Every open report on it is closed as acted on.', confirm: 'Hide reply' },
      hideReview: { title: 'Hide this review', lead: 'It leaves the course page and the course\'s rating. It can be shown again.', confirm: 'Hide review' },
    },
    reasonLabel: 'Reason',
    reasonHint: 'Kept in the audit trail with your name.',
    reasonShort: 'Write a reason of at least 3 characters.',
    cancel: 'Cancel',
    working: 'Saving…',
    done: { dismissed: 'Report dismissed.', hidden: 'Hidden. It no longer shows to learners.', shown: 'The review shows again.' },
    stale: 'Someone else decided this already. The list is refreshed.',
    offline: 'This could not be loaded: you appear to be offline.',
    failed: 'This could not be loaded.',
    offlineAction: 'You appear to be offline. Nothing was changed.',
    decideFailed: 'That did not save. Nothing was changed.',
    emptyReports: { open: 'No open reports', actioned: 'No reports acted on yet', dismissed: 'No dismissed reports', all: 'No reports yet' },
    emptyReviews: 'No reviews yet',
    emptyFiltered: 'Nothing matches these filters',
    emptyAction: 'When learners write or report, it shows here',
  },
  shorts: {
    title: 'Shorts review',
    lead: 'Vertical clips creators send for the Shorts feed. Watch each one before it goes live; children watch this feed. A rejection’s reason is read by the creator.',
    module: 'Shorts review',
    filterLabel: 'Show shorts that are',
    tabs: { pending: 'Waiting', listed: 'Live', rejected: 'Rejected', delisted: 'Taken down', withdrawn: 'Withdrawn' },
    stats: { pending: 'Waiting for review', live: 'Live on the feed', reports: 'Open reports on live shorts', rejected: 'Rejected', shown: 'In this list' },
    by: (name) => `by ${name}`,
    course: (title) => `Links to “${title}”`,
    noCourse: 'No linked course',
    length: (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`),
    reports: (n) => (n === 1 ? '1 open report' : `${n} open reports`),
    submitted: (by, day) => `Sent by ${by} on ${day}`,
    decided: (by, day) => `Decided by ${by} on ${day}`,
    reasonIs: 'Reason given',
    watch: 'Watch',
    approve: 'Approve',
    reject: 'Reject',
    delist: 'Take down',
    cancel: 'Cancel',
    close: 'Close',
    rejectTitle: (c) => `Reject “${c}”`,
    delistTitle: (c) => `Take down “${c}”`,
    reasonLabel: 'Reason the creator will read',
    reasonHint: 'Say what to change, so they can fix it and send it again.',
    reasonShort: 'Write a reason of at least 5 characters.',
    confirmReject: 'Reject short',
    confirmDelist: 'Take it down',
    approving: 'Approving…',
    rejecting: 'Rejecting…',
    delisting: 'Taking down…',
    done: { approved: 'Approved. It is on the Shorts feed.', rejected: 'Rejected. The creator sees your reason.', delisted: 'Taken down. Its open reports are closed.' },
    stale: 'Someone else decided this short first, or its creator withdrew it. The list is refreshed.',
    offline: 'The shorts could not be loaded: you appear to be offline.',
    failed: 'The shorts could not be loaded.',
    offlineAction: 'You are offline. Nothing was decided.',
    decideFailed: 'That did not go through. Nothing was decided; try again.',
    watchFailed: 'The video could not be played.',
    emptyWhat: { pending: 'No shorts waiting for review', listed: 'No shorts live yet', rejected: 'No rejected shorts', delisted: 'No shorts taken down', withdrawn: 'No withdrawn shorts' },
    emptyAction: 'New ones appear here as creators send them',
    noThumb: 'No thumbnail',
  },
  reported: {
    title: 'Reported courses',
    lead: 'Courses learners and parents have reported. Read the report beside the course and its review history, then dismiss it, take the course off sale, or suspend the creator. Every decision keeps your reason in the audit trail.',
    module: 'Reported courses',
    filterLabel: 'Show reports that are',
    tabs: { open: 'Open', actioned: 'Acted on', dismissed: 'Dismissed' },
    stats: { open: 'Open reports', courses: 'Courses reported', actioned: 'Acted on', dismissed: 'Dismissed' },
    reasons: {
      misleading: 'Misleading',
      inappropriate: 'Inappropriate',
      copyright: 'Copyright',
      unsafe_for_children: 'Unsafe for children',
      spam: 'Spam',
      other: 'Other',
    },
    sellerKind: { school: 'School', creator: 'Creator' },
    entryStatus: { listed: 'On sale', under_review: 'Under review', withdrawn: 'Withdrawn', delisted: 'Off sale' },
    by: (name) => `by ${name}`,
    reported: (day) => `Reported on ${day}`,
    decided: (by, day) => `Decided by ${by} on ${day}`,
    detailsIs: 'What the reporter saw',
    decisionIs: 'Reason recorded',
    open: 'Review',
    detailTitle: (course) => course,
    onCourse: (n) => (n === 1 ? 'The only report on this course' : `${n} reports on this course`),
    reportsLabel: 'Reports',
    onShelf: 'Course status',
    suspended: 'Creator suspended',
    history: 'Review history',
    historyEmpty: 'No review decisions recorded for this course.',
    revision: (n, decision) => `Revision ${n} · ${decision}`,
    detailFailed: 'The report could not be loaded. Nothing was decided.',
    dismiss: 'Dismiss',
    delist: 'Take off sale',
    suspend: 'Suspend creator',
    cancel: 'Cancel',
    actionTitle: {
      dismiss: (c) => `Dismiss the report on “${c}”`,
      delist: (c) => `Take “${c}” off sale`,
      suspend: (n) => `Suspend ${n}`,
    },
    actionLead: {
      dismiss: 'The report was not borne out. The course stays on sale.',
      delist: 'The course leaves the catalogue. Learners who already bought it keep their access.',
      suspend: 'Every course of theirs leaves the shelf and checkout refuses them. Money already settled stays theirs.',
    },
    reasonLabel: 'Reason, kept in the audit trail',
    reasonShort: 'Write a reason of at least 3 characters.',
    confirmLabel: {
      delist: 'I understand this course stops selling now.',
      suspend: 'I understand every course by this creator stops selling now.',
    },
    confirmNeeded: 'Tick the box to confirm.',
    confirm: { dismiss: 'Dismiss report', delist: 'Take off sale', suspend: 'Suspend creator' },
    working: 'Saving…',
    done: {
      dismissed: 'Dismissed. The course stays on sale.',
      delisted: 'Taken off sale. Buyers keep their access.',
      suspended: (n) => (n === 1 ? 'Suspended. 1 course left the shelf.' : `Suspended. ${n} courses left the shelf.`),
    },
    stale: 'Someone else decided this report first. The list is refreshed.',
    offline: 'The reports could not be loaded: you appear to be offline.',
    failed: 'The reports could not be loaded.',
    offlineAction: 'You are offline. Nothing was decided.',
    decideFailed: 'That did not go through. Nothing was decided; try again.',
    emptyWhat: { open: 'No open reports', actioned: 'No reports acted on yet', dismissed: 'No dismissed reports' },
    emptyAction: { open: 'See dismissed reports', other: 'Back to open reports' },
  },
  brands: {
    title: 'White-label brands',
    lead: "A customer's name, logo, colours and domain on the LMS site. Nothing is served on a domain until its TXT record proves the customer owns it.",
    module: 'White-label brands',
    stats: { brands: 'Brands', live: 'Live', waiting: 'Waiting for DNS', paused: 'Paused' },
    statsNote: { live: 'Served on their domain', waiting: 'TXT record not seen yet', paused: 'Serving nothing' },
    col: { brand: 'Brand', seller: 'Seller', domain: 'Domain', shows: 'Lists', actions: 'Actions' },
    states: { live: 'Live', waiting: 'Waiting for DNS', noDomain: 'No domain', paused: 'Paused' },
    showsMarketplace: 'The whole marketplace',
    showsOwn: 'Their own courses',
    add: 'New brand',
    edit: 'Edit',
    check: 'Check DNS',
    pause: 'Pause',
    resume: 'Resume',
    formNew: 'A new white-label brand',
    formEdit: (name) => `Edit ${name}`,
    seller: 'Seller',
    sellerHint: 'The customer: a seller on the marketplace, or a school opened for its brand.',
    sellerPick: 'Choose a seller',
    sellerNone: 'Nobody is waiting for a brand. Open the customer with New customer.',
    sellerUnsold: (name) => `${name} - nothing on sale yet`,
    newCustomer: 'New customer',
    newCustomerLead: 'Not on the platform yet? Open their account here: their school, its first administrator and a plan. Their brand is made for it on this form, and their site serves once the domain is proven - empty until they publish.',
    name: 'Name on the site',
    logo: 'Logo address',
    logoHint: 'An https image address. Leave empty to use the leaf mark in their colours.',
    colours: 'Colours',
    colour: { primary: 'Primary', deep: 'Deep', cta: 'Call to action', ink: 'Text' },
    pickColour: (label) => `Pick the ${label} colour`,
    colourHint: {
      primary: 'Buttons, links, the selected tab',
      deep: 'The hero and the footer',
      cta: 'Enrol and Buy',
      ink: 'Body text: must read on white',
    },
    domain: 'Domain',
    domainHint: 'A host name like learn.customer.in - no https:// and no path. Changing it means proving it again.',
    showMarketplace: 'Show the whole marketplace',
    showMarketplaceHint: 'Off: the site lists only their own courses, with no shorts.',
    preview: 'Preview',
    previewCta: 'Enrol now',
    previewLead: 'Courses from teachers who know your syllabus',
    record: 'Prove the domain',
    recordLead: 'Ask the customer to add this TXT record where their DNS is kept, then check it here.',
    recordName: 'Record name',
    recordValue: 'Value',
    copy: 'Copy',
    copied: 'Copied',
    proven: (day) => `Proven on ${day}`,
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    checking: 'Checking…',
    invalidHex: (label) => `${label} must be a colour like #1F6FEB.`,
    nameMissing: 'Give the brand a name.',
    sellerMissing: 'Choose the seller this brand is for.',
    created: (name) => `${name} was created. Its domain goes live once the TXT record is checked.`,
    saved: (name) => `${name} was saved.`,
    provenNow: (domain) => `${domain} is proven. The brand is live.`,
    pausedNow: (name) => `${name} is paused: its domain shows the marketplace.`,
    resumedNow: (name) => `${name} is serving again.`,
    conflict: 'That seller already has a brand, or another brand has that domain.',
    offline: 'The brands could not be loaded: you appear to be offline.',
    failed: 'The brands could not be loaded.',
    offlineAction: 'You are offline. Nothing was saved.',
    saveFailed: 'That did not go through. Nothing was saved; try again.',
    emptyWhat: 'No white-label brands yet',
    emptyAction: 'Create the first brand',
  },
  moduleUsage: {
    title: 'Module usage',
    lead: 'Which modules each school uses, and which it holds but has not touched. Counted from each school’s own audit trail.',
    module: 'Schools and plans (platform)',
    statUnused: 'Held, unused 30 days',
    statUnusedNote: 'An upsell or a churn sign',
    statDaily: 'Used daily',
    statDailyNote: 'Active on 20 or more of 30 days',
    statSchools: 'Schools measured',
    filterLabel: 'Show',
    filterAll: 'All schools',
    filterUnused: 'With an unused module',
    filterDaily: 'With a daily module',
    search: 'Find a school',
    noMatch: 'No school matches.',
    signIns: (signedIn, accounts) => `${signedIn} of ${accounts} accounts signed in, last 30 days`,
    notHeld: (n) => (n === 1 ? '1 module not held' : `${n} modules not held`),
    unusedCount: (n) => (n === 1 ? '1 unused module' : `${n} unused modules`),
    allInUse: 'Every module in use',
    flagUnused: 'Unused',
    flagDaily: 'Daily',
    actions: 'actions',
    weekly: (n) => (n === 1 ? '1 person this week' : `${n} people this week`),
    days: (active, window, last) => `Active ${active} of ${window} days · last ${last}`,
    never: (window) => `Nothing in ${window} days`,
    offline: 'You are offline, so module usage could not be loaded.',
    failed: 'Module usage could not be loaded.',
    emptyWhat: 'No schools yet, so no usage to show.',
    emptyAction: 'Open a school and it appears here.',
  },
  quotes: {
    title: 'Quote builder',
    lead: 'Pick products, the optional modules inside them and the students; the price follows. Save it for a lead or a school and print it for the principal.',
    module: 'Schools and plans (platform)',
    statSaved: 'Quotes saved',
    statOpen: 'Still valid',
    statOpenValue: 'Valid quotes, a month',
    statOpenValueNote: 'Before GST',
    statExpired: 'Expired',
    stepProducts: '1. Products',
    stepModules: '2. Optional modules',
    modulesLead: 'Core modules come with each product. Add the optional ones the school wants.',
    pickProductFirst: 'Pick a product to see its optional modules.',
    noOptional: 'These products have no optional modules.',
    unpriced: 'not priced',
    perStudent: (amount) => `${amount} per student a month`,
    stepFor: '3. Students and who it is for',
    studentsLabel: 'Students',
    languageLabel: 'Quote language',
    forLabel: 'For',
    forLead: 'A lead',
    forSchool: 'A school',
    leadLabel: 'Lead',
    schoolLabel: 'School',
    pick: 'Pick one',
    noneToPick: 'None to pick yet',
    validLabel: 'Valid until',
    validHint: 'Empty: 30 days from today.',
    noteLabel: 'Note on the quote (optional)',
    summaryTitle: 'The price',
    perMonthBeforeGst: 'a month, before GST',
    nothingPicked: 'Pick a product to start.',
    perStudentLabel: 'Per student a month',
    studentsTimes: (n) => `× ${n.toLocaleString('en-IN')} students`,
    gst: 'GST at 18%',
    monthWithGst: 'A month with GST',
    yearWithGst: 'A year with GST',
    save: 'Save and number the quote',
    working: 'Saving…',
    basis: 'List prices of today. The saved quote keeps them even if prices change later.',
    saved: (number) => `Quote ${number} saved.`,
    savedTitle: 'Saved quotes',
    noQuotes: 'No quotes yet. The first one you save appears here.',
    validTill: (day) => `Valid till ${day}`,
    expiredOn: (day) => `Expired ${day}`,
    monthFor: (students) => `a month for ${students.toLocaleString('en-IN')} students`,
    print: 'Open to print',
    printNow: 'Print or save as PDF',
    closeSheet: 'Close',
    problems: {
      products: 'Pick at least one product.',
      students: 'Enter the number of students, 1 or more.',
      recipient: 'Pick the lead or school it is for.',
    },
    mayNotWrite: 'You can read quotes but not save them.',
    offlineAction: 'You are offline. Nothing was saved.',
    failed: 'That did not go through. Nothing was saved.',
    offline: 'You are offline, so the quote builder could not load.',
    loadFailed: 'The quote builder could not load.',
    emptyWhat: 'No product has a price yet, so there is nothing to quote.',
    emptyAction: 'Set the products’ prices on the Schools page first.',
    sheet: {
      title: 'Quotation',
      from: 'School management software, by Campus OS',
      to: 'Prepared for',
      dated: (day) => `Dated ${day}`,
      valid: (day) => `Valid until ${day}`,
      forStudents: (n) => `For ${n.toLocaleString('en-IN')} students`,
      item: 'Item',
      perStudent: 'Per student a month',
      monthly: 'A month',
      includes: (modules) => `Includes ${modules}`,
      optional: 'Optional module',
      monthBeforeGst: 'A month, before GST',
      terms: 'Prices are per enrolled student per month, billed monthly with GST. This quotation is valid until the date above.',
    },
  },
  moduleTiles: {
    title: (school) => `${school}'s modules`,
    lead: 'Core modules come with the product. Switch an optional one on or off from a date; nothing is deleted when it is off.',
    open: 'Modules',
    close: 'Close',
    module: 'Schools and plans (platform)',
    names: {
      administrative: 'Administrative', academics: 'Academics', examinations: 'Examinations', accounts: 'Accounts',
      library: 'Library', inventory: 'Inventory', hostel: 'Hostel', events: 'Events', sports: 'Sports',
      communication: 'Communication', learning: 'Learning', transport: 'Transport', store: 'Store', careers: 'Careers',
    },
    states: { included: 'Included', on: 'On', off: 'Off', not_held: 'Product not held', coming: 'Coming soon' },
    modulesCount: (n) => (n === 1 ? '1 module' : `${n} modules`),
    perStudent: 'Per student a month',
    monthly: 'A month',
    studentsLabel: 'Students',
    onPlanNote: 'This school is on a plan, not on products: its plan decides its modules. Give it a product to switch modules.',
    inBase: 'In the product price',
    notPriced: 'Optional, not priced yet',
    priceAdd: (amount) => `+${amount} per student a month`,
    needs: (names) => `Needs ${names}`,
    needsWhenFees: (names) => `Needs ${names} when fees are collected through us`,
    neededBy: (names) => `Needed by ${names}`,
    scheduledOn: (day) => `Switches on ${day}`,
    scheduledOff: (day) => `Switches off ${day}`,
    switchOn: 'Switch on',
    switchOff: 'Switch off',
    switchTitleOn: (module, school) => `Switch ${module} on for ${school}`,
    switchTitleOff: (module, school) => `Switch ${module} off for ${school}`,
    switchLeadOn: 'The school reaches it from the date you choose, as far as its roles allow.',
    switchLeadOff: 'It is hidden and closed from the date you choose. Nothing is deleted; it all comes back when switched on.',
    priceNow: 'Now',
    priceAfterLabel: 'After',
    perStudentMonth: 'per student a month',
    fromLabel: 'From',
    fromHint: 'Leave empty for now. Within a year.',
    reasonLabel: 'Why',
    closesNote: 'The data is kept and comes back when the module is switched on. Confirm to go ahead.',
    switchedOn: (module) => `${module} is switched on.`,
    switchedOff: (module) => `${module} is switched off.`,
    neededByRefusal: (needing, module) => `${module} is needed by ${needing}. Switch ${needing} off first.`,
    needsRefusal: (module, missing) => `${module} needs ${missing}. Switch that on first.`,
    problems: { start: 'Pick a time from now on, or leave it empty for now.', reason: 'Say why, in a few words.' },
    working: 'Saving…',
    cancel: 'Cancel',
    mayNotWrite: 'You can read modules but not switch them.',
    offlineAction: 'You are offline. Nothing was changed.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline, so the modules could not be loaded.',
    loadFailed: 'The modules could not be loaded.',
    emptyWhat: 'No modules to show.',
    emptyAction: 'Try again in a moment.',
    myTitle: 'Modules',
    myLead: 'What your school has, and what it can ask for. Switching a module off hides it; nothing is deleted.',
    statOn: 'Modules on',
    statOff: 'You can ask for',
    statOffNote: 'Ask and we will get back to you',
    statComing: 'Coming soon',
    coreNote: 'Comes with your product.',
    optionalNote: 'Optional: priced per student.',
    ask: 'Ask for this module',
    askTitle: (module) => `Ask for ${module}`,
    askLead: 'This goes to our team as a support ticket. We will reply there with the price and a start date.',
    noteLabel: 'Anything we should know (optional)',
    sendAsk: 'Send the request',
    asked: (module, ticket) => `Asked for ${module}. Your ticket is #${ticket}.`,
    mayNotAsk: 'Only someone who can raise support tickets can ask for a module.',
  },
  productSales: {
    title: 'Products',
    lead: 'The five products we sell, alone or together. A school holds products from a date; once it holds any, its products decide its modules, not its plan.',
    module: 'Schools and plans (platform)',
    names: { school_erp: 'School ERP', lms: 'LMS', transport: 'Transport', marketplace: 'Marketplace', careers: 'Careers' },
    blurbs: {
      school_erp: 'Admissions, attendance, fees, exams, timetable, HR and the rest.',
      lms: 'Courses and assignments, the Learn app and the marketplace.',
      transport: 'Routes, stops, buses, crew, live tracking and boarding.',
      marketplace: 'Our vendor catalogue and the vendor portal, for parents.',
      careers: 'Our careers network and candidate portal. Built last.',
    },
    mrrTitle: 'Monthly revenue by product',
    perMonth: 'a month',
    perYearLabel: 'A year',
    schoolsWithProducts: 'Schools on products',
    byProduct: 'By product',
    schoolsCount: (n) => (n === 1 ? '1 school' : `${n} schools`),
    studentsCount: (n) => (n === 1 ? '1 student' : `${n.toLocaleString('en-IN')} students`),
    monthlyOf: (amount) => `${amount} a month`,
    notPriced: 'Not priced yet',
    perStudentMonth: 'per student a month',
    statSchools: 'Schools',
    statStudents: 'Students',
    statMonthly: 'A month',
    setPrice: 'Set the price',
    priceLabel: 'Per student a month, in rupees',
    priceHint: 'The list price. Optional modules are priced on their own.',
    priceProblem: 'Enter a price in rupees, 0 or more.',
    savePrice: 'Save the price',
    priceSaved: (product) => `${product}'s price is saved.`,
    schoolsTitle: 'Schools and their products',
    schoolsLead: 'Add a product to a school or end one, from now or from a date. Every change is kept in the audit trail.',
    onPlan: 'On a plan',
    heldSince: (day) => `Held since ${day}`,
    startsOn: (day) => `starts ${day}`,
    endsOn: (day) => `ends ${day}`,
    add: 'Add',
    end: 'End',
    addTitle: (product, school) => `Add ${product} to ${school}`,
    endTitle: (product, school) => `End ${product} for ${school}`,
    addLead: 'The school reaches its modules from the date you choose, as far as its roles allow.',
    endLead: 'Its modules close from the date you choose. Nothing is deleted; it all comes back if the product does.',
    fromLabel: 'From',
    fromHint: 'Leave empty for now. Within a year.',
    reasonLabel: 'Why',
    closesTitle: 'This closes modules the school holds data in:',
    closesNote: 'The data is kept and comes back if the school takes the product again. Confirm to go ahead.',
    confirmClose: 'Close them and go ahead',
    added: (product, school) => `${product} added to ${school}.`,
    ended: (product, school) => `${product} ended for ${school}.`,
    problems: { start: 'Pick a time from now on, or leave it empty for now.', reason: 'Say why, in a few words.' },
    working: 'Saving…',
    cancel: 'Cancel',
    already: 'Nothing changed: the school is already like that at that moment, or another change starts then.',
    mayNotWrite: 'You can read products but not change them.',
    offlineAction: 'You are offline. Nothing was changed.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline, so the products could not be loaded.',
    loadFailed: 'The products could not be loaded.',
    emptyWhat: 'No schools yet, so no products are held.',
    emptyAction: 'Open a school, then sell it a product here.',
  },
  payouts: {
    title: 'Creator payouts',
    lead: 'What each creator is owed and what reached their bank, copied from their own books after every settlement import. Failed and reversed lines come first. A flag marks a line for follow-up; it moves no money.',
    module: 'Creator payouts',
    filterLabel: 'Show payout lines that are',
    tabs: { all: 'All', failed: 'Failed', reversed: 'Reversed', pending: 'On its way', settled: 'Settled' },
    stats: { attention: 'Need follow-up', pending: 'Net on its way', settled: 'Net settled', flagged: 'Flagged' },
    statsNote: {
      attention: (f) => (f === 1 ? '1 already flagged' : `${f} already flagged`),
      pending: (n) => (n === 1 ? '1 line' : `${n} lines`),
      settled: (n) => (n === 1 ? '1 line' : `${n} lines`),
    },
    states: { pending: 'On its way', settled: 'Settled', failed: 'Failed', reversed: 'Reversed' },
    col: { creator: 'Creator', state: 'State', orders: 'Sales', sales: 'Paid by learners', commission: 'Commission + GST', refunds: 'Refunds', net: 'Creator’s net', settled: 'Reached the bank', follow: 'Follow-up' },
    statement: (name) => `Statement: ${name}`,
    statementLead: 'Every payout line for this creator, in every state.',
    statementBack: 'All creators',
    openStatement: (name) => `Open ${name}’s statement`,
    short: (diff) => `${diff} short of net`,
    ref: (ref) => `Ref ${ref}`,
    flagged: (by, day) => `Flagged by ${by} on ${day}`,
    flag: 'Flag',
    flagTitle: (name) => `Flag a payout to ${name}`,
    flagLead: 'Say what is wrong, for whoever picks it up. Nothing is moved.',
    noteLabel: 'Note',
    noteShort: 'Write a note of at least 3 characters.',
    confirmFlag: 'Flag line',
    flagging: 'Flagging…',
    cancel: 'Cancel',
    done: 'Flagged for follow-up.',
    stale: 'Someone else flagged this line first. The list is refreshed.',
    offline: 'The payouts could not be loaded: you appear to be offline.',
    failed: 'The payouts could not be loaded.',
    offlineAction: 'You are offline. Nothing was flagged.',
    flagFailed: 'That did not go through. Nothing was flagged; try again.',
    emptyWhat: { all: 'No payout lines yet', failed: 'No failed payouts', reversed: 'No reversed payouts', pending: 'Nothing on its way', settled: 'Nothing settled yet' },
    emptyAction: { all: 'Check again', filtered: 'Show every line' },
  },
  reviews: {
    title: 'Course review',
    lead: 'Courses schools and independent creators have offered to sell on the network. Approving lists one for open learners; a rejection’s note is read by the seller.',
    filterLabel: 'Requests',
    tabs: { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' },
    seller: (name) => name,
    meta: (lessons, revision) => `${lessons} ${lessons === 1 ? 'lesson' : 'lessons'} · revision ${revision}`,
    submitted: (by, at) => `Offered by ${by} on ${at}`,
    decidedBy: (by, at) => `Decided by ${by} on ${at}`,
    noteIs: 'Reviewer’s note',
    preview: 'Preview as a learner',
    approve: 'Approve',
    reject: 'Reject',
    previewTitle: (course) => `Preview ${course}`,
    previewLead: (minutes) =>
      `This opens a read-only, ${minutes}-minute preview of this course’s lessons, and nothing else of the school. The reason below goes into the school’s own audit trail, where they can read your name and why.`,
    previewReasonLabel: 'Why you are opening it',
    previewReason: (course, revision) => `Network review of ${course}, revision ${revision}.`,
    previewReasonShort: 'A reason is a sentence, not a word.',
    previewOpen: 'Open the preview',
    previewOpening: 'Opening…',
    previewFailed: 'That did not open. Nothing has been recorded.',
    previewClosed:
      'This course is no longer waiting for review: it was decided, withdrawn or changed. The queue has been refreshed. Nothing was recorded.',
    previewPlayerLead:
      'A read-only preview of this course for the network review. It ends on its own, and nothing is recorded for any learner.',
    previewBack: 'Back to the review queue',
    previewEnded: 'This preview has ended. Open it again from the review queue.',
    approveTitle: (course) => `Approve ${course}`,
    approveNoteLabel: 'Note for the school (optional)',
    approveNoteHint: 'The school reads this on the course’s network state.',
    confirmApprove: 'Approve and list it',
    approving: 'Approving…',
    rejectTitle: (course) => `Reject ${course}`,
    rejectNoteLabel: 'What the school must change',
    rejectNoteHint: 'Required. The school reads this exactly as written.',
    noteRequired: 'A rejection needs a note: tell the school what to change.',
    confirmReject: 'Reject with this note',
    rejecting: 'Rejecting…',
    cancel: 'Cancel',
    stale:
      'This review is out of date: the school changed the course or someone else decided it. The queue has been refreshed. Nothing was recorded.',
    decideFailed: 'That decision was not recorded. Please try again.',
    offlineAction: 'You are offline. Deciding and previewing need a connection; nothing was sent.',
    decided: { approved: 'Approved.', rejected: 'Rejected, with your note.' },
    emptyWhat: {
      pending: 'No courses are waiting for review',
      approved: 'Nothing approved yet',
      rejected: 'Nothing rejected yet',
    },
    emptyAction: 'They appear here as schools offer them',
    failed: 'The review queue could not be loaded.',
    offline: 'You are offline, so the review queue could not be loaded.',
    module: 'platform operations',
    sellerFilterLabel: 'Seller',
    sellerTabs: { all: 'All sellers', school: 'Schools', creator: 'Creators' },
    creatorBadge: 'Independent creator',
    kyc: (state) => `KYC: ${state}`,
    kycHint: 'A creator’s course sells only once their KYC is active.',
    openCreator: 'Creator profile',
  },
  creators: {
    title: 'Creators',
    lead: 'Independent teachers who sell on the marketplace. A creator goes on sale only when Route has activated their linked account and you approve their KYC; asking for information, rejecting and suspending need a reason the creator reads.',
    filterLabel: 'KYC state',
    states: {
      submitted: 'Waiting',
      needs_info: 'Needs info',
      active: 'Active',
      suspended: 'Suspended',
      rejected: 'Rejected',
      draft: 'Not submitted',
    },
    pan: 'PAN',
    bank: 'Bank account',
    bankLast4: (last4) => `•••• ${last4}`,
    ifsc: 'IFSC',
    route: 'Route',
    routeNone: 'not opened',
    submittedOn: (at) => `Submitted ${at}`,
    changedOn: (at) => `Changed ${at}`,
    notYet: '—',
    openProfile: 'Open profile',
    canSell: 'On sale',
    cannotSell: 'Not on sale',
    emptyWhat: {
      submitted: 'No creators are waiting for a KYC decision',
      needs_info: 'Nobody has been asked for more information',
      active: 'No creator is active yet',
      suspended: 'No creator is suspended',
      rejected: 'No creator has been rejected',
      draft: 'Every creator who signed up has submitted',
    },
    emptyAction: 'Creators appear here as they submit their PAN and bank account in the studio',
    failed: 'The creator list could not be loaded.',
    offline: 'You are offline, so the creator list could not be loaded.',
    module: 'creator KYC',
    back: 'All creators',
    profileLead: 'What the creator submitted, as the API keeps it, and what Route says about their linked account.',
    factsTitle: 'KYC',
    legalName: 'Legal name',
    stateCode: 'State code',
    revision: 'Revision',
    submitted: 'Submitted',
    changed: 'State changed',
    masked: 'Masked as stored. The full PAN and account number went to Route and are not kept here.',
    routeTitle: 'Route linked account',
    routeAccount: 'Account',
    routeStatus: 'Route says',
    routeError: 'Route’s last refusal',
    routeNotOpened: 'No linked account yet. It opens when the creator submits.',
    routeReady: 'Activated by Route',
    routePending: 'Not activated by Route yet',
    reasonIs: 'Reason the creator reads',
    actionsTitle: 'Decision',
    noActions: (state) => `Nothing to decide while the KYC is ${state.toLowerCase()}.`,
    decisions: { approve: 'Approve', ask_for_info: 'Ask for info', reject: 'Reject', suspend: 'Suspend' },
    decisionTitle: {
      approve: (name) => `Approve ${name}`,
      ask_for_info: (name) => `Ask ${name} for information`,
      reject: (name) => `Reject ${name}`,
      suspend: (name) => `Suspend ${name}`,
    },
    reasonLabel: {
      ask_for_info: 'What the creator must send or correct',
      reject: 'Why the KYC is rejected',
      suspend: 'Why the creator is suspended',
    },
    reasonHint: 'Required. The creator reads this exactly as written.',
    reasonRequired: 'This needs a reason the creator can read: a sentence, not a word.',
    approveHint: 'Puts the creator on sale. Their courses still pass course review one by one.',
    approveNeedsRoute: 'Route has not activated this creator’s linked account yet, so approving would be refused. Wait for Route, or ask the creator for information.',
    confirm: {
      approve: 'Approve and put on sale',
      ask_for_info: 'Send the request',
      reject: 'Reject with this reason',
      suspend: 'Suspend with this reason',
    },
    deciding: 'Recording…',
    cancel: 'Cancel',
    decided: {
      approve: 'Approved. The creator is on sale.',
      ask_for_info: 'Sent. The creator is off sale until they resubmit.',
      reject: 'Rejected, with your reason.',
      suspend: 'Suspended. The creator is off sale.',
    },
    stale: 'This KYC changed since you opened it: the creator resubmitted or someone else decided. It has been reloaded. Nothing was recorded.',
    decideFailed: 'That decision was not recorded. Please try again.',
    offlineAction: 'You are offline. Deciding needs a connection; nothing was sent.',
    coursesTitle: 'Courses in review',
    coursesLead: 'This creator’s courses in the course review queue.',
    coursesEmpty: 'This creator has not offered a course for review yet.',
    coursesHidden: 'Course review is not one of your cells, so this creator’s courses are not shown.',
    coursesFailed: 'The creator’s courses could not be loaded.',
    openReviews: 'Open course review',
    notFound: 'No such creator',
    notFoundAction: 'The link may be old. Go back to the creator list.',
    profileFailed: 'This creator could not be loaded.',
    profileOffline: 'You are offline, so this creator could not be loaded.',
    detailsTitle: 'Full details',
    detailsLead: 'The full PAN, bank account and address are kept for review. Viewing them is recorded against your name.',
    revealDetails: 'View full details',
    hideDetails: 'Hide',
    revealTitle: (name) => `View ${name}’s full details`,
    revealWarning: 'Your name is recorded each time you view a creator’s full PAN and bank account.',
    revealConfirm: 'Record and view',
    revealing: 'Opening…',
    revealFailed: 'The details could not be opened. Nothing is shown; please try again.',
    detailsNotKept: 'This creator submitted before their details were kept. They must submit once more.',
    needsAccess: 'You do not hold the access this needs on creator KYC.',
    email: 'Email',
    accountNumber: 'Account number',
    address: 'Address',
    routeNotSetUp: 'Razorpay isn’t set up on Campus OS yet.',
    connectTitle: 'Razorpay',
    connectLead: 'Send this creator’s kept details to Razorpay so their linked account can be opened.',
    connectSend: 'Send to Razorpay',
    connecting: 'Sending…',
    connected: 'Sent to Razorpay.',
    connectRefused: 'Razorpay refused these details.',
    connectSilent: 'Razorpay did not answer. Nothing was changed; you can try again.',
  },
  disputes: {
    title: 'Refund disputes',
    lead: 'Refund requests outside the network refund policy. Approving refunds the learner in full from the seller’s account; a refusal’s note is read by the learner.',
    refusal: {
      not_paid: 'No payment found',
      window_closed: 'Refund window closed',
      watched_too_much: 'Watched too much',
    },
    paidOn: 'Paid on',
    refundUntil: 'Refundable until',
    watched: 'Watched',
    askedOn: 'Asked on',
    reasonIs: 'Learner’s reason',
    approve: 'Approve',
    refuse: 'Refuse',
    approveTitle: (course) => `Refund ${course}`,
    approveNoteLabel: 'Note (optional)',
    approveNoteHint: (amount) => `Refunds ${amount} in full, with a GST credit note against the seller’s invoice.`,
    confirmApprove: 'Approve and refund',
    approving: 'Refunding…',
    refuseTitle: (course) => `Refuse the refund for ${course}`,
    refuseNoteLabel: 'Why it is refused',
    refuseNoteHint: 'Required. The learner reads this exactly as written.',
    noteRequired: 'A refusal needs a note: tell the learner why.',
    confirmRefuse: 'Refuse with this note',
    refusing: 'Refusing…',
    cancel: 'Cancel',
    stale: 'This dispute was already decided by someone else. The queue has been refreshed. Nothing was recorded.',
    decideFailed: 'That decision was not recorded. Please try again.',
    aggregator: 'The payment aggregator did not complete the refund. Nothing was charged; you can try again.',
    offlineAction: 'You are offline. Deciding needs a connection; nothing was sent.',
    decided: { approved: 'Approved. The refund has been opened.', refused: 'Refused, with your note.' },
    emptyWhat: 'No refund disputes are waiting',
    emptyAction: 'They appear here when a learner asks outside the policy',
    failed: 'The dispute queue could not be loaded.',
    offline: 'You are offline, so the dispute queue could not be loaded.',
    module: 'network refund disputes',
  },
  marketplace: {
    title: 'Marketplace',
    lead: 'What learners paid on the marketplace, what the platform kept, refunds, who signed up, and which courses sell and get finished. Small counts of people are hidden so nobody can be picked out.',
    module: 'marketplace analytics',
    rangeLabel: 'Range',
    ranges: { d7: 'Last 7 days', d30: 'Last 30 days', d90: 'Last 90 days', year: 'Last 12 months' },
    periodLabel: 'By',
    periods: { day: 'Day', week: 'Week', month: 'Month' },
    kpi: { gmv: 'Learners paid (GMV)', commission: 'Platform commission', refunds: 'Refunded', orders: 'Orders' },
    kpiNote: {
      gmv: (net) => `${net} after refunds`,
      commission: (gst) => `plus ${gst} GST, net of refunds`,
      refunds: (n) => (n === 1 ? '1 refund' : `${n} refunds`),
      orders: (school, creator) => `${school} from schools · ${creator} from creators`,
    },
    salesTitle: 'Sales by period',
    seriesGmv: 'Learners paid (₹)',
    seriesCommission: 'Commission (₹)',
    seriesRefunds: 'Refunded (₹)',
    sellersTitle: 'Who sold',
    sellers: { school: 'Schools', creator: 'Creators' },
    sellersCentre: 'Orders',
    signupsTitle: 'Who signed up',
    signups: { adults: 'Adults', children: 'Children added by parents', creators: 'New creators on the shelf' },
    withheld: 'Hidden',
    withheldNote: (n) => `Counts from 1 to ${n - 1} are hidden, so nobody can be picked out.`,
    completionTitle: 'Finished the course',
    completionLabel: 'watched 90% or more',
    completionNote: (learners) => `of ${learners} learners who bought in this range`,
    completionWithheld: 'Too few learners in this range to show.',
    topSalesTitle: 'Top courses by sales',
    topCompletionTitle: 'Most finished courses',
    orders: (n) => (n === 1 ? '1 order' : `${n} orders`),
    completed: (pct) => `${pct} finished`,
    noCourses: 'No sales in this range.',
    noCompletion: 'No course has 5 learners in this range yet.',
    refundsTitle: 'Refund requests',
    refundPolicy: 'Refunded at once (inside the promise)',
    refundDispute: 'Sent to Campus OS (outside it)',
    refundOpen: 'Waiting for a decision',
    refundDeclined: 'Declined',
    creatorsTitle: 'Creators by sales',
    colCreator: 'Creator',
    colOrders: 'Orders',
    colSales: 'Learners paid',
    colCommission: 'Commission',
    noCreators: 'No creator sold anything in this range.',
    emptyWhat: 'No marketplace activity in this range',
    emptyAction: 'Try a longer range',
    failed: 'The marketplace numbers could not be loaded.',
    offline: 'The marketplace numbers could not be loaded: you appear to be offline.',
  },
  commission: {
    stats: { schools: 'Schools’ default', creators: 'Creators’ default', overrides: 'Overrides in force', promos: 'Promotions running' },
    statNone: 'Not set',
    kindLabel: 'Whose sales',
    kinds: { school: 'Schools', creator: 'Creators' },
    scopeLabel: 'Applies to',
    scopes: { default: 'Everyone (the default)', category: 'One category', creator: 'One creator', course: 'One course' },
    scopeShort: { default: 'Default', category: 'Category', creator: 'Creator', course: 'Course' },
    defaultName: (kind) => (kind === 'creator' ? 'Every creator' : 'Every school'),
    targetLabel: 'Which one',
    targetSearch: 'Search by title or name',
    targetPick: 'Choose one',
    targetNone: 'Nothing matches',
    targetFailed: 'The list could not be loaded.',
    endLabel: 'Ends (optional)',
    endHint: 'For a promotion. When it ends, whatever was in force under it applies again.',
    promoLabel: 'Promotion name (optional)',
    pastSales: 'Only orders opened from its start take it. Past sales, their refunds and invoices keep the rate they were sold at.',
    colAppliesTo: 'Applies to',
    colUntil: 'Until',
    runsOn: 'Runs on',
    overlaps: 'Overlaps another',
    filterAll: 'All',
    filterScope: 'Scope',
    filterStatus: 'Status',
    previewTitle: 'Which rate would apply',
    previewLead: 'Pick a course, and a moment if not now. The most specific rule in force wins: the course, then its creator, then its category, then the default.',
    previewCourse: 'Course',
    previewAt: 'At',
    previewAtHint: 'Leave empty for now.',
    previewWins: 'Applies',
    previewOffers: 'In force here',
    previewNothing: 'Nothing here',
    previewNone: 'No rule is in force for this course: the checkout would refuse the sale.',
    previewFailed: 'The preview could not be loaded.',
    previewPick: 'Choose a course to see the rate a sale of it would take.',
    title: 'Network commission',
    lead: 'What the platform takes from a network course sale. One operator proposes a rate from a later moment and a different one approves it. Orders already opened keep the rate they were opened under.',
    inForce: 'In force for new orders',
    noneInForce: 'No rate has started yet.',
    terms: (gst, account, from) => `GST ${gst} · to ${account} · from ${from}`,
    noAccount: 'no account',
    pendingTitle: (rate, from) => `Proposed: ${rate} from ${from}`,
    proposedBy: (by, at, expires) => `${by} proposed this at ${at}. It lapses at ${expires} if nobody approves it.`,
    waitingOnAnother: 'You proposed this, so a different operator must approve it.',
    state: { pending: 'Waiting for approval' },
    approve: 'Approve',
    withdraw: 'Withdraw',
    working: 'Working…',
    approved: 'Approved. The rate applies to orders opened from its start.',
    withdrawn: 'Withdrawn. The rate in force is unchanged.',
    proposed: 'Proposed. The other operators have been told; nothing changes until one of them approves it.',
    stale: 'Somebody decided this first, or it lapsed. The page has been refreshed. Nothing was recorded.',
    ownProposal: 'You proposed this rate, so somebody else must approve it.',
    mayNotPropose: 'You may read the rate but not propose one.',
    actFailed: 'That was not recorded. Please try again.',
    offlineAction: 'You are offline. Proposing and approving need a connection; nothing was sent.',
    proposeTitle: 'Propose a new rate',
    proposeLead: 'Replaces any proposal still waiting. A different operator must approve it within seven days and before it starts.',
    rateLabel: 'Commission (%)',
    rateHint: 'Of the course price before GST. 0 to 50.',
    gstLabel: 'GST on the commission (%)',
    accountLabel: 'Platform linked account',
    accountHint: 'acc_… Needed for any rate above 0%.',
    startLabel: 'Starts',
    startHint: 'Later than now, and within a year.',
    noteLabel: 'Why',
    propose: 'Propose',
    problems: {
      rate: 'The commission is a number from 0 to 50.',
      gst: 'GST on the commission is a number from 0 to 28.',
      account: 'A linked account id starts with acc_.',
      needsAccount: 'A rate above 0% needs the platform’s linked account.',
      start: 'A new rate starts later than now.',
      note: 'Say why, in a few words: the approver reads it.',
     target: 'Choose the category, creator or course it applies to.', end: 'The end must come after the start, and the default never ends.' },
    historyTitle: 'Every rate',
    colRate: 'Rate',
    colFrom: 'From',
    colStatus: 'Status',
    colDecided: 'Decided by',
    rateStatus: { scheduled: 'Scheduled', in_force: 'In force', ended: 'Ended', past: 'Past' },
    emptyWhat: 'No commission terms are recorded',
    emptyAction: 'The terms are seeded by a migration; ask engineering',
    failed: 'The commission could not be loaded.',
    offline: 'You are offline, so the commission could not be loaded.',
    module: 'network commission',
  },
  claudeAddon: {
    title: 'Claude add-on',
    lead: 'Choose which Claude model reads for your school and, if you want one, a monthly spending cap. The platform switches the add-on on; Claude only ever proposes, and a person commits.',
    module: 'claude addon',
    chooseTitle: 'Model',
    estimateNote: 'Costs shown are rough estimates per student per year, from our planning figures. They are not a quote; your bill follows what is actually used.',
    defaultNote: 'You have not chosen yet, so Sonnet is in use.',
    tierName: { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', auto: 'Auto' },
    tierBlurb: {
      haiku: 'Fastest and cheapest. Good for typed or clearly written work.',
      sonnet: 'The balanced choice for everything.',
      opus: 'The most careful reader. Best for hard handwriting and long answers.',
      auto: 'Picks a model for each task, so easy work stays cheap.',
    },
    perStudent: (cost) => `about ${cost} per student per year (estimate)`,
    modelIs: (model) => `Model: ${model}`,
    autoModel: 'Model: chosen per task',
    capLabel: 'Monthly cap (US dollars)',
    capHint: 'Optional. Leave blank for no cap. Once a month reaches it, paid Claude work stops until next month or a higher cap.',
    capApprox: (inr, rate) => `approx. ${inr} (approx. rate of ₹${rate} to the dollar, not a live rate)`,
    noCap: 'No cap: spending is not limited.',
    problems: {
      notNumber: 'The cap must be a number of dollars.',
      negative: 'The cap cannot be below 0.',
      zero: 'The cap must be at least $0.01. Leave it blank for no cap.',
      tooHigh: 'The cap cannot be more than $100,000 a month.',
      cents: 'The cap can have at most two decimal places.',
    },
    spendTitle: (since) => `Spent this month (from ${since})`,
    spendNoCap: (inr) => `approx. ${inr}. No cap is set.`,
    spendOfCap: (cap, inr) => `of a ${cap} cap · approx. ${inr}`,
    capReached: 'The monthly cap is reached. Paid Claude work is paused until next month or until you raise the cap.',
    save: 'Save',
    working: 'Working…',
    saved: 'Saved.',
    stale: 'The add-on was switched off while you were editing, so nothing was saved. The page has reloaded.',
    mayNotChange: 'You may read this but not change it.',
    actFailed: 'That could not be saved. Nothing was changed.',
    offlineAction: 'You are offline. Nothing was saved; try again when you are connected.',
    off: 'Off',
    askTitle: 'The Claude add-on is not switched on',
    askBody: 'Ask the platform to switch it on for your school. Once it is on, you can choose the model and a monthly cap here.',
    emptyWhat: 'No models are offered yet.',
    emptyAction: 'Ask the platform',
    failed: 'The Claude add-on could not be loaded.',
    offline: 'You are offline, so the Claude add-on could not be loaded.',
  },
  schoolSupport: {
    title: 'Support',
    lead: 'Ask the platform team for help and follow the conversation here.',
    module: 'support',
    raise: 'Raise a ticket',
    colNumber: 'No.',
    colSubject: 'Subject',
    colStatus: 'Status',
    colUpdated: 'Last activity',
    status: { open: 'Open', inProgress: 'In progress', waitingOnSchool: 'Waiting on you', closed: 'Closed' },
    categoryLabel: 'Category',
    category: { billing: 'Billing', bug: 'Something is broken', howTo: 'How do I', data: 'My data', other: 'Other' },
    priorityLabel: 'Priority',
    priority: { low: 'Low', normal: 'Normal', urgent: 'Urgent' },
    subjectLabel: 'Subject',
    bodyLabel: 'What happened',
    send: 'Send',
    cancel: 'Cancel',
    back: 'All tickets',
    ticketTitle: (n) => `Ticket #${n}`,
    fromSchool: 'You',
    fromSupport: 'Support',
    replyLabel: 'Your reply',
    replySend: 'Reply',
    closedNote: 'This ticket is closed. Raise a new one if you need more help.',
    rateTitle: 'How was the help with this?',
    rateStar: (n) => `${n} of 5`,
    rateComment: 'Anything to add? (optional)',
    rateSend: 'Send rating',
    rated: (n, comment) => `You rated this ${n} of 5${comment ? `: ${comment}` : '.'}`,
    rateFailed: 'The rating did not go through. Try again.',
    raised: 'Your ticket was sent.',
    replied: 'Your reply was sent.',
    closedConflict: 'This ticket was closed in the meantime. Raise a new one.',
    sendFailed: 'That could not be sent. Nothing was saved.',
    emptyWhat: 'You have not raised any tickets.',
    emptyAction: 'Raise a ticket',
    failed: 'Your tickets could not be loaded.',
    offline: 'You are offline, so your tickets could not be loaded.',
    threadFailed: 'This ticket could not be loaded.',
    listSearch: 'Search subject or ticket number...',
    raisedFrom: 'Raised from',
    raisedTo: 'Raised to',
    filterAll: 'All',
    listNoMatch: 'No ticket matches these filters.',
    clearFilters: 'Clear filters',
  },
  supportImages: {
    attach: 'Attach image',
    hint: (count, max) => `${count} of ${max} images. You can also paste or drop pictures into the message.`,
    remove: (name) => `Remove ${name}`,
    tooMany: 'Only 5 images can go with one message.',
    notImage: (name) => `${name} is not a JPEG, PNG or WebP picture, so it was left out.`,
    tooBig: (name) => `${name} is still over 10 MB after shrinking, so it was left out.`,
    offline: 'You are offline, so pictures cannot be attached.',
    imageFailed: 'Could not load.',
    retry: 'Try again',
    open: (name) => `Open ${name} full size`,
    messageImages: 'Images on this message',
    refused: 'The server did not accept one of the pictures. Nothing was sent.',
  },
  supportDesk: {
    priorityLabel: 'Priority',
    internalTag: 'Internal note - the school does not see this',
    addNote: 'Add as internal note',
    noteAdded: 'Internal note added.',
    savedReplies: 'Insert a saved reply',
    noSavedReplies: 'No saved replies yet.',
    manageReplies: 'Saved replies',
    repliesTitle: 'Saved replies',
    repliesLead: 'Answers the desk gives often. Insert one into a reply, change it if needed, then send.',
    replyTitle: 'Title',
    replyBody: 'Reply',
    newReply: 'New saved reply',
    saveReply: 'Save',
    editReply: 'Edit',
    deleteReply: 'Delete',
    assignTo: 'Assign to...',
    assignedTo: (name) => `Assigned to ${name}.`,
    markWaiting: 'Waiting on school',
    markedWaiting: 'Marked as waiting on the school.',
    reopen: 'Reopen',
    reopenReason: 'Why it is open again (kept as an internal note)',
    reopenNeedsReason: 'Say why, in a sentence.',
    reopened: 'Reopened.',
    priorityChanged: 'Priority changed.',
    late: 'Late',
    lateNoReply: (over) => `No reply, ${over} over target`,
    lateUnresolved: (over) => `Unresolved, ${over} over target`,
    lateOnly: 'Late only',
    listSearch: 'Search school, ticket number or subject...',
    priorityAll: 'Any priority',
    priorities: { urgent: 'Urgent', normal: 'Normal', low: 'Low' },
    assigneeAny: 'Anyone',
    assigneeMine: 'Mine',
    assigneeNone: 'Unassigned',
    raisedFrom: 'Raised from',
    raisedTo: 'Raised to',
    colPriority: 'Priority',
    colRaised: 'Raised',
    listNoMatch: 'No ticket matches these filters.',
    title: 'Support desk',
    lead: 'Every school’s tickets. Assign one, reply, and close it when it is done.',
    module: 'platform support',
    filterAll: 'All',
    colSchool: 'School',
    colNumber: 'No.',
    colSubject: 'Subject',
    colStatus: 'Status',
    colAssigned: 'Assigned to',
    colUpdated: 'Last activity',
    unassigned: 'Nobody yet',
    open: 'View',
    assignToMe: 'Assign to me',
    assigned: 'Assigned to you.',
    replyLabel: 'Reply to the school',
    replySend: 'Send reply',
    closeTicket: 'Close ticket',
    closeNoteLabel: 'A last message (optional)',
    closed: (by) => `Closed by ${by}.`,
    closedConflict: 'This ticket is already closed.',
    actionFailed: 'That did not go through. Nothing was changed.',
    emptyWhat: 'No school has raised a ticket.',
    emptyAction: 'Refresh',
    failed: 'The queue could not be loaded.',
    offline: 'You are offline, so the queue could not be loaded.',
    threadFailed: 'This ticket could not be loaded.',
    counts: (open, inProgress, waiting) => `${open} open, ${inProgress} in progress, ${waiting} waiting on the school`,
  },
  adoption: {
    howTitle: 'How to read adoption health',
    howLead: (days) => `Each school gets a score from 0 to 100: the average of four signals from the last ${days} days, all counted from what the school actually recorded. A signal with nothing to measure yet (no fees due, no sections) is left out, not counted as zero.`,
    bandRange: { healthy: '70 to 100', watch: '40 to 69', atRisk: 'Below 40', noData: 'Nothing recorded yet' },
    signal: {
      logins: { what: 'Of the school\u2019s active accounts, how many signed in.', low: 'People have logins but are not using them: offer training, resend the welcome texts.' },
      attendance: { what: 'Of the weekdays, on how many any class had attendance marked.', low: 'Attendance is still on paper: help teachers start with the teacher app.' },
      online_fees: { what: 'Of the fees collected, how much came online (UPI, card, netbanking).', low: 'Parents are paying cash: switch on online payment and tell parents.' },
      homework: { what: 'Of the sections, how many were set any homework.', low: 'Teachers are not using homework: show them how, in a short session.' },
    },
    averageScore: 'Average score',
    colWeakest: 'Weakest signal, and what to do',
    weakest: (name, score) => `${name}: ${score}%`,
    allStrong: 'Every signal is strong.',
    search: 'Search schools...',
    bandFilter: { all: 'All', healthy: 'Healthy', watch: 'Watch', at_risk: 'At risk', no_data: 'No data' },
    noMatch: 'No school matches these filters.',
    title: 'Adoption health',
    lead: 'How much each school actually uses the product, counted from what it recorded. No estimates.',
    module: 'platform tenants',
    window: (days) => `Last ${days} days`,
    colSchool: 'School',
    colScore: 'Score',
    colBand: 'Health',
    colComponents: 'What it is made of',
    band: { healthy: 'Healthy', watch: 'Watch', atRisk: 'At risk', noData: 'No data' },
    component: { logins: 'Sign-ins', attendance: 'Attendance marked', onlineFees: 'Fees collected online', homework: 'Homework set' },
    share: (n, d) => `${n} of ${d}`,
    noMeasure: 'nothing to measure',
    noScore: 'No score yet',
    sandboxBadge: 'Sandbox',
    resetButton: 'Reset to seed data',
    resetTitle: (name) => `Reset ${name}`,
    resetLead: 'This deletes everything this sandbox school has recorded and puts the seed data back. It cannot be undone.',
    resetConfirmLabel: (slug) => `Type ${slug} to confirm`,
    resetDo: 'Reset sandbox',
    cancel: 'Cancel',
    resetDone: (rows) => `The sandbox was reset. ${rows} rows were replaced.`,
    mismatch: 'That is not the school’s slug. Nothing was reset.',
    notSandbox: 'This school is not a sandbox and cannot be reset.',
    blocked: 'This sandbox holds records that cannot be deleted. Nothing was changed.',
    resetFailed: 'The reset did not go through. Nothing was changed.',
    emptyWhat: 'There are no schools yet.',
    emptyAction: 'Refresh',
    failed: 'Adoption health could not be loaded.',
    offline: 'You are offline, so adoption health could not be loaded.',
  },
  platformAddon: {
    title: 'Claude add-on',
    lead: 'Switch the Claude add-on on or off for a school, now or from a date. It is a billing act: each switch is kept, and a wrong one is corrected by a later switch.',
    module: 'platform ai addon',
    colSchool: 'School',
    colState: 'Add-on',
    colSince: 'Since',
    manage: 'Manage',
    on: 'On',
    off: 'Off',
    neverSwitched: 'never switched',
    sumOn: 'Switched on',
    sumOff: 'Switched off',
    sumScheduled: 'Changes scheduled',
    sumSpend: 'Spend this month',
    sumSpendHint: 'List price, every school',
    tierLabel: 'Model',
    sinceLabel: 'Since',
    seeUsage: 'See usage and insights',
    close: 'Close',
    rowFailed: 'could not load',
    scheduledAt: (on, at) => `${on ? 'on' : 'off'} from ${at}`,
    scheduledBadge: 'Scheduled',
    spendNoCap: (spent) => `Spent this month: ${spent}. No cap set.`,
    spendOfCap: (spent, cap) => `Spent this month: ${spent} of a ${cap} cap.`,
    capReached: 'Cap reached.',
    historyTitle: 'Switch history',
    noHistory: 'This school has never been switched.',
    colFrom: 'From',
    colSwitch: 'Switch',
    colReason: 'Reason',
    colBy: 'By',
    formTitle: 'Switch',
    formLead: 'Off takes effect at its moment, even mid-month: Claude work is refused from then on.',
    optOn: 'Switch on',
    optOff: 'Switch off',
    fromLabel: 'From',
    fromHint: 'Leave blank for now. A future date schedules it, up to a year ahead.',
    reasonLabel: 'Reason',
    apply: 'Apply switch',
    working: 'Working…',
    problems: {
      reason: 'Say why, in 1 to 500 characters.',
      date: 'That is not a date and time.',
      past: 'The moment cannot be in the past. Leave it blank for now.',
      far: 'The moment cannot be more than a year ahead.',
    },
    switched: (school) => `Switch recorded for ${school}.`,
    stale: 'It is already in that state at that moment, or that moment is taken. The school has reloaded; nothing was recorded.',
    mayNotSwitch: 'Your role may read this but not switch the add-on.',
    actFailed: 'That could not be recorded. Nothing was changed.',
    offlineAction: 'You are offline. Nothing was recorded; try again when you are connected.',
    emptyWhat: 'There are no schools on this deployment yet.',
    emptyAction: 'Open schools & plans',
    failed: 'The schools could not be loaded.',
    offline: 'You are offline, so the schools could not be loaded.',
  },
  platformTenants: {
    title: 'Schools',
    lead: 'The plan each school is on, the modules it gets, and the annual revenue (ARR) the plans add up to. A plan change takes effect from a date and is audited.',
    mrrTitle: 'Annual recurring revenue (list prices)',
    mrrNow: 'Now',
    mrrAfter: 'If every scheduled change lands',
    mrrOnPlan: (n) => `${n} ${n === 1 ? 'school' : 'schools'} on a plan`,
    mrrNoPlan: (n) => `${n} ${n === 1 ? 'school' : 'schools'} with no plan, counted at nothing`,
    tenantsTitle: 'Schools',
    plansPageTitle: 'Plans',
    plansLead: 'What a school can be on: the price, per student per year or per school per month, and the modules it opens. A change to a plan is audited.',
    searchSchools: 'Search schools...',
    searchPlans: 'Search plans...',
    planFilterLabel: 'Plan',
    planFilterAll: 'All plans',
    planFilterNone: 'No plan',
    noMatch: 'Nothing matches the search.',
    clearFilters: 'Clear',
    colJoined: 'Joined',
    colCreated: 'Created',
    colUpdated: 'Last changed',
    joinedFrom: 'Joined from',
    joinedTo: 'Joined to',
    createdFrom: 'Created from',
    createdTo: 'Created to',
    viewCards: 'Cards',
    viewTable: 'Table',
    perStudentYearUnit: 'per student / year',
    perMonthUnit: 'per school / month',
    modulesCount: (n) => (n === 1 ? '1 module' : `${n} modules`),
    schoolsCount: (n) => (n === 1 ? '1 school' : `${n} schools`),
    campusesCount: (n) => (n === 1 ? '1 campus' : `${n} campuses`),
    closedCampuses: (n) => `${n} closed`,
    colCampuses: 'Campuses',
    capShort: 'Student cap',
    moreModules: (n) => `+${n} more`,
    kpiSchools: 'Schools',
    kpiOnPlan: 'On a plan',
    kpiNoPlan: 'Without a plan',
    kpiNoPlanHint: 'Counted at nothing',
    byPlan: 'By plan',
    noRevenueYet: 'No school is on a plan yet.',
    perMonthShort: '/ year',
    joinedOn: (day) => `Joined ${day}`,
    modulesMeter: 'Modules open',
    colSchool: 'School',
    colPlan: 'Package',
    colModules: 'Modules',
    colScheduled: 'Scheduled',
    noPlan: 'No plan: nothing closed',
    modulesOpen: (open, closed) => `${open} open, ${closed} closed`,
    closedMore: (n) => `+${n} more`,
    scheduledAt: (plan, at) => `${plan} from ${at}`,
    since: (at) => `since ${at}`,
    changePlan: 'Change package',
    productsAdded: 'Products added:',
    productsClosed: 'Products closed:',
    modulesOpened: 'Modules opened:',
    modulesClosed: 'Modules closed:',
    changeTitle: (plan) => `What moving to ${plan} changes`,
    changeNone: 'The same products and modules as now.',
    assignTitle: (school) => `Package for ${school}`,
    assignLeadOn: (plan) => `On ${plan} now. Pick the package it moves to, and from when.`,
    assignLeadNone: 'Pick the package this school is on, and from when.',
    planLabel: 'Package',
    planPick: 'Choose a package',
    fromLabel: 'From',
    fromHint: 'Leave empty for now. Not in the past, and within a year.',
    reasonLabel: 'Why',
    assign: 'Put on this package',
    confirmClose: 'Confirm and close these modules',
    closesData: (modules) => `This closes ${modules}, which the school holds data in. The data is kept, not deleted, and comes back when the school returns to a plan with the module.`,
    assigned: 'Plan recorded. It applies from the date chosen.',
    already: 'The school is already on this plan at that time, or that moment is taken. Nothing was recorded.',
    cancel: 'Cancel',
    plansTitle: 'Plans',
    newPlan: 'New package',
    editPlan: 'Edit',
    colKey: 'Key',
    colName: 'Name',
    colPrice: 'Price',
    colCap: 'Student cap',
    colSchools: 'Schools',
    uncapped: 'Uncapped',
    retired: 'Retired',
    planFormTitle: (editing) => (editing ? 'Edit package' : 'New package'),
    planFormLead: 'Choose what the package includes and what a school pays for it.',
    pricingLabel: 'Pricing',
    basisShortStudent: 'Per student',
    basisShortSchool: 'Per school',
    unitPerStudentYear: 'per student / year',
    unitPerSchoolMonth: 'per school / month',
    summaryTitle: 'Summary',
    summaryProducts: (n) => (n === 1 ? '1 product' : `${n} products`),
    summaryOptional: (n) => (n === 1 ? '1 optional module' : `${n} optional modules`),
    summaryExample: (students, amount) => `A school of ${students} students pays ${amount} a year`,
    summaryNoPrice: 'Set a price to see what a school pays.',
    keyLabel: 'Key',
    keyHint: 'Lower case letters, digits and _. Cannot change later.',
    nameLabel: 'Name',
    priceLabel: 'Price per month (₹)',
    basisLabel: 'Priced',
    basisPerSchool: 'Per school, per month',
    basisPerStudent: 'Per student, per year',
    pricePerStudentLabel: 'Price per student per year (₹)',
    perStudentYear: (rupees) => `${rupees} per student / year`,
    perMonth: (rupees) => `${rupees} / month`,
    capLabel: 'Student cap',
    capHint: 'Recorded and shown; not enforced yet.',
    modulesLabel: 'Included modules',
    packageLabel: 'What the package holds',
    packageHint: 'Tick the products. Under each, switch off any optional module this package leaves out.',
    coreIncluded: (n) => `${n} core modules, included`,
    optionalIncluded: (n) => (n === 1 ? '1 optional module included' : `${n} optional modules included`),
    colProducts: 'Products',
    planAppliesTo: (n) =>
      n === 1 ? 'Changes apply to 1 school on this package.' : `Changes apply to ${n} schools on this package.`,
    packageClosesLead:
      'Saving this closes modules these schools hold data in. The data is kept, out of reach, and comes back if the package includes the module again.',
    packageClosesConfirm: 'Close them and save',
    savedApplied: (n, scheduled) =>
      `Plan saved. ${n === 1 ? '1 school was' : `${n} schools were`} moved to the new package` +
      (scheduled > 0
        ? `, and ${scheduled === 1 ? '1 school scheduled onto it gets' : `${scheduled} schools scheduled onto it get`} it from their start.`
        : '.'),
    retireLabel: 'Retire this plan (no new school can be put on it)',
    save: 'Save',
    saved: 'Plan saved.',
    working: 'Working…',
    problems: {
      key: 'The key is 2 to 32 characters: a letter, then letters, digits or _.',
      name: 'Give the plan a name.',
      price: 'The price is zero or more rupees.',
      cap: 'The cap is a whole number, or empty.',
      products: 'Tick at least one product.',
      reason: 'Say why, in a few words: it stays in the audit trail.',
      plan: 'Choose a package first.',
      start: 'A plan cannot start in the past.',
    },
    offlineAction: 'You are offline. This needs a connection; nothing was sent.',
    mayNotWrite: 'You may read schools and plans but not change them.',
    actFailed: 'That was not recorded. Please try again.',
    emptyWhat: 'No schools or plans yet',
    emptyAction: 'Schools appear here once they are set up on the platform',
    failed: 'Schools and plans could not be loaded.',
    offline: 'You are offline, so schools and plans could not be loaded.',
    module: 'schools and plans',
  },
  actingAs: {
    act: 'Act as a user',
    stop: 'Stop acting',
    formTitle: (school) => `Act as a user of ${school}`,
    lead: 'You will see the console exactly as that person does. The school reads your reason, and every action carries both your names in its audit trail. Money, consent, roles and AI confirmations are never allowed; a parent or pupil is read-only.',
    loginLabel: 'Their email or phone',
    loginHint: 'As they sign in with it, e.g. head@school.example or +919876543210.',
    reasonLabel: 'Why (the school reads this)',
    minutesLabel: 'For how long',
    minutes: (n) => `${n} minutes`,
    start: (school) => `Act as them at ${school}`,
    working: 'Starting…',
    cancel: 'Cancel',
    problems: {
      login: 'Give the email or phone the person signs in with.',
      reason: 'Say why in a sentence: at least eight characters.',
    },
    refused: {
      notFound: 'Nobody at that school signs in with that.',
      noRole: 'That account is disabled or holds no role, so there is nothing to act as.',
      conflict: 'You already have a session open in this school. Stop it first.',
      schoolRefuses: 'This school has switched off acting as its users.',
      platformUser: 'A platform user cannot be acted as.',
      mayNot: 'You may not act as a school’s users.',
      offline: 'You are offline. This needs a connection; nothing was sent.',
      failed: 'That did not start. Please try again.',
    },
    stopped: (ended) => (ended > 0 ? 'Stopped. The session ended in the school’s audit.' : 'There was no live session to stop.'),
    banner: (user, school) => `You are acting as ${user} at ${school}. Everything you do is in their audit trail under both your names.`,
    bannerReadOnly: 'Read-only',
    bannerUntil: (time) => `until ${time}`,
    bannerStop: 'Stop acting',
  },
  network: {
    heading: 'Network catalogue',
    lead: 'On the network your course is shown to open learners and you stay the seller. Our team reviews every course before it is listed, and again when its lessons change.',
    state: {
      not_submitted: 'Not offered to the network yet.',
      pending: 'Waiting for our team’s review.',
      approved: 'Approved and listed on the network.',
      rejected: 'Turned down. The note below says what to change.',
      changed: 'The lessons or price changed, so it came off the network. Resubmit to have it reviewed again.',
      withdrawn: 'You withdrew it from the network. Seats already bought are untouched.',
    },
    badge: {
      not_submitted: 'Not offered',
      pending: 'In review',
      approved: 'Listed',
      rejected: 'Rejected',
      changed: 'Changed, resubmit',
      withdrawn: 'Withdrawn',
    },
    revision: (n) => `Revision ${n}`,
    submittedAt: (at) => `Offered ${at}`,
    reviewedAt: (at) => `Reviewed ${at}`,
    noteHeading: 'Reviewer’s note',
    offer: 'Offer to the network',
    resubmit: 'Resubmit for review',
    working: 'Sending…',
    withdraw: 'Withdraw from the network',
    withdrawing: 'Withdrawing…',
    needsPrice: 'Set a price above and put the course on sale first. The network needs a price to list.',
    needsApprover: 'Offering to the network and withdrawing need the approver level on Smart LMS.',
    failed: 'The network state could not be loaded.',
    offline: 'You are offline, so the network state could not be loaded.',
    notSentOffline: 'You are offline. Nothing was sent.',
    refused: 'The school’s request was not accepted. Nothing was recorded.',
    conflict: 'This course’s state has just changed. The state has been refreshed.',
    module: 'Smart LMS',
  },
  courseSales: {
    heading: 'Sales and GST documents',
    lead: 'Each sale of this course with the document it was billed on. A refunded taxable sale shows the credit note that reversed its tax invoice.',
    taxInvoice: (number) => `Tax invoice ${number}`,
    billOfSupply: (number) => `Bill of supply ${number}`,
    notInvoiced: 'Not invoiced: never paid',
    kind: {
      self: 'For themselves',
      student: 'For a child',
      section: 'For a section',
      class: 'For a class',
      network: 'Network sale',
    },
    status: { pending: 'Awaiting payment', paid: 'Paid', failed: 'Failed', refunded: 'Refunded' },
    seats: (n) => (n === 1 ? '1 seat' : `${n.toLocaleString('en-IN')} seats`),
    creditNote: (number, on, amount) => `Credit note ${number}, issued ${on}, for ${amount}`,
    exemptNoNote: 'No credit note: an exempt sale’s bill of supply charged no tax to reverse.',
    awaitingNote: 'No credit note: refunded before credit notes covered school sales. Ask your accountant to issue one.',
    more: (shown, total) => `Showing the latest ${shown} of ${total.toLocaleString('en-IN')} sales.`,
    empty: 'Nobody has bought this course yet',
    failed: 'The sales could not be loaded.',
    offline: 'You are offline, so the sales could not be loaded.',
    module: 'Smart LMS',
  },
  fees: {
    title: 'Fee structure',
    lead: 'What each class is charged, and in how many instalments. Not what has been billed.',
    plansTitle: 'Structures',
    statusFilter: 'Status',
    anyStatus: 'Any status',
    statusOf: { draft: 'Draft', active: 'In force', archived: 'Retired' },
    campusDefault: 'Campus default',
    plan: (name, year) => `${name} · ${year}`,
    nothingChosen: 'No structure chosen',
    chooseOne: 'Choose a structure to see what it charges.',
    gridTitle: (name) => name,
    gridCaption: (name) => `Fee heads and instalments for ${name}`,
    gridMeta: (instalments, year) =>
      `${instalments} ${instalments === 1 ? 'instalment' : 'instalments'} · ${year}`,
    instalment: (n) => `Instalment ${n}`,
    cellLabel: (head, instalment) => `${head}, instalment ${instalment}, in rupees`,
    colHead: 'Fee head',
    colYear: 'Year',
    colTotal: 'Total',
    notWaivable: 'not waivable',
    save: 'Save amounts',
    saving: 'Saving…',
    activate: 'Put in force',
    reopen: 'Reopen as draft',
    bulkOpen: (drafts) => `Put drafts in force (${drafts})`,
    bulkTitle: 'Put drafts in force',
    bulkLead: 'Each ticked structure becomes billable to every family in its class - the same as pressing Put in force on each one. Check the totals before you confirm.',
    bulkAll: 'All priced drafts',
    bulkNothingPriced: 'Nothing priced yet',
    bulkConfirm: (ticked) => (ticked === 1 ? 'Put 1 in force' : `Put ${ticked} in force`),
    bulkDone: (count) => (count === 1 ? '1 fee structure is now in force.' : `${count} fee structures are now in force.`),
    bulkSkipped: (count) => (count === 1 ? '1 could not go:' : `${count} could not go:`),
    bulkNoneWent: 'None of these could be put in force. Open each one to see what is missing.',
    bulkNotAllowed: 'Putting a structure in force needs approval rights on fee structures.',
    archive: 'Retire',
    frozen: (status) => `This structure is ${status.toLowerCase()}, so its amounts are closed.`,
    nothingToSave: 'Enter at least one amount before saving.',
    nothingToBill: 'There are no amounts on this structure, so putting it in force would bill nothing.',
    closedForEditing: 'This structure is no longer a draft, so its amounts cannot change.',
    saveFailed: 'That did not save. Nothing has been changed.',
    noPlans: 'No fee structures yet',
    noPlansAction: 'Create one for a class and a year',
    failedPlans: 'The fee structures could not be loaded.',

    // --------------------------------------------------- the screen itself

    statPriced: 'Classes priced',
    statPricedNote: (priced, classes) => `${priced} of ${classes} in the register`,
    statYear: 'Charged for the year',
    statYearNote: (year) => `Structures in force · ${year}`,
    statAverage: 'Average per class',
    statAverageNote: (n) => (n === 1 ? 'Across 1 priced class' : `Across ${n} priced classes`),
    statSchemes: 'Discounts on offer',
    statSchemesNote: (granted) =>
      granted === 0 ? 'None granted yet' : granted === 1 ? '1 granted' : `${granted} granted`,

    tabClasses: 'Classes',
    tabHeads: 'Fee heads',
    tabSchemes: 'Discounts & scholarships',

    searchLabel: 'Search structures',
    searchPlaceholder: 'Search a class or a structure',
    addStructure: 'Add structure',
    nothingFound: 'Nothing matches that',
    nothingFoundAction: 'Clear the search and the status filter',

    colNo: '#',
    colClass: 'Class',
    colTotalFee: 'Total fee',
    colInstalments: 'Instalments',
    colHeads: 'Fee heads',
    colStatus: 'Status',
    colActions: 'Actions',
    instalmentCount: (n) => (n === 1 ? 'One payment' : `${n} instalments`),
    moreHeads: (n) => `+${n}`,
    unpriced: 'No amounts yet',
    edit: 'Edit amounts',
    duplicate: 'Copy to another class',
    remove: 'Delete',
    backToList: 'All structures',

    addTitle: 'Add a fee structure',
    addLead: 'It starts as a draft. Nothing is billed until you put it in force.',
    fieldName: 'Name',
    fieldNameHint: 'What the school calls this plan: “Grade 6 — standard”.',
    fieldClass: 'Class',
    fieldClassHint: 'Leave it on the campus default to price every class that has none of its own.',
    campusWide: 'Campus default',
    alreadyPriced: 'already priced',
    fieldYear: 'Academic year',
    fieldInstalments: 'Instalments',
    fieldInstalmentsHint: 'How many times a year it is billed. Most schools bill by term.',
    create: 'Create draft',
    cancel: 'Cancel',
    nameTaken: 'That class and year already have a structure by this name.',

    duplicateTitle: (name) => `Copy ${name}`,
    duplicateLead:
      'The amounts are copied onto another class as a new draft. The original is untouched.',
    fieldUplift: 'Add a percentage',
    fieldUpliftHint:
      'Every amount goes up by this much, rounded to the rupee. Leave it at 0 to copy as is.',
    upliftPreview: (from, to) => `${from} would become ${to}`,
    noClassLeft: 'Every class already has a structure of its own.',

    deleteTitle: 'Delete this structure?',
    deleteBody: (name) =>
      `${name} and its amounts go for good. A structure that has billed anybody cannot be ` +
      'deleted — retire it instead, and the invoices it raised keep their explanation.',
    deleteConfirm: 'Delete structure',
    typeToConfirm: (name) => `Type ${name} to confirm`,
    onlyDraftsGo: 'This structure is in force, so it cannot be deleted. Retire it instead.',

    headsLead:
      'What a fee slip is made of. A head is named once and charged by every structure that ' +
      'wants it, so a report can add up transport across the school.',
    colKey: 'Key',
    colWaivable: 'Waivable',
    colInUse: 'In use',
    addHead: 'Add a head',
    headKey: 'Key',
    headKeyHint: 'Lower case, stable across years. Reports join on it: “tuition”, “lab_fee”.',
    headName: 'Name',
    mayBeWaived: 'May be waived',
    mayNotBeWaived: 'Never waived',
    charged: (n) => (n === 1 ? 'On 1 structure' : `On ${n} structures`),
    chargedByNothing: 'Not charged yet',
    noHeads: 'No fee heads yet',
    noHeadsAction: 'Add tuition first — every structure is built from heads',
    keyTaken: 'That key is taken. A key is what reports join on across years, so it is not reused.',

    schemesLead:
      'What the school offers, before anybody is given one. Granting a discount to a family ' +
      'happens on their invoice and is somebody’s decision to approve.',
    addScheme: 'Add a discount',
    editScheme: 'Edit discount',
    colScheme: 'Discount',
    colKind: 'Kind',
    colTakesOff: 'Takes off',
    colAppliesTo: 'Applies to',
    colGranted: 'Granted',
    wholeBill: 'The whole bill',
    offered: 'Offered',
    retired: 'Retired',
    grantedTo: (n) => (n === 1 ? '1 family' : `${n} families`),
    grantedToNobody: 'Nobody yet',
    noSchemes: 'No discounts or scholarships yet',
    noSchemesAction: 'Add the ones the school already offers, such as a sibling discount',
    schemeName: 'Name',
    schemeKind: 'Kind',
    schemeKindHint: 'How it groups in a report: sibling, staff, merit, need, trust.',
    schemeAbout: 'Who it is for',
    schemeMeasure: 'What it takes off',
    measurePercent: 'A percentage',
    measureAmount: 'A fixed amount',
    schemePercent: 'Percentage',
    schemeAmount: 'Amount in rupees',
    schemeHead: 'Off which head',
    schemeHeadHint: 'Leave it on the whole bill unless the discount is only on one head.',
    schemeOffered: 'Still offered',
    schemeOfferedHint:
      'Turning this off stops it being granted and keeps every grant already made.',
    saveScheme: 'Save discount',
    failedSchemes: 'The discounts could not be loaded.',
    deleteSchemeTitle: 'Delete this discount?',
    deleteSchemeBody: (name) =>
      `${name} goes for good. One that has been granted to anybody cannot be deleted, ` +
      'because those waivers point back at it.',
    retireInstead:
      'Retire it instead: it stops being offered and keeps explaining what was granted.',
  },
  finance: {
    title: 'Invoices and payments',
    scope: (campus, year) => `${campus} · ${year}`,
    everyCampus: 'Every campus you reach',
    collectionTitle: 'Collection',
    billed: 'Billed',
    collected: 'Collected',
    outstanding: 'Outstanding',
    donutLabel: (percent, collected, billed) =>
      `${percent.toFixed(1)}% collected — ${collected} of ${billed}`,
    invoiceCount: (n, year) =>
      n === 1 ? `1 invoice in ${year}` : `${n.toLocaleString('en-IN')} invoices in ${year}`,
    nothingBilled: 'Nothing has been billed for this year yet.',
    failedCollection: 'The collection figures could not be loaded.',
    settlementsTitle: 'Settlements',
    inEscrow: 'Collected, not yet in the school’s account',
    settledSoFar: (amount) => `${amount} has settled`,
    paymentCount: (n) => (n === 1 ? '1 payment' : `${n.toLocaleString('en-IN')} payments`),
    latest: (date) => `latest ${date}`,
    noPayments: 'No payments have come through yet.',
    through: (provider) => `Through ${provider}.`,
    noProviderYet: 'No payment aggregator is chosen yet — DEC-02.',
    failedSettlements: 'The settlement figures could not be loaded.',
    escrow: {
      held: 'Held',
      settling: 'Settling',
      settled: 'Settled',
      failed: 'Failed',
    },
    owingTitle: 'Who still owes',
    owedBy: (amount, students) =>
      students === 1 ? `${amount} from 1 student` : `${amount} from ${students} students`,
    colStudent: 'Student',
    colOwed: 'Owed',
    colOverdue: 'Overdue',
    colInvoices: 'Invoices',
    unplaced: 'Not placed yet',
    notYetDue: 'Not yet due',
    daysLate: (days) => (days === 1 ? '1 day late' : `${days} days late`),
    nobodyOwes: 'Nobody owes anything for this year.',
    pastTheEnd: 'There is nothing on this page.',
    refresh: 'Check again',
    failedOwing: 'The outstanding list could not be loaded.',
  },
  approvals: {
    title: 'Waiting on you',
    counted: (n) => (n === 1 ? '1 decision' : `${n} decisions`),
    andMore: (n) => (n === 1 ? 'And one more.' : `And ${n} more.`),
    askedBy: (who) => `asked by ${who}`,
    approve: 'Approve',
    reject: 'Reject',
    whyApprove: 'Why you are approving this',
    whyReject: 'Why you are rejecting this',
    reasonPlaceholder: 'Minuted at the committee on 12 September…',
    confirmApprove: 'Confirm approval',
    confirmReject: 'Confirm rejection',
    cancel: 'Cancel',
    oncePressed: 'A decision is recorded once and cannot be edited afterwards.',
    approving: 'Approving…',
    rejecting: 'Rejecting…',
    approved: 'Approved',
    rejected: 'Rejected',
    alreadyDecided: (who) => `${who} decided this a moment ago.`,
    somebody: 'Somebody else',
    didNotSend: 'That did not reach the server.',
    tryAgain: 'Try again',
    allClear: 'Nothing is waiting on you.',
    refresh: 'Check again',
    failed: 'The approval queue could not be loaded.',
    modules: {
      student_records: 'Student records',
      attendance: 'Attendance',
      exams_grading: 'Exams and grading',
      fee_structure: 'Fee structure',
      invoicing_payments: 'Invoices and payments',
      staff_hr_payroll: 'Staff and payroll',
      ai_student_insights: 'Student insights',
      smart_lms: 'Learning',
      transport: 'Transport',
      roles_audit: 'Roles and audit',
    },
  },
  claudeUsage: {
    title: 'Claude usage',
    lead: 'How much the schools use the Claude add-on, what it costs at list price, and how often teachers accept what it proposes.',
    module: 'platform ai addon',
    window: (days) => `${days} days`,
    windowLabel: 'Period',
    custom: 'Custom',
    customFrom: 'From',
    customTo: 'To',
    clearDate: 'Clear',
    spend: 'Spend',
    proposals: 'Proposals',
    acceptance: 'Accepted',
    tokens: 'Tokens',
    approxInr: (rupees) => `about ${rupees}`,
    vsBefore: (pct, days) => `${pct > 0 ? '+' : ''}${pct}% on the ${days} days before`,
    noBefore: 'Nothing in the period before to compare with',
    acceptedOfDecided: (accepted, decided) => `${accepted.toLocaleString()} of ${decided.toLocaleString()} decided`,
    tokensSplit: (input, output) => `${input} in, ${output} out`,
    dailyTitle: 'Every day',
    dailyLegendAccepted: 'Accepted',
    dailyLegendRejected: 'Rejected',
    dailyLegendPending: 'Waiting',
    dailyLegendCost: 'Spend',
    dayTip: (day, proposals, cost) => `${day}: ${proposals} proposals, ${cost}`,
    insightsTitle: 'Insights',
    noInsights: 'Nothing stands out in this period.',
    byKindTitle: 'By kind of work',
    byModelTitle: 'By model',
    schoolsTitle: 'Schools',
    colSchool: 'School',
    colState: 'Add-on',
    colTier: 'Model',
    colProposals: 'Proposals',
    colAccepted: 'Accepted',
    colSpend: 'Spend',
    colMonth: 'This month',
    colLastUsed: 'Last used',
    on: 'On',
    off: 'Off',
    noCap: 'No cap',
    capOf: (spent, cap) => `${spent} of ${cap}`,
    never: 'Never',
    shareOfSpend: (pct) => `${pct}% of spend`,
    proposalsCount: (n) => `${n.toLocaleString()} proposals`,
    acceptedPct: (pct) => `${pct}% accepted`,
    kinds: {
      ocr: 'Reading answer sheets',
      paper: 'Drafting papers',
      notes: 'Lesson notes',
      quiz: 'Quizzes',
      risk: 'Risk flags',
      nudge: 'Nudges',
      practice: 'Practice sets',
      route: 'Transport routes',
      reading: 'Readings of pupils',
    },
    insight: {
      spendUp: (pct, days) => `Spend is up ${pct}% on the ${days} days before.`,
      spendDown: (pct, days) => `Spend is down ${pct}% on the ${days} days before.`,
      pace: (usd, inr) => `At this week's pace the schools spend about ${usd} a month (${inr}).`,
      opus: (proposalPct, spendPct, saving) =>
        `Opus does ${proposalPct}% of the work but takes ${spendPct}% of the spend. The same work on Sonnet would have cost ${saving} less.`,
      lowAccept: (kind, pct) => `${kind}: teachers accept only ${pct}%, the lowest of any work. Worth a look at what it proposes.`,
      highAccept: (kind, pct) => `${kind}: ${pct}% accepted. Teachers trust this one most.`,
      pending: (n) => `${n.toLocaleString()} ${n === 1 ? 'proposal is' : 'proposals are'} waiting for a teacher to decide.`,
      nearCap: (school, pct, cap) => `${school} has used ${pct}% of its ${cap} cap this month.`,
      capReached: (school) => `${school} has reached its monthly cap: Claude refuses its paid work until the 1st.`,
      idle: (n, days) => `${n} ${n === 1 ? 'school has' : 'schools have'} the add-on on but used nothing in ${days} days.`,
      topSchool: (school, pct) => `${school} accounts for ${pct}% of the spend.`,
    },
    empty: 'There are no schools on this deployment yet.',
    emptyAction: 'Add a school, then switch its Claude add-on on.',
    failed: 'Claude usage could not be loaded.',
    offline: 'You are offline. Claude usage will load when you are back.',
  },
  platformProducts: {
    title: 'Products',
    lead: 'What this school is sold. Holding a product opens its modules and the shared roster; a school that holds none is decided by its plan. Every change starts on a date and is audited.',
    names: { school_erp: 'School ERP', lms: 'LMS', transport: 'Transport', marketplace: 'Marketplace', careers: 'Careers' },
    blurbs: {
      school_erp: 'Admissions, attendance, fees, exams, timetable, HR and the rest.',
      lms: 'Courses and assignments, the Learn app and the course store.',
      transport: 'Routes, stops, vehicles, crew, live tracking and boarding.',
      marketplace: 'The vendor catalogue we run, offered to the school\u2019s parents.',
      careers: 'The careers network and candidate portal.',
    },
    soldBy: {
      products: 'Decided by its products',
      plan: 'Decided by its plan: no product yet',
      none: 'No plan and no product: nothing is closed',
    },
    students: (n) => `${n} ${n === 1 ? 'student' : 'students'}`,
    perStudentMonth: (rupees) => `${rupees} per student a month`,
    monthly: (rupees) => `${rupees} a month`,
    yearly: (rupees) => `${rupees} a year`,
    noPrice: 'No price set yet: counted at nothing',
    notOnSale: 'Not on sale yet: it has no module, and is built last.',
    since: (day) => `Held since ${day}`,
    notHeld: 'Not held',
    scheduledAdd: (day) => `Starts ${day}`,
    scheduledEnd: (day) => `Ends ${day}`,
    modulesCount: (n) => `${n} ${n === 1 ? 'module' : 'modules'}`,
    add: 'Add',
    end: 'End',
    formTitle: (action, product) => (action === 'add' ? `Add ${product}` : `End ${product}`),
    fromLabel: 'From',
    fromHint: 'Today means now. A later day starts at midnight, India time.',
    reasonLabel: 'Reason (kept in the audit trail)',
    review: 'Check what changes',
    reviewing: 'Checking\u2026',
    opens: 'Opens',
    closes: 'Closes',
    opensNothing: 'Opens nothing new.',
    closesNothing: 'Closes nothing.',
    holdsData: 'holds data',
    acknowledgeLead: 'The school holds data in these. It is kept, out of reach, until a product opens the module again. Tick each one to go ahead.',
    acknowledge: (module) => `I understand ${module} closes`,
    confirm: (action) => (action === 'add' ? 'Add the product' : 'End the product'),
    cancel: 'Cancel',
    working: 'Saving\u2026',
    done: (action, product, day) => (action === 'add' ? `${product} added from ${day}.` : `${product} ends from ${day}.`),
    problems: { reason: 'Give a reason of at least 3 characters.', ack: 'Tick every module that holds data first.' },
    already: 'Nothing was recorded: the school already holds it, or does not, at that moment, or another change starts then.',
    mayNotWrite: 'Your role can read this, not change it.',
    offlineAction: 'You are offline. Nothing was recorded; try again when you are connected.',
    actFailed: 'That could not be recorded. Nothing changed.',
    monthTotal: 'A month',
    yearTotal: 'A year',
    shared: (modules) => `Every product brings the shared roster: ${modules}.`,
    historyTitle: 'Product history',
    historyEmpty: 'No product has been added or ended for this school yet.',
    searchHistory: 'Search reasons or people',
    filterAll: 'All',
    filterAdded: 'Added',
    filterEnded: 'Ended',
    colProduct: 'Product',
    colAction: 'Change',
    colFrom: 'From',
    colReason: 'Reason',
    colBy: 'By',
    actionAdd: 'Added',
    actionEnd: 'Ended',
    fromDay: 'From day',
    toDay: 'To day',
    acknowledged: (modules) => `Acknowledged closing: ${modules}`,
    byProduct: 'By product',
    onProducts: (n) => `${n} on products`,
    colProducts: 'Products',
    noProducts: 'No products',
    planReplaced: 'This school is decided by its products: its plan neither opens modules nor counts towards revenue.',
    pricesTitle: 'Product prices',
    pricesLead: 'A list price per enrolled student per month. The owner has not fixed these yet (DEC-10): set what you sell at, and change it whenever you need to. Every change is audited.',
    editPrice: 'Edit price',
    priceLabel: 'Per student a month, in rupees',
    priceHint: 'Applies to every school holding it, from now.',
    savePrice: 'Save price',
    priceSaved: (product) => `${product} price saved.`,
    priceInvalid: 'Enter a price of 0 rupees or more.',
    schoolsHolding: (n) => `${n} ${n === 1 ? 'school' : 'schools'}`,
    module: 'Schools and plans',
    failed: 'The products could not be loaded.',
    offline: 'You are offline, so the products could not be loaded.',
  },
  platformSchool: {
    tabsLabel: 'School sections',
    tabs: { overview: 'Overview', people: 'People', roles: 'Roles' },
    applyTemplate: "Set up the board's classes, subjects and grading, and the state's holidays, now",
    add: 'Add a school',
    formTitle: 'Add a school',
    formLead: 'Opens the school with a campus, the standard roles and lists, and its principal. Everything is audited.',
    name: 'School name',
    slug: 'Address',
    slugHint: 'Lower case letters, digits and hyphens. The school signs in with it.',
    board: 'Board',
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'State board', ib: 'IB', igcse: 'IGCSE', other: 'Other' },
    city: 'City',
    stateCode: 'GST state code',
    stateCodeHint: 'Two digits, such as 33 for Tamil Nadu.',
    campus: 'First campus',
    adminName: 'Principal’s name',
    adminPhone: 'Principal’s phone',
    adminPhoneHint: 'With +91.',
    adminEmail: 'Principal’s email',
    adminEmailHint: 'Optional. With it they get a password; without it they sign in with a phone code.',
    plan: 'Package',
    packageNone: 'There is no active package yet. Make one on the Plans page first.',
    packageCurrent: 'Current',
    openSchool: (name) => `Open ${name}`,
    noPlan: 'No plan yet',
    trialDays: 'Trial days',
    trialHint: '0 to 90; 0 for no trial.',
    open: 'Open the school',
    opening: 'Opening...',
    cancel: 'Cancel',
    problems: {
      name: 'Give the school a name of at least 3 letters.',
      slug: 'The address is 3 to 40 lower case letters, digits and hyphens.',
      plan: 'Choose a package: every school opens on one.',
      admin: 'Give the principal’s name.',
      phone: 'The phone is +91 and ten digits.',
      email: 'That email does not look right.',
    },
    taken: 'That address is taken. Choose another.',
    failed: 'The school could not be opened. Nothing was saved; try again.',
    notAllowed: 'Opening a school needs the Tenants permission at A. Nothing was saved.',
    offline: 'You are offline. Nothing was sent.',
    openedTitle: (name) => `${name} is open`,
    openedLead: 'Give the principal these. The password is shown this once and never again.',
    login: 'Sign in with',
    password: 'Temporary password',
    passwordNote: 'Ask them to change it after signing in.',
    phoneOnly: 'No email was given: they sign in with a code sent to their phone.',
    copy: 'Copy',
    copied: 'Copied',
    view: 'View school',
    done: 'Done',
    back: 'All schools',
    status: { active: 'Active', suspended: 'Suspended', closed: 'Closed' },
    trialUntil: (day) => `Trial until ${day}`,
    trialOver: 'Trial over',
    sandbox: 'Sandbox',
    created: 'Joined',
    lastActivity: 'Last activity',
    never: 'Never',
    counts: { students: 'Students', staff: 'Staff', users: 'Accounts', campuses: 'Campuses', classes: 'Classes' },
    principals: 'Principals',
    noPrincipal: 'Nobody holds the principal role.',
    planCard: 'Plan',
    noPlanYet: 'Not on a plan: nothing closed, counted at nothing.',
    claudeCard: 'Claude add-on',
    claudeOn: 'On',
    claudeOff: 'Off',
    spendMonth: (spent) => `${spent} spent this month`,
    manageClaude: 'Manage Claude',
    managePlans: 'Change plan',
    dangerTitle: 'Access',
    suspendLead: 'Suspending stops everyone signing in to this school from now. Nothing in it is changed or removed.',
    reopenLead: 'This school is suspended: nobody can sign in. Reopening lets them back in at once.',
    suspend: 'Suspend school',
    reopen: 'Reopen school',
    reason: 'Why',
    suspended: (name) => `${name} is suspended.`,
    reopened: (name) => `${name} is open again.`,
    already: 'It was already in that state. Reloaded.',
    reasonShort: 'Say why, in at least 3 letters: the school reads it.',
    notFound: 'There is no such school.',
    exportTitle: 'All of its data',
    exportLead: 'Everything this school holds, as one file: when it leaves, or when it asks. Passwords and sign-in codes are never in it. The school sees in its own trail that you took it.',
    exportButton: 'Download all data',
    exporting: 'Preparing the file...',
    exported: 'The download has started.',
    module: 'platform tenants',
  },
  platformHome: {
    title: 'Home',
    greeting: (name) => `Good to see you, ${name}`,
    lead: 'Every school on the platform at a glance: what it brings in, who is on a trial, Claude, support and what needs you.',
    mrr: 'Annual recurring revenue',
    perMonth: '/ year',
    schools: 'Schools',
    active: 'Active',
    trialling: 'On trial',
    suspended: 'Suspended',
    newThisMonth: (n) => `${n} new this month`,
    claude: 'Claude, 30 days',
    claudeSub: (proposals, pct) => `${proposals.toLocaleString()} proposals, ${pct}% accepted`,
    support: 'Support open',
    supportSub: (waiting, inProgress) => `${waiting} waiting on a school, ${inProgress} in progress`,
    alerts: 'Needs you',
    noAlerts: 'Nothing needs you right now.',
    alert: {
      trialEnding: (school, days) => `${school}: trial ends in ${days} ${days === 1 ? 'day' : 'days'}. Put it on a plan.`,
      trialOver: (school) => `${school}: trial is over and it is not on a plan.`,
      suspended: (school) => `${school} is suspended: nobody can sign in.`,
      noPlan: (n) => `${n} ${n === 1 ? 'school is' : 'schools are'} on no plan, counted at nothing.`,
      capReached: (school) => `${school} has reached its Claude cap for the month.`,
      accountFailures: (person, school, n) => `${person} at ${school}: ${n} failed sign-ins in the last hour.`,
      schoolFailures: (school, n) => `${school}: ${n} failed sign-ins in the last hour, across accounts.`,
      newCountry: (person, school, country) => `${person} at ${school} signed in from ${country}, a country new to this account.`,
      manyDevices: (person, school, n) => `${person}, principal at ${school}: signed in from ${n} addresses in a day.`,
      openTickets: (n) => `${n} support ${n === 1 ? 'ticket is' : 'tickets are'} open.`,
    },
    quick: 'Quick actions',
    addSchool: 'Add a school',
    plans: 'Plans',
    usage: 'Claude usage',
    desk: 'Support desk',
    recent: 'Newest schools',
    joined: (day) => `Joined ${day}`,
    open: 'Open',
    failed: 'The home page could not be loaded.',
    offline: 'You are offline. The home page will load when you are back.',
    module: 'platform tenants',
  },
  platformAudit: {
    title: 'Audit trail',
    lead: 'Everything the platform did: plans, schools opened and suspended, Claude switches, acting as a user, roles. Who did it, when and why.',
    window: (days) => `${days} days`,
    windowLabel: 'Period',
    search: 'Search the trail...',
    signIns: 'Include sign-ins',
    kinds: { all: 'All', schools: 'Schools', plans: 'Plans', claude: 'Claude', access: 'Acting as', team: 'Team and roles', signins: 'Sign-ins', other: 'Other' },
    platformTrail: 'Platform trail',
    schoolTrail: 'School trail',
    by: (actor) => `by ${actor}`,
    count: (n) => `${n.toLocaleString()} ${n === 1 ? 'entry' : 'entries'}`,
    none: 'Nothing in this period matches.',
    today: 'Today',
    yesterday: 'Yesterday',
    failed: 'The audit trail could not be loaded.',
    offline: 'You are offline. The trail will load when you are back.',
    module: 'platform tenants',
  },
  govList: {
    from: 'From',
    to: 'To',
    clearDate: 'Clear date',
    clear: 'Clear filters',
    download: 'Download CSV',
    downloading: 'Preparing the file...',
    downloadFailed: 'The file could not be downloaded. Try again.',
    tooMany: 'That is too many rows for one file. Narrow the dates or the search and download again.',
    offline: 'You are offline. Download the file when you are back.',
    forbidden: 'You may not download this list.',
    pages: 'Pages',
    previous: 'Previous',
    next: 'Next',
    pageN: (page) => `Page ${page}`,
    pageOf: (page, pages) => `Page ${page} of ${pages}`,
    perPage: 'Per page',
    total: (n) => (n === 1 ? '1 match' : `${n} matches`),
    nothingInRange: 'Nothing matches these dates or this search.',
    searchRoles: 'Search roles by name',
  },
  people: {
    title: 'People & access',
    lead: 'Everyone with a login at this school, and the roles each holds. Give a role to the whole school, one campus or particular classes. Every change is audited.',
    add: 'Add a login',
    search: 'Search by name, phone or email',
    module: 'roles and audit',
    offline: 'You are offline. The list will load when you are back.',
    failed: 'The list of people could not be loaded.',
    emptyTitle: 'No one has a login yet',
    emptyLine: 'Add the first login and give them a role.',
    noMatch: (q) => `No one matches "${q}".`,
    loadMore: 'Show more',
    lastSignIn: (when) => `Last signed in ${when}`,
    neverSignedIn: 'Never signed in',
    disabled: 'Disabled',
    giveRole: 'Give a role',
    noRoles: 'No role yet',
    removeRole: (role) => `Remove the role ${role}`,
    wholeSchool: 'Whole school',
    classesCount: (n) => (n === 1 ? '1 class' : `${n} classes`),
    ownSections: 'own sections',
    until: (day) => `until ${day}`,
    giveTitle: (name) => `Give ${name} a role`,
    giveLead: 'Pick the role, then say where it applies. They get it the next time they open the app.',
    rolesLabel: 'Role',
    rolesLoading: 'Loading the roles...',
    reachLabel: 'Where it applies',
    reachWhole: 'Whole school',
    reachCampus: 'One campus',
    reachClasses: 'Particular classes',
    campusLabel: 'Campus',
    classesLabel: 'Classes',
    noClasses: 'No classes are set up for this campus yet.',
    endLabel: 'Ends on',
    endHint: 'Optional. Leave empty for no end.',
    give: 'Give role',
    giving: 'Giving...',
    cancel: 'Cancel',
    chooseRole: 'Choose a role.',
    chooseCampus: 'Choose a campus.',
    chooseClasses: 'Tick at least one class.',
    given: (role, name) => `${name} now has the role ${role}.`,
    removeTitle: (role, name) => `Remove ${role} from ${name}?`,
    removeBody: 'They lose what this role lets them do at once. Their other roles stay. The change is audited.',
    remove: 'Remove role',
    removing: 'Removing...',
    removed: (role, name) => `${name} no longer has the role ${role}.`,
    addTitle: 'Add a login',
    addLead: 'Someone new who needs to sign in. A phone number or an email is enough.',
    name: 'Name',
    phone: 'Phone',
    email: 'Email',
    contactHint: 'One of the two is required.',
    nameNeeded: 'Enter a name.',
    contactNeeded: 'Enter a phone number or an email.',
    firstRole: 'First role',
    firstRoleHint: 'Optional. You can give roles later.',
    create: 'Add login',
    creating: 'Adding...',
    created: (name) => `${name} can now sign in.`,
    personExists: 'Someone with that phone or email already has a login.',
    giveToExisting: 'Give them a role instead',
    editDetails: 'Edit details',
    editTitle: (name) => `Edit details for ${name}`,
    editLead: 'Their name, mobile number and email. Leave a field empty to remove it, but keep at least one of mobile or email.',
    editSignOutNote: 'If you change the mobile number or the email, they are signed out of every device and sign in again with the new one.',
    phoneHint: 'With country code, for example +91 98765 43210.',
    nameLength: 'The name needs to be 2 to 120 characters.',
    nothingChanged: 'Nothing has changed yet.',
    save: 'Save',
    saving: 'Saving...',
    saved: (name) => `Details saved for ${name}.`,
    moreActions: (name) => `More actions for ${name}`,
    resetPassword: 'Reset password',
    resetTitle: (name) => `Reset the password for ${name}?`,
    resetBody: 'They are signed out of every device and get a new temporary password. The old password stops working straight away.',
    resetNoEmail: 'This person signs in with a mobile number only, so there is no password to reset. Add an email in Edit details first.',
    resetting: 'Resetting...',
    resetDone: (name) => `Password reset for ${name}.`,
    resetDoneLead: 'Send them these sign-in details. They should change the password after signing in.',
    disableLogin: 'Disable login',
    disableTitle: (name) => `Disable the login for ${name}?`,
    disableBody: 'They are signed out everywhere and cannot sign in again until you enable the login. Their roles and records are kept.',
    disabling: 'Disabling...',
    disabledDone: (name) => `${name} can no longer sign in.`,
    enableLogin: 'Enable',
    enableTitle: (name) => `Enable the login for ${name}?`,
    enableBody: 'They can sign in again with the roles they already hold.',
    enabling: 'Enabling...',
    enabledDone: (name) => `${name} can sign in again.`,
    disabledNote: 'This login is disabled. Enable it to let them sign in again.',
    handoverTitle: (name) => `Sign-in for ${name}`,
    handoverLead: 'Send these four things to them. Anyone with the password can sign in as them until it is changed.',
    handoverOnce: 'You will not see this password again. Copy it now.',
    handoverAddress: 'Console address',
    handoverCode: 'School code',
    handoverLogin: 'Login (email)',
    handoverPassword: 'Temporary password',
    handoverMustChange: 'Change it after signing in.',
    copy: 'Copy',
    copied: 'Copied',
    copyAll: 'Copy all as a message',
    copiedAll: 'Message copied',
    copyFailed: 'Copying is not allowed here. Select the text and copy it by hand.',
    handoverMessage: (name, address, code, login, password) =>
      `Campus OS sign-in for ${name}: ${address} · School code ${code} · ${login} · Temporary password ${password} — change it after signing in.`,
    done: 'Done',
    editErrors: {
      phone_taken: 'Someone else already uses that mobile number.',
      email_taken: 'Someone else already uses that email.',
      needs_phone_or_email: 'Keep at least a mobile number or an email, so they can still sign in.',
      above_your_own: 'You cannot change a person who holds more access than you do.',
      not_editable_here: 'This login cannot be edited here. Pupil and parent logins come from the student record.',
      bad_format: 'Check the mobile number and email. One of them is not in a valid format.',
      gone: 'That person is no longer here. The list has been refreshed.',
    },
    errors: {
      above_your_own: 'You cannot give a role that holds more than your own access.',
      already_granted: 'They already hold this role with that reach.',
      bad_reach: 'That campus or class is not part of this school.',
      last_admin: 'This is the last administrator. Give the role to someone else first.',
      own_admin: 'You cannot remove your own administrator role.',
      no_email: 'This person has no email, so there is no password to reset. Add an email in Edit details first.',
      use_change_password: 'That is your own login. Use Change password in your profile menu instead.',
      not_yourself: 'You cannot disable your own login.',
      forbidden: 'You are not allowed to change who has access.',
      staff_has_login: 'That member of staff already has a login. Give it a role instead.',
      pupil_login: 'That is a pupil’s own login. Pupils get their access from the student’s app access.',
      not_grantable_here: 'Parent and pupil roles are given from a student’s app access, not here.',
      past_end: 'The end date has to be in the future.',
      gone: 'That person or role is no longer here. The list has been refreshed.',
      offline: 'You are offline. Nothing was changed.',
      generic: 'That did not work and nothing was changed. Try again.',
    },
  },
  platformTeam: {
    title: 'Platform team',
    lead: 'Who works on the platform, what each may do, and whether they can sign in. Every change is audited.',
    add: 'Add a member',
    formTitle: 'Add someone to the platform team',
    name: 'Name',
    email: 'Email',
    phone: 'Phone',
    phoneHint: 'Optional, with +91.',
    roles: 'Roles',
    roleText: {
      platform_operator: 'Schools, plans, Claude, support and sandboxes.',
      lms_operator: 'The Learn marketplace: reviews, creators, payouts and disputes.',
    },
    invite: 'Add to the team',
    inviting: 'Adding...',
    cancel: 'Cancel',
    invited: (name) => `${name} is on the team`,
    passwordOnce: 'Their temporary password, shown this once. Ask them to change it after signing in.',
    copy: 'Copy',
    copied: 'Copied',
    done: 'Done',
    you: 'You',
    status: { invited: 'Invited', active: 'Active', disabled: 'Disabled' },
    lastSignIn: (when) => `Last signed in ${when}`,
    neverSignedIn: 'Never signed in',
    joined: (day) => `Joined ${day}`,
    editRoles: 'Change roles',
    saveRoles: 'Save roles',
    disable: 'Disable',
    enable: 'Re-enable',
    reason: 'Why',
    reasonShort: 'Say why, in at least 3 letters.',
    pickRole: 'Pick at least one role.',
    problems: { name: 'Give their name.', email: 'That email does not look right.', phone: 'The phone is +91 and ten digits.' },
    taken: 'Someone on the platform already has that email.',
    yourself: 'You cannot change your own access. Ask another operator.',
    stale: 'It had already changed. Reloaded.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline. Nothing was sent.',
    saved: (name) => `Roles saved for ${name}.`,
    twoFactorOn: 'Two-factor on',
    twoFactorOff: 'Two-factor not set up',
    resetTwoFactor: 'Reset two-factor',
    resetTwoFactorLead: 'For a lost phone. Their authenticator app and recovery codes are cleared, they are signed out everywhere, and their next sign-in sets up an app again.',
    resetTwoFactorSaid: (name) => `${name}’s two-factor is reset and they are signed out everywhere.`,
    disabledSaid: (name) => `${name} is disabled and signed out everywhere.`,
    enabledSaid: (name) => `${name} can sign in again.`,
    counts: (active, disabled) => `${active} active, ${disabled} disabled`,
    module: 'platform tenants',
  },
  announcements: {
    title: 'Announcements',
    lead: 'Tell every school at once: planned maintenance, something new, or a note. It shows as a banner at the top of every school console.',
    newTitle: 'New announcement',
    heading: 'Headline',
    body: 'Message',
    tone: 'Kind',
    tones: { info: 'Notice', maintenance: 'Maintenance', feature: 'New feature' },
    toneText: {
      info: 'Something every school should know.',
      maintenance: 'Planned downtime or a slow spell.',
      feature: 'Something new they can use.',
    },
    starts: 'Starts',
    startsHint: 'Leave empty for now.',
    ends: 'Ends',
    endsHint: 'Leave empty to run until withdrawn.',
    preview: 'How schools will see it',
    publish: 'Publish to every school',
    publishing: 'Publishing...',
    published: 'Published. Every school console shows it now.',
    withdraw: 'Withdraw',
    withdrawn: 'Withdrawn. It no longer shows.',
    states: { scheduled: 'Scheduled', live: 'Live', ended: 'Ended', withdrawn: 'Withdrawn' },
    by: (who) => `by ${who}`,
    onlySchool: (school) => `${school} only`,
    until: (when) => `until ${when}`,
    from: (when) => `from ${when}`,
    none: 'Nothing has been announced yet.',
    problems: {
      heading: 'Give it a headline of at least 3 letters.',
      body: 'Write the message, at least 3 letters.',
      ends: 'It has to end after it starts.',
    },
    failed: 'That did not go through. Nothing was published.',
    offline: 'You are offline. Nothing was sent.',
    dismiss: 'Dismiss',
    module: 'platform tenants',
  },
  platformSystem: {
    integrationsTitle: 'Integrations',
    integrationsLead: 'What this deployment is connected to: payments, sign-in, messages, video, storage and Claude. No secret is ever shown here.',
    healthTitle: 'System health',
    healthLead: 'How the platform is doing right now: the database, the Claude service, the API, background jobs and backups.',
    integration: { connected: 'Connected', log_only: 'Log only', not_set: 'Not set' },
    check: { ok: 'Healthy', warn: 'Attention', down: 'Down', unknown: 'Unknown' },
    summary: (connected, total) => `${connected} of ${total} connected`,
    healthSummary: (ok, total) => `${ok} of ${total} healthy`,
    checkedAt: (when) => `Checked ${when}`,
    environment: (env, version) => `${env}, version ${version}`,
    refresh: 'Check again',
    secretsNote:
      'Keys live in the server’s secret store, never in this console. To rotate one: put the new key in Secrets Manager, set <NAME>_ROTATED_AT to today, restart the API, then press Test connection here.',
    inUse: 'In use',
    rotated: (when) => `Rotated ${when}`,
    rotationUnknown: 'Rotation date not recorded',
    lastTest: (when, by) => `Tested ${when} by ${by}`,
    neverTested: 'Not tested from here yet.',
    working: 'Working',
    failing: 'Failing',
    test: 'Test connection',
    testing: 'Testing...',
    pause: 'Pause sending',
    resume: 'Resume sending',
    pausing: 'Saving...',
    paused: 'Paused',
    pausedDetail: 'Paused from this console: messages are written to the log, not sent to anybody.',
    pauseHint: 'For when the provider is sending the wrong thing. Sign-in codes are never paused.',
    note: 'Operator note',
    notePlaceholder: 'Who owns the account, where the runbook is. Never a key.',
    noNote: 'No note.',
    editNote: 'Edit note',
    saveNote: 'Save note',
    cancel: 'Cancel',
    mayNotChange: 'You may read integrations but not change them.',
    changeFailed: 'That did not go through. Nothing was changed.',
    changeOffline: 'You are offline. Nothing was sent.',
    alertsTitle: (n) => (n === 1 ? '1 check has been down for 5 minutes or more' : `${n} checks have been down for 5 minutes or more`),
    downSince: (when) => `Down since ${when}`,
    vitalsTitle: 'API, last 15 minutes',
    vitalsLead: (minutes) => `Every request this server answered in the last ${minutes} minutes. Failed means a 5xx: our fault, not the caller's.`,
    requests: 'Requests',
    failed5xx: 'Failed (5xx)',
    p50: 'Typical (p50)',
    p95: 'Slowest 5% (p95)',
    perMinuteTip: (when, requests, errors, p95) => `${when}: ${requests} requests, ${errors} failed, p95 ${p95}`,
    noTraffic: 'No requests yet in this window.',
    databaseTitle: 'Database',
    size: 'Size',
    connections: (used, max) => `${used} of ${max} connections in use`,
    migration: 'Migration',
    jobsTitle: 'Background jobs',
    jobsLead: 'Each job in this server: when it last ran and how. Late by three intervals is down.',
    every: (text) => `Every ${text}`,
    lastRun: (ago) => `Last ran ${ago} ago`,
    neverRan: 'Has not run yet',
    runsFailures: (runs, failures) => `${runs === 1 ? '1 run' : `${runs} runs`}, ${failures} failed`,
    jobState: { ok: 'On time', warn: 'Last run failed', down: 'Late' },
    noJobs: 'No background job runs in this server.',
    workTitle: 'Stuck work',
    workLead: 'What hurts schools when it piles up, counted across every school.',
    stuck: 'Stuck',
    failedToday: 'Failed today',
    nothingStuck: 'Nothing stuck',
    atSchools: 'Where',
    historyTitle: 'History',
    historyLead: 'Each check over time, from every change the platform recorded. It looks once a minute.',
    periods: { day: '24 hours', week: '7 days', month: '30 days', custom: 'Custom' },
    customFrom: 'From',
    customTo: 'To',
    uptime: (pct) => `${pct}% up`,
    noData: 'No data',
    outages: (n) => (n === 1 ? '1 outage' : `${n} outages`),
    segmentTip: (state, from, to, detail) => `${state}, ${from} to ${to}. ${detail}`,
    historyFailed: 'The history could not be read.',
    historyEmpty: 'Nothing recorded in this range yet.',
    recordedSince: (when) => `Recording began ${when}; the grey before it is time before the platform was looking.`,
    failed: 'The status could not be read.',
    offline: 'You are offline. The status will load when you are back.',
    module: 'platform tenants',
  },
  billing: {
    title: 'Billing',
    lead: 'What every school is invoiced each month at its plan’s price, with GST: what has been collected, what is outstanding and who is overdue.',
    periods: { month: 'This month', quarter: 'Last 3 months', year: 'This year', custom: 'Custom' },
    customFrom: 'From',
    customTo: 'To',
    billed: 'Billed',
    collected: 'Collected',
    outstanding: 'Outstanding',
    overdue: 'Overdue',
    overdueSchools: (n) => `${n} ${n === 1 ? 'school' : 'schools'} overdue`,
    gst: 'GST',
    invoicesCount: (n) => `${n.toLocaleString()} ${n === 1 ? 'invoice' : 'invoices'}`,
    run: 'Create invoices',
    runMonth: 'For the month',
    running: 'Creating...',
    ran: (made, already, trial, noPlan, nothingDue) =>
      `${made} invoiced. Skipped: ${already} already invoiced, ${trial} on a trial, ${noPlan} on no plan, ${nothingDue} owing nothing.`,
    download: 'GST report (CSV)',
    search: 'Search invoices...',
    filters: { all: 'All', unpaid: 'Unpaid', overdue: 'Overdue', paid: 'Paid', void: 'Void' },
    col: {
      number: 'Invoice',
      school: 'School',
      month: 'Month',
      plan: 'Plan',
      students: 'Students',
      taxable: 'Taxable',
      tax: 'GST',
      total: 'Total',
      status: 'Status',
      due: 'Due / paid',
    },
    status: { issued: 'Unpaid', paid: 'Paid', void: 'Void', overdue: 'Overdue' },
    dueOn: (day) => `due ${day}`,
    paidOn: (day) => `paid ${day}`,
    perStudent: 'per student / year',
    perMonth: 'per month',
    markPaid: 'Mark paid',
    reference: 'Reference',
    referenceHint: 'Bank, UPI or cheque reference.',
    save: 'Save',
    voidIt: 'Void',
    reason: 'Why',
    cancel: 'Cancel',
    paidSaid: (number) => `${number} is marked paid.`,
    voidSaid: (number) => `${number} is void.`,
    none: 'No invoices in this period. Create them for a month above.',
    noMatch: 'No invoice matches.',
    razorpayNote: 'Payments are recorded by hand until Razorpay is connected (Integrations).',
    problems: { reference: 'Give the payment reference, at least 3 characters.', reason: 'Say why, in at least 3 letters.' },
    stale: 'It had already changed. Reloaded.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  flags: {
    title: 'Feature flags',
    lead: 'Turn a new feature on for a few schools first. Each flag has a default; any school can be switched on or off against it.',
    add: 'New flag',
    key: 'Key',
    keyHint: 'Lower case letters, digits and underscores; the code checks it.',
    name: 'Name',
    description: 'What it turns on',
    defaultOn: 'On for every school by default',
    create: 'Create flag',
    cancel: 'Cancel',
    onFor: (n, of) => `On for ${n} of ${of} ${of === 1 ? 'school' : 'schools'}`,
    byDefault: 'By default',
    on: 'On',
    off: 'Off',
    settings: { default: 'Default', on: 'On', off: 'Off' },
    none: 'No flags yet. Create one to roll a feature out to a few schools first.',
    problems: { key: 'The key is 2 to 48 lower case letters, digits and underscores, starting with a letter.', name: 'Give it a name.' },
    taken: 'A flag with that key exists.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline. Nothing was sent.',
    saved: 'Saved. Schools see it on their next page load.',
    module: 'platform tenants',
  },
  dataRequests: {
    explainTitle: 'What a parent can ask, under the DPDP Act 2023',
    explain: {
      access: 'See the data: a copy of everything the school holds about their child - records, marks, attendance, fees.',
      correct: 'Correct the data: fix something wrong or out of date, like a date of birth or an address.',
      erase: 'Erase the data: delete what the school no longer needs. Records the law requires the school to keep (fees, results) can be refused with the reason.',
    },
    explainClock: 'The school has 30 days from the day the parent asks. The parent reads the school\u2019s answer in the app.',
    dueSoon: 'Due in 7 days',
    refusedCount: 'Refused',
    averageDays: 'Average time to answer',
    averageDaysValue: (n) => (n === null ? '-' : n === 1 ? '1 day' : `${n} days`),
    listSearch: 'Search child, parent or school...',
    kindAll: 'Any kind',
    schoolAll: 'Any school',
    raisedFrom: 'Asked from',
    raisedTo: 'Asked to',
    colRaised: 'Asked on',
    colSchool: 'School',
    colChild: 'Child',
    colKind: 'Request',
    colAskedBy: 'Asked by',
    colDue: 'Answer due',
    colStatus: 'Status',
    view: 'View',
    daysLeft: (n) => (n === 0 ? 'due today' : n === 1 ? '1 day left' : `${n} days left`),
    daysOver: (n) => (n === 1 ? '1 day overdue' : `${n} days overdue`),
    answeredIn: (n) => (n === 1 ? 'answered in 1 day' : `answered in ${n} days`),
    detailAsked: 'What the parent wrote',
    detailAnswer: 'The school\u2019s answer',
    noAnswerYet: 'Not answered yet.',
    timeline: (raised, due, closed) => `Asked ${raised} \u00b7 due ${due}${closed ? ` \u00b7 closed ${closed}` : ''}`,
    platformTitle: 'Data requests',
    platformLead: 'Parents asking to see, correct or erase what a school holds about their child (DPDP Act 2023). Each school answers within 30 days; overdue ones come first.',
    schoolTitle: 'Data requests',
    schoolLead: 'Parents asking to see, correct or erase what the school holds about their child. Answer each within 30 days and say what was done.',
    kinds: { access: 'See the data', correct: 'Correct the data', erase: 'Erase the data' },
    status: { open: 'Open', in_progress: 'In progress', done: 'Done', refused: 'Refused', overdue: 'Overdue' },
    counts: { open: 'Open', overdue: 'Overdue', done: 'Answered' },
    about: (child) => `About ${child}`,
    by: (who) => `asked by ${who}`,
    due: (day) => `due ${day}`,
    closed: (day) => `closed ${day}`,
    start: 'Start',
    done: 'Mark done',
    refuse: 'Refuse',
    answer: 'What was done, or why not',
    answerHint: 'The parent reads this.',
    cancel: 'Cancel',
    filters: { open: 'Open', overdue: 'Overdue', closed: 'Closed', all: 'All' },
    none: 'No data requests yet.',
    noMatch: 'Nothing matches.',
    problems: { answer: 'Say what was done, or why not, in at least 3 letters.' },
    saved: 'Saved. The parent sees it.',
    stale: 'It had already been closed. Reloaded.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline. Nothing was sent.',
    module: 'consent',
  },
  campuses: {
    title: 'Campuses',
    lead: 'Every campus of the school. Each keeps its own classes, staff and children; the campus picker at the top switches between them.',
    add: 'Add a campus',
    formTitle: 'New campus',
    name: 'Campus name',
    code: 'Short code',
    codeHint: 'Capitals and digits, like NORTH. Made from the name when left empty.',
    address: 'Address',
    stateCode: 'GST state code',
    stateCodeHint: 'Two digits, such as 33 for Tamil Nadu.',
    save: 'Save',
    saving: 'Saving...',
    cancel: 'Cancel',
    edit: 'Edit',
    close: 'Close campus',
    reopen: 'Reopen',
    closed: 'Closed',
    open: 'Open',
    students: 'Students',
    staff: 'Staff',
    classes: 'Classes',
    count: (open, closed) => `${open} open${closed ? `, ${closed} closed` : ''}`,
    added: (name) => `${name} is added. It is in the campus picker now.`,
    changed: (name) => `${name} is saved.`,
    closedSaid: (name) => `${name} is closed. Everything filed there stays.`,
    reopenedSaid: (name) => `${name} is open again.`,
    problems: {
      name: 'Give the campus a name.',
      code: 'The code is 1 to 16 capitals, digits and hyphens.',
      state: 'The state code is two digits.',
    },
    taken: 'Another campus already has that code.',
    failed: 'That did not go through. Nothing was changed.',
    offline: 'You are offline. Nothing was sent.',
    module: 'roles audit',
  },
  appVersions: {
    title: 'App versions',
    lead: 'Which build of each app phones are on, across every school, and the oldest build still served. A phone below it is sent to the store to update.',
    apps: { parent: 'Parent app', student: 'Student app', teacher: 'Teacher app', learn: 'Learn app' },
    devicesAll: 'phones registered, every app',
    belowAll: 'asked to update now',
    devices: 'Phones',
    active: 'Seen in 7 days',
    newest: 'Newest build',
    noFloor: 'No minimum build: every build is served.',
    floor: (build) => `Builds below ${build} are asked to update.`,
    noDevices: 'No phone has registered this app yet.',
    older: 'Older',
    buildTip: (build, devices, active) => `Build ${build}: ${devices} phones, ${active} seen in 7 days`,
    retired: 'update',
    served: 'Served',
    retiredLegend: 'Below the minimum: asked to update',
    setTitle: 'Minimum build',
    buildPlaceholder: 'Build, e.g. 57',
    storePlaceholder: 'Store link (optional, https)',
    set: 'Set minimum',
    saving: 'Saving...',
    confirm: (n) => `Yes, ask ${n} phones to update`,
    wouldStop: (devices, active) => `This asks ${devices} phones to update before they can be used (${active} of them seen this week).`,
    stopsNone: 'No phone is below this build: nobody is stopped.',
    saved: (app, build) => `${app}: builds below ${build} are now asked to update.`,
    badBuild: 'A build is a whole number, like 57.',
    badStore: 'The store link must start with https://.',
    mayNotChange: 'You may not change the minimum build.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'The app versions could not be read.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  onboarding: {
    title: 'Onboarding',
    lead: "Each school's setup, from its own data: a step is done when the evidence is there, not when a box is ticked. Stuck schools first - that is who to call today.",
    stuckCount: 'Stuck',
    stuckHint: (days) => `Next step waiting over ${days} days`,
    settingUp: 'Setting up',
    settingUpHint: 'Moving along',
    live: 'Live',
    liveHint: 'Every step done',
    median: 'Days to go live',
    medianHint: 'Median, over live schools',
    days: (n) => (n === 1 ? '1 day' : `${n} days`),
    search: 'Search schools...',
    filters: { all: 'All', stuck: 'Stuck', setting_up: 'Setting up', live: 'Live' },
    openedFrom: 'Opened from',
    openedTo: 'Opened to',
    noneMatch: 'No school matches these filters.',
    demo: 'Demo',
    opened: (when, days) => `Opened ${when} · ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`,
    stepsDone: (done, total) => `${done} of ${total} steps`,
    steps: {
      profile: 'Profile',
      classes: 'Classes',
      students: 'Students',
      staff: 'Staff',
      fees: 'Fees',
      parents_linked: 'Parents linked',
      parents_active: 'Parents signed in',
    },
    isLive: 'Live: every step is done.',
    stuckAt: (step, days) => `Stuck at ${step} for ${days} days.`,
    nextUp: (step, days) => `Next: ${step}, ${days === 0 ? 'since today' : `waiting ${days === 1 ? '1 day' : `${days} days`}`}.`,
    emptyTitle: 'No school has been opened yet. One opened from Schools appears here with its setup checklist.',
    emptyBody: 'Check again',
    failed: 'Onboarding could not be read.',
    offline: 'You are offline. It will load when you are back.',
    module: 'platform tenants',
  },
  renewals: {
    title: 'Renewals',
    lead: "Plans are yearly: each school renews on the anniversary of its first plan, and a school on trial is due when the trial ends. Who is due, what they are worth, how likely they are to stay, and what has been done about it.",
    periods: { d30: '30 days', d90: '90 days', year: '12 months', custom: 'Custom' },
    from: 'From',
    to: 'To',
    buckets: { lapsed: 'Lapsed', d30: 'Due in 30 days', d60: 'In 31 to 60 days', d90: 'In 61 to 90 days', later: 'Later' },
    perYear: 'a year',
    atRisk: 'ARR at risk',
    ofTotal: (total) => `of ${total} due in this window`,
    search: 'Search schools...',
    riskFilter: { all: 'All', high: 'High risk', medium: 'Medium', low: 'Low' },
    risk: { high: 'High risk', medium: 'Medium risk', low: 'Low risk' },
    noConcern: 'Nothing worrying',
    kinds: { renewal: 'Renewal', trial_end: 'Trial ends' },
    noPlan: 'No plan',
    daysUntil: (n) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'Today' : `In ${n} day${n === 1 ? '' : 's'}`),
    touched: (outcome, by, when, note) => `${outcome} by ${by}, ${when}${note ? `: ${note}` : ''}`,
    untouched: 'No outreach logged yet.',
    remindedOn: (when) => `Reminded ${when}`,
    outcomes: { contacted: 'Contacted', committed: 'Committed to renew', at_risk: 'At risk', lost: 'Lost', note: 'Note', reminded: 'Reminded' },
    logOutreach: 'Log outreach',
    remind: 'Remind school',
    notePlaceholder: 'What was said, and what happens next.',
    noteNeedsWords: 'A note needs words.',
    remindHow: (school) => `A banner on ${school}'s console only, until the day after it is due. No other school sees it.`,
    messagePlaceholder: 'Leave empty for the standard reminder with the date and the yearly price.',
    sendRemind: 'Put the reminder up',
    save: 'Save',
    saving: 'Saving...',
    cancel: 'Cancel',
    noneMatch: 'No renewal matches these filters.',
    empty: 'Nothing is due in this window.',
    wider: 'Show 12 months',
    mayNotChange: 'You may read renewals but not change them.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'Renewals could not be read.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  nps: {
    question: 'How likely are you to recommend Campus OS to another school?',
    questionHint: 'Once a quarter, a few seconds. 0 is not at all, 10 is certainly.',
    unlikely: 'Not at all likely',
    likely: 'Extremely likely',
    notNow: 'Not now',
    commentPlaceholder: 'What is the one thing we should do better? (optional)',
    mayContact: 'You may call me about this',
    send: 'Send',
    thanks: 'Thank you - that goes straight to the people who build it.',
    title: 'NPS',
    lead: 'How likely principals and parents are to recommend us, 0 to 10, asked once a quarter. Promoters score 9 or 10, detractors 0 to 6; NPS is promoters less detractors. A person is named only if they said we may call.',
    period: 'Period',
    months: (n) => `${n} months`,
    kpi: { all: 'NPS', staff: 'Principals', parents: 'Parents', detractors: 'Detractors' },
    answers: (n) => `${n} answer${n === 1 ? '' : 's'}`,
    split: (p, m, d) =>
      `${p} promoter${p === 1 ? '' : 's'}, ${m} passive${m === 1 ? '' : 's'}, ${d} detractor${d === 1 ? '' : 's'}`,
    noAnswers: 'No answers yet',
    toCall: (n) => `${n} agreed to a call`,
    trend: 'By quarter',
    splitTitle: 'Principals and parents',
    parts: { promoters: 'Promoters (9-10)', passives: 'Passives (7-8)', detractors: 'Detractors (0-6)' },
    bySchool: 'Each school, lowest first',
    columns: { all: 'All', staff: 'Principals', parents: 'Parents' },
    none: 'None yet',
    last: (when) => `Last answer ${when}`,
    detractorsTitle: 'Detractors to call',
    noDetractors: 'No detractors in this period.',
    commentsTitle: 'What they said',
    noComments: 'No comments in this period.',
    audiences: { staff: 'Principal', parent: 'Parent' },
    callable: (name, phone) => `May call: ${name}, ${phone}`,
    noPhone: 'no phone on file',
    anonymous: 'Did not ask to be called',
    empty: 'No answers in this period yet.',
    wider: 'Show 24 months',
    failedSave: 'That did not go through. Try again.',
    failed: 'NPS could not be read.',
    offline: 'You are offline. Nothing was sent.',
    offlineRead: 'You are offline. NPS will load when you are back.',
    module: 'platform tenants',
  },
  templates: {
    title: 'Board templates',
    lead: 'What a new school starts with: per board, the classes, the subjects each takes and a grading scale; per state, its holidays. Opening a school applies its board and state. Applying only ever adds - nothing a school chose is changed.',
    kpi: { boards: 'Boards', classes: 'Classes', subjects: 'Subjects', states: 'States with holidays' },
    kpiNote: { edited: (n) => (n === 0 ? 'All built in, none edited' : `${n} edited by the platform`), states: (year) => `Beyond the national three, in ${year}` },
    board: 'Board',
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'State board', ib: 'IB', igcse: 'IGCSE', other: 'Other' },
    editedBy: (by) => `Edited by ${by}`,
    builtIn: 'The built-in template, not edited yet',
    matrix: 'Classes and their subjects',
    matrixHint: 'Tick what each class takes.',
    classCol: 'Class',
    removeSubject: (code) => `Remove ${code}`,
    removeClass: (name) => `Remove ${name}`,
    newCode: 'Code',
    newSubject: 'Subject',
    addSubject: 'Add subject',
    newClass: 'Class',
    addClass: 'Add class',
    grading: 'Grading scale',
    gradingName: 'Scale name',
    band: 'Grade',
    from: 'From %',
    to: 'To %',
    point: 'Grade point',
    passes: 'Pass',
    terms: 'Report-card terms',
    termsNote: 'Kept with the template. Not applied to schools yet: a school has no terms of its own until the timetable arrives.',
    removeTerm: (term) => `Remove ${term}`,
    newTerm: 'A term',
    addTerm: 'Add',
    saved: 'Saved. Schools opened from now on get this template.',
    unsaved: 'Changes not saved yet.',
    noChanges: 'No changes.',
    undo: 'Undo changes',
    save: 'Save template',
    saving: 'Saving...',
    holidays: (year) => `State holidays, ${year}`,
    state: 'State',
    holidaysFailed: 'The holidays could not be read.',
    national: 'National',
    removeHoliday: (title) => `Remove ${title}`,
    date: 'Date',
    holidayTitle: 'Holiday',
    addHoliday: 'Add holiday',
    applyTitle: 'Apply to a school',
    applyLead: 'See what would be added first. A class, subject, scale or closed day the school already has is kept as it is.',
    school: 'School',
    pickSchool: 'Choose a school',
    noSchools: 'No schools yet',
    nationalOnly: 'National holidays only',
    preview: 'Preview',
    apply: 'Apply',
    appliedHead: 'Applied. Everything below was added.',
    nothingToAdd: 'Nothing to add: the school already has all of it.',
    previewHead: (campuses) => `Would add, on ${campuses} campus${campuses === 1 ? '' : 'es'}:`,
    classesLine: (add, kept) => `${add} class${add === 1 ? '' : 'es'} to add, ${kept} already there`,
    subjectsLine: (add, kept) => `${add} subject${add === 1 ? '' : 's'} to add, ${kept} already there`,
    linksLine: (n) => `${n} class-and-subject pairing${n === 1 ? '' : 's'}`,
    gradingAdd: (name) => `The ${name} as the school-wide scale`,
    gradingKept: 'The school already has a school-wide scale this year: kept.',
    holidaysLine: (add, kept) => `${add} holiday${add === 1 ? '' : 's'} to add, ${kept} already closed`,
    termsNotApplied: (terms) => `Not applied: the terms (${terms}).`,
    empty: 'No board templates.',
    reload: 'Load again',
    mayNotChange: 'You may read templates but not change them.',
    mayNotApply: 'You may preview but not apply.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'The templates could not be read.',
    offline: 'You are offline. Nothing was sent.',
    offlineRead: 'You are offline. The templates will load when you are back.',
    module: 'platform tenants',
  },
  sales: {
    title: 'Sales pipeline',
    lead: 'Every school we are trying to sign: where it stands, the next step and who owns it. A trial is a real school, opened from the lead.',
    views: { board: 'Board', list: 'List' },
    add: 'Add a lead',
    addTitle: 'A new lead',
    addLead: 'It starts at enquiry. Give it a next step and an owner so somebody is working it.',
    addSave: 'Add the lead',
    kpi: { open: 'Open leads', trials: 'On trial', winRate: 'Win rate', stale: 'Next step overdue' },
    kpiNote: {
      open: (students) => `${students} students between them`,
      trials: 'Schools trying the product now',
      winRate: (won, lost) => `${won} won, ${lost} lost`,
      stale: 'No next step, or its day has passed',
    },
    conversion: 'How far leads get',
    enquiryToWon: 'Enquiry to won',
    timeInStage: 'Time in each stage',
    medianDays: (days, samples) => `${days} day${days === 1 ? '' : 's'} (median of ${samples})`,
    noMoves: 'No lead has moved on yet',
    search: 'Search school, city or contact...',
    owner: 'Owner',
    everyOwner: 'Every owner',
    unowned: 'Nobody yet',
    stageFilter: 'Stage',
    openOnly: 'Open',
    all: 'All',
    stages: { enquiry: 'Enquiry', demo_booked: 'Demo booked', demo_done: 'Demo done', trial: 'Trial', won: 'Won', lost: 'Lost' },
    sources: { website: 'Website', referral: 'Referral', event: 'Event', call: 'Call', partner: 'Partner', other: 'Other' },
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'State board', ib: 'IB', igcse: 'IGCSE', other: 'Other board' },
    lostReasons: { price: 'Price', timing: 'Timing', competitor: 'Went elsewhere', no_response: 'Stopped replying', not_a_fit: 'Not a fit', other: 'Other' },
    students: (n) => `${n.toLocaleString('en-IN')} students`,
    days: (n) => (n === 0 ? 'Today' : `${n} day${n === 1 ? '' : 's'} here`),
    closedOn: (when) => `Closed ${when}`,
    noNextStep: 'No next step',
    noneHere: 'None here',
    noneMatch: 'No lead matches these filters.',
    open: 'Open',
    fields: {
      schoolName: 'School',
      city: 'City',
      board: 'Board',
      students: 'Students (about)',
      contactName: 'Contact',
      contactPhone: 'Phone',
      contactEmail: 'Email',
      source: 'Where we heard of it',
      nextStep: 'Next step',
      nextStepOn: 'Next step on',
    },
    nextStepHint: 'Call the principal to book a demo',
    problems: {
      name: 'Give the school a name.',
      students: 'Students is a whole number, or empty.',
      phone: 'That phone number does not look right.',
      email: 'That email does not look right.',
    },
    staleBadge: 'Next step overdue',
    trialSchool: 'Open the trial school',
    contact: 'Contact',
    noContact: 'Nobody named yet',
    edit: 'Edit details, next step or owner',
    saveChanges: 'Save changes',
    moveTo: 'Move to',
    markLost: 'Mark lost',
    whyLost: 'Why was it lost?',
    notePlaceholder: 'Anything worth remembering next time.',
    trialHow: "A trial is a real school. Open it here - the lead's details are filled in - and the lead moves to trial with it.",
    history: 'What happened',
    moved: (from, to) => `${from} to ${to}`,
    added: 'Added at enquiry',
    saving: 'Saving...',
    cancel: 'Cancel',
    empty: 'No leads yet. Add the first school you are talking to.',
    mayNotChange: 'You may read the pipeline but not change it.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'The pipeline could not be read.',
    offlineRead: 'You are offline. The pipeline will load when you are back.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  rollover: {
    title: 'Year rollover',
    lead: "Every school moves to the next academic year in April or June, and that is when the support line rings. Per school: whether next year's classes exist, how many children have moved into them, and what holds the rest.",
    closing: (year) => year,
    moving: (year, next) => `${year} to ${next}`,
    startsOn: (when) => `The new year starts ${when}`,
    countdown: (days) => (days > 1 ? `In ${days} days` : days === 1 ? 'Tomorrow' : days === 0 ? 'Today' : `Began ${-days} days ago`),
    childrenMoved: (moved, enrolled) => `${moved.toLocaleString('en-IN')} of ${enrolled.toLocaleString('en-IN')} children moved, across every school`,
    states: { not_started: 'Not started', classes_ready: 'Classes ready', in_progress: 'Moving', done: 'Done', no_students: 'No children yet' },
    search: 'Search schools...',
    legend: { moved: (year) => `In ${year}`, waiting: (year) => `Still in ${year}`, unplaced: 'In no section' },
    classesNext: (year) => `${year} classes`,
    sections: (n) => (n === 1 ? '1 section' : `${n} sections`),
    moved: 'Moved',
    waiting: 'Still to move',
    unplaced: 'In no section',
    owing: (year) => `Owe fees for ${year}`,
    barLabel: (moved, waiting, unplaced) => `${moved} moved, ${waiting} still to move, ${unplaced} in no section`,
    noneMatch: 'No school matches these filters.',
    toolNote: 'Schools move children by putting them in next year’s sections. A tool to promote a whole class at once is planned separately.',
    empty: 'No active school yet.',
    checkAgain: 'Check again',
    failed: 'The rollover could not be read.',
    offline: 'You are offline. It will load when you are back.',
    module: 'platform tenants',
  },
  importCentre: {
    title: 'Import centre',
    lead: "Bring a new school's spreadsheets in: children, staff, then parents on the app. Every file is checked line by line before anything is kept, and all of it goes in or none of it does.",
    step1: '1. Which school, and why',
    school: 'School',
    pickSchool: 'Choose a school',
    reasonPlaceholder: 'Why the platform is doing this, e.g. "Onboarding: the admissions register they sent on 2 Nov"',
    visitNote: 'This is recorded as a platform support visit the school can see, with your name and this reason.',
    reasonLabel: 'Why you are importing',
    reasonShort: 'A sentence, please: at least 8 characters, e.g. a ticket number and what the school sent.',
    guideTitle: 'Before you start',
    guideSteps: ['Download the template for students or staff', 'Fill one row per person; columns marked * are required', 'Choose the school and say why', 'Upload the file, check it, then import'],
    requiredNote: 'Columns marked * must be filled on every row. Campus, Class and Section must match the school\u2019s own names exactly - choose the school to see them.',
    templateFor: (school) => `Template for ${school}`,
    campusesAre: 'Campuses:',
    classesAre: (year) => `Classes ${year}:`,
    noClassesYet: 'This school has no classes yet. Leave Class and Section empty to enrol students at the campus, or have the school create its classes first.',
    step2: '2. What to bring in',
    kinds: { students: 'Students', staff: 'Staff', parents: 'Parents on the app' },
    needsWho: 'Choose the school and say why (a sentence) first.',
    chooseFile: 'Choose a file',
    chooseAnother: 'Choose another file',
    template: 'Download a template',
    formats: 'CSV or Excel (.xlsx); the first sheet is read.',
    emptyFile: 'That file has no rows under its headings.',
    unreadable: 'That file could not be read. Save it as CSV or .xlsx and try again.',
    fileSummary: (name, rows) => `${name}: ${rows} row${rows === 1 ? '' : 's'}. Check each column is the right field.`,
    unnamed: '(no heading)',
    mapTo: (header) => `Field for ${header}`,
    ignore: 'Ignore',
    fields: {
      admissionNo: 'Admission no',
      fullName: 'Name',
      dateOfBirth: 'Date of birth',
      gender: 'Gender',
      campus: 'Campus',
      className: 'Class',
      section: 'Section',
      employeeNo: 'Employee no',
      joinedOn: 'Joined on',
      category: 'Category',
      designation: 'Designation',
      department: 'Department',
      phone: 'Phone',
      email: 'Email',
    },
    missingColumns: (fields) => `No column is mapped to ${fields}.`,
    preview: 'Check the file',
    checking: 'Checking...',
    importN: (n, kind, school) => `Import ${n} ${kind} into ${school}`,
    importing: 'Importing...',
    cleanPreview: (n) => `All ${n} rows are ready. Nothing has been kept yet.`,
    problems: (n) => `${n} problem${n === 1 ? '' : 's'}. Nothing was kept: fix the file and check again.`,
    line: (n) => `Line ${n}`,
    imported: (n, kind, school) => `${n} ${kind} imported into ${school}.`,
    parentsLead: (school) => `Every parent with a mobile on a ${school} admission gets an app login linked to their child. Run it again later and it changes nothing for those already done.`,
    sendWelcome: 'Send each new parent a welcome text',
    giveAccess: 'Give parents app access',
    parentsResult: (children, created, linked, existing, noPhone) =>
      `${children} children looked at: ${created} new parent logins, ${linked} linked to an existing login, ${existing} already done, ${noPhone} with no usable mobile.`,
    historyTitle: 'What the platform has imported',
    from: 'From',
    to: 'To',
    historyEmpty: 'Nothing imported in this range.',
    historyFailed: 'The import log could not be read.',
    createdOf: (created, rows) => `${created} of ${rows}`,
    mayNotImport: 'You may not import for schools.',
    failedRun: 'That did not go through. Nothing was kept.',
    noSchools: 'No school has been opened yet.',
    checkAgain: 'Check again',
    failed: 'The import centre could not load.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  messageUsage: {
    title: 'Message usage',
    lead: "Texts and WhatsApp messages each school actually sent, against its plan's allowance, and what the excess is worth - before the provider's bill arrives.",
    periods: { month: 'This month', last: 'Last month', quarter: '3 months', custom: 'Custom' },
    from: 'From',
    to: 'To',
    texts: 'Texts (SMS segments)',
    whatsapp: 'WhatsApp',
    push: 'Push (free)',
    failedMessages: 'Failed',
    schoolsOver: 'Schools over',
    overage: 'Overage',
    basis: (days) =>
      `${days} day${days === 1 ? '' : 's'}. A text is counted in the segments a provider bills: 160 characters, or 70 with any Hindi or other non-Latin letter. Monthly allowances are prorated to the range (allowance x days / 30). Failed messages cost nothing.`,
    bySchool: 'By school, most messages first',
    noPlan: 'No plan',
    usedOf: (used, allowance) => `${used.toLocaleString('en-IN')} of ${allowance.toLocaleString('en-IN')}`,
    usedUnlimited: (used) => `${used.toLocaleString('en-IN')} · unlimited`,
    overBy: (n) => `${n.toLocaleString('en-IN')} over`,
    allowancesTitle: 'Allowance per plan',
    allowancesLead: 'A month of texts and WhatsApp messages included in each plan, and the price of each one beyond it. Empty is unlimited. Every change is audited.',
    textsMonth: 'Texts a month',
    whatsappMonth: 'WhatsApp a month',
    textRate: '₹ per extra text',
    whatsappRate: '₹ per extra WhatsApp',
    unlimited: 'Unlimited',
    save: 'Save',
    saving: 'Saving...',
    saved: (plan) => `${plan}: allowance saved.`,
    badNumbers: 'Allowances are whole numbers, prices are rupees like 0.25.',
    mayNotChange: 'You may not change plans.',
    failedSave: 'That did not go through. Nothing was changed.',
    empty: 'No school yet.',
    checkAgain: 'Check again',
    failed: 'Message usage could not be read.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  findPerson: {
    title: 'Find a person',
    lead: 'Which school is this number in? Search one exact phone number or email, say why, and see which schools hold an account with it and what kind.',
    termPlaceholder: 'Phone number or email',
    reasonPlaceholder: 'Why, e.g. "Ticket 418: parent cannot see fees"',
    find: 'Find',
    finding: 'Finding...',
    rules: 'Exact matches only - never part of a number or a name - and the name comes back masked. Every search is recorded, in the platform and in each school it found someone in.',
    badTerm: 'Enter a whole phone number (10 digits, or with +country code) or an email address.',
    needReason: 'Say why, in a sentence.',
    found: (n, searched) => (n === 0 ? `Nobody with ${searched}` : `${n} account${n === 1 ? '' : 's'} with ${searched}`),
    none: 'No school holds an account with that number or email.',
    kinds: { staff: 'Staff', pupil: 'Pupil login', other: 'Other' },
    parentOf: (n) => `Parent of ${n} child${n === 1 ? '' : 'ren'}`,
    noRoles: 'No role',
    status: (s) => (s === 'active' ? 'Active' : s === 'disabled' ? 'Disabled' : s),
    lastSignIn: (when) => `Last signed in ${when}`,
    neverSignedIn: 'Has never signed in',
    audited: 'This search is in the audit trail with your name and reason.',
    failed: 'The search did not go through.',
    offline: 'You are offline. Nothing was searched.',
    module: 'platform tenants',
  },
  overdue: {
    title: 'Overdue follow-up',
    lead: 'Schools with platform invoices past due: remind them, on a schedule or by hand, and suspend one only when a person decides to.',
    cancel: 'Cancel',
    owed: 'Overdue',
    remindDue: 'Reminders due',
    proposed: 'Proposed for suspension',
    policyTitle: 'Follow-up policy',
    policyBy: (who) => `Last set by ${who}.`,
    policyDefault: 'The defaults; not yet set by anyone.',
    remindAfter: 'Remind after (days overdue)',
    remindEvery: 'Then every (days)',
    suspendAfter: 'Propose suspension after (days)',
    auto: 'Send due reminders automatically',
    neverSuspends: 'Reminders are a banner on that school’s console only. Automatic reminders run hourly; nothing is ever suspended automatically.',
    wholeDays: 'Days are whole numbers.',
    suspendAfterRemind: 'Suspension has to come after the first reminder.',
    save: 'Save',
    saving: 'Saving...',
    noneOwed: 'No school owes anything overdue.',
    invoicesCount: (n) => (n === 1 ? '1 invoice' : `${n} invoices`),
    daysLate: (n) => `${n} day${n === 1 ? '' : 's'} overdue`,
    lastReminded: (when, automatic) => `Reminded ${when}${automatic ? ' (automatic)' : ''}`,
    neverReminded: 'Not reminded yet',
    states: {
      grace: 'In grace',
      remind_due: 'Reminder due',
      reminded: 'Reminded',
      propose_suspension: 'Proposed for suspension',
      snoozed: 'Snoozed',
      suspended: 'Suspended',
    },
    snoozedUntil: (when, note) => `Until ${when}: ${note}`,
    remind: 'Remind now',
    snooze: 'Snooze',
    suspend: 'Suspend school',
    remindHow: (school) => `A banner on ${school}'s console only, for a week, with the invoices and the amount.`,
    messagePlaceholder: 'Leave empty for the standard reminder with the invoice numbers.',
    sendRemind: 'Put the reminder up',
    snoozeFor: 'Hold follow-up for',
    daysWord: 'days',
    snoozePlaceholder: 'What the school promised, e.g. "Paying by cheque on the 15th, confirmed by the bursar".',
    snoozeDays: 'Snooze for 1 to 60 days.',
    snoozeWhy: 'Say why, so the next person knows.',
    suspendWarn: (school) => `${school} loses access to its console and apps until it is reopened. Its data is kept.`,
    suspendPlaceholder: 'The reason, shown to the school and kept on the record.',
    suspendWhy: 'Give the reason in a sentence.',
    confirmSuspend: (school) => `Suspend ${school}`,
    mayNotChange: 'You may read this but not act on it.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'The overdue list could not be read.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  supportTimes: {
    title: 'Support response times',
    lead: 'How fast the platform answers and resolves a school’s ticket, against a target for each priority, what is late right now, and how the schools rated the help. Wall-clock time, from the ticket being raised.',
    periods: { week: '7 days', month: '30 days', quarter: '90 days', custom: 'Custom' },
    from: 'From',
    to: 'To',
    tickets: 'Tickets raised',
    answeredResolved: (answered, resolved) => `${answered} answered, ${resolved} resolved`,
    firstReply: 'First reply',
    p90: (v) => `median; 90% within ${v}`,
    replyOnTarget: 'Replied on target',
    ofAnswered: 'of the tickets answered',
    resolve: 'Resolution',
    median: 'median',
    resolveOnTarget: 'Resolved on target',
    ofResolved: 'of the tickets resolved',
    satisfaction: 'Satisfaction',
    ratingsCount: (n) => (n === 1 ? 'from 1 rating' : `from ${n} ratings`),
    breachesTitle: (n) => (n === 0 ? 'Late now' : `Late now: ${n}`),
    noBreaches: 'Nothing open is past its target.',
    priorities: { urgent: 'Urgent', normal: 'Normal', low: 'Low' },
    noReplyOver: (v) => `No reply, ${v} over`,
    unresolvedOver: (v) => `Unresolved, ${v} over`,
    unassigned: 'Unassigned',
    byOperator: 'By operator: tickets, resolved, median first reply, rating',
    noTickets: 'No tickets in this range.',
    ticketsN: (n) => (n === 1 ? '1 ticket' : `${n} tickets`),
    resolvedN: (n) => `${n} resolved`,
    ratingsTitle: 'How schools rated the help',
    noRatings: 'No closed ticket rated in this range yet. Schools rate a ticket from their Support page once it is closed.',
    starsTip: (stars, n) => `${n} rated ${stars} of 5`,
    targetsTitle: 'Targets',
    targetsLead: 'How fast the platform means to reply to and resolve a ticket of each priority. Changes are audited.',
    replyWithin: 'First reply within',
    resolveWithin: 'Resolve within',
    timeHint: 'Write 45m, 2h, 1d or 1d4h.',
    badTime: 'Write each time as minutes, hours or days: 45m, 2h, 1d.',
    resolveAfterReply: (priority) => `${priority}: resolving cannot be faster than the first reply.`,
    save: 'Save targets',
    saving: 'Saving...',
    mayNotChange: 'You may read targets but not change them.',
    failedSave: 'That did not go through. Nothing was changed.',
    failed: 'Support times could not be read.',
    offline: 'You are offline. Nothing was sent.',
    module: 'platform tenants',
  },
  planModules: {
    selectedCount: (n, of) => `${n} of ${of} modules`,
    groupCount: (n, of) => `${n}/${of}`,
    selectAll: 'Select all',
    clearAll: 'Clear all',
    selectGroup: 'Select group',
    clearGroup: 'Clear group',
    groups: {
      people: 'People',
      academics: 'Academics',
      learning: 'Learning',
      money: 'Money',
      operations: 'Operations',
      community: 'Community',
      admin: 'Group and admin',
      other: 'Other',
    },
    items: {
      student_records: { name: 'Students', text: 'Admissions, profiles and records' },
      staff_hr_payroll: { name: 'Staff and payroll', text: 'Staff register, leave and salaries' },
      appraisal: { name: 'Teacher appraisal', text: 'Reviews and growth plans' },
      consent: { name: 'Consent', text: "Parents' consent for children's data" },
      attendance: { name: 'Attendance', text: 'Daily registers, even offline' },
      exams_grading: { name: 'Exams and grading', text: 'Papers, marks and report cards' },
      homework_submissions: { name: 'Homework', text: 'Set, submit and mark homework' },
      events: { name: 'Events and calendar', text: 'Holidays, events and notices' },
      smart_lms: { name: 'Learning', text: 'Lessons, videos and notes' },
      chat: { name: 'Chat', text: 'Messages between school, teachers and families' },
      learning_progress: { name: 'Learning progress', text: "How far each child has got" },
      course_purchases: { name: 'Course store', text: 'Families buy courses' },
      ai_student_insights: { name: 'AI insights', text: 'Children who need attention, early' },
      fee_structure: { name: 'Fee structure', text: 'Fee heads, terms and concessions' },
      invoicing_payments: { name: 'Invoices', text: 'Bills and receipts' },
      fee_payments: { name: 'Online fee payment', text: 'Parents pay in the app' },
      school_store: { name: 'School store', text: 'Uniforms, books and more' },
      transport: { name: 'Transport', text: 'Routes, buses and live tracking' },
      transport_requests: { name: 'Bus requests', text: 'Parents say a child is not riding or ask for another stop' },
      library: { name: 'Library', text: 'Books, issue and return' },
      hostel: { name: 'Hostel', text: 'Rooms and boarders' },
      facilities: { name: 'Facilities', text: 'Rooms, labs and bookings' },
      alumni: { name: 'Alumni', text: 'Former students, kept in touch' },
      donations: { name: 'Donations', text: 'Gifts with 80G receipts' },
      careers: { name: 'Careers', text: 'Post jobs and follow applicants' },
      support: { name: 'Help and support', text: 'Ask the platform for help' },
      roles_audit: { name: 'Roles and audit', text: 'Who can do what, and every change' },
      group_benchmarking: { name: 'Group benchmarks', text: 'Compare the group’s schools' },
      group_finance: { name: 'Group finance', text: 'Money across the group' },
    },
  },
  dash: {
    asAt: (date) => `As at ${date}`,
    today: 'Today',
    failed: 'The dashboard could not be loaded.',
    attendanceTitle: (days) => `Attendance · last ${days} school days`,
    noRegisters: 'No registers have been marked yet. They appear here the day somebody submits one.',
    notYours: 'Not part of your role.',
    notBought: 'Your school has not switched this on.',
    notBuilt: (item) => `Not built yet — ${item}.`,
    welcomeBack: 'Welcome back',
    tagline: 'Together for a brighter tomorrow',
    welcomeName: (name) => `Welcome back, ${name}`,
    yearLabel: (year) => `Academic year ${year}`,
    waitingClear: 'Nothing is waiting on you.',
    waitingLeave: (name, days) => `${name} asks for ${days === 1 ? '1 day' : `${days} days`} of leave`,
    waitingPayroll: (period) => `Payroll run for ${period} is waiting for approval`,
    waitingLeaveKind: 'Staff leave',
    waitingPayrollKind: 'Payroll',
    badgePending: 'Pending',
    badgeDraft: 'Draft',
    review: 'Review',
    feeTitle: 'Fee collection',
    feeCollected: 'Collected',
    feeBilled: 'Billed',
    feeOutstanding: 'Outstanding',
    feeInvoices: (n) => `${n.toLocaleString()} invoices this year`,
    eventsTitle: 'Upcoming events',
    noticesTitle: 'Notices',
    admissionsTitle: 'Admissions pipeline',
    admissionsConversion: 'Conversion rate',
    admissionsNone: 'No applications yet. Enquiries from the school website appear here.',
    attendanceSeries: 'Attendance (%)',
    panelUnavailable: 'Unavailable right now.',
    panelRetry: 'Try again',
    openAll: 'View all',
    quote: 'Small steps every day make a big difference.',
    liveAttendance: 'Attendance · Live',
    markAttendance: 'Mark attendance',
    noRegistersLead: 'They appear here the day somebody submits one.',
    quickActions: 'Quick actions',
    addStudent: 'Add student',
    addStudentWhy: 'Register a new student',
    addStaff: 'Add staff',
    addStaffWhy: 'Onboard a new staff member',
    generateReport: 'Generate report',
    generateReportWhy: 'Attendance, fees, exams',
    schoolSettings: 'School settings',
    schoolSettingsWhy: 'Manage the lists your school picks from',
    announcements: 'Announcements',
    noAnnouncements: 'No announcements yet',
    noAnnouncementsLead: 'Post important updates for students, parents and staff.',
    createAnnouncement: 'Create announcement',
    viewAll: 'View all',
    recentActivity: 'Recent activity',
    noActivity: 'Nothing has happened yet',
    noActivityLead: 'Every change anybody makes appears here, newest first.',
    notMarkedToday: (last) =>
      last ? `Not marked yet today. Last register: ${last}.` : 'Not marked yet today.',
    notYet: 'Not built yet.',
    activityFailed: 'Recent activity could not be loaded.',
    activityOffline: 'You are offline. Recent activity loads again when you are back.',
    activityRefresh: 'Check again',
    activityOpen: (what, who) => `${what}, by ${who}. Open the audit trail.`,
    someone: 'Someone',
  },
  register: {
    title: 'Attendance',
    everyone: 'Everyone you teach',
    classLabel: 'Class',
    present: (n) => `${n} present`,
    absent: (n) => `${n} absent`,
    late: (n) => `${n} late`,
    submit: 'Submit the register',
    sent: 'Register sent',
    waiting: (count) =>
      count === 1
        ? 'One register is saved on this device and will send when you are back.'
        : `${count} registers are saved on this device and will send when you are back.`,
    nobodyHere: 'Nobody is in this class yet',
    openStudents: 'Open student records',
    failed: 'The roster could not be loaded.',
    statePresent: 'Present',
    stateAbsent: 'Absent',
    stateLate: 'Late',
    colStudent: 'Student',
    colMark: 'Mark',
    search: 'Name or admission number',
    showing: 'Showing',
    everybody: 'Everybody',
    stateName: {
      present: 'Only present',
      absent: 'Only absent',
      late: 'Only late',
    },
    showEveryone: 'Show everybody',
    lead: 'Track daily attendance and keep your students on the right path',
    take: 'Take attendance',
    presentLabel: 'Present',
    absentLabel: 'Absent',
    lateLabel: 'Late',
    totalLabel: 'Total students',
    rateNote: (rate) => `${rate}% attendance rate`,
    ofRoll: (percent) => `${percent}% of this register`,
    forSelection: 'For the selected class and section',
    colAdmission: 'Admission no.',
    colClass: 'Class',
    colStatus: 'Status',
    colRemarks: 'Remarks',
    notPlaced: 'Not placed',
    addRemark: 'Add a remark…',
    remarkFor: (name) => `Remark for ${name}`,
    remarkSaved: 'Saved',
    remarkSaving: 'Saving',
    remarkFailed: 'Not saved yet. It goes with the register too.',
    remarkRetry: 'Try again',
    remarkHeld: 'Not marked yet, so this goes with the register when you submit it.',
    dayNotTaken: 'Not taken yet today. Everyone starts present.',
    dayRecorded: (marked, of) =>
      marked >= of
        ? 'Taken today. This is the register as it was marked.'
        : `Taken today for ${marked} of ${of}. The rest start present.`,
    marksUnread:
      'Today’s marks could not be read, so the register was not opened over them.',
    noneMatch: 'Nobody in this class matches that.',
    sendingAll: (n) =>
      n === 1 ? 'Submits 1 child, not just this page.' : `Submits all ${n} children, not just this page.`,
  },
  audit: {
    title: 'Audit trail',
    lead:
      'Every change, who made it, and what it changed from. Append-only: a wrong record is ' +
      'corrected by a new one, never by editing the old.',
    exportTitle: 'Take a copy of everything',
    exportLead:
      'Every record this school holds, as one file, now. Credentials and sessions are left ' +
      'out — they are how we check who somebody is, not something you hold.',
    exportAction: 'Export everything',
    exportStarted: 'Download started',
    kind: 'Kind of record',
    everything: 'Everything',
    kindStudents: 'Students',
    kindAttendance: 'Attendance',
    kindPeople: 'People',
    kindRoles: 'Roles',
    colWhat: 'What happened',
    colWhen: 'When',
    colWho: 'Who',
    dateFrom: 'From',
    dateTo: 'To',
    today: 'Today',
    last7: 'Last 7 days',
    last30: 'Last 30 days',
    rangeLabel: 'Dates',
    previous: 'Previous',
    next: 'Next',
    page: (n) => `Page ${n}`,
    rowsPerPage: 'Rows per page',
    download: 'Download CSV',
    downloading: 'Preparing the file…',
    downloadFailed: 'The file could not be downloaded. Try again.',
    downloadOffline: 'You are offline. Connect and try the download again.',
    showOlder: 'Show older',
    nothingYet: 'Nothing has happened yet',
    noMatch: 'Nothing matches those filters',
    clearFilters: 'Clear the filters',
    failed: 'The audit trail could not be loaded.',
    close: 'Close',
    reasonGiven: 'Reason given:',
    noValues:
      'This change is in a module your role does not include, so its values are not shown. ' +
      'The event itself is.',
    noReader: 'This kind of record has no reader yet, so its values are not shown.',
    nothingRecorded: 'Nothing was recorded for this event.',
    colField: 'Field',
    colBefore: 'Before',
    colAfter: 'After',
    empty: 'empty',
    hidden: (fields, plural) =>
      `${fields} ${plural ? 'are' : 'is'} hidden by your role, not empty. Whether ${
        plural ? 'they' : 'it'
      } changed is not shown either.`,
    impersonated: 'impersonated',
    system: 'system',
  },
  roles: {
    title: 'Roles',
    levels: { N: 'No access', R: 'View', W: 'Edit', A: 'Full' },
    levelHints: {
      N: 'Cannot open this at all.',
      R: 'Can open and read it, but not change anything.',
      W: 'Can read it and add or change entries.',
      A: 'Everything, including approving and deleting.',
    },
    legendTitle: 'What the colours mean',
    legendHidden: 'Fields this role cannot see even where it can open the module, such as medical notes.',
    lead:
      'What each role may open, and which fields it may not see. Changing a row changes it ' +
      'for everyone holding that role, at once.',
    approvals:
      'Full includes approving. Each approval is one decision, by anyone with Full on that module; ' +
      'chains of signatures, such as a second approver above an amount, are planned.',
    heldByNobody: 'Held by nobody',
    heldBy: (count) => (count === 1 ? '1 person holds this' : `${count} people hold this`),
    opensNothing: 'Opens nothing',
    without: (fields) => `Can’t see: ${fields}`,
    edit: (role) => `Change what ${role} may open`,
    affects: (count) =>
      count === 1
        ? 'This changes what 1 person can open, the moment you save.'
        : `This changes what ${count} people can open, the moment you save.`,
    affectsNobody: 'Nobody holds this role, so nothing changes for anybody today.',
    colModule: 'Module',
    colLevel: 'Level',
    colHidden: 'Cannot see',
    why: 'Why (optional, but it goes on the record)',
    whyPlaceholder: 'Heads of year need attendance across their whole form',
    save: 'Save this row',
    saving: 'Saving',
    cancel: 'Cancel',
    noRoles: 'This school has no roles yet',
    askPresets: 'Ask us for the presets',
    failed: 'The permission matrix could not be loaded.',
  },
  lms: {
    title: 'Smart LMS',
    lead: 'Open content network + closed classroom space',
    library: 'Content library',
    tabsLabel: 'Who it is shared with',
    tabs: { all: 'All', network: 'Network', school: 'School', premium: 'Premium' },
    search: 'Search the library',
    kinds: {
      video: 'Video',
      notes: 'Notes',
      question_bank: 'Question bank',
      pack: 'Pack',
      checkpoint: 'Checkpoint',
      text: 'Text',
      quiz: 'Quiz',
      assignment: 'Assignment',
    },
    visibility: { school: 'School only', network: 'Network', premium: 'Premium' },
    aiNotes: 'AI notes',
    awaitingReview: 'Awaiting review',
    turnedDown: 'Turned down',
    minutes: (n) => `${n} min`,
    libraryFailed: 'The library could not be loaded.',
    libraryOffline: 'The library cannot be reached while this device is offline.',
    libraryModule: 'the content library',
    libraryEmpty: 'Nothing in the library yet',
    libraryEmptyLead:
      'Lessons, notes and question banks appear here once a teacher adds them and they are approved.',
    tabEmpty: (tab) => `Nothing shared as ${tab} yet`,
    searchEmpty: (q) => `Nothing in the library matches “${q}”`,
    showAll: 'Show everything',
    refresh: 'Refresh',
    shown: (from, to, total) => `${from}–${to} of ${total}`,
    previous: 'Previous',
    next: 'Next',
    channel: 'Classroom channel',
    channelPick: 'Conversation',
    channelKinds: {
      section: 'Class channel',
      group: 'Study group',
      announcement: 'Announcements',
      direct: 'One-to-one',
    },
    members: (n) => (n === 1 ? '1 member' : `${n} members`),
    noChannels: 'You are not in a classroom channel yet',
    noChannelsLead:
      'A class channel opens when the school seats you in one. Ask the office if a class of yours is missing.',
    channelFailed: 'This conversation could not be loaded.',
    channelOffline: 'This conversation cannot be loaded while this device is offline.',
    noMessages: 'No messages here yet.',
    placeholder: (name) => `Message ${name}…`,
    messageLabel: 'Message',
    send: 'Send',
    sending: 'Sending…',
    queued: 'Queued on this device — it sends when the connection is back',
    held: (time) => `Held for quiet hours · goes out at ${time}`,
    withdrawn: (reason) => `Withdrawn · ${reason}`,
    withdrawnText: 'The text, kept for review:',
    withdrawnHidden: 'The text is kept on the record and is not shown to your role.',
    withdraw: 'Withdraw',
    withdrawReason: 'Why it is being withdrawn',
    withdrawPlaceholder: 'Posted a parent’s phone number into the class group',
    withdrawConfirm: 'Withdraw message',
    cancel: 'Cancel',
    pendingModerator:
      'Waiting for a teacher to take this group on. Nothing can be posted until somebody does.',
    archived: 'Archived. The conversation stays readable, and nothing new is posted.',
    observer: 'You read this conversation as an observer and cannot post in it.',
    notSent: (why) => `Not sent. ${why}`,
    notSentPlain: 'Not sent. Nothing was posted — try again.',
    rules: 'No cross-school DMs · no student-to-student private chat · full retention for audit',
    quick: ['Homework posted ✓', 'Class test on Friday', 'Great work today'],
    earlier: 'Earlier messages',
    replyingTo: (name) => `Replying to ${name}`,
    you: 'You',
    unread: (n) => `${n} unread`,
  },
  doubts: {
    title: 'Doubts & study groups',
    lead: 'Teacher-moderated Q&A and small groups — school-scoped, never student-to-student DMs',
    filtersLabel: 'Which doubts',
    filters: { open: 'Open', answered: 'Answered', escalated: 'Escalated' },
    listLabel: 'Doubts',
    replies: (n) => (n === 1 ? '1 reply' : `${n} replies`),
    classmate: 'Classmate',
    teacher: 'Teacher',
    answerPlaceholder: 'Answer in the class channel…',
    answerNote: (channel) =>
      `Answers are visible to everyone in ${channel}. A withdrawn answer stays on the record.`,
    noDoubts: 'No doubts asked yet',
    noDoubtsLead:
      'A question a pupil asks in a class channel or a study group arrives here, and stays open until a teacher answers it.',
    noneOpen: 'Every doubt has an answer',
    noneAnswered: 'Nothing answered yet',
    noneEscalated: 'No group is waiting for a teacher',
    seeAnswered: 'See answered doubts',
    seeOpen: 'See open doubts',
    refresh: 'Refresh',
    failed: 'Doubts could not be loaded.',
    offline: 'Doubts cannot be loaded while this device is offline.',
    module: 'doubts and study groups',
    escalated: 'Escalated',
    needsTeacher: 'Needs a teacher owner',
    needsTeacherLead:
      'Pupils asked for this group. It stays closed, and carries no messages, until a member of staff takes it on.',
    takeOn: 'Take this group on',
    takingOn: 'Taking it on…',
    groups: 'Study groups',
    groupsLead: 'Every group has a teacher who moderates it before it opens.',
    noGroups: 'No study groups yet',
    newGroup: 'New study group',
    groupName: 'Name',
    groupNamePlaceholder: 'Quadratics revision · 9-B',
    groupTopic: 'What it is for (optional)',
    groupTopicPlaceholder: 'Meets Tue & Thu, 4 PM',
    create: 'Create group',
    cancel: 'Cancel',
    archive: 'Archive',
    states: { open: 'Active', pending_moderator: 'Needs a teacher', archived: 'Archived' },
    moderatedBy: (name) => `${name} moderates`,
    requestedBy: 'Requested by pupils',
    refused: (why) => `Not done. ${why}`,
    refusedPlain: 'Not done. Nothing was changed — try again.',
    pick: 'Choose a doubt to read it and its answers.',
  },
  appAccess: {
    title: 'Parent app access',
    lead: 'Guardians who can sign in to the parent app with their phone and see this child.',
    module: 'student records',
    loadFailed: 'App access could not be loaded.',
    offline: 'App access cannot be loaded while this device is offline.',
    none: 'No guardian has app access yet',
    noneLead: 'Give one access and they sign in with their own phone number and the school code.',
    add: 'Give a guardian access',
    name: 'Name',
    phone: 'Mobile number',
    phoneHint: 'Ten digits, with or without +91.',
    relationship: 'Relationship',
    primary: 'Primary contact',
    sendWelcome: 'Send the welcome SMS with the school code and app link',
    prefilled: 'Filled in from the admission form.',
    save: 'Give access',
    saving: 'Giving access…',
    cancel: 'Cancel',
    status: { invited: 'Not signed in yet', signed_in: 'Signed in', disabled: 'Disabled' },
    primaryTag: 'Primary',
    noParentRole: 'No parent role',
    lastSignIn: (when) => `Last signed in ${when}`,
    resend: 'Resend welcome',
    resending: 'Sending…',
    remove: 'Remove',
    removeConfirm: (name) => `Remove ${name}'s access to this child?`,
    removing: 'Removing…',
    welcome: {
      sent: 'Welcome SMS sent.',
      failed: (why) => `The welcome SMS failed: ${why}`,
      not_sent: (why) => `The welcome SMS was not sent. ${why}`,
      skipped: 'No welcome SMS was sent.',
    },
    granted: (name) => `${name} can now sign in to the parent app.`,
    removed: (name) => `${name} no longer has access to this child.`,
    revoked: 'They had no other child at this school, so their parent app access has ended.',
    refused: (why) => `Not done. ${why}`,
    refusedPlain: 'Not done. Nothing was changed — try again.',
    bulk: 'Parent app access',
    bulkTitle: 'Give parents app access',
    bulkLead: (scope) =>
      `Every guardian on the admission records of ${scope} who has a mobile number gets a login. Running it again changes nothing for anyone who already has one.`,
    bulkSchool: 'every pupil you can see',
    bulkWelcome: 'Send each new login the welcome SMS',
    bulkRun: 'Give access',
    bulkRunning: 'Giving access…',
    bulkResult: (r) =>
      `${r.students} pupils: ${r.created} new logins, ${r.linked} linked to an existing login, ${r.existing} already had access, ${r.skippedNoPhone} without a mobile number` +
      (r.skippedDisabled ? `, ${r.skippedDisabled} disabled` : '') +
      `. ${r.welcomed} welcome SMS sent.`,
    close: 'Close',
    staffTitle: 'App login phone',
    staffLead: (name) => `The mobile number ${name} signs in to the teacher app with.`,
    staffNone: 'No app login yet. Setting a number creates one; roles are given on the Roles screen.',
    staffCurrent: (phone) => `Currently ${phone}`,
    staffSave: 'Save number',
    staffSaved: (phone) => `Saved. They can sign in with ${phone}.`,
    staffLoadFailed: 'Their login could not be loaded.',
    staffModule: 'staff, HR and payroll',
    staffSet: 'Set phone',
  },
  gst: {
    title: 'GST registration',
    lead: 'The GSTIN every tax invoice is issued under, for the school and for each campus. Invoices already issued keep the GSTIN they were issued under.',
    module: 'invoicing and payments',
    schoolTitle: 'The school’s registration',
    schoolLead: 'Covers every campus in the GSTIN’s state that has none of its own. A school that makes only exempt supplies can leave it empty.',
    gstin: 'GSTIN',
    gstinHint: 'Copy it from the registration certificate. Spaces and case are forgiven.',
    state: 'State',
    stateHint: 'Taken from the GSTIN when there is one. Without one, it is where the school is.',
    stateNone: 'Not set',
    stateFrom: (code, name) => `${code} · ${name}`,
    save: 'Save registration',
    saving: 'Saving…',
    saved: 'Saved.',
    notRegistered: 'No GSTIN is recorded. A taxable sale cannot be invoiced until there is one.',
    campusesTitle: 'Campuses',
    campusesLead: 'A registration does not cross a state border: a campus in another state needs its own GSTIN to issue a taxable invoice.',
    campus: 'Campus',
    registration: 'Invoices carry',
    covers: 'State',
    canInvoice: 'Can issue tax invoices',
    cannotInvoice: 'Cannot issue tax invoices',
    schoolsOwn: 'The school’s GSTIN',
    ownRegistration: 'Its own GSTIN',
    edit: 'Edit',
    cancel: 'Cancel',
    useSchools: 'Use the school’s',
    readOnly: 'You can read the registration but not change it. Changing it needs full access to invoicing and payments.',
    offline: 'You are offline, so the registration could not be loaded.',
    offlineWrite: 'You are offline. The registration can be changed once you are back online.',
    failed: 'The GST registration could not be loaded.',
    saveFailed: 'The registration was not saved. Nothing changed.',
    empty: 'No campuses to show.',
    emptyLead: 'The campuses you reach are listed here with the GSTIN each invoices under.',
    refresh: 'Refresh',
    problems: {
      length: (n) => `A GSTIN is 15 characters; that is ${n}.`,
      shape: 'That is not shaped like a GSTIN: two digits for the state, the ten-character PAN, the entity number, Z, and a check character.',
      state: (code) => `${code} is not a GST state code.`,
      check: 'That GSTIN’s check character does not match the rest of it, so one of its characters is probably mistyped. Copy it again from the registration certificate.',
    },
  },
  library: {
    title: 'Library',
    lead: 'Search the catalogue, issue and take books back, and keep an eye on what is overdue. Fines are recorded for the school to collect at its own counter; the platform never handles the money.',
    module: 'library',
    refresh: 'Refresh',
    offline: 'You are offline, so the library cannot be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Issuing and returning need a connection.',
    failed: 'The library could not be loaded. Nothing has been changed.',
    readOnly: 'You can search the catalogue and read loans. Issuing and returning need write access to the library.',
    empty: 'The library has no titles yet.',
    emptyLead: 'Titles and their copies are added through the library API; they will appear here.',
    stats: {
      titles: 'Titles',
      onLoan: 'On loan',
      overdue: 'Overdue',
      accruing: 'Fines building up',
      owed: 'Fines to collect',
    },
    finesNote: 'Recorded as dues for the school to collect itself.',
    searchLabel: 'Search the catalogue',
    searchPlaceholder: 'Title, author, ISBN or accession no.',
    noMatches: (query) => `No title matches “${query}”.`,
    catalogue: 'Catalogue',
    copies: (available, total) => `${available} of ${total} on the shelf`,
    standing: { available: 'Available', allOut: 'All out', none: 'No copies' },
    issue: 'Issue',
    issueTitle: (title) => `Issue “${title}”`,
    copyLabel: 'Copy',
    pupilLabel: 'Pupil',
    pupilPlaceholder: 'Name or admission number',
    noPupils: 'No pupil found.',
    searchingPupils: 'Searching…',
    staffLabel: 'Staff',
    staffPlaceholder: 'Name or employee number',
    noStaff: 'No member of staff found.',
    staffDenied: 'You may not search the staff register.',
    borrowerKind: 'Issue to',
    confirmIssue: 'Issue book',
    issuing: 'Issuing…',
    issued: (name, due) => `Issued to ${name}, due ${due}.`,
    cancel: 'Cancel',
    loansHeading: 'Loans',
    filters: { open: 'On loan', overdue: 'Overdue', owed: 'Fines owed', returned: 'Returned', all: 'All' },
    noLoans: 'Nothing here.',
    filteredLoans: 'No loans match this filter.',
    dueOn: (day) => `Due ${day}`,
    lateBy: (days) => (days === 1 ? '1 day late' : `${days} days late`),
    returnedOn: (day) => `Returned ${day}`,
    lostOn: (day) => `Lost ${day}`,
    returnBook: 'Take back',
    returning: 'Taking back…',
    markLost: 'Lost',
    lostAsk: (title) => `Record “${title}” as lost? The copy leaves circulation and its replacement price is charged.`,
    confirmLost: 'Record as lost',
    keep: 'Keep on loan',
    returnedDone: (title) => `“${title}” is back on the shelf.`,
    lostDone: (title) => `“${title}” was recorded as lost.`,
    fineSoFar: (amount) => `${amount} so far`,
    fineDue: (amount) => `${amount} due`,
    fineSettled: (amount) => `${amount} collected`,
    fineWaived: (amount, why) => `${amount} waived: ${why}`,
    settle: 'Mark collected',
    settling: 'Saving…',
    waive: 'Waive',
    waiveReason: 'Reason for waiving',
    waiveConfirm: 'Waive fine',
    waiving: 'Waiving…',
    movedToInventory: 'Equipment and stock moved to Inventory',
    actionFailed: 'That did not go through. Nothing was changed.',
  },
  inventory: {
    title: 'Inventory',
    lead: 'What the school stocks, what came in, and who holds what. Lent items carry a due day and come back; anything lost or damaged is written off from stock and is never charged to anyone.',
    module: 'inventory',
    refresh: 'Refresh',
    offline: 'You are offline, so the inventory cannot be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Receiving, issuing and returning stock need a connection.',
    failed: 'The inventory could not be loaded. Nothing has been changed.',
    readOnly: 'You can read stock, issues and the ledger. Receiving, issuing and returning need write access to inventory.',
    empty: 'No stock is recorded yet.',
    emptyLead: 'Add an item, then receive stock against it. Equipment moved from the library’s old asset list appears here too.',
    actionFailed: 'That did not go through. Nothing was changed.',
    cancel: 'Cancel',
    saving: 'Saving…',
    campus: 'Campus',
    pickCampus: 'Choose a campus',
    stats: { items: 'Items', lowStock: 'Low stock', out: 'Lent out', writtenOff: 'Written off', overdue: 'Overdue' },
    statNotes: {
      items: 'In use',
      lowStock: 'At or under reorder level',
      out: 'Returnable units with a holder',
      writtenOff: (n) => (n === 0 ? 'This year' : `This year, plus ${n} lost or damaged`),
      overdue: 'Past their due day',
    },
    tabs: { label: 'Inventory sections', stock: 'Stock', issued: 'Issued', reorder: 'Reorder', suppliers: 'Suppliers', movements: 'Movements' },
    actions: {
      addItem: 'Add item',
      receive: 'Receive stock',
      issue: 'Issue',
      edit: 'Edit',
      writeOff: 'Write off',
      correct: 'Correct count',
      returnIt: 'Return',
      addSupplier: 'Add supplier',
      rowActions: (name) => `Actions for ${name}`,
    },
    kinds: { consumable: 'Consumable', returnable: 'Returnable' },
    stock: {
      searchPlaceholder: 'Search by name or category',
      categoryLabel: 'Category',
      anyCategory: 'Any category',
      kindLabel: 'Kind',
      anyKind: 'Any kind',
      lowOnly: 'Low stock only',
      tableLabel: 'Stock',
      cols: { name: 'Item', category: 'Category', kind: 'Kind', unit: 'Unit', onHand: 'On hand', out: 'Issued out', reorder: 'Reorder at', status: 'Status' },
      low: 'Low',
      ok: 'In stock',
      outOfUse: 'Out of use',
      noMatches: 'No item matches these filters.',
      noItems: 'There are no items yet.',
    },
    issued: {
      filters: { held: 'Held', overdue: 'Overdue', all: 'All' },
      tableLabel: 'Issues',
      cols: { holder: 'Held by', item: 'Item', qty: 'Quantity', issuedOn: 'Issued', due: 'Due', state: 'Status' },
      holderKinds: { student: 'Pupil', staff: 'Staff', room: 'Room' },
      stillOut: (outstanding, qty) => `${outstanding} of ${qty} still out`,
      dueOn: (day) => `Due ${day}`,
      lateBy: (days) => (days === 1 ? '1 day late' : `${days} days late`),
      forGood: 'Handed over for good',
      held: 'Held',
      closed: 'Closed',
      none: 'Nothing is held out right now.',
    },
    reorder: {
      lead: 'Items at or under the level the school set to reorder them, shortest first.',
      tableLabel: 'Reorder list',
      cols: { item: 'Item', campus: 'Campus', onHand: 'On hand', level: 'Reorder at', shortBy: 'Short by' },
      none: 'Nothing needs reordering.',
    },
    suppliers: {
      tableLabel: 'Suppliers',
      cols: { name: 'Supplier', phone: 'Phone', email: 'Email', gstin: 'GSTIN', status: 'Status' },
      active: 'In use',
      outOfUse: 'Out of use',
      none: 'No supplier is recorded yet.',
    },
    movements: {
      tableLabel: 'Stock ledger',
      cols: { date: 'Date', item: 'Item', kind: 'Movement', qty: 'Quantity', by: 'By', detail: 'Detail' },
      kinds: {
        received: 'Received',
        issued: 'Issued',
        returned: 'Returned',
        lost: 'Lost',
        damaged: 'Damaged',
        written_off: 'Written off',
        corrected: 'Count corrected',
      },
      none: 'Nothing has moved yet.',
      previous: 'Previous',
      next: 'Next',
      page: (n) => `Page ${n}`,
      rowsPerPage: 'Rows per page',
      bill: (ref) => `Bill ${ref}`,
      from: (supplier) => `from ${supplier}`,
      cost: (each) => `${each} each`,
    },
    itemDialog: {
      addTitle: 'Add item',
      editTitle: 'Edit item',
      addLead: 'Something the school stocks. Receive stock against it afterwards.',
      editLead: 'Change how the item is named and when it is reordered. Counts change only through receipts, issues and corrections.',
      name: 'Name',
      category: 'Category',
      categoryHint: 'Books, Stationery, Sports, Equipment…',
      unit: 'Unit',
      unitHint: 'What one is counted in: piece, set, pack, ream.',
      kind: 'Kind',
      kindHint: 'Consumable is handed over for good. Returnable is lent and comes back.',
      kindFixed: 'The kind cannot be changed once the item is made.',
      reorderLevel: 'Reorder level',
      reorderHint: 'Raise a reorder alert at or under this many. 0 means no alert.',
      inUse: 'In use',
      save: 'Save item',
      added: (name) => `${name} was added.`,
      saved: (name) => `${name} was saved.`,
    },
    receiveDialog: {
      title: 'Receive stock',
      lead: 'A purchase or a donation arriving. The count goes up by what you enter.',
      item: 'Item',
      qty: 'Quantity received',
      supplier: 'Supplier',
      noSupplier: 'No supplier',
      billRef: 'Bill or challan no.',
      unitCost: 'Cost of one (₹)',
      unitCostHint: 'Optional. What the school paid, in rupees, like 125 or 125.50.',
      date: 'Received on',
      pickDate: 'Pick a day',
      save: 'Receive stock',
      done: (qty, name) => `${qty} ${name} received.`,
    },
    issueDialog: {
      title: 'Issue stock',
      lead: 'Hand an item to a pupil, a member of staff or a room.',
      item: 'Item',
      onShelf: (n, unit) => `${n} ${unit} on the shelf`,
      qty: 'Quantity',
      issueTo: 'Issue to',
      pupil: 'Pupil',
      staff: 'Staff',
      room: 'Room',
      pupilPlaceholder: 'Name or admission number',
      staffPlaceholder: 'Name or employee number',
      roomPlaceholder: 'Physics lab, Staff room…',
      noPupils: 'No pupil found.',
      noStaff: 'No member of staff found.',
      searching: 'Searching…',
      staffDenied: 'You may not search the staff register.',
      dueOn: 'Due back on',
      dueHintReturnable: 'This item is lent, so it needs a due day.',
      dueHintConsumable: 'This item is handed over for good, so it has no due day.',
      pickDate: 'Pick a day',
      note: 'Note',
      save: 'Issue',
      done: (qty, name, holder) => `${qty} ${name} issued to ${holder}.`,
    },
    returnDialog: {
      title: 'Return stock',
      lead: (holder, item) => `${item}, held by ${holder}.`,
      stillOut: (n) => `${n} still out`,
      returned: 'Returned',
      lost: 'Lost',
      damaged: 'Damaged',
      reason: 'Reason',
      reasonHint: 'Needed when anything is lost or damaged.',
      noCharge: 'Lost and damaged units are written off from stock. They are recorded, never charged to the pupil, member of staff or room.',
      save: 'Record return',
      done: (item) => `${item} was recorded.`,
      problems: {
        none: 'Say how many came back, were lost or were damaged.',
        tooMany: (n) => `Only ${n} ${n === 1 ? 'is' : 'are'} still out.`,
        needsReason: 'Give a reason for the lost or damaged units.',
        invalid: 'Enter whole numbers, 0 or more.',
      },
    },
    writeOffDialog: {
      title: 'Write off stock',
      lead: (name, onHand) => `Take units of ${name} off the shelf for good. ${onHand} on hand now.`,
      qty: 'Units to write off',
      reason: 'Reason',
      reasonHint: 'Why the stock is going: expired, spoilt, worn out.',
      save: 'Write off',
      done: (qty, name) => `${qty} ${name} written off.`,
    },
    correctDialog: {
      title: 'Correct count',
      lead: (name, onHand) => `A stock-take found a different number of ${name}. The books say ${onHand}.`,
      counted: 'Counted on the shelf',
      countedHint: 'The ledger records the difference, with your reason.',
      reason: 'Reason',
      reasonHint: 'What the stock-take found.',
      save: 'Correct count',
      done: (name) => `The count of ${name} was corrected.`,
    },
    supplierDialog: {
      addTitle: 'Add supplier',
      editTitle: 'Edit supplier',
      lead: 'Who the school buys from. Optional on a receipt.',
      name: 'Name',
      phone: 'Phone',
      email: 'Email',
      gstin: 'GSTIN',
      gstinHint: '15 letters and digits, like 29ABCDE1234F1Z5. Optional.',
      address: 'Address',
      notes: 'Notes',
      inUse: 'In use',
      save: 'Save supplier',
      added: (name) => `${name} was added.`,
      saved: (name) => `${name} was saved.`,
    },
    needs: {
      campus: 'Choose a campus.',
      name: 'Enter a name.',
      item: 'Choose an item.',
      qty: 'Enter a whole number of units, 1 or more.',
      cost: 'Enter the cost in rupees, like 125 or 125.50.',
      holder: 'Choose who it goes to.',
      due: 'Choose the day it is due back.',
      reason: 'Give a reason.',
      count: 'Enter the counted number, 0 or more.',
      level: 'Enter a whole number, 0 or more.',
    },
  },
  appraisal: {
    title: 'Teacher appraisal',
    lead: 'A review cycle for each teacher: evidence the ERP already holds, five competencies scored by the appraiser, the teacher’s own review, and an acknowledgement. Once finalised it is locked.',
    module: 'appraisal',
    refresh: 'Refresh',
    offline: 'You are offline, so this could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Scoring, reviewing and finalising need a connection.',
    failed: 'This could not be loaded. Nothing has been changed.',
    readOnly: 'You can read this but not change it.',
    actionFailed: 'That did not go through. Nothing was changed.',
    cancel: 'Cancel',
    saving: 'Saving…',
    hrNotice: 'Appraisals are confidential. Only the teacher and the appraisers named on a cycle can read it.',
    noAi: 'Scores are given by people. No model scores or suggests a score.',
    empty: 'There are no appraisals to show.',
    emptyLead: 'When a cycle is opened for you, or you are named its appraiser, it will appear here.',
    list: {
      heading: 'Appraisal cycles',
      mine: 'Yours',
      status: { open: 'In progress', finalised: 'Finalised' },
      scored: (n) => `${n} of 5 scored`,
      overall: (score) => `Overall ${score.toFixed(1)}`,
      selfReviewed: 'Self-review written',
      acknowledged: 'Acknowledged',
      open: 'Open',
      period: (from, to) => `${from} to ${to}`,
      appraiser: (name) => `Appraiser: ${name}`,
    },
    opening: {
      heading: 'Open a cycle',
      teacher: 'Teacher',
      pickTeacher: 'Choose a teacher',
      appraiser: 'Appraiser',
      pickAppraiser: 'Choose an appraiser',
      titleLabel: 'Title',
      from: 'Period starts',
      to: 'Period ends',
      submit: 'Open cycle',
      opened: (name) => `A cycle was opened for ${name}.`,
      noLogin: 'No login: ERP evidence cannot be attributed to this teacher.',
    },
    detail: {
      back: 'All cycles',
      loading: 'Loading the appraisal…',
      notYours: 'This appraisal is not one you may read.',
      evidenceHeading: 'Evidence from the ERP',
      evidenceLead: 'Computed from the school’s own records for this period. It cannot be typed in or edited.',
      evidenceUnlinked: 'This teacher has no login, so nothing in the ERP can be attributed to them.',
      frozen: 'Frozen when the appraisal was finalised',
      live: 'Live: recomputed each time you open this',
      computedAt: (when) => `Computed ${when}`,
      source: 'Source',
      ratio: (count, of) => `${count} of ${of}`,
      nothingToMeasure: 'Nothing to measure in this period',
      unattributed: (n) => `${n} submitted mark sheet${n === 1 ? '' : 's'} with this name but no recorded submitter - left out, not guessed`,
      competenciesHeading: 'Five competencies',
      score: 'Score',
      scoreOf: (n) => `${n} of 5`,
      comment: 'Comment',
      saveScore: 'Save score',
      saved: (what) => `${what} was saved.`,
      notScored: 'Not scored yet',
      scoredBy: (name) => `Scored by ${name}`,
      selfHeading: 'Self-review',
      selfLead: 'In the teacher’s own words.',
      selfPlaceholder: 'What went well, what you would change, what you need.',
      selfSave: 'Save self-review',
      selfSaved: 'Your self-review was saved.',
      selfNone: 'The teacher has not written a self-review yet.',
      summaryHeading: 'Finalise',
      summaryLabel: 'Summary for the teacher',
      finalise: 'Finalise and lock',
      finaliseNeeds: 'Score all five competencies to finalise.',
      finalised: (name) => `The appraisal of ${name} was finalised and is now locked.`,
      locked: 'Finalised and locked. Nothing here can be changed.',
      acknowledgeHeading: 'Acknowledgement',
      acknowledgeLead: 'Acknowledging says you have read this appraisal. It does not mean you agree.',
      acknowledgeNote: 'A note (optional)',
      acknowledge: 'I have read this appraisal',
      acknowledgedOn: (when) => `Acknowledged ${when}`,
      overall: 'Overall score',
      meanSoFar: (score) => `Mean so far ${score.toFixed(1)}`,
    },
    evidence: {
      attendance_on_time: 'Attendance marked on time',
      homework_set: 'Homework set',
      homework_checked: 'Homework checked',
      marks_on_time: 'Marks entered on time',
    },
    competency: {
      subject_knowledge: { name: 'Subject knowledge', hint: 'Depth and accuracy in what they teach.' },
      lesson_delivery: { name: 'Lesson delivery', hint: 'Planning, clarity and pace in the classroom.' },
      assessment_feedback: { name: 'Assessment and feedback', hint: 'Fair marking, timely feedback to pupils.' },
      student_care: { name: 'Student care', hint: 'Attention to each child’s needs and wellbeing.' },
      professionalism: { name: 'Professionalism', hint: 'Punctuality, records and working with colleagues and parents.' },
    },
  },
  groupFinance: {
    title: 'Consolidated finance',
    lead: 'Income, expenses and net for your campuses, month by month, with what is still owed. Every figure is read from what the school recorded; nothing is estimated, and only the campuses your role reaches are shown.',
    module: 'group finance',
    loading: 'Loading the group’s accounts',
    offline: 'You are offline, so the accounts could not be loaded. Nothing has been changed.',
    failed: 'The accounts could not be loaded. Nothing has been changed.',
    badPeriod: 'That period could not be read. Pick another one.',
    noCampuses: 'No campus is within your role, so there are no accounts to show. Ask the person who manages roles to give your role a campus.',
    nothingInPeriod: 'Nothing was recorded at any of your campuses in this period. Pick a longer one.',
    reload: 'Load again',
    widen: 'Show the last 12 months',
    periodLabel: 'Period',
    scopeLabel: 'Show',
    consolidated: 'All campuses (consolidated)',
    exportCsv: 'Export CSV',
    exporting: 'Exporting…',
    exportFailed: 'The CSV could not be exported. Try again.',
    span: (months) => (months === 1 ? 'This month' : `Last ${months} months`),
    period: (from, to) => `${from} to ${to}`,
    consolidatedOver: (campuses) => `consolidated over ${campuses === 1 ? '1 campus' : `${campuses} campuses`}`,
    oneCampus: 'one campus',
    kpis: { income: 'Income', expenses: 'Expenses', net: 'Net', owed: 'Owed' },
    groupPnl: 'Group P&L',
    campusPnl: 'Campus P&L',
    pnlNote: 'Fees by the month they were paid, payroll by the month it is for, course sales by the month paid.',
    periodTotal: 'Period',
    columns: { line: 'Line', campus: 'Campus' },
    sections: { income: 'Income', expense: 'Expenses', restricted_funds: 'Restricted funds (not in net)' },
    lines: {
      fees_collected: 'Fees collected',
      course_sales: 'Course sales (school’s share)',
      other_income: 'Other income',
      payroll: 'Payroll',
      platform_commission: 'Platform commission',
      other_expenses: 'Other expenses',
      donations_campaign: 'Donations to a campaign',
      donations_general: 'Donations to the general fund',
    },
    totalIncome: 'Total income',
    totalExpenses: 'Total expenses',
    net: 'Net',
    notRecorded: 'Not recorded',
    byCampus: 'By campus, for the period',
    ageingTitle: 'What is owed, by age',
    asOf: (day) => `as of ${day}`,
    noBills: 'Not recorded: no bill had been issued by the end of the period.',
    owedTotal: 'Owed in all',
    buckets: {
      notDuePaise: 'Not yet due',
      days1To30Paise: '1–30 days late',
      days31To60Paise: '31–60 days late',
      days61To90Paise: '61–90 days late',
      over90Paise: 'Over 90 days late',
    },
    noEliminations: 'No transfers between campuses are recorded, so nothing is eliminated: the group figures are the campuses added up.',
    eliminationsApplied: 'Transfers between campuses are taken out of the group figures on both sides, so money moving inside the group is neither income nor expense.',
    notRecordedNote: '“Not recorded” means the school keeps no record of that line - or the campus had not begun recording it yet. It is never counted as zero, so a net beside it covers only what was recorded.',
    restrictedNote: 'Donations are restricted funds: shown apart, and never in income or net.',
  },
  groupBenchmark: {
    title: 'Group benchmarking',
    lead: 'Your campuses side by side on attendance, fee collection and the marks average, over whole months. Only the campuses your role reaches are shown, and only figures - never a pupil.',
    module: 'group benchmarking',
    loading: 'Loading the comparison',
    offline: 'You are offline, so the comparison could not be loaded. Nothing has been changed.',
    failed: 'The comparison could not be loaded. Nothing has been changed.',
    badPeriod: 'That period could not be compared. Pick another one.',
    noCampuses: 'No campus is within your role, so there is nothing to compare. Ask the person who manages roles to give your role a campus.',
    nothingInPeriod: 'Nothing was recorded at any of your campuses in this period. Pick a longer one.',
    reload: 'Load again',
    widen: 'Compare the last 12 months',
    metricLabel: 'Metric',
    periodLabel: 'Period',
    metrics: { attendance: 'Attendance', feeCollection: 'Fee collection', marksAverage: 'Marks average' },
    span: (months) => (months === 1 ? 'This month' : `Last ${months} months`),
    byCampus: (metric) => `${metric} by campus`,
    groupFigure: (value, campuses) => `Group figure ${value}, over the ${campuses === 1 ? 'campus' : `${campuses} campuses`} shown`,
    groupWithheld: 'No group figure: no campus has enough pupils behind it',
    period: (from, to) => `${from} to ${to}`,
    vsGroup: (delta) => `${delta} points against the group figure`,
    tooFew: (minimum) => `Hidden: under ${minimum} pupils`,
    noData: 'No data',
    columns: { campus: 'Campus', pupils: 'Pupils' },
    suppression: (minimum) =>
      `A figure built from fewer than ${minimum} pupils is hidden, so that no pupil can be picked out of it, and a hidden campus is left out of the group figure. Days, papers or months of bills with too few pupils are left out of a campus's figure for the same reason.`,
  },
  feeRisk: {
    title: 'Fee-default risk',
    lead: 'A model reads the school’s own payment history and suggests which overdue bills deserve a reminder, to whom, by which channel and when. It only suggests. Nothing is sent until you confirm a reminder, and each one is decided on its own.',
    module: 'invoicing payments',
    loading: 'Loading fee-default risk',
    offline: 'You are offline, so this could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Confirming or rejecting a reminder needs a connection.',
    failed: 'This could not be loaded. Nothing has been changed.',
    notAllowed: 'You do not have write access to invoicing and payments, so nothing was changed.',
    serviceDown: 'The AI service is not available right now. Nothing was changed.',
    actionFailed: 'That did not go through. Nothing was sent or recorded.',
    empty: 'No overdue bill has an open reminder to review. Run a pass to ask the model about the overdue bills.',
    run: 'Run a scoring pass',
    running: 'Scoring',
    runResult: (asked, proposed, replayed, limit) =>
      `Asked about ${asked} overdue bill(s): ${proposed} new, ${replayed} already on file today. At most ${limit} are asked per pass; run again for the rest.`,
    count: (n) => (n === 1 ? '1 reminder to review, highest risk first' : `${n} reminders to review, highest risk first`),
    invoice: (n) => `Invoice ${n}`,
    due: (d) => `due ${d}`,
    bands: { low: 'Low risk', medium: 'Medium risk', high: 'High risk' },
    score: (n) => `${n} of 100`,
    points: (n) => `+${n} points`,
    total: 'Total score',
    reasonsHeading: 'Why this score',
    noReasons: 'The model gave no reasons, so this score cannot be explained. Reject it.',
    recipientsHeading: 'Who to remind',
    guardian: 'Guardian',
    channels: { push: 'App notification', whatsapp: 'WhatsApp', sms: 'SMS' },
    optedOut: 'Has opted out of every channel',
    nobodyReachable: 'Nobody can be reached by message: every guardian has opted out. Telephone the family.',
    sendAfter: (when) => `Not before ${when}; quiet hours still apply.`,
    sendAnytime: 'No preferred time; quiet hours still apply.',
    expiresOn: (d) => `Can be confirmed until ${d}`,
    expired: 'This suggestion has expired. It can only be rejected.',
    stale: 'This reminder was already decided, or the bill has changed since the model looked. Refresh to see where it stands.',
    refresh: 'Refresh the list',
    nothingSent: 'Nothing is sent until you confirm. Confirming queues the usual fee reminder.',
    confirm: 'Confirm and queue reminder',
    reject: 'Reject',
    rejectReason: 'Why not send this reminder?',
    reasonRequired: 'Say why. The reason is kept with the decision.',
    rejectSend: 'Reject with this reason',
    cancel: 'Cancel',
    saving: 'Saving',
    confirmed: (name) => `Reminder for ${name} queued.`,
    rejected: (name) => `Reminder for ${name} rejected.`,
  },
  sheets: {
    title: 'Answer sheets',
    lead: 'Upload scanned, hand-marked answer sheets for a signed-off paper. Claude reads the marks; a teacher checks each unsure one against the page and confirms. Nothing reaches the mark sheet until you do.',
    module: 'exams',
    examLabel: 'Exam',
    paperLabel: 'Paper',
    sectionLabel: 'Section',
    allSections: 'All sections',
    pickExam: 'Choose an exam',
    pickPaper: 'Choose a paper',
    noExams: 'No exam is scheduled yet, so there are no sheets to scan.',
    noPapers: 'This exam has no paper yet.',
    noSignedOff: 'Only a signed-off paper can have its answer sheets scanned. This one is not signed off yet.',
    loadFailed: 'The exams could not be loaded. Nothing was changed.',
    loadOffline: 'You are offline, so the exams could not be loaded.',
    offlineBanner: 'You are offline. Scans cannot be uploaded and reads cannot be decided until you are back.',
    noWrite: 'Scanning answer sheets needs write access to exams.',
    addonOffTitle: 'AI add-on is off',
    uploadTitle: 'Upload scans',
    uploadLead: 'One scan per pupil: a photo (JPEG, PNG, WebP) or a PDF. Scanning again adds a newer scan.',
    noPupils: 'No pupil is on this paper’s mark sheet for this section.',
    chooseScan: 'Choose scan',
    replaceScan: 'Scan again',
    scanFor: (name) => `Scan for ${name}`,
    progress: (done, total) => `${done} of ${total} uploaded`,
    status: { waiting: 'No scan', uploading: 'Uploading', uploaded: 'Uploaded', failed: 'Not uploaded', read: 'Read, in the queue', skipped: 'Not read' },
    readAll: 'Read the uploaded sheets with Claude',
    reading: 'Claude is reading the sheets. This can take a minute.',
    readLead: 'Reads up to 40 sheets that have no read yet. Each read counts against the school’s monthly AI limit.',
    readNothing: 'There is no uploaded sheet waiting to be read.',
    readDone: (read, skipped) => `${read} read and queued for review · ${skipped} not read`,
    remaining: (n) => `${n} more ${n === 1 ? 'sheet is' : 'sheets are'} waiting. Read again to continue.`,
    skippedTitle: 'Not read',
    queueTitle: 'Review queue',
    queueCounts: (open, flagged, unread) => `${open} to review · ${flagged} flagged · ${unread} not read yet`,
    queueEmpty: 'Nothing to review',
    queueEmptyHint: 'Upload scans and have Claude read them, and each read waits here for a teacher.',
    refresh: 'Refresh',
    flagged: 'Check against the page',
    clear: 'No flags',
    confidence: (pct) => `${pct}% sure`,
    readBy: (model) => `Read by ${model}`,
    scanLoading: 'Loading the scan',
    scanFailed: 'The scan could not be shown. You can still enter the marks.',
    scanNone: 'There is no scan on file for this read.',
    scanPdf: 'This scan is a PDF. Open it to check the page; the region cannot be drawn on it.',
    regionOn: (q, page) => `Question ${q} is read from page ${page}`,
    noRegion: 'The read did not say where on the page.',
    questionN: (n) => `Q${n}`,
    aiMark: (marks) => `Claude read ${marks}`,
    yourMark: 'Mark',
    outOf: (max) => `out of ${max}`,
    unreadMark: 'Claude could not read this mark',
    needsCheck: 'Unsure - check it',
    markMissing: 'Enter a mark.',
    markInvalid: (max) => `Enter a mark from 0 to ${max}, to two decimals at most.`,
    totalTitle: 'Total',
    writtenTotal: (n) => `Written on the sheet: ${n}`,
    questionsSum: (n) => `Questions add up to ${n}`,
    mismatch: (written, sum) => `The total written on the sheet (${written}) does not match the questions (${sum}). Check the page, then confirm the questions’ total.`,
    agrees: 'The questions now add up to the written total.',
    noWritten: 'No total was read from the sheet.',
    confirm: 'Confirm marks',
    confirming: 'Confirming',
    confirmed: 'Confirmed. These marks are entered for the pupil.',
    confirmBlocked: 'Every flagged question needs a valid mark before this can be confirmed.',
    reject: 'Reject this read',
    rejectTitle: 'Why are you rejecting this read?',
    reasonLabel: 'Reason (required)',
    reasonRequired: 'Say why. The reason is kept with the decision.',
    rejectSend: 'Reject with this reason',
    cancel: 'Cancel',
    rejected: 'Rejected. Nothing was entered; mark this sheet by hand.',
    consentLink: 'Record consent',
    refusals: {
      noConsent: 'No consent from a parent is on record for this pupil’s answer sheets. Record parent consent first.',
      consentWithdrawn: 'A parent has withdrawn consent for this pupil’s answer sheets. Mark this sheet by hand.',
      addonOff: 'AI add-on is off for your school — ask the platform.',
      capReached: 'Your school’s monthly AI limit is reached. It resets next month, or the principal can raise the limit.',
      modelFailed: 'The model failed, so nothing was read. Try again.',
      stale: 'This read is out of date: the mark sheet changed after it was read, or a newer read replaced it. Nothing was changed. Refresh the queue.',
      expired: 'This read expired and can no longer be confirmed. Reject it and mark the sheet by hand, or read it again.',
      notSignedOff: 'This paper is not signed off, so its sheets cannot be scanned yet.',
      notInClass: 'This pupil is not in the class that sat this paper.',
      tooLarge: 'That file is too large. A photo can be up to 10 MB and a PDF up to 20 MB.',
      unsupported: 'That file type cannot be used. Send a JPEG, PNG, WebP or PDF.',
      alreadyConfirmed: 'This sheet already has a confirmed read.',
      permission: 'Your role does not reach this paper or this pupil.',
      offline: 'You are offline. Nothing was sent.',
      plain: 'Not done. Nothing was changed — try again.',
    },
    studio: {
      value: 'Scan and review',
      note: 'Upload answer-sheet scans; Claude reads them and a teacher confirms each one',
      link: 'Open answer sheets',
    },
  },
  consent: {
    title: 'Consent',
    lead: 'The school collects each guardian’s consent; this records the evidence. Pupils with no consent in force for a purpose are listed so the office can chase them. Nothing here is ever edited or deleted: a change is a new record.',
    module: 'consent',
    refresh: 'Refresh',
    offline: 'You are offline, so this could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Recording consent needs a connection.',
    failed: 'This could not be loaded. Nothing has been changed.',
    readOnly: 'You can read consent but not record it. Recording needs write access.',
    actionFailed: 'That did not go through. Nothing was recorded.',
    cancel: 'Cancel',
    saving: 'Saving',
    purposes: {
      school_administration: 'School administration',
      ai_answer_sheet_reading: 'AI reading of answer sheets',
      classroom_recording: 'Classroom recording',
      photo_publication: 'Photo publication',
      ai_performance_analysis: 'AI reading of progress',
    },
    purposeTabs: 'Purpose',
    classFilter: 'Class and section',
    allClasses: 'All classes and sections',
    registerHeading: (purpose) => `Pupils: ${purpose}`,
    registerCount: (total) => (total === 1 ? '1 pupil' : `${total} pupils`),
    stateFilter: 'Standing',
    stateFilters: {
      missing: 'Missing consent',
      granted: 'Granted',
      withdrawn: 'Withdrawn',
      none: 'Nothing on record',
      all: 'Everyone',
    },
    search: 'Search by name or admission no.',
    classOption: (label, missing) => (missing === 0 ? `${label} · all done` : `${label} · ${missing} missing`),
    noGaps: (purpose) => `Every pupil in your reach has consent in force for ${purpose}.`,
    noMatches: 'No pupil matches these filters.',
    colPupil: 'Pupil',
    colAdmission: 'Admission no.',
    colClass: 'Class',
    colGuardian: 'Guardian on file',
    colState: 'Standing',
    noGuardian: 'None on file',
    stateNone: 'Nothing on record',
    stateGranted: (since) => `Granted ${since}`,
    stateWithdrawn: (since) => `Withdrawn ${since}`,
    open: (name) => `Open ${name}`,
    tickPage: 'Tick every pupil on this page who still needs consent',
    tickPupil: (name) => `Tick ${name}`,
    ticked: (n) => (n === 1 ? '1 pupil ticked' : `${n} pupils ticked`),
    tickLimit: 'At most 200 at once.',
    clearTicks: 'Clear',
    bulkStart: (n) => `Record consent for ${n}`,
    bulkTitle: (n, purpose) => `Record consent for ${n} ${n === 1 ? 'pupil' : 'pupils'}: ${purpose}`,
    bulkLead: 'For forms collected together. Each pupil’s record names their guardian on file; anyone without one is skipped and listed, to record one at a time.',
    bulkWho: (first, n) => (n > first.length ? `${first.join(', ')} and ${n - first.length} more.` : `${first.join(', ')}.`),
    bulkNoGuardian: (n) => `${n} of them ${n === 1 ? 'has' : 'have'} no single guardian on file and will be skipped.`,
    bulkEvidenceHint: 'Where these forms are kept: a file or box reference.',
    bulkRecord: (n) => `Record for ${n}`,
    bulkDone: (n) => (n === 1 ? 'Consent recorded for 1 pupil.' : `Consent recorded for ${n} pupils.`),
    bulkReplayed: (n) => `${n} had already been recorded by this submit, and were not recorded twice.`,
    bulkSkipped: (n) => `Skipped: ${n}`,
    skipReasons: {
      not_found: 'Not found among your pupils',
      already_granted: 'Consent already in force',
      no_guardian: 'No single guardian on file: record one at a time',
      later_record: 'A later record is on file',
    },
    unknownPupil: 'A pupil',
    done: 'Done',
    back: 'Back',
    pupilFailed: 'This pupil’s consent could not be loaded.',
    pupilLoading: 'Loading consent',
    standing: 'Where each purpose stands',
    states: { granted: 'Granted', withdrawn: 'Withdrawn', none: 'Nothing on record' },
    historyHeading: 'History, newest first',
    historyEmpty: 'No consent has ever been recorded for this pupil.',
    recordGranted: 'Granted',
    recordWithdrawn: 'Withdrawn',
    recordLine: (by, relationship) => `by ${by} (${relationship})`,
    recordMeta: (method, evidence, notice, recordedBy) =>
      `${method} · record: ${evidence} · notice ${notice} · entered by ${recordedBy}`,
    noEvidence: 'none given',
    methods: {
      signed_form: 'Signed form',
      digital_signature: 'Digital signature',
      otp: 'OTP',
      email: 'Email',
      in_person: 'In person',
      phone: 'Phone',
      other: 'Other',
    },
    grantHeading: 'Record a consent',
    grantLead: 'What the guardian agreed to, and the school’s own record of it.',
    purpose: 'Purpose',
    guardian: 'Guardian’s name',
    relationship: 'Relationship to the pupil',
    method: 'How it was verified',
    evidence: 'School’s evidence reference',
    evidenceHint: 'A form number, file reference or message id.',
    notice: 'Notice version',
    noticeHint: 'The privacy notice the guardian was given.',
    date: 'Date given',
    dateHint: 'Not in the future, and not before the latest record for this purpose.',
    note: 'Note (optional)',
    recordGrant: 'Record consent',
    granted: (name, purpose) => `Consent recorded for ${name}: ${purpose}.`,
    withdrawHeading: 'Record a withdrawal',
    withdrawLead: 'The guardian has withdrawn consent for this purpose. It takes effect when recorded.',
    withdrawStart: 'Withdraw consent',
    confirmTitle: (purpose) => `Withdraw consent for ${purpose}?`,
    confirmBody: 'AI processing that needs this consent stops immediately, for this pupil. The record stays in the history and cannot be removed.',
    confirmAction: 'Confirm withdrawal',
    withdrawn: (name, purpose) => `Withdrawal recorded for ${name}: ${purpose}.`,
    required: 'Fill in every field that is not marked optional.',
    badDate: 'Enter the date the guardian gave consent.',
    refused: 'The date or guardian was refused',
    conflict: 'A later record is already on file',
    notAllowed: 'You are not allowed to record consent for this pupil.',
  },
  alumni: {
    title: 'Alumni & donations',
    lead: 'The opt-in alumni register, what alumni give back, and donations to the school with 80G receipts. Donations never appear on a pupil’s fee statement.',
    module: 'Alumni & donations',
    alumniModule: 'Alumni',
    donationsModule: 'Donations',
    refresh: 'Refresh',
    offline: 'You are offline, so this could not be loaded.',
    offlineWrite: 'You are offline. Nothing can be recorded until you are back.',
    failed: 'This could not be loaded.',
    readOnly: 'You can read this, but your role cannot record anything here.',
    actionFailed: 'That did not go through. Nothing was changed; try again.',
    cancel: 'Cancel',
    saving: 'Saving…',
    campus: 'Campus',
    tabs: { giving: 'Campaigns & donations', register: 'Alumni register' },
    giving: {
      empty: 'No campaigns or donations yet',
      emptyLead: 'Open a campaign, or record a donation to the general fund.',
      stats: { raised: 'Raised this year', donors: 'Donors this year', campaigns: 'Open campaigns', pending: 'Waiting on the gateway' },
      footnote: 'Receipts carry 80G details; donations never appear on a pupil’s fee statement. Online gifts go straight to the school’s own account; the platform takes nothing.',
      campaigns: 'Campaigns',
      noCampaigns: 'No campaigns yet.',
      of: (goal) => `of ${goal}`,
      donors: (n) => (n === 1 ? '1 donor' : `${n} donors`),
      daysLeft: (n) => (n === 1 ? '1 day left' : `${n} days left`),
      noEnd: 'No end date',
      closed: 'Closed',
      closeCampaign: 'Close campaign',
      campaignClosed: (name) => `${name} is closed.`,
      addCampaign: 'New campaign',
      campaignName: 'Name',
      purpose: 'What it is for',
      goal: 'Goal (₹)',
      startsOn: 'Starts',
      endsOn: 'Ends',
      donationType: 'Kind of donation (Form 10BD)',
      types: { corpus: 'Corpus', specific_grant: 'Specific grant', others: 'Others' },
      saveCampaign: 'Open campaign',
      campaignAdded: (name) => `${name} is open.`,
      recent: 'Recent donations',
      noDonations: 'No donations yet.',
      status: { pending: 'Gateway pending', received: 'Received', failed: 'Not paid', refunded: 'Refunded' },
      modes: { online: 'Online', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer' },
      receipt80g: '80G receipt',
      receiptNo80g: 'Receipt, no 80G',
      record: 'Record a donation',
      recordOnline: 'Online donation',
      generalFund: 'General fund',
      campaign: 'Campaign',
      donorName: 'Donor’s name',
      donorPan: 'Donor’s PAN',
      panHint: 'Needed for an 80G receipt above ₹2,000. Shown masked to anyone without the finance permission.',
      panMasked: 'masked',
      panNeeded: 'An 80G receipt above ₹2,000 needs the donor’s PAN, or untick 80G.',
      panInvalid: 'That is not a valid PAN: five letters, four digits and a letter.',
      cashNo80g: 'Cash above ₹2,000 cannot carry 80G (section 80G(5D)). The receipt will say so.',
      amount: 'Amount (₹)',
      amountInvalid: 'Enter an amount in rupees.',
      mode: 'Received by',
      instrument: 'Cheque number or bank reference',
      receivedOn: 'Received on',
      wants80g: 'The donor wants an 80G receipt',
      address: 'Donor’s address (for Form 10BD)',
      email: 'Email',
      phone: 'Phone',
      saveDonation: 'Record and issue receipt',
      openCheckout: 'Open checkout',
      recorded: (number) => `Recorded. Receipt ${number} issued.`,
      checkoutOpened: (order) => `Checkout ${order} is open. The receipt is issued when the gateway confirms the payment.`,
      viewReceipt: 'Receipt',
      hideReceipt: 'Hide receipt',
      refund: 'Refund',
      refundNote: 'Why it is being refunded (printed on the cancelled receipt)',
      confirmRefund: 'Refund and cancel the receipt',
      refunded: (number) => `Refunded. Receipt ${number} is cancelled and keeps its number.`,
      receipt: {
        title: 'Donation receipt',
        number: 'Receipt no.',
        issuedOn: 'Date',
        donor: 'Received from',
        pan: 'PAN',
        amount: 'Amount',
        words: 'In words',
        mode: 'Mode',
        trust: 'Issued by',
        registration: '80G registration',
        validity: (from, until) => `valid ${from} to ${until}`,
        eligible: 'Eligible for deduction under section 80G of the Income-tax Act, 1961.',
        notEligible: 'Not eligible for deduction under section 80G.',
        cancelled: (note) => `Cancelled: ${note}`,
      },
      registration: {
        heading: '80G registration',
        none: 'No 80G registration recorded. Receipts will carry no 80G deduction until one is.',
        valid: (from, until) => `Valid ${from} to ${until}`,
        expired: (from, until) => `Not in force today (${from} to ${until}). New receipts carry no 80G.`,
        edit: 'Record registration',
        trustName: 'Trust or society',
        trustPan: 'Trust’s PAN',
        trustAddress: 'Trust’s address',
        number: 'Registration number (URN)',
        validFrom: 'Valid from',
        validUntil: 'Valid until',
        save: 'Save registration',
        saved: '80G registration saved.',
      },
      form10bd: {
        heading: 'Form 10BD',
        lead: 'The annual statement of 80G donations, as data to file on the income tax portal. It carries whole PANs, so only the finance permission can download it.',
        year: 'Financial year',
        download: 'Download CSV',
        downloaded: (fy) => `Form 10BD data for ${fy} downloaded.`,
      },
    },
    register: {
      empty: 'No alumni on the register yet',
      emptyLead: 'Alumni are added only when they ask to be on it.',
      stats: { onRecord: 'Alumni on record', newThisYear: 'Joined this year', contactable: 'Agreed to be contacted', mentors: 'Mentors this year' },
      optInOnly: 'Only alumni who asked to be on the register are here. Email and phone are held only for those who agreed to be contacted.',
      heading: 'Register',
      search: 'Search by name',
      noAlumni: 'Nobody matches.',
      batch: (year) => `Batch of ${year}`,
      add: 'Add an alumnus',
      fullName: 'Full name',
      batchYear: 'Year they left',
      optInSource: 'How they asked to join',
      sources: { form: 'Form', email: 'Email', event: 'At an event', in_person: 'In person', phone: 'Phone', other: 'Other' },
      contactConsent: 'They agreed to be contacted',
      contactHint: 'Without it, no email or phone is kept.',
      email: 'Email',
      phone: 'Phone',
      city: 'City',
      occupation: 'Occupation',
      save: 'Add to register',
      added: (name) => `${name} is on the register.`,
      contactable: 'Contactable',
      notContactable: 'Not to be contacted',
      giveConsent: 'Record contact consent',
      withdrawConsent: 'Withdraw contact consent',
      consentChanged: (name) => `Contact consent for ${name} updated.`,
      optOut: 'Opt out',
      optOutAsk: (name) => `${name} leaves the register for good. Their contact details are cleared.`,
      confirmOptOut: 'Confirm opt-out',
      optedOut: (name) => `${name} has opted out.`,
      giveBack: {
        heading: 'Alumni give back',
        kinds: { career_talk: 'Career talks', mentorship: 'Mentorship', internship: 'Internships', content: 'Content', other: 'Other' },
        entries: (entries, alumni) => `${entries} this year, from ${alumni} alumni`,
        none: 'Nothing recorded this year.',
        add: 'Record give-back',
        kind: 'What they did',
        note: 'Details',
        happenedOn: 'When',
        save: 'Record',
        added: (name) => `Recorded for ${name}.`,
      },
    },
  },
  transportLive: {
    title: 'Live tracking',
    lead: 'Where every bus is right now, against its own stops.',
    module: 'transport',
    openLive: 'Live map',
    back: 'Routes & fleet',
    routes: 'Routes',
    connecting: 'Connecting…',
    reconnecting: 'Reconnecting…',
    refused: 'Live position for this route is not yours to see.',
    live: 'Live',
    updated: (s) => (s < 60 ? `updated ${s} s ago` : `updated ${Math.round(s / 60)} min ago`),
    offline: 'You are offline. The map shows the last position it heard, with its time.',
    offlineLead: 'It will catch up by itself when the connection is back.',
    failed: 'The live view could not be loaded. Nothing has been changed.',
    emptyRoutes: 'No routes yet',
    emptyRoutesLead: 'Add a route with its stops first; its bus shows here once the crew starts a trip.',
    openRoutes: 'Open routes',
    notRunning: 'Not on the road',
    notRunningLead: 'The bus appears here when its crew presses Start trip. Nothing is shared between trips.',
    noFixYet: 'Trip started. Waiting for the first position from the crew’s phone.',
    toSchool: 'To school',
    fromSchool: 'Home',
    startedAt: (time) => `started ${time}`,
    speed: (kmh) => `${kmh} km/h`,
    stopsTitle: 'Stops',
    passed: 'Passed',
    here: 'At the stop',
    next: 'Next',
    pickup: (time) => `pickup ${time}`,
    geofence: (m) => `${m} m around the stop`,
    driver: 'Driver',
    attendant: 'Attendant',
    unassigned: 'Not assigned',
    seats: 'Seats',
    riders: (riders, capacity) => (capacity === null ? `${riders} riding` : `${riders} of ${capacity} seats taken`),
    signalsTitle: 'Signals',
    allClear: 'Nothing needs you on this route right now.',
    stale: (m) => `No position for ${m} min`,
    staleLead: 'The phone may be out of signal. Its positions arrive when it is back.',
    overspeed: (kmh) => `${kmh} km/h`,
    overspeedLead: (limit) => `Faster than a school bus’s ${limit} km/h.`,
    lateStart: (m) => `Not started, ${m} min past the first pickup`,
    lateStartLead: 'The crew has not pressed Start trip.',
    laterSignals: 'A child boarded but never dropped, and unplanned stops, come with safety alerts.',
    mapLabel: (code) => `Route ${code} on its stops, with the bus where its crew’s phone last reported it`,
  },
  transport: {
    title: 'Transport',
    lead: 'Routes and their stops, the fleet and its papers, who drives and who rides, and today’s manifest. Live position and the parent’s view are separate.',
    module: 'transport',
    refresh: 'Refresh',
    offline: 'You are offline, so this could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Adding, assigning and changing crew need a connection.',
    failed: 'This could not be loaded. Nothing has been changed.',
    readOnly: 'You can read this but not change it. Changes need write access.',
    actionFailed: 'That did not go through. Nothing was changed.',
    cancel: 'Cancel',
    saving: 'Saving…',
    campus: 'Campus',
    childSafety: 'Where a child boards is child-safety data. It is kept for 90 days.',
    tabs: { routes: 'Routes', vehicles: 'Vehicles', crew: 'Crew', manifest: 'Today’s manifest', preTrip: 'Pre-trip checks', requests: 'Requests', papers: 'Papers', fleetLog: 'Service & fuel' },
    papers: {
      lead: 'Every paper each bus and crew member should have, worst first. The desk is reminded at 30, 15 and 7 days and on the day.',
      expired: 'Expired',
      dueSoon: 'Due within 30 days',
      missing: 'Not recorded',
      showAll: 'Show all',
      search: 'Search a bus or a name',
      everyone: 'Everyone',
      vehicles: 'Buses',
      crew: 'Crew',
      colWho: 'Bus or person',
      colPaper: 'Paper',
      colNumber: 'Number',
      colExpires: 'Expires',
      colState: 'State',
      colScan: 'Scan',
      names: {
        fitness: 'Fitness certificate',
        insurance: 'Insurance',
        permit: 'Permit',
        puc: 'PUC',
        road_tax: 'Road tax',
        licence: 'Driving licence',
        police_verification: 'Police verification',
        medical: 'Medical',
        first_aid: 'First-aid training',
      },
      states: { expired: 'Expired', due_soon: 'Due soon', missing: 'Not recorded', ok: 'In date' },
      open: 'Open',
      noScan: 'None filed',
      update: 'Renew',
      record: 'Record',
      editHeading: (paper, who) => `${paper}, ${who}`,
      number: 'Number',
      expires: 'Expires on',
      scan: 'Scan',
      scanHint: 'A photo or a PDF. Leave empty to keep what is filed.',
      save: 'Save',
      cancel: 'Cancel',
      saved: (paper, who) => `${paper} saved for ${who}.`,
      savedNoScan: 'The dates are saved, but the scan did not go through. Try the scan again.',
      empty: 'Nothing matches',
      emptyLead: 'Add a bus or a crew member and their papers appear here.',
      noAccess: 'You do not have access to the register.',
      failed: 'That could not be loaded. Try again.',
    },
    fleetLog: {
      lead: 'Readings, fuel and services for one bus. Entries stay as written: a correction is a new entry.',
      vehicle: 'Bus',
      noVehicles: 'Add a bus first.',
      from: 'From',
      to: 'To',
      km: 'Distance',
      fuel: 'Fuel',
      cost: 'Spent',
      perKm: 'Cost per km',
      noDistance: 'Needs two readings',
      lastReading: 'Last reading',
      nextService: 'Next service',
      noService: 'Not set',
      serviceDue: 'Service due',
      add: 'Add entry',
      kind: 'Kind',
      kinds: { odometer: 'Reading', fuel: 'Fuel', service: 'Service' },
      date: 'Date',
      odometer: 'Odometer (km)',
      litres: 'Litres',
      amount: 'Amount (₹)',
      note: 'Note',
      nextOn: 'Next service on',
      nextKm: 'Next service at (km)',
      added: 'Entry added.',
      badNumber: 'Check the numbers: the reading is whole kilometres, and fuel needs litres.',
      colDate: 'Date',
      colKind: 'Kind',
      colOdometer: 'Odometer',
      colDetail: 'Detail',
      colCost: 'Amount',
      colBy: 'By',
      kmValue: (km) => `${km.toLocaleString('en-IN')} km`,
      litresValue: (litres) => `${litres.toLocaleString('en-IN')} L`,
      empty: 'No entries in these dates',
      emptyLead: 'Add a reading to start: cost per km needs two.',
      failed: 'That could not be loaded. Try again.',
    },
    requests: {
      heading: 'Stop changes',
      lead: 'Parents ask here. Nothing moves until somebody at the desk says yes, and the parent hears either way.',
      waiting: (n) => (n === 0 ? 'Nothing is waiting for you' : n === 1 ? '1 stop change is waiting for you' : `${n} stop changes are waiting for you`),
      all: 'All',
      from: 'Asked from',
      to: 'Asked to',
      colPupil: 'Pupil',
      colMove: 'From, then to',
      colWhen: 'When',
      colSeats: 'Seats left',
      colReason: 'What was said',
      colStatus: 'Status',
      colDays: 'Days',
      colSession: 'Trips',
      colBy: 'Told by',
      askedBy: (name) => `Asked by ${name}`,
      fromDate: 'From this date on',
      everyWeek: (days) => `Every ${days}`,
      seats: (n) => (n === 0 ? 'Bus is full' : n === 1 ? '1 seat' : `${n} seats`),
      noBus: 'No bus on the route',
      approve: 'Approve',
      decline: 'Decline',
      end: 'End',
      keep: 'Keep it waiting',
      approved: (name) => `Approved for ${name}. The parent will hear.`,
      declined: (name) => `Declined for ${name}. The parent will read why.`,
      ended: (name) => `${name} is back to the usual stop.`,
      declineHeading: (name) => `Decline the change for ${name}`,
      declineLead: 'The parent reads this, so say what they can do next.',
      declineReason: 'Why',
      status: { pending: 'Waiting', approved: 'Approved', rejected: 'Declined', withdrawn: 'Taken back', ended: 'Ended' },
      session: { morning: 'Morning', evening: 'Evening', both: 'Morning and evening' },
      calledOff: 'Called off',
      emptyWaiting: 'No stop change is waiting',
      empty: 'No stop changes in these dates',
      emptyLead: 'When a parent asks for another stop from the app, it appears here.',
      notRidingHeading: 'Not riding',
      notRidingLead: 'Takes effect the moment a parent says so, and the crew’s list shows it. Nothing to approve.',
      notRidingEmpty: 'Everybody is riding on these days.',
      phonedHeading: 'A parent phoned',
      phonedPupil: 'Find the pupil',
      phonedFrom: 'First day',
      phonedTo: 'Last day',
      phonedSave: 'Mark not riding',
      phonedSaved: (name) => `${name} is marked as not riding. The crew’s list shows it.`,
      callOff: 'Riding after all',
      ridingAfterAll: (name) => `${name} is back on the crew’s list.`,
      noAccess: 'You do not have access to transport requests.',
      failed: 'That could not be loaded. Try again.',
    },
    preTrip: {
      heading: 'Pre-trip checks',
      from: 'From',
      to: 'To',
      failedOnly: 'Failed only',
      colWhen: 'Checked',
      colRoute: 'Route',
      colBy: 'By',
      colResult: 'Result',
      colPhoto: 'Photo',
      openPhoto: 'Open',
      noPhoto: 'None',
      allPassed: 'All passed',
      byItem: 'How each item has fared',
      failedCount: (n) => `${n} failed`,
      passedCount: (n) => `${n} passed`,
      empty: 'No checks in these dates',
      emptyLead: 'A check appears here when the crew makes one before starting a trip.',
      emptyFailed: 'Nothing failed in these dates',
      emptyFailedLead: 'A failed item does not stop the bus. It appears here for you to act on.',
      noAccess: 'This role cannot see the pre-trip checks.',
      failed: 'That did not load. Try again in a moment.',
      listHeading: 'Your school’s list',
      listPreset: 'This is the starting list. Change it and save, and the crew’s phones ask yours.',
      listOwn: 'What the crew’s phones ask before each trip.',
      itemLabel: (n) => `Item ${n}`,
      remove: 'Remove',
      add: 'Add',
      addLabel: 'A new item',
      addPlaceholder: 'Seat belts',
      duplicate: 'That item is already on the list.',
      save: 'Save the list',
      saving: 'Saving…',
      saved: 'The pre-trip list is saved.',
    },
    emptyRoutes: 'No routes yet',
    emptyRoutesLead: 'Add a route, then its stops in the order the bus meets them.',
    stats: { routes: 'Routes', vehicles: 'Vehicles', riders: 'Pupils riding', attention: 'Papers needing attention' },
    routes: {
      heading: 'Routes',
      add: 'Add a route',
      code: 'Code',
      name: 'Name',
      vehicle: 'Vehicle',
      noVehicle: 'No vehicle',
      driver: 'Driver',
      attendant: 'Attendant',
      unassigned: 'Not assigned',
      pick: 'Open',
      riders: (riders, capacity) => (capacity === null ? `${riders} riding` : `${riders} of ${capacity} seats`),
      full: 'Full',
      seatsLeft: (n) => `${n} ${n === 1 ? 'seat' : 'seats'} left`,
      warnings: { fitness_expired: 'Fitness certificate has expired', licence_expired: 'Driver’s licence has expired' },
      added: (code) => `Route ${code} added.`,
      changed: 'Route updated.',
      stopsHeading: 'Stops, in order',
      noStops: 'This route has no stops yet.',
      addStop: 'Add a stop',
      stopPlace: 'Place along the route',
      stopName: 'Stop name',
      lat: 'Latitude',
      lng: 'Longitude',
      radius: 'Geofence radius (metres)',
      pickupAt: 'Morning pickup (HH:MM)',
      dropAt: 'Afternoon drop (HH:MM)',
      numberEntry: 'Type the latitude and longitude as decimal degrees, for example 12.9716 and 77.6408. The geofence is a circle around that point.',
      geofence: (m) => `${m} m geofence`,
      stopAdded: (name) => `Stop ${name} added.`,
      stopProblems: {
        name: 'Give the stop a name.',
        seq: 'The place along the route is a whole number from 1 to 200.',
        lat: 'Latitude is a number from -90 to 90.',
        lng: 'Longitude is a number from -180 to 180.',
        radius: 'The radius is a whole number of metres from 20 to 1000.',
        time: 'Times are written HH:MM, for example 07:10.',
      },
      crewHeading: 'Vehicle and crew',
      assignHeading: 'Put a pupil on this route',
      findPupil: 'Find a pupil by name or admission number',
      noPupil: 'No pupil matches that.',
      stopChoice: 'Boards at',
      assign: 'Assign',
      assigned: (pupil, stop) => `${pupil} boards at ${stop}.`,
      refused: 'Not assigned.',
      retired: 'Retired',
    },
    vehicles: {
      heading: 'Fleet',
      empty: 'No vehicles yet',
      emptyLead: 'Add a vehicle with its fitness, permit and insurance dates.',
      add: 'Add a vehicle',
      registration: 'Registration number',
      kind: 'Kind',
      kinds: { bus: 'Bus', van: 'Van', car: 'Car' },
      capacity: 'Seats',
      seats: (n) => `${n} seats`,
      papers: { fitness: 'Fitness', permit: 'Permit', insurance: 'Insurance' },
      expired: 'Expired',
      dueSoon: 'Due soon',
      ok: 'In date',
      on: (date) => `until ${date}`,
      daysLeft: (n) => `${n} ${n === 1 ? 'day' : 'days'} left`,
      daysOver: (n) => `${n} ${n === 1 ? 'day' : 'days'} past`,
      attention: (n) => `${n} ${n === 1 ? 'vehicle has' : 'vehicles have'} a paper past its date or due within 30 days.`,
      added: (reg) => `Vehicle ${reg} added.`,
    },
    crew: {
      heading: 'Drivers and attendants',
      lead: 'Put a member of staff on transport, then choose them on a route. A driver needs a licence.',
      none: 'No crew are named on any route yet.',
      add: 'Add crew',
      findStaff: 'Find staff by name or employee number',
      noStaff: 'No member of staff matches that.',
      duty: 'Duty',
      duties: { driver: 'Driver', attendant: 'Attendant' },
      licenceNo: 'Licence number',
      licenceExpiresOn: 'Licence expires on',
      added: (name) => `${name} is on transport.`,
      onRoute: (code) => `Route ${code}`,
    },
    manifest: {
      heading: 'Today’s manifest',
      pick: 'Route',
      today: (date) => `Today, ${date}`,
      empty: 'Pick a route',
      emptyLead: 'The manifest lists who boards at each stop, and what was recorded today.',
      pupils: (n) => `${n} ${n === 1 ? 'pupil' : 'pupils'}`,
      noPupils: 'Nobody boards here.',
      state: { none: 'Not yet', board: 'Boarded', alight: 'Dropped' },
      notRiding: { morning: 'Not riding this morning', evening: 'Not riding this evening', both: 'Not riding today' },
      outside: 'Recorded outside the stop’s geofence',
      remove: 'Take off route',
      removed: (name) => `${name} is off this route.`,
    },
  },
  facilities: {
    title: 'Facilities & hostel',
    lead: 'The hostel’s bed grid, maintenance jobs on rooms and spaces, and bookable spaces. Hostel fees are billed through the school’s own fee flow; nothing here takes money.',
    module: 'facilities',
    hostelModule: 'hostel',
    facilitiesModule: 'facilities',
    refresh: 'Refresh',
    offline: 'You are offline, so this could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Allotting, raising jobs and booking need a connection.',
    failed: 'This could not be loaded. Nothing has been changed.',
    readOnly: 'You can read this but not change it. Changes need write access.',
    actionFailed: 'That did not go through. Nothing was changed.',
    cancel: 'Cancel',
    close: 'Close',
    saving: 'Saving…',
    campus: 'Campus',
    tabs: { hostel: 'Hostel', maintenance: 'Maintenance', spaces: 'Spaces' },
    hostel: {
      empty: 'The hostel has no blocks yet.',
      emptyLead: 'Blocks, rooms and beds are added here by hostel staff; they will appear as a grid.',
      childSafety: 'Who is in which bed is shown only to hostel staff at their own campus.',
      stats: { beds: 'Beds', occupied: 'Occupied', free: 'Free', maintenance: 'In maintenance' },
      legend: { occupied: 'Occupied', free: 'Free', maintenance: 'In maintenance', retired: 'Retired' },
      blockKind: { boys: 'Boys’ block', girls: 'Girls’ block', mixed: 'Mixed block' },
      room: (label) => `Room ${label}`,
      floor: (floor) => (floor === 0 ? 'Ground floor' : `Floor ${floor}`),
      inMaintenance: 'Closed for repair',
      noRooms: 'No rooms in this block yet.',
      bedAria: (bed, state, who) => (who ? `Bed ${bed}, ${state}, ${who}` : `Bed ${bed}, ${state}`),
      pickHint: 'Tap a bed to allot it, or to see who is in it.',
      pickHintRead: 'Tap a bed to see who is in it.',
      roomClosed: 'An open maintenance job has closed this room. Close the job to allot its beds again.',
      addBlock: 'Add a block',
      blockName: 'Block name',
      blockKindLabel: 'Who it is for',
      saveBlock: 'Add block',
      blockAdded: (name) => `${name} was added.`,
      addRoom: 'Add a room',
      roomLabel: 'Room',
      floorLabel: 'Floor',
      bedsLabel: 'Beds',
      saveRoom: 'Add room',
      roomAdded: (label) => `Room ${label} was added.`,
      allotLead: (kind) => `${kind}. Only enrolled pupils who hold no bed are offered.`,
      pupilLabel: 'Pupil',
      pupilPlaceholder: 'Name or admission number',
      searching: 'Searching…',
      noPupils: 'No pupil without a bed matches.',
      wrongBlock: 'does not fit this block',
      confirmAllot: 'Allot this bed',
      allotting: 'Allotting…',
      allotted: (name, bed) => `${name} was allotted ${bed}.`,
      since: (day) => `In this bed since ${day}.`,
      vacate: 'Vacate this bed',
      vacateAsk: (name) => `Take ${name} out of this bed from today?`,
      vacateNote: 'Why (optional)',
      confirmVacate: 'Vacate',
      vacating: 'Vacating…',
      keep: 'Keep',
      vacated: (name) => `${name} left the bed.`,
    },
    maintenance: {
      empty: 'There are no jobs, rooms or spaces to report on yet.',
      emptyLead: 'Add hostel rooms and spaces first; jobs raised on them will be listed here.',
      heading: 'Maintenance jobs',
      stats: { open: 'Open jobs', urgent: 'Urgent', closedRooms: 'Rooms closed for repair' },
      filters: { active: 'Open', closed: 'Closed', all: 'All' },
      noTickets: 'No jobs match this filter.',
      priority: { low: 'Low', normal: 'Normal', urgent: 'Urgent' },
      status: { open: 'Open', assigned: 'Assigned', closed: 'Closed' },
      closesRoom: 'Room closed',
      assignedTo: (name) => `with ${name}`,
      resolution: (text) => `Done: ${text}`,
      raise: 'Raise a job',
      target: 'Room or space',
      pickTarget: 'Choose where…',
      roomsGroup: 'Hostel rooms',
      spacesGroup: 'Spaces',
      priorityLabel: 'Priority',
      titleLabel: 'What is wrong',
      detailLabel: 'More detail (optional)',
      closesRoomLabel: 'Close this room until the job is done',
      saveTicket: 'Raise job',
      raising: 'Raising…',
      raised: (title) => `Job raised: ${title}.`,
      assign: 'Assign',
      staffLabel: 'Give it to',
      staffPlaceholder: 'Name or employee number',
      noStaff: 'No member of staff matches at this campus.',
      confirmAssign: 'Assign job',
      assigning: 'Assigning…',
      assigned: (name) => `The job was given to ${name}.`,
      closeJob: 'Close job',
      resolutionLabel: 'What was done',
      confirmClose: 'Close job',
      closing: 'Closing…',
      closed: (title) => `Closed: ${title}.`,
    },
    spaces: {
      empty: 'No spaces have been added yet.',
      emptyLead: 'Halls, labs and grounds that can be booked will be listed here.',
      heading: 'Spaces',
      upcoming: (count) => (count === 1 ? '1 booking ahead' : `${count} bookings ahead`),
      capacity: (count) => `Holds ${count}`,
      notBookable: 'Not bookable',
      bookingsHeading: 'Upcoming bookings',
      noBookings: 'Nothing is booked.',
      addSpace: 'Add a space',
      spaceName: 'Name',
      kindLabel: 'Kind (hall, lab…)',
      capacityLabel: 'Capacity',
      bookableLabel: 'Open for booking',
      saveSpace: 'Add space',
      spaceAdded: (name) => `${name} was added.`,
      book: 'Book a space',
      spaceLabel: 'Space',
      dateLabel: 'Date',
      startLabel: 'From',
      endLabel: 'Until',
      purposeLabel: 'What for',
      badTimes: 'A booking must end after it starts.',
      confirmBook: 'Book',
      booking: 'Booking…',
      booked: (space) => `${space} was booked.`,
      cancelBooking: 'Cancel',
      cancelling: 'Cancelling…',
      cancelled: (space) => `The booking of ${space} was cancelled.`,
    },
  },
  calendarsUi: {
    pickDate: 'Pick a date',
    clearDate: 'Clear date',
    dayPanel: 'On this day',
    pickDay: 'Pick a day to see what is on it.',
    nothingOnDay: 'Nothing is on this day.',
    addOnDay: 'Add something on this day',
    legend: { event: 'Event', holiday: 'Holiday', closure: 'Closure', exam: 'Exam day' },
    daysOff: 'Day off',
    forWhom: (who) => `For ${who}`,
    moreChips: (n) => `+${n} more`,
    tt: {
      allSectionsHint: 'Showing every section. Pick a section or a teacher to see each lesson in full.',
      drillDown: (label) => `Open ${label}`,
      lessonsInCell: (n) => `${n} lessons`,
      statLessons: 'Lessons a week',
      statSections: 'Sections',
      statTeachers: 'Teachers',
      statGaps: 'Lessons without a teacher',
      sectionsNote: 'With lessons in this timetable',
      teachersNote: 'Teaching in this timetable',
      gapsNote: 'Need a teacher assigned',
      lessonsNote: 'Across the shown week',
      subjectLegend: 'Subjects',
    },
  },
  events: {
    title: 'School calendar',
    lead: 'Holidays, closures, exam days and events for each campus, on one calendar. A holiday or closure makes the day a day off for attendance. An event starts as a draft seen by staff only; publishing sends it to the parent and student apps.',
    module: 'events',
    refresh: 'Refresh',
    offline: 'You are offline, so events could not be loaded. Nothing has been changed.',
    offlineWrite: 'You are offline. Events can be changed once you are back online.',
    failed: 'Events could not be loaded. Nothing has been changed.',
    readOnly: 'You can read events but not change them. Writing needs write access to events for the audience.',
    empty: 'No events yet',
    emptyLead: 'Sports days, parent meetings and trips for your campuses appear here once they are drafted.',
    campus: 'Campus',
    allCampuses: 'All campuses',
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    thisMonth: 'This month',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    gridLabel: 'Month grid',
    moreOnDay: (n) => `+${n} more`,
    newEvent: 'New event',
    addHoliday: 'Add holiday or closure',
    eventsHidden: 'Holidays, closures and exam days are shown. Events are not: seeing them needs access to events.',
    tally: { published: 'Published', draft: 'Drafts', cancelled: 'Cancelled', holidays: 'Days off' },
    status: { draft: 'Draft', published: 'Published', cancelled: 'Cancelled' },
    agenda: 'In this month',
    noneThisMonth: 'Nothing on the calendar this month.',
    closedDay: 'School closed',
    holidayKinds: { holiday: 'Holiday', non_working: 'Closure', exam: 'Exam day', event: 'Event' },
    allDay: 'All day',
    wholeCampus: 'Whole campus',
    audience: { campus: 'Whole campus', class: 'One class', section: 'One section' },
    audienceFor: (who) => `For ${who}`,
    locationAt: (where) => `at ${where}`,
    dateRange: (from, to) => `${from} to ${to}`,
    form: {
      newTitle: 'New event',
      editTitle: 'Change event',
      eventTitle: 'Title',
      description: 'Details',
      location: 'Where',
      campus: 'Campus',
      startsOn: 'First day',
      endsOn: 'Last day',
      endsHint: 'Leave empty for a single day.',
      startsAt: 'Starts at',
      endsAt: 'Ends at',
      timesHint: 'Leave both empty for an all-day event.',
      audience: 'Who is it for',
      classLabel: 'Class',
      sectionLabel: 'Section',
      pickClass: 'Choose a class',
      pickSection: 'Choose a section',
      noClasses: 'No classes could be listed, so only the whole campus can be chosen.',
      createDraft: 'Save as draft',
      save: 'Save changes',
      saving: 'Saving…',
      cancel: 'Close',
      saveFailed: 'The event was not saved. Nothing changed.',
    },
    holidayForm: {
      title: 'Add a holiday, closure or exam day',
      lead: 'A holiday or closure makes the day a day off for attendance. One campus per entry: for the whole school, add it to each campus.',
      kind: 'Kind',
      name: 'Title',
      add: 'Add to the calendar',
      adding: 'Adding…',
      added: (title) => `“${title}” is on the school calendar.`,
      failed: 'The holiday was not added. Nothing changed.',
      editTitle: 'Change this entry',
      editLead: 'Change the kind, the name or the days. Parents and staff see the change on the calendar.',
      save: 'Save changes',
      saving: 'Saving…',
      saved: (title) => `“${title}” is saved.`,
      saveFailed: 'The entry was not saved. Nothing changed.',
      editLabel: (title) => `Change ${title}`,
      removeLabel: (title) => `Remove ${title}`,
      removeTitle: 'Remove from the calendar',
      removeAsk: (title) => `Take “${title}” off the calendar? If it closed the school, those days become school days again.`,
      remove: 'Remove',
      removing: 'Removing…',
      removeKeep: 'Keep it',
      removed: (title) => `“${title}” is off the calendar.`,
      removeFailed: 'The entry was not removed. Nothing changed.',
    },
    edit: 'Change',
    publish: 'Publish',
    publishing: 'Publishing…',
    publishAsk: (title, who) => `Publish “${title}” to ${who}?`,
    publishNote: 'It appears in their parent and student apps, and they are notified through their own notification settings.',
    publishConfirm: 'Publish now',
    keep: 'Keep it',
    published: (title) => `“${title}” is published.`,
    cancelEvent: 'Cancel event',
    cancelAsk: (title, published) =>
      published
        ? `Call off “${title}”? It leaves everyone’s app and they are told.`
        : `Drop the draft “${title}”?`,
    cancelReason: 'Reason, shown to those who were told',
    cancelConfirm: 'Cancel the event',
    cancelling: 'Cancelling…',
    cancelledDone: (title) => `“${title}” is cancelled.`,
    calledOff: (reason) => `Called off: ${reason}`,
    saved: (title) => `“${title}” is saved.`,
    actionFailed: 'That did not go through. Nothing changed.',
    problems: {
      title: 'Give the event a title.',
      campus: 'Choose a campus.',
      start: 'Choose the first day.',
      end: 'The last day is not a day on the calendar.',
      order: 'The last day is before the first.',
      span: 'An event covers less than a year.',
      times: 'Give both a start time and an end time, or neither.',
      timeOrder: 'The event ends before it starts.',
      audience: 'Choose which class or section it is for.',
    },
  },
  calendar: {
    title: 'School calendar',
    lead: 'Holidays, closures, exam days and events for each campus. Apps show them as soon as they are saved; a holiday or closure turns the day into a day off rather than a register nobody took.',
    module: 'attendance',
    campus: 'Campus',
    allCampuses: 'All campuses',
    kinds: { holiday: 'Holiday', non_working: 'Closure', exam: 'Exam day', event: 'Event' },
    closed: 'School closed',
    open: 'School open',
    range: (from, to) => `${from} to ${to}`,
    days: (n) => (n === 1 ? '1 day' : `${n} days`),
    addTitle: 'Add to the calendar',
    addLead: 'One campus per entry. For a school-wide holiday, add it to each campus.',
    kind: 'Kind',
    entryTitle: 'Title',
    note: 'Note',
    startsOn: 'First day',
    endsOn: 'Last day',
    endsHint: 'Leave empty for a single day.',
    add: 'Add entry',
    save: 'Save changes',
    saving: 'Saving…',
    saved: 'Saved.',
    cancel: 'Cancel',
    edit: 'Edit',
    remove: 'Remove',
    removing: 'Removing…',
    removeAsk: (title) => `Take “${title}” off the calendar?`,
    removeKeep: 'Keep it',
    readOnly: 'You can read the calendar but not change it. Changing it needs write access to attendance for the whole campus.',
    offline: 'You are offline, so the calendar could not be loaded.',
    offlineWrite: 'You are offline. The calendar can be changed once you are back online.',
    failed: 'The calendar could not be loaded.',
    saveFailed: 'The entry was not saved. Nothing changed.',
    removeFailed: 'The entry was not removed. Nothing changed.',
    empty: 'Nothing on the calendar yet.',
    emptyLead: 'Holidays, closures, exam days and events for your campuses appear here.',
    refresh: 'Refresh',
    filteredEmpty: 'Nothing on this campus’s calendar.',
    problems: {
      title: 'Give the entry a title.',
      start: 'Choose the first day.',
      end: 'The last day is not a day on the calendar.',
      order: 'The last day is before the first.',
      span: 'An entry covers less than a year.',
    },
  },
  timetable: {
    title: 'Timetable',
    lead: 'The week for each campus: every period of the day and every lesson in it. A lesson with no teacher is a gap, and is shown rather than hidden.',
    module: 'student records',
    campus: 'Campus',
    section: 'Section',
    allSections: 'All sections',
    teacher: 'Teacher',
    allTeachers: 'All teachers',
    gridTitle: 'The week',
    gridLead: 'Rows are the bell schedule; columns are the days the campus opens, from its calendar.',
    lessons: (n) => (n === 1 ? '1 lesson' : `${n} lessons`),
    gaps: (n) => (n === 1 ? '1 gap' : `${n} gaps`),
    gapBadge: 'Gap',
    breakRow: 'Not a teaching period',
    free: 'Free',
    gapsTitle: 'Gaps',
    gapsLead: 'Lessons nobody is assigned to teach.',
    noGaps: 'No gaps. Every lesson has a teacher.',
    gapRow: (section, subject, day, period) => `${section} · ${subject} · ${day}, ${period}`,
    noSubject: 'No subject',
    coversTitle: 'Covers',
    coversLead: 'Lessons that need somebody to take them on one day. Approving a teacher’s leave raises the ones it leaves open.',
    coversDate: 'Day',
    noCovers: 'No covers are needed on this day.',
    coverBadDate: 'Choose a day that exists.',
    coverOf: (absent) => `Covering for ${absent}`,
    status: { unassigned: 'Needs a cover', assigned: 'Covered', cancelled: 'Cancelled' },
    coveredBy: (name) => `Covered by ${name}`,
    findCover: 'Find a cover',
    hideCover: 'Hide the list',
    ranking: 'Finding who is free…',
    rankedNote: 'Ranked by subject fit and current load, from the grid and the leave register. These are suggestions: nothing is assigned until you choose.',
    noCandidates: 'Nobody is free and available for this lesson.',
    rankFailed: 'The list could not be loaded.',
    fit: { subject: 'Teaches this subject', section: 'Teaches this class', none: 'Other subjects' },
    load: (weekly, covers) => `${weekly} lessons a week, ${covers} covers this week`,
    assign: 'Assign',
    assigning: 'Assigning…',
    cancelCover: 'Cancel this cover',
    cancelling: 'Cancelling…',
    coverFailed: 'The cover could not be changed.',
    resolveTitle: 'Re-solve the week',
    resolveLead: 'Asks the solver for a week with no clashes, keeping every lesson. It proposes only: the grid changes when you commit a proposal, under your name.',
    resolve: 'Propose a new week',
    resolving: 'Solving…',
    outcome: { optimal: 'Most even week found', feasible: 'Valid week found within the time limit' },
    summary: (lessons, moved, gaps) => `${lessons} lessons, ${moved} in a new place, ${gaps} without a teacher`,
    unchanged: 'This week is the same as the grid.',
    commit: 'Commit this week',
    committing: 'Committing…',
    discard: 'Discard',
    discarding: 'Discarding…',
    notYet: 'Not yet',
    commitAsk: 'Make this the timetable? It replaces the lessons of the sections it covers.',
    committed: 'The proposed week is now the timetable.',
    discarded: 'Proposal discarded.',
    waiting: 'Proposals waiting for a decision',
    infeasible: 'No week satisfies every rule. These rules collide:',
    timeout: 'The solver did not find a week in time. These rules may collide:',
    solverDown: 'The solver is not answering. Try again in a moment.',
    conflicts: 'Rules in conflict',
    resolveFailed: 'The proposal could not be made.',
    readOnly: 'You can read the timetable but not change it. Changing it, re-solving it and assigning covers need write access to roles and audit.',
    noCoverAccess: 'Finding a cover needs read access to roles and audit.',
    offline: 'You are offline, so the timetable could not be loaded.',
    offlineWrite: 'You are offline. Changes to covers and the week can be made once you are back online.',
    failed: 'The timetable could not be loaded.',
    empty: 'No lessons are on this campus’s timetable yet.',
    emptyLead: 'Lessons are added by a person with write access, or by committing a solved week.',
    refresh: 'Refresh',
  },
  timetableCreator: {
    title: 'Create a timetable',
    lead: 'Five steps: draw the school day, say how often each class takes each subject, say who can teach what and how much, then let the solver build the week. Nothing changes until you publish.',
    open: 'Create timetable',
    back: 'Back to the timetable',
    steps: { day: 'School day', curriculum: 'Subjects per class', teachers: 'Teachers', generate: 'Generate', review: 'Review and publish' },
    stepOf: (n, of) => `Step ${n} of ${of}`,
    next: 'Next',
    previous: 'Back',
    saving: 'Saving…',
    saved: 'Saved',
    failed: 'That did not save. Nothing was changed.',
    offline: 'You are offline. The creator needs the server to save and to solve.',
    readOnly: 'You can look, but changing the timetable needs write access to administration.',
    module: 'timetable',
    dayTitle: 'The school day',
    dayLead: 'When the day starts, how many periods and how long, and where the breaks fall. Every bell time follows; you can see the day before you apply it.',
    startsAt: 'Day starts at',
    periods: 'Teaching periods',
    periodMinutes: 'Minutes a period',
    periodName: (n) => `Period ${n}`,
    breaksTitle: 'Breaks',
    addBreak: 'Add a break',
    breakAfter: 'After period',
    breakMinutes: 'Minutes',
    breakName: 'Name',
    breakDefault: 'Break',
    removeBreak: 'Remove',
    preview: 'The day',
    campus: 'Campus',
    dropLessons: (n) => `${n === 1 ? 'A lesson is' : `${n} lessons are`} in the periods this day no longer has. If you go ahead ${n === 1 ? 'it goes' : 'they go'} now, before you generate the new week.`,
    dropLessonsAction: (n) => `Remove ${n === 1 ? 'the lesson' : `${n} lessons`} and apply this day`,
    applyDay: 'Apply this day',
    dayApplied: 'The day is saved. Lessons stay on their period.',
    dayTooLong: 'This day runs past midnight. Use fewer periods, shorter periods or an earlier start.',
    dayStats: { teaching: 'Teaching periods', breaks: 'Breaks', ends: 'Day ends', week: 'Periods a week' },
    weekSlots: (perDay, days) => `${perDay} a day × ${days} days`,
    workingDays: (days) => `Working days from the school calendar: ${days}`,
    curriculumTitle: 'Subjects per class',
    curriculumLead: 'How many periods a week each class takes of each subject. Every section follows its class unless you set it apart with Sections. A class turns red when it asks for more than its week holds. Only the subjects ticked for a class in Academic settings can be given periods.',
    notTaken: (k, s) => `${k} does not take ${s}. Tick it for the class in Academic settings to give it periods.`,
    classCol: 'Class',
    sectionsOf: (n) => `${n} section${n === 1 ? '' : 's'}`,
    total: 'Total',
    fits: (n, cap) => `${n} of ${cap}`,
    over: (n, cap) => `${n} of ${cap}: too many`,
    saveClass: 'Save class',
    sectionsDiffer: (n) => (n === 1 ? '1 section differs' : `${n} sections differ`),
    sectionsButton: 'Sections',
    sectionsTitle: (k) => `${k}: subjects and periods by section`,
    sectionsLead: 'Untick a subject a section does not take, or type its own periods a week. A blank box follows the class.',
    sectionCol: 'Section',
    takesLabel: (sec, sub) => `${sec} takes ${sub}`,
    differsFromClass: 'Differs from the class',
    sameAsClassAll: 'Same as class for all',
    saveSections: 'Save sections',
    closeDialog: 'Close',
    askTitle: (k) => `Save ${k} for its sections?`,
    askLead: (n) => `${n} section${n === 1 ? ' has its' : 's have their'} own periods or subjects for what you changed. Apply the class's numbers to every section, or keep the sections as they are?`,
    applyToAll: 'Apply to all sections',
    keepOwn: "Keep sections' own",
    noClasses: 'This campus has no classes this year. Add them in Academic settings first.',
    teachersTitle: 'Teachers',
    teachersLead: 'The subjects each teacher can take, and the most periods they may be given: a week, a day, and in a row without a free one. Leave a cap empty for none.',
    subjects: 'Can teach',
    perWeek: 'A week',
    perDay: 'A day',
    inARow: 'In a row',
    noCap: 'No cap',
    load: (planned, cap) => (cap === null ? `${planned} planned` : `${planned} of ${cap} planned`),
    saveTeacher: 'Save',
    noTeachers: 'No teachers at this campus yet. Add staff first.',
    showStaff: (n) => `Show ${n} other staff`,
    hideStaff: 'Teaching staff only',
    balanceTitle: 'Can the week be staffed?',
    balanceLead: 'Periods each subject needs across every section, against the most its teachers can give under their caps.',
    balance: (need, supply) => `needs ${need} · teachers can give ${supply}`,
    uncovered: (classes) => `No teacher of this takes: ${classes}`,
    takesClasses: 'Takes classes',
    allClasses: 'All classes',
    classesButton: 'Classes',
    classesTitle: (teacher) => `Classes ${teacher} takes`,
    classesLead: 'Tick the classes this teacher is given in the timetable. Shift-click a second class to tick or untick everything between. Saved with the teacher’s Save.',
    anyClass: 'Nothing narrowed: any class can be given.',
    classCount: (n) => `${n} class${n === 1 ? '' : 'es'} ticked`,
    selectAll: 'Select all',
    clear: 'Clear',
    cancel: 'Cancel',
    applyClasses: 'Use these classes',
    short: 'Short',
    enough: 'Enough',
    generateTitle: 'Generate the week',
    generateLead: 'Each section’s subjects get a teacher: the hardest to staff first, each to the able teacher with the most room under their cap. The solver then places every lesson so no class, teacher or room is in two places at once.',
    planStats: { lessons: 'Lessons', periods: 'Periods a week', teachers: 'Teachers used', unstaffed: 'Without a teacher' },
    unstaffedTitle: 'Nobody can take these yet',
    unstaffedRow: (section, subject, periods) => `${section} · ${subject} · ${periods} a week`,
    generate: 'Generate',
    generating: 'Solving…',
    nothingToPlan: 'Nothing to plan yet: give the classes periods a week first.',
    infeasible: 'No week fits all of these rules at once.',
    timeout: 'The solver ran out of time before finding a week. Try fewer constraints, or generate again.',
    reviewTitle: 'Review the week',
    reviewLead: 'Each subject has its colour. Look through a class or a teacher, then publish. Publishing replaces the current week.',
    outcome: { optimal: 'Best possible balance', feasible: 'Valid week, balance not proven best' },
    solvedIn: (ms) => `solved in ${(ms / 1000).toFixed(1)} s`,
    byClass: 'By class',
    byTeacher: 'By teacher',
    pickSection: 'Section',
    pickTeacher: 'Teacher',
    free: 'Free',
    gap: 'No teacher',
    breakBand: 'Break',
    publish: 'Publish this week',
    publishing: 'Publishing…',
    discard: 'Discard',
    published: 'Published. This is now the school’s timetable.',
    legend: 'Subjects',
  },
  authoring: {
    title: 'Author a course',
    lead: 'Build a course from sections and lessons, send its lessons for review, price it and publish it',
    module: 'course authoring',
    listTitle: 'Your courses',
    newCourse: 'New course',
    learnersLink: 'Learners and discussion',
    editLink: 'Edit this course',
    empty: 'No courses to author yet',
    emptyLead: 'Start one with New course. A course begins as a draft that only staff can see.',
    refresh: 'Refresh',
    offline: 'Courses cannot be reached while this device is offline.',
    failed: 'The courses could not be loaded.',
    courseFailed: 'This course could not be loaded.',
    gone: 'This course is no longer at this school.',
    pickOne: 'Choose a course on the left, or start a new one.',
    emptyLine: 'A course starts as a draft that only staff can see.',
    browseCourses: 'See the courses',
    more: (shown, total) => `Showing the first ${shown} of ${total} courses`,
    status: { draft: 'Draft', published: 'Published', archived: 'Archived' },
    newForm: {
      courseTitle: 'Course title',
      summary: 'Summary',
      year: 'Academic year',
      yearHint: 'Like 2026-27. A course is a course in a year.',
      noCampus: 'Choose a campus in the top bar first: a course belongs to one campus.',
      create: 'Create draft',
      creating: 'Creating',
      cancel: 'Cancel',
      titleNeeded: 'Give the course a title.',
      yearInvalid: 'Write the year like 2026-27.',
    },
    outline: {
      heading: 'Sections and lessons',
      lead: 'The order here is the order the player walks. A section is a run of lessons under one name.',
      empty: 'No lessons in this course yet',
      emptyLead: 'Add an approved lesson from the library, or write a new one. Nothing is saved until you press Save.',
      unsectioned: 'Not in a section',
      sectionName: 'Section',
      sectionNamePlaceholder: 'A new section, like Foundations',
      moveSectionUp: (title) => `Move section ${title} up`,
      moveSectionDown: (title) => `Move section ${title} down`,
      moveUp: (title) => `Move ${title} up`,
      moveDown: (title) => `Move ${title} down`,
      remove: (title) => `Take ${title} out of the course`,
      rename: 'Rename',
      renameTaken: 'Another section already has that name.',
      moveTo: 'Move to section',
      required: 'Required',
      optional: 'Optional',
      locked: 'Locked until the one before is done',
      minutes: (n) => `${n} min`,
      save: 'Save outline',
      saving: 'Saving',
      saved: 'Saved',
      unsaved: 'Changes not saved yet',
      discard: 'Discard changes',
      split: (title) => `The section "${title}" is in two places. Keep its lessons together.`,
      readOnly: 'You can read this course. Changing it needs write access to Smart LMS.',
      kind: { video: 'Video', notes: 'Notes', question_bank: 'Question bank', pack: 'Pack', checkpoint: 'Checkpoint', text: 'Text', quiz: 'Quiz', assignment: 'Assignment' },
    },
    add: {
      heading: 'Add a lesson from the library',
      none: 'No approved lessons are waiting to be added.',
      failed: 'The library could not be read.',
      add: 'Add',
      toSection: 'Into section',
    },
    newLesson: {
      heading: 'Write a new lesson',
      title: 'Lesson title',
      kind: 'Kind',
      seconds: 'Length in seconds',
      language: 'Language',
      english: 'English',
      hindi: 'Hindi',
      create: 'Send for review',
      creating: 'Sending',
      titleNeeded: 'Give the lesson a title.',
      secondsNeeded: 'A video needs its length in seconds.',
      mediaNote: 'Upload the video or file from the library after it is created. It cannot join a course until a reviewer approves it.',
      created: 'Sent for review. It joins the list above once approved.',
    },
    review: {
      heading: 'Review and publish',
      lead: 'Lessons are approved by a person with approve access, and so is publishing. A model never approves a lesson.',
      pending: 'Waiting for review',
      approved: 'Approved',
      rejected: 'Turned down',
      approve: 'Approve',
      reject: 'Turn down',
      reason: 'Why',
      reasonNeeded: 'Say why: the author needs to act on it.',
      reviewerOnly: 'Waiting for a reviewer. Approving needs approve access to Smart LMS.',
      nothingWaiting: 'No lessons are waiting for review.',
      publish: 'Publish course',
      publishing: 'Publishing',
      published: 'This course is published.',
      publishNeedsReviewer: 'Publishing needs approve access to Smart LMS.',
      publishEmpty: 'Add at least one lesson and save the outline first.',
      publishUnsaved: 'Save the outline before publishing.',
    },
    price: {
      heading: 'Price',
      lead: 'The price is before GST. The school sets the rate; GST is added on top of the price you enter.',
      price: 'Price of one seat (before GST)',
      priceHint: 'In rupees, like 499 or 499.50',
      gst: 'GST rate (%)',
      gstHint: 'Your school sets this. 0 is an exempt supply.',
      sac: 'SAC code',
      sacHint: 'Four to eight digits. It goes on every invoice.',
      creator: 'Creator',
      share: 'Creator share (%)',
      shareHint: 'Of the price before GST. The school keeps the rest.',
      you: (name) => `${name} (you)`,
      preview: (price, tax, total) => `${price} + GST ${tax} = ${total} per seat`,
      save: 'Save price',
      saving: 'Saving',
      saved: 'Price saved',
      onSale: 'On sale',
      offSale: 'Not on sale',
      takeOff: 'Take off sale',
      needsReviewer: 'Pricing needs approve access to Smart LMS.',
      notPublished: 'Publish the course before pricing it. It also needs a premium lesson to go on sale.',
      errors: {
        empty: 'Enter the price.',
        format: 'Write the price in rupees, like 499 or 499.50.',
        range: 'The price must be above zero and at most 10,00,000 rupees.',
        rate: 'GST must be between 0 and 50, like 18 or 12.5.',
        sac: 'The SAC code is four to eight digits.',
        share: 'The creator share must be between 0 and 100.',
      },
    },
    refused: (said) => `Not saved: ${said}`,
    refusedPlain: 'That was not saved. Nothing was changed.',
    notSentOffline: 'This device is offline, so that was not sent. Nothing was changed.',
  },
  courses: {
    title: 'Courses',
    lead: 'Each course can have one moderated discussion: its learners seated, their guardians observing, a teacher accountable',
    listTitle: 'Courses on this campus',
    module: 'courses',
    status: { draft: 'Draft', published: 'Published', archived: 'Archived' },
    learners: (n) => (n === 1 ? '1 learner' : `${n} learners`),
    items: (n) => (n === 1 ? '1 lesson' : `${n} lessons`),
    more: (shown, total) => `Showing the first ${shown} of ${total} courses`,
    by: (name) => `by ${name}`,
    discussion: 'Course discussion',
    discussionLead: 'One moderated channel for everybody on this course',
    notOpened: 'Not opened',
    discussionStatus: { open: 'Open', archived: 'Archived' },
    moderatedBy: (name) => `${name} moderates`,
    moderatorUnnamed: 'Moderated by a member of staff',
    yourSeat: (seat) => `Your seat: ${seat}`,
    seats: { member: 'member', moderator: 'moderator', observer: 'observer' },
    noSeat: 'none',
    noDiscussion: 'This course has no discussion yet. Open it and name the member of staff who moderates it.',
    noDiscussionReader: 'This course has no discussion yet. A teacher who can write on Smart LMS opens it.',
    seatingRule:
      'When it opens, every child on the course with a login of their own is seated as a learner, and their guardians as observers who read and do not post. Seats follow refunds and withdrawals from then on.',
    open: 'Open the discussion',
    moderator: 'Moderator',
    you: (name) => `${name} (you)`,
    colleaguesNote: 'You, and the staff you share a class channel with. The school checks the person you name is on its staff register.',
    colleaguesFailed: 'Other staff could not be listed just now, so you can name yourself.',
    name: 'Name',
    topic: 'Topic (optional)',
    topicPlaceholder: 'Questions on this week’s lessons',
    defaultName: (title) => `${title} · Discussion`,
    cancel: 'Cancel',
    opening: 'Opening…',
    confirmOpen: 'Open it',
    notSentOffline: 'Not opened. This device is offline; nothing was sent.',
    refused: (why) => `Not opened. ${why}`,
    refusedPlain: 'Not opened. The school’s server refused it.',
    notSeated: 'You are not seated in this discussion, so who is in it is shown to its members and its moderator.',
    seated: 'Seated',
    count: (n) => `${n}`,
    seatGroups: { moderators: 'Moderator', staff: 'Staff', learners: 'Learners', guardians: 'Guardians (observing)' },
    unnamed: 'Unnamed',
    noLearnersSeated: 'No learner is seated yet.',
    waiting: 'Waiting',
    learnersUnavailable: 'The children on this course could not be read, so who is waiting is not shown.',
    noneWaiting: 'Every enrolled child has a seat.',
    noLogin: 'No login of their own',
    guardianReads: 'a guardian reads for them',
    noGuardian: 'no guardian seated',
    waitingNote: 'Enrolled children without a seat. A child is seated once the school gives them a login.',
    offline: 'Courses cannot be reached while this device is offline.',
    failed: 'The courses could not be loaded.',
    empty: 'No courses on this campus yet',
    emptyLead: 'A course appears here once a teacher starts one.',
    refresh: 'Refresh',
    gone: 'This course is no longer at this school.',
    courseFailed: 'This course could not be loaded.',
    rosterOffline: 'Who is seated cannot be read while this device is offline.',
    rosterFailed: 'Who is seated could not be loaded.',
  },
  player: {
    title: 'Lesson player',
    lead: 'Watch a lesson with captions, jump to any line of the transcript, and have the place kept for the learner.',
    module: 'Smart LMS',
    backToCourses: 'Back to courses',
    chapters: 'Chapters',
    chaptersLead: 'The lessons of this course, in the order they are taken',
    chapterCount: (n) => (n === 1 ? '1 chapter' : `${n} chapters`),
    chapterOf: (n, total) => `Chapter ${n} of ${total}`,
    nowPlaying: 'Now playing',
    locked: 'Locked',
    lockedWhy: 'Opens once the lesson before it is finished',
    done: 'Finished',
    inProgress: (pct) => `${pct}% watched`,
    required: 'Required',
    kindNames: { video: 'Video', notes: 'Notes', question_bank: 'Questions', pack: 'Pack', checkpoint: 'Checkpoint', text: 'Text', quiz: 'Quiz', assignment: 'Assignment' },
    notAVideo: (kind) => `This chapter is a ${kind.toLowerCase()}, not a video, so there is nothing to play here.`,
    noMedia: 'This lesson has no video yet. It is still being uploaded or processed.',
    hlsUnsupported:
      'This lesson streams in a format this browser cannot play. Open it in Safari, or ask the school to upload a file copy.',
    mediaFailed: 'The video could not be played. Try again in a moment.',
    renewing: 'The link to this video ran out, so a fresh one was fetched.',
    controls: 'Video controls',
    play: 'Play',
    pause: 'Pause',
    mute: 'Mute',
    unmute: 'Unmute',
    back10: 'Back 10 seconds',
    forward10: 'Forward 10 seconds',
    seek: 'Seek',
    speed: 'Speed',
    captions: 'Captions',
    captionsOn: 'Captions on',
    captionsOff: 'Captions off',
    noCaptions: 'No captions for this lesson',
    fullscreen: 'Full screen',
    position: (now, total) => `${now} of ${total}`,
    keys: 'Keys: space plays and pauses, left and right move 5 seconds, J and L move 10, C toggles captions, M mutes, F is full screen, 0 to 9 jump to that tenth.',
    recordFor: 'Keep the place for',
    preview: 'Nobody (preview)',
    previewNote: 'Previewing. Nothing is recorded because no learner is chosen.',
    learnersFailed: 'The learners on this course could not be listed, so this is a preview and nothing is recorded.',
    saveSaved: 'Place saved',
    saveQueued: (offline) =>
      offline ? 'Offline. The place is kept here and sent when the connection returns.' : 'Not saved yet. It will be sent again.',
    saveRefused: 'The place could not be saved for this learner.',
    saveNoPermission: 'You do not have permission to record progress, so this is a preview.',
    resumed: (at) => `Picked up where the learner left off, at ${at}`,
    transcript: 'Transcript',
    transcriptLead: 'Search the words spoken in this lesson and jump to them',
    search: 'Search the transcript',
    searchPlaceholder: 'A word or phrase',
    clearSearch: 'Clear the search',
    searching: 'Searching…',
    matches: (n, total) => `${n} of ${total} lines match`,
    noMatch: (q, total) => `Nothing in this lesson’s ${total} lines matches “${q}”.`,
    noTranscript: 'This lesson has no transcript',
    noTranscriptLead: 'Captions and search appear once the lesson has been transcribed.',
    transcriptFailed: 'The transcript could not be loaded.',
    transcriptOffline: 'The transcript cannot be reached while this device is offline.',
    retry: 'Try again',
    jumpTo: (time) => `Jump to ${time}`,
    machineLine: (pct) => `Machine transcription, ${pct}% sure`,
    nowSaying: 'Being said now',
    offline: 'The lesson player cannot reach the school while this device is offline.',
    failed: 'This course could not be loaded.',
    gone: 'This course is no longer at this school.',
    emptyCourse: 'This course has no lessons yet',
    emptyCourseLead: 'Chapters appear here once a teacher adds lessons to the course.',
    refresh: 'Refresh',
  },
  exams: {
    title: 'AI Exam Studio',
    lead: 'Blueprint in · print-ready paper out. Click a step to walk the flow.',
    module: 'Exams and grading',
    paperModule: 'this subject’s papers',
    listFailed: 'The exams could not be loaded. Nothing was changed.',
    listOffline: 'The exams could not be reached. Nothing was changed; they load again when the connection returns.',
    paperFailed: 'This paper could not be loaded. Nothing was changed.',
    paperOffline: 'This paper could not be reached. Nothing was changed.',
    noExams: 'No exam is scheduled yet',
    noExamsNote: 'An exam is one class sitting one set of papers between two dates. Its papers are set here, one subject at a time.',
    noExamsReader: 'Exams appear here once a teacher or the exam coordinator schedules one.',
    refresh: 'Refresh',
    schedule: 'Schedule an exam',
    scheduleLead: 'One class, a name, and the days it is sat. Papers are set for it afterwards.',
    loadingClasses: 'Loading classes…',
    klass: 'Class',
    examName: 'Exam name',
    examNameHint: 'What the notice board calls it: Term 2, Unit Test 1, Pre-board.',
    termLabel: 'Term',
    termHint: 'Leave empty for a test that belongs to no term.',
    startsOn: 'Starts on',
    endsOn: 'Ends on',
    endsBeforeStarts: 'An exam cannot end before it starts.',
    exam: 'Exam',
    window: (from, to) => (from === to ? from : `${from} to ${to}`),
    papersLabel: 'Papers for this exam',
    paperChip: (subject, set, version) => `${subject} · Set ${set}${version > 1 ? ` v${version}` : ''}`,
    status: { draft: 'Draft', in_review: 'With the HOD', signed_off: 'Sealed', withdrawn: 'Withdrawn' },
    newPaper: 'New paper',
    stepsLabel: 'Exam Studio steps',
    steps: {
      blueprint: {
        title: 'Set the blueprint',
        short: 'Teacher fixes the frame; the model only fills inside it',
        blurb: 'Teacher fixes the frame; the model only fills inside it.',
      },
      draft: {
        title: 'AI drafts the paper',
        short: 'Pulls from the bank first, generates new items only for gaps',
        blurb: 'Pulls from the bank first, generates new items only for gaps. Until the model is connected, the paper is filled from the bank or typed.',
      },
      review: {
        title: 'Teacher reviews',
        short: 'Swap, lock or remove any question',
        blurb: 'Swap, lock or remove any question. A regenerate redraws only what is not locked.',
      },
      approve: {
        title: 'Approve & publish',
        short: 'HOD sign-off seals the paper until the exam date',
        blurb: 'HOD sign-off seals the paper until the exam date. No edits after sign-off without a new version.',
      },
      grade: {
        title: 'Grade & feed back',
        short: 'Marks are posted after sign-off, by a named person',
        blurb: 'Marks are entered against the sealed paper and posted only after the HOD signs them off.',
      },
    },
    stepOf: (n, of) => `STEP ${n} OF ${of}`,
    back: 'Back',
    next: 'Next step',
    blueprintFirst: 'This exam has no paper selected. Set the blueprint first.',
    noPaperReader: 'No paper has been set for this exam yet.',
    blueprintFor: (exam, klass) => `A new paper for ${exam}, ${klass}.`,
    subject: 'Subject',
    noSubjects: 'No subject is taught in this class yet. Add one in Academic settings.',
    pickSubject: 'Choose a subject',
    loadingSubjects: 'Loading subjects…',
    setLabel: 'Set',
    setHint: 'Sets share a blueprint.',
    set: (label) => `Set ${label}`,
    setTaken: (label) => `Set ${label} of this subject already has a paper being drafted. Open that one, or choose another set.`,
    totalMarks: 'Total marks',
    duration: 'Duration (minutes)',
    mixLegend: 'Difficulty mix (%)',
    mixTotal: (n) => `Adds up to ${n}% of 100%`,
    weightageLegend: 'Chapter weightage (%)',
    weightageNone: 'None: the blueprint does not constrain chapters.',
    chapter: 'Chapter',
    chapterPlaceholder: 'Quadratic equations',
    percent: 'Percent',
    removeChapter: 'Remove chapter',
    addChapter: 'Add a chapter',
    typesLegend: 'Question types',
    problems: {
      subject: 'Choose the subject.',
      marks: 'Total marks is a whole number from 1 to 1000.',
      duration: 'Duration is a whole number of minutes, up to 600.',
      mixRange: 'Each difficulty share is a whole number from 0 to 100.',
      mixSum: 'Easy, medium and hard must add up to 100%.',
      chapterName: 'Each chapter needs a name and a whole-number share.',
      chapterSum: 'Chapter weightage must add up to 100%, or be left empty.',
      types: 'Allow at least one question type.',
    },
    createPaper: 'Set this paper',
    difficulty: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    difficultyLabel: 'Difficulty',
    types: { mcq: 'MCQ', short: 'Short', long: 'Long', case: 'Case study' },
    bloom: (level) => `Bloom ${level}`,
    marks: (n) => (n === 1 ? '1 mark' : `${n} marks`),
    marksLabel: 'Marks',
    marksOf: (have, of) => `${have} of ${of}`,
    minutes: (n) => (n % 60 === 0 ? `${n / 60} h` : n > 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`),
    items: (n) => (n === 1 ? '1 item' : `${n} items`),
    setVersion: (set, version) => `Set ${set} · version ${version}`,
    chaptersWeighted: (n) => (n === 1 ? '1 weighted' : `${n} weighted`),
    anyChapter: 'Any chapter',
    anyDifficulty: 'Any difficulty',
    rows: {
      classSubject: 'Class & subject',
      chapters: 'Chapters',
      chaptersFree: 'The blueprint does not constrain chapters',
      marksDuration: 'Marks & duration',
      types: 'Question types',
      typesNote: 'What the paper may hold',
      fromBank: 'From question bank',
      fromBankNote: 'Each keeps its bank difficulty',
      fromModel: 'Drafted by a model',
      fromModelNote: (n) => (n ? `${n} not yet confirmed by a named person` : 'Each confirmed by a named person'),
      fromModelNone: 'None until generation is connected (S4-AI-04)',
      typed: 'Typed by a teacher',
      typedNote: 'Written on this paper, with its answer key',
      match: 'Blueprint match',
      matchNote: 'By marks, against the difficulty mix and chapter weightage',
      matchNone: 'Measured once a question with a known difficulty is on the paper',
      locked: 'Locked',
      lockedNote: 'Will not change on regenerate',
      unconfirmed: 'Model questions unconfirmed',
      unconfirmedNote: 'Each needs a named person before sign-off',
      unapproved: 'Bank questions awaiting approval',
      unapprovedNote: 'An HOD approves them before sign-off',
      marks: 'Marks on the paper',
      marksNote: 'Must equal the blueprint’s total at sign-off',
      hod: 'HOD sign-off',
      hodNote: 'Requested when the paper is sent for sign-off',
      hodSigned: (name) => `Signed off by ${name}`,
      sealed: 'Sealed until',
      sealedNote: 'No edits after sign-off without a new version',
      sets: 'Sets',
      setsNote: 'Same blueprint, one paper each',
      ready: 'Ready to seal',
      readyYes: 'Yes',
      readyNo: (n) => (n === 1 ? '1 thing left' : `${n} things left`),
      readyNote: 'Counted from what you can see; the database has the final say',
      marksSheet: 'Marks',
      marksSheetNote: 'Entered against the sealed paper',
      marksAfterSeal: 'Marks open once the paper is signed off',
      notStarted: 'Not started',
      entered: (entered, of) => `${entered} of ${of} children entered`,
      marksSigned: 'Marks signed off by',
      marksSignedNote: 'Never committed without a named person',
      published: 'Published to families',
      publishedNote: 'Only signed-off marks are published',
      notYet: 'Not yet',
      ocr: 'Handwritten scripts (OCR)',
      ocrNote: 'Read by OCR and confirmed by a teacher: S4-AI-05',
      notBuilt: 'Not built',
    },
    marksStatus: { entering: 'Being entered', submitted: 'With the HOD', signed_off: 'Signed off', published: 'Published' },
    aiTitle: 'AI DRAFT',
    aiLead: 'The model will fill this paper inside the blueprint: bank questions first, new ones only for gaps. What it writes arrives as a proposal, and nothing reaches the paper until a named person confirms it.',
    draft: {
      lead: 'Claude fills the questions you have not locked, inside this blueprint: bank questions first, new ones only for gaps. You read the draft, then confirm or reject it.',
      frame: (marks, minutes) => `${marks} marks · ${minutes} min`,
      mix: (easy, medium, hard) => `Easy ${easy}% · Medium ${medium}% · Hard ${hard}%`,
      chapters: 'Chapters',
      noChapters: 'No chapter weightage set; the whole subject is in scope.',
      request: 'Draft the paper',
      requestAgain: 'Draft again',
      working: 'Claude is drafting inside the blueprint. This can take a minute.',
      addonOffTitle: 'AI add-on is off',
      noPermission: 'Drafting a paper needs write access to exams. You can read the paper but not ask for a draft.',
      offline: 'You are offline. A draft cannot be requested or decided until you are back.',
      lockedStay: (n) => `${n} locked ${n === 1 ? 'question stays' : 'questions stay'} exactly as they are`,
      reviewTitle: 'Review the draft',
      summary: (fromBank, generated) => `${fromBank} from the bank · ${generated} written by AI`,
      skipped: (n) => `${n} retired or weak bank ${n === 1 ? 'question was' : 'questions were'} left out.`,
      match: (pct, gap) => `Blueprint match ${pct}%${gap === null ? '' : ` · chapters within ${gap}%`}`,
      usage: (model, cost, input, output) =>
        `${model} · cost ${cost} · ${input ?? '-'} tokens in, ${output ?? '-'} out`,
      fromBank: 'From the bank',
      aiWritten: 'AI-written - read closely',
      bankText: 'Bank question; its text is in the bank.',
      noOptions: 'No options',
      answerKey: 'Answer',
      evidence: 'Why this draft',
      confirm: 'Confirm draft',
      reject: 'Reject draft',
      rejectTitle: 'Why are you rejecting this draft?',
      reasonLabel: 'Reason (required)',
      reasonRequired: 'Say why. The reason is kept with the decision.',
      rejectSend: 'Reject with this reason',
      cancel: 'Cancel',
      confirmed: 'Draft confirmed. The paper now holds these questions and your locked ones.',
      rejected: 'Draft rejected. The paper is unchanged.',
      refusals: {
        addonOff: 'AI add-on is off for your school — ask the platform.',
        capReached: 'Your school’s monthly AI limit is reached. It resets next month, or the principal can raise the limit.',
        bankTooSmall: 'There are not enough questions in the bank for this blueprint. Add or approve more questions, or loosen the blueprint.',
        modelFailed: 'The model failed, so nothing was drafted. Try again.',
        notDraft: 'This paper is no longer a draft, so it cannot be redrawn.',
        stale: 'This draft is out of date: the paper changed after it was drafted, or a newer draft replaced it. Nothing was changed. Draft again.',
        expired: 'This draft expired and can no longer be confirmed. Reject it, or draft again.',
        permission: 'Your role does not reach this paper.',
        offline: 'You are offline. Nothing was sent.',
        plain: 'Not done. Nothing was changed — try again.',
      },
    },
    lockedNote: 'Locked items survive a regenerate. Everything else can be redrawn against the same blueprint.',
    unlockedNote: 'Lock the items you want to keep, then regenerate the rest. The blueprint and difficulty mix stay fixed.',
    addFromBank: 'Add from the bank',
    addLead: 'A question from this subject’s bank. A bank question still in draft needs an HOD’s approval before the paper can be sealed.',
    addConfirm: 'Add to paper',
    typeQuestion: 'Type a question',
    typeLead: 'Written for this paper only. It does not go into the bank.',
    question: 'Question',
    answerKey: 'Answer key',
    answerKeyHint: 'A question with no answer cannot be marked.',
    bankLabel: 'Bank questions',
    bankEmpty: 'This subject’s bank has no question that is not already on the paper.',
    bankNoneMatch: 'No bank question matches. Clear a filter.',
    paperLabel: 'The paper',
    paperTitle: (klass, subject, marks) => `Paper · ${klass} ${subject}, ${marks} marks`,
    paperSummary: (locked, swapped, shown, total) =>
      `${locked} locked · ${swapped} swapped · ${shown} of ${total} items shown`,
    filtersLabel: 'Show',
    filters: { all: 'All', model: 'AI generated', hard: 'Hard', locked: 'Locked' },
    noItems: 'No question is on this paper yet. Add one from the bank or type one.',
    noneMatch: (filter) => `No question is ${filter.toLowerCase()}.`,
    sourceBank: 'From bank',
    sourceModel: 'AI generated',
    sourceTyped: 'Typed',
    unconfirmed: 'Needs confirming',
    awaitingApproval: 'Awaiting approval',
    lock: 'Lock',
    locked: 'Locked',
    swap: 'Swap item',
    remove: 'Remove',
    approve: 'Approve',
    notConnected: 'Not connected yet: S3-API-14',
    lockedNoSwap: 'Unlock it to swap it.',
    lockSwapUnconnected: (item) =>
      `Lock and swap are not connected yet: the API has no route that writes either. They arrive with ${item}.`,
    swapTitle: (ordinal) => `Swap Q${ordinal}`,
    swapLead: 'A bank question to take its place, in the same position on the paper. The one it replaces is kept on record.',
    swapConfirm: 'Swap it in',
    submit: 'Send for HOD sign-off',
    awaitingHod: 'With the HOD for sign-off.',
    signOff: 'Sign off and seal',
    signOffLead: 'Your name goes on the paper and it is sealed until the date below. No edits after sign-off without a new version.',
    sealedUntil: 'Sealed until',
    sealedHint: 'The exam date. The paper may be shown after it.',
    gateUnconfirmed: (n) => `${n} question${n === 1 ? '' : 's'} a model drafted and nobody confirmed`,
    gateUnapproved: (n) => `${n} bank question${n === 1 ? '' : 's'} not yet approved`,
    gateMarks: (gap) => (gap > 0 ? `${gap} marks short of the blueprint` : `${-gap} marks over the blueprint`),
    returnPaper: 'Return with a reason',
    returnLead: 'The paper goes back to its author as a draft. Say what needs to change.',
    reason: 'Reason',
    cancel: 'Cancel',
    sealed: (by, until) => `Signed off by ${by} and sealed until ${until}. Its questions cannot change.`,
    inReview: 'With the HOD for sign-off. Its questions change only if it is returned.',
    withdrawn: 'Withdrawn. A new version of this set replaces it.',
    mixTitle: 'Difficulty mix',
    chaptersTitle: 'Chapter weightage',
    wanted: (target) => `${target}% wanted`,
    gotOf: (actual, target) => `${actual}% of ${target}%`,
    unknownMarks: (marks) => `${marks} marks have no difficulty on record and are not counted.`,
    outputsTitle: 'Outputs',
    outputSets: (sets) => (sets.length ? `Sets ${sets.join('/')}` : 'Sets A/B/C'),
    outputs: ['Question paper PDF', 'Answer key', 'Online test', 'Per-student practice'],
    outputsNote: 'Produced from a signed-off paper. Only the sets exist yet; the rest are not built.',
    offlineWrite: 'You are offline. Nothing was sent; the paper is unchanged.',
    refused: (why) => `Not done. ${why}`,
    refusedPermission: 'Not done: your role does not reach this paper.',
    refusedPlain: 'Not done. Nothing was changed — try again.',
  },
};

const hi: Strings = {
  formDialogs: {
    raiseTicket: 'सहायता डेस्क को बताएं कि आपको क्या चाहिए। कोई व्यक्ति इसे पढ़कर इसी थ्रेड में उत्तर देगा।',
    ticketThread: 'इस टिकट की बातचीत। आपका उत्तर सहायता डेस्क को जाता है।',
    gstCampus: 'वह पंजीकरण जिसके अंतर्गत यह परिसर चालान बनाता है। खाली छोड़ने पर विद्यालय का अपना उपयोग होगा।',
    calendarEntry: 'तारीखें, प्रकार या टिप्पणी बदलें। अभिभावक और स्टाफ को बदलाव कैलेंडर में दिखेगा।',
    alumniDonation: 'प्राप्त दान दर्ज करें। सहेजते ही इसकी रसीद जारी हो जाती है।',
    alumniCampaign: 'दानदाताओं के लिए एक निधि अभियान शुरू करें।',
    alumniRefund: 'इस दान को वापस करें। कारण रसीद के साथ रखा जाता है।',
    alumniRegistration: 'ट्रस्ट का 80G पंजीकरण, जो हर दान रसीद पर छपता है।',
    alumniAlumnus: 'किसी पूर्व छात्र को रजिस्टर में जोड़ें। संपर्क केवल सहमति से होता है।',
    alumniGiveBack: 'लिखें कि इस पूर्व छात्र ने कैसे योगदान दिया: व्याख्यान, मार्गदर्शन, इंटर्नशिप।',
    appraisalOpen: 'एक शिक्षक के लिए मूल्यांकन चक्र खोलें और बताएं कि उनका मूल्यांकन कौन करेगा।',
    hostelBlock: 'छात्रावास का ब्लॉक जोड़ें, फिर उसमें कमरे और बिस्तर जोड़ें।',
    maintenanceRaise: 'किसी कमरे या स्थान की खराबी दर्ज करें। ज़रूरी हो तो उसे अत्यावश्यक या कमरा बंद करने वाला चिह्नित करें।',
    spaceAdd: 'बुक किया जा सकने वाला कमरा या हॉल जोड़ें।',
    spaceBook: 'तारीख और समय के लिए कोई स्थान आरक्षित करें। टकराव होने पर अस्वीकार हो जाएगा।',
    campusAdd: 'इस विद्यालय में परिसर जोड़ें। उसकी अपनी फीस, कक्षाएं और स्टाफ बाद में तय होते हैं।',
    paperEdit: 'इस वाहन के कागज़ात बदलें। समाप्ति की तारीखों से याद दिलाने वाले संदेश चलते हैं।',
    transportRoute: 'मार्ग जोड़ें और उसे वाहन और पड़ाव दें।',
    transportVehicle: 'पंजीकरण और सीटों के साथ वाहन जोड़ें।',
    transportCrew: 'दल में चालक या सहायक जोड़ें।',
    parentAccessGrant: 'किसी अभिभावक को इस विद्यार्थी के रिकॉर्ड की पहुंच दें।',
    doubtsGroup: 'किसी कक्षा या विषय के लिए चर्चा समूह शुरू करें।',
    courseNew: 'नया पाठ्यक्रम शुरू करें। बनने के बाद उसमें पाठ जोड़ें।',
  },
  vendorReview: vendorReviewHi,
  promote: promoteHi,
  kits: kitsHi,
  examPlanner: plannerHi,
  markEntry: markEntryHi,
  assessmentSchemes: assessmentSchemesHi,
  internal: internalHi,
  readingReview: readingReviewHi,
  handout: handoutHi,
  profile: profileHi,
  careers: careersHi,
  careersOversight: careersOversightHi,
  signIn: {
    title: 'साइन इन करें',
    lead: 'आपका कैंपस, जुड़ा हुआ। Campus OS खोलने के लिए अपने खाते का इस्तेमाल करें।',
    console: 'स्कूल कंसोल',
    pitch: 'विद्यार्थियों, स्टाफ़ और प्रशासकों के लिए पूरा कैंपस प्रबंधन सिस्टम।',
    welcomeTo: 'आपका स्वागत है',
    features: {
      students: { title: 'विद्यार्थी प्रबंधन', text: 'प्रवेश, उपस्थिति और बहुत कुछ' },
      academics: { title: 'शैक्षणिक प्रबंधन', text: 'कक्षाएँ, गृहकार्य और परीक्षाएँ' },
      reports: { title: 'रिपोर्ट और विश्लेषण', text: 'तुरंत जानकारी' },
      ai: { title: 'AI सहायता', text: 'समय बचाएँ, बेहतर काम करें' },
    },
    emailHint: 'अपना ईमेल लिखें',
    passwordHint: 'अपना पासवर्ड लिखें',
    remember: 'मुझे याद रखें',
    forgot: 'पासवर्ड भूल गए?',
    ssoGoogle: 'Google से जारी रखें',
    points: {
      one: {
        lead: 'सब एक जगह।',
        text: 'प्रवेश, उपस्थिति, गृहकार्य, परीक्षाएँ और फ़ीस — हर कैंपस के लिए।',
      },
      two: {
        lead: 'बिना नेटवर्क के भी चलता है।',
        text: 'गलियारे में ली गई हाज़िरी नेटवर्क मिलते ही अपने आप पहुँच जाती है।',
      },
      three: {
        lead: 'कुछ भी छिपकर नहीं होता।',
        text: 'हर बदलाव उसे करने वाले के नाम के साथ दर्ज होता है।',
      },
    },
    school: 'स्कूल',
    schoolHint: '.campus-os.example से पहले वाला हिस्सा',
    email: 'ईमेल',
    password: 'पासवर्ड',
    signIn: 'साइन इन करें',
    signingIn: 'साइन इन हो रहा है',
    waysLabel: 'आप कैसे साइन इन करेंगे?',
    wayPassword: 'पासवर्ड से',
    wayCode: 'फ़ोन पर आए कोड से',
    showPassword: 'पासवर्ड दिखाएँ',
    hidePassword: 'पासवर्ड छिपाएँ',
    phone: 'मोबाइल नंबर',
    needPhone: 'कौन सा नंबर? वही जो स्कूल के पास दर्ज है।',
    sendCode: 'मुझे कोड भेजें',
    code: 'हमने जो छह अंक भेजे हैं',
    codeSent: 'भेज दिया गया। यह पाँच मिनट तक चलेगा।',
    codeLate: 'एक मिनट में कुछ न आए? स्कूल का नाम और नंबर जाँचें, फिर दोबारा माँगें।',
    verify: 'आगे बढ़ें',
    ssoTitle: 'या अपने स्कूल खाते से',
    googleFailed: 'Google साइन-इन शुरू नहीं हो सका। फिर कोशिश करें, या पासवर्ड से साइन इन करें।',
    googleNotHere: 'यह Google खाता स्कूल के रिकॉर्ड में नहीं है। स्कूल ऑफ़िस से अपना ईमेल जुड़वाएँ।',
    languageLabel: 'भाषा',
    wrongDetails: 'यह स्कूल, ईमेल और पासवर्ड आपस में मेल नहीं खाते। और कुछ गलत नहीं है।',
    wrongCode: 'यह कोड मेल नहीं खाता। पाँच मिनट से ज़्यादा हो गए हों तो नया कोड माँगें।',
    unreachable: 'यहाँ से Campus OS तक नहीं पहुँच पा रहे हैं। आपकी जानकारी भेजी नहीं गई है।',
    ourFault: 'हमारी तरफ़ से कुछ जवाब नहीं आया। आपकी जानकारी भेजी नहीं गई — थोड़ी देर में फिर कोशिश करें।',
    tooManyCodes: 'उस नंबर पर पहले ही कई कोड भेजे जा चुके हैं। कुछ मिनट रुककर दोबारा माँगें।',
    noAccess: 'जानकारी सही है, पर इस लॉगिन से कंसोल नहीं खुलता। अपने स्कूल कार्यालय से अपनी भूमिका जुड़वाएँ।',
    needSchool: 'कौन सा स्कूल? अपने वेब पते से नाम लिखें।',
    offline: 'इस डिवाइस पर कनेक्शन नहीं है। साइन इन के लिए कनेक्शन चाहिए; आपने जो लिखा है वह स्क्रीन पर बना रहेगा।',
    help: 'पासवर्ड भूल गए? आपका स्कूल कार्यालय उसे बदल सकता है — हम नहीं।',
    resuming: 'आपको वापस साइन इन किया जा रहा है',
    opening: 'आपका कंसोल खुल रहा है',
    contextFailed: 'आपका स्कूल लोड नहीं हो सका',
    contextFailedLead:
      'आप साइन इन हैं; हमारी तरफ़ से कुछ जवाब नहीं आया। कुछ भी बदला नहीं गया है।',
    tryAgain: 'फिर कोशिश करें',
    sessionEnded: 'आपका सत्र समाप्त हो गया है',
    sessionEndedLead:
      'सुरक्षा के लिए, कंसोल कुछ समय बाद आपको साइन आउट कर देता है। फिर से साइन इन करें और आप सीधे वहीं लौट आएँगे जहाँ आप थे।',
    platformElsewhere: (address) => `प्लेटफ़ॉर्म टीम अपने पते पर साइन इन करती है: ${address}`,
    platform: {
      badge: 'प्लेटफ़ॉर्म टीम',
      title: 'टीम साइन इन',
      lead: 'Campus OS चलाने वाली टीम के लिए। स्कूल, विक्रेता और रचनाकार यहाँ साइन इन नहीं करते।',
      wrongDetails: 'यह ईमेल और पासवर्ड आपस में मेल नहीं खाते। और कुछ गलत नहीं है।',
      googleNotHere: 'यह Google खाता प्लेटफ़ॉर्म टीम में नहीं है। किसी प्लेटफ़ॉर्म एडमिन से आपको आमंत्रित करने को कहें।',
      noAccess: 'ये विवरण सही हैं, पर इस खाते के पास कोई प्लेटफ़ॉर्म भूमिका नहीं है। किसी प्लेटफ़ॉर्म एडमिन से भूमिका देने को कहें।',
      help: 'पासवर्ड भूल गए? किसी प्लेटफ़ॉर्म एडमिन से इसे रीसेट करने को कहें।',
      schoolStaff: 'स्कूल में काम करते हैं?',
      schoolStaffLink: 'स्कूल के साइन इन पर जाएँ',
      opening: 'प्लेटफ़ॉर्म कंसोल खुल रहा है',
      eyebrow: 'प्लेटफ़ॉर्म कंसोल',
      headline: 'हर स्कूल,',
      headlineAccent: 'एक नियंत्रण कक्ष।',
      pitch: 'स्कूल खोलें, उनकी योजनाएँ और मॉड्यूल तय करें, मार्केटप्लेस का हिसाब करें और हर परिसर को सुरक्षित रखें।',
      features: {
        schools: { title: 'स्कूल और योजनाएँ', text: 'स्कूल खोलें, उसके मॉड्यूल चुनें, उसका ट्रायल देखें।' },
        money: { title: 'मार्केटप्लेस और भुगतान', text: 'विक्रेता, रचनाकार, कमीशन और सेटलमेंट।' },
        safety: { title: 'सुरक्षा और सहायता', text: 'साइन-इन अलर्ट, डेटा अनुरोध और स्कूलों की मदद।' },
      },
      restricted: 'केवल Campus OS प्लेटफ़ॉर्म टीम के लिए। यहाँ के साइन-इन की निगरानी होती है।',
      or: 'या',
    },
    twoFactor: {
      enrolTitle: 'अपना खाता सुरक्षित करें',
      enrolLead: 'प्लेटफ़ॉर्म खाते से हर स्कूल तक पहुँचा जा सकता है, इसलिए एक दूसरा चरण ज़रूरी है। इसे Google Authenticator जैसे ऑथेंटिकेटर ऐप से स्कैन करें, फिर दिखाया गया कोड डालें।',
      enterTitle: 'अपना कोड डालें',
      enterLead: 'अपना ऑथेंटिकेटर ऐप खोलें और Campus OS के लिए दिखाए गए छह अंक डालें।',
      qrLabel: 'ऑथेंटिकेटर ऐप से स्कैन करने का QR कोड',
      manual: 'स्कैन नहीं हो रहा? इसे ऐप में टाइप करें:',
      codeLabel: 'छह अंकों का कोड',
      codeOrRecovery: 'छह अंकों का कोड या रिकवरी कोड',
      needCode: 'पहले कोड डालें।',
      wrong: 'यह कोड सही नहीं है। अपने फ़ोन का समय जाँचें और अगला कोड आज़माएँ।',
      expired: 'यह साइन-इन समाप्त हो गया है। वापस जाकर फिर से साइन इन करें।',
      failed: 'यह नहीं हो सका और कुछ नहीं बदला। फिर कोशिश करें।',
      setupFailed: 'सेटअप शुरू नहीं हो सका। वापस जाकर फिर से साइन इन करें।',
      submit: 'जारी रखें',
      back: 'साइन इन पर वापस जाएँ',
      savedTitle: 'अपने रिकवरी कोड सहेजें',
      savedLead: 'फ़ोन खो जाने पर इनमें से हर कोड एक बार साइन इन कराता है। ये दोबारा नहीं दिखेंगे, इसलिए इन्हें सुरक्षित रखें।',
      copy: 'कोड कॉपी करें',
      copied: 'कॉपी हो गया',
      savedDone: 'मैंने इन्हें सहेज लिया',
    },
  },
  shell: {
    campus: 'कैंपस',
    allCampuses: 'सभी कैंपस',
    term: 'सत्र',
    noTerms: 'अभी कोई सत्र नहीं',
    changeContext: (campus, term) => `कैंपस: ${campus}। सत्र: ${term}। बदलें`,
    signOut: 'साइन आउट',
    password: {
      menu: 'पासवर्ड बदलें',
      title: 'अपना पासवर्ड बदलें',
      lead: 'नया पासवर्ड चुनें। आप यहाँ साइन इन रहेंगे; बाकी हर डिवाइस से साइन आउट हो जाएगा।',
      current: 'मौजूदा पासवर्ड',
      currentHint: 'यदि आपने कभी पासवर्ड नहीं बनाया है तो खाली छोड़ें।',
      next: 'नया पासवर्ड',
      nextHint: 'कम से कम 10 अक्षर।',
      confirm: 'नया पासवर्ड फिर से लिखें',
      save: 'पासवर्ड बदलें',
      saving: 'बदल रहे हैं...',
      cancel: 'रद्द करें',
      done: 'हो गया',
      changed: 'पासवर्ड बदल गया। बाकी डिवाइस साइन आउट हो गए हैं।',
      errors: {
        too_short: 'नए पासवर्ड में कम से कम 10 अक्षर होने चाहिए।',
        mismatch: 'दोनों नए पासवर्ड एक जैसे नहीं हैं।',
        same: 'नया पासवर्ड मौजूदा पासवर्ड से अलग होना चाहिए।',
        wrong_current: 'मौजूदा पासवर्ड सही नहीं है।',
        offline: 'आप ऑफ़लाइन हैं। आपका पासवर्ड नहीं बदला।',
        generic: 'यह नहीं हो सका और आपका पासवर्ड नहीं बदला। फिर कोशिश करें।',
      },
    },
    language: 'भाषा',
    noRole: 'कोई भूमिका नहीं',
    awaiting: (count) => `${count} आपकी प्रतीक्षा में`,
    sections: 'खंड',
    leaveSupport: 'यह स्कूल छोड़ें',
    supportBand: (school) => `सहायता सत्र — आप ${school} के अंदर हैं, और आपका हर कार्य उनके ऑडिट रिकॉर्ड में दर्ज है।`,
    searchMenu: 'मेन्यू खोजें...',
    searchNone: 'मेन्यू में कुछ नहीं मिला।',
    theme: 'थीम',
    themeSystem: 'सिस्टम',
    themeLight: 'उजला',
    themeDark: 'गहरा',
    account: (name) => `${name} — खाता और साइन आउट`,
  },
  nav: {
    pillars: {
      Today: 'आज',
      People: 'लोग',
      Academics: 'शिक्षा',
      Money: 'धन',
      Operations: 'संचालन',
      Group: 'समूह',
      Governance: 'प्रशासन',
      Platform: 'प्लेटफ़ॉर्म',
      Schools: 'स्कूल',
      Revenue: 'राजस्व',
      Support: 'सहायता',
      System: 'सिस्टम',
      Marketplace: 'मार्केटप्लेस',
      'Learn marketplace': 'लर्न मार्केटप्लेस',
    },
    items: {
      Admissions: 'प्रवेश',
      'Staff & payroll': 'स्टाफ़ और वेतन',
      Certificates: 'प्रमाणपत्र',
      'Academic settings': 'शैक्षणिक सेटिंग्स',
      Support: 'सहायता',
      Settings: 'सेटिंग्स',
      'Board templates': 'बोर्ड टेम्पलेट',
      'Adoption health': 'उपयोग की स्थिति',
      NPS: 'एनपीएस',
      'Sales pipeline': 'बिक्री पाइपलाइन',
      'Support desk': 'सहायता डेस्क',
      'Sellers and pricing': 'विक्रेता और मूल्य',
      'Seller reviews': 'विक्रेता समीक्षा',
      'Shorts review': 'शॉर्ट्स समीक्षा',
      'Reviews & doubts': 'समीक्षाएँ और शंकाएँ',
      'Reported courses': 'रिपोर्ट किए गए पाठ्यक्रम',
      'Creator payouts': 'क्रिएटर भुगतान',
      Marketplace: 'मार्केटप्लेस',
      Dashboard: 'डैशबोर्ड',
      Students: 'विद्यार्थी',
      Attendance: 'उपस्थिति',
      'AI readings to review': 'जाँच के लिए AI आकलन',
      Exams: 'परीक्षाएँ',
      Learning: 'अध्ययन',
      'Doubts & groups': 'शंकाएँ और समूह',
      Courses: 'पाठ्यक्रम',
      'Author courses': 'पाठ्यक्रम बनाएँ',
      'Fee structure': 'शुल्क संरचना',
      Invoices: 'बिल',
      'GST registration': 'जीएसटी पंजीकरण',
      'School calendar': 'विद्यालय कैलेंडर',
      Events: 'कार्यक्रम',
      Timetable: 'समय-सारणी',
      Library: 'पुस्तकालय',
      Inventory: 'इन्वेंटरी',
      'Facilities & hostel': 'सुविधाएँ और छात्रावास',
      'Alumni & donations': 'पूर्व छात्र और दान',
      Consent: 'सहमति',
      'Fee risk': 'फ़ीस जोखिम',
      Benchmarking: 'समूह तुलना',
      'Consolidated finance': 'समेकित वित्त',
      'Teacher appraisal': 'शिक्षक मूल्यांकन',
      Transport: 'परिवहन',
      'Roles & permissions': 'भूमिकाएँ और अनुमतियाँ',
      'People & access': 'लोग और पहुँच',
      Schools: 'स्कूल',
      Plans: 'योजनाएँ',
      'Course reviews': 'पाठ्यक्रम समीक्षा',
      'Network commission': 'नेटवर्क कमीशन',
      'Refund disputes': 'धनवापसी विवाद',
      'Careers oversight': 'करियर निगरानी',
      Creators: 'क्रिएटर',
      'White-label brands': 'व्हाइट-लेबल ब्रांड',
      'Claude add-on': 'Claude ऐड-ऑन',
      'Claude add-on switch': 'Claude ऐड-ऑन स्विच',
      'Claude usage': 'Claude उपयोग',
      Home: 'होम',
      'Audit trail': 'ऑडिट ट्रेल',
      'Platform team': 'प्लेटफ़ॉर्म टीम',
      Announcements: 'घोषणाएँ',
      Integrations: 'इंटीग्रेशन',
      Billing: 'बिलिंग',
      'Feature flags': 'फ़ीचर फ़्लैग',
      'Data requests': 'डेटा अनुरोध',
      'Support response times': 'सहायता प्रतिक्रिया समय',
      'Overdue follow-up': 'बकाया अनुवर्ती',
      'Find a person': 'व्यक्ति खोजें',
      'Message usage': 'संदेश उपयोग',
      'Import centre': 'आयात केंद्र',
      'Year rollover': 'वर्ष परिवर्तन',
      'Promote a class': 'कक्षा को आगे बढ़ाएँ',
      Careers: 'करियर',
      Renewals: 'नवीनीकरण',
      Onboarding: 'ऑनबोर्डिंग',
      'App versions': 'ऐप संस्करण',
      Campuses: 'कैंपस',
      Modules: 'मॉड्यूल',
      Quotes: 'कोटेशन',
      'System health': 'सिस्टम स्वास्थ्य',
    },
  },
  states: {
    loading: 'लोड हो रहा है',
    retry: 'फिर कोशिश करें',
    askAdmin: 'अपने स्कूल एडमिन से कहें',
    cannotOpen: (module) => `आप ${module} नहीं खोल सकते`,
    noRoleHeld: 'कोई भूमिका नहीं',
    signedInAs: (roles) => `आप ${roles} के रूप में साइन इन हैं, और यह उसका हिस्सा नहीं है।`,
    schoolDecides: 'यह आपका स्कूल तय करता है, हम नहीं — उनसे कहें, वे आज ही बदल सकते हैं।',
    wroteNothing: 'कुछ भी सहेजा नहीं गया। दोबारा कोशिश करना सुरक्षित है।',
    wrotePartial: 'इसका कुछ हिस्सा सहेजा गया। दोबारा कोशिश करने से पहले जाँच लें।',
    wroteUnknown: 'हम बता नहीं सकते कि यह सहेजा गया या नहीं। दोबारा कोशिश करने से पहले जाँच लें।',
    copyTrace: 'कॉपी करें',
    copied: 'कॉपी हो गया',
    reference: 'संदर्भ',
    goHome: 'डैशबोर्ड पर जाएँ',
    offline: (at) => `ऑफ़लाइन। ${at} तक का दिखा रहे हैं।`,
    offlineQueued: (count) =>
      count === 1
        ? '1 बदलाव इस डिवाइस पर सहेजा है और वापस आने पर भेजा जाएगा।'
        : `${count} बदलाव इस डिवाइस पर सहेजे हैं और वापस आने पर भेजे जाएँगे।`,
    offlineNothing: 'अब आप जो भी करेंगे वह यहीं सहेजा जाएगा और वापस आने पर भेजा जाएगा।',
    importFrom: 'स्प्रेडशीट से आयात करें',
  },
  look: {
    colourTheme: 'रंग थीम',
    colourThemeLead: 'केवल आपके लिए। बाकी सब विद्यालय का रंग देखते रहेंगे।',
    followSchool: (name) => `विद्यालय का रंग (${name})`,
    accents: {
      navy: 'नेवी',
      indigo: 'इंडिगो',
      teal: 'टील',
      emerald: 'हरा',
      violet: 'बैंगनी',
      plum: 'प्लम',
      amber: 'एम्बर',
      slate: 'स्लेट',
    },
    unavailable: 'उपलब्ध नहीं',
    unavailableNote: 'अभी मापा नहीं गया',
    notifications: 'सूचनाएँ',
    notificationsWaiting: (count) =>
      count === 1 ? '1 मंज़ूरी आपकी प्रतीक्षा में' : `${count} मंज़ूरियाँ आपकी प्रतीक्षा में`,
    notificationsNone: 'आपकी प्रतीक्षा में कुछ नहीं',
    notificationsUnknown: 'सूचनाएँ जाँची नहीं जा सकीं',
    noticesUnread: (count) => `${count} अपठित सूचनाएँ`,
    noticesMarkAll: 'सभी पढ़ी हुई करें',
    noticesCaughtUp: 'आप सब देख चुके हैं',
    noticesFailed: 'सूचनाएँ लोड नहीं हो सकीं।',
    noticesRetry: 'फिर कोशिश करें',
    noticesLoading: 'सूचनाएँ लोड हो रही हैं',
    noticesUnreadMark: 'अपठित',
    noticesNotMarked: 'इसे पढ़ा हुआ नहीं किया जा सका। यह अपठित रहेगी।',
    noticesHealthDown: 'स्वास्थ्य जाँचें बंद हैं',
    noticesAgo: (minutes) =>
      minutes < 1 ? 'अभी' : minutes < 60 ? `${minutes} मिनट पहले` : minutes < 1440 ? `${Math.floor(minutes / 60)} घंटे पहले` : `${Math.floor(minutes / 1440)} दिन पहले`,
    nothingToChart: 'दिखाने के लिए अभी कुछ नहीं',
    total: 'कुल',
    viewAll: 'सभी देखें',
    isNew: 'नया',
    noNotices: 'अभी कोई सूचना नहीं',
    noEvents: 'आगे कुछ नहीं है',
    rowActions: 'कार्रवाई',
    percentOf: (part, whole) => `${whole} में से ${part}`,
  },
  students: {
    title: 'विद्यार्थी रिकॉर्ड',
    search: 'नाम या प्रवेश संख्या खोजें',
    classFilter: 'कक्षा',
    allClasses: 'सभी कक्षाएँ',
    sectionFilter: 'अनुभाग',
    allSections: 'सभी अनुभाग',
    view: 'दृश्य',
    viewTable: 'तालिका',
    viewGrid: 'कार्ड',
    colStudent: 'विद्यार्थी',
    colClass: 'कक्षा',
    colStatus: 'स्थिति',
    colActions: 'कार्रवाई',
    viewProfile: 'प्रोफ़ाइल देखें',
    notPlaced: 'अभी कक्षा नहीं मिली',
    edit: 'संपादित करें',
    deleteFor: (name) => `${name} को हटाएँ`,
    deleteTitle: (name) => `${name} को हटाएँ?`,
    deleteBody: (admissionNo) =>
      `प्रवेश संख्या ${admissionNo}। यह भूल से बनी प्रविष्टि हटाने के लिए है। जिस विद्यार्थी की उपस्थिति, शुल्क या अंक दर्ज हैं, उसे हटाया नहीं जा सकता - उसे निकाला हुआ (Withdrawn) चिह्नित करें।`,
    deleteReason: 'यह प्रविष्टि क्यों हटाई जा रही है?',
    deleteConfirm: 'विद्यार्थी हटाएँ',
    deleting: 'हटाया जा रहा है…',
    deleted: (name) => `${name} को हटा दिया गया।`,
    deleteForbidden: 'आपकी भूमिका विद्यार्थी रिकॉर्ड पढ़ सकती है, बदल नहीं सकती।',
    deleteFailed: 'यह नहीं हो सका। कुछ भी नहीं हटाया गया; फिर कोशिश करें।',
    historyTitle: 'इस विद्यार्थी के रिकॉर्ड मौजूद हैं, इसलिए इसे हटाया नहीं जा सकता:',
    historyLine: (count, kind) => `${count} ${kind}`,
    historyKinds: {
      'attendance marks': 'उपस्थिति दर्ज',
      'exam marks': 'परीक्षा के अंक',
      invoices: 'शुल्क बिल',
      'payment mandates': 'भुगतान आदेश',
      certificates: 'प्रमाणपत्र',
      'admission applications': 'प्रवेश आवेदन',
      'homework submissions': 'गृहकार्य जमा',
      'practice sets': 'अभ्यास सेट',
      'practice attempts': 'अभ्यास प्रयास',
      'answer sheet scans': 'उत्तर-पुस्तिका स्कैन',
      'answer sheet scan purge records': 'स्कैन हटाने के रिकॉर्ड',
      'library loans': 'पुस्तकालय से ली गई पुस्तकें',
      'hostel stays': 'छात्रावास निवास',
      'consent records': 'सहमति रिकॉर्ड',
      'alumni records': 'पूर्व-छात्र रिकॉर्ड',
      'data requests': 'डेटा अनुरोध',
      'transport boardings': 'बस में चढ़ने के रिकॉर्ड',
      'transport not-riding notices': 'बस न लेने की सूचनाएँ',
      'transport stop changes': 'बस स्टॉप बदलाव',
      'course enrolments': 'कोर्स नामांकन',
      'course access': 'कोर्स पहुँच',
      'lesson progress': 'पाठ की प्रगति',
      'learning days': 'सीखने के दिन',
      'course orders': 'कोर्स ऑर्डर',
      'store orders': 'स्टोर ऑर्डर',
      'family app links': 'परिवार के ऐप लिंक',
      'family link codes': 'परिवार लिंक कोड',
      'chat seats': 'चैट सदस्यताएँ',
    },
    withdrawInstead: 'इसके बजाय निकाला हुआ चिह्नित करें',
    addTitle: 'विद्यार्थी को प्रवेश दें',
    editTitle: 'यह रिकॉर्ड ठीक करें',
    addLead: 'प्रवेश प्रक्रिया के साथ-साथ रजिस्टर। जो विद्यालय अभी जुड़ा है, उसके पास नामावली पहले से होती है।',
    editLead: 'जिन्हें आप नहीं बदलेंगे, वे वैसे ही रहेंगे।',
    changePhoto: 'फ़ोटो बदलें',
    addPhoto: 'फ़ोटो जोड़ें',
    editStudent: (name) => `${name} को संपादित करें`,
    fieldName: 'पूरा नाम',
    fieldAdmissionNo: 'प्रवेश संख्या',
    admissionHint: 'आपके विद्यालय की अपनी संख्या। बाद में बदली नहीं जा सकती।',
    fieldBranch: 'परिसर',
    fieldDob: 'जन्म तिथि',
    fieldGender: 'लिंग',
    chooseGender: 'चुनें',
    genderMale: 'पुरुष',
    genderFemale: 'महिला',
    fieldSection: 'कक्षा और अनुभाग',
    sectionHint: 'जिस विद्यार्थी को कक्षा नहीं मिली, उसके लिए खाली छोड़ें।',
    fieldStatus: 'स्थिति',
    statusHint: 'विद्यालय छोड़ने पर भी रिकॉर्ड बना रहता है। कुछ भी मिटाया नहीं जाता।',
    fieldPhoto: 'फ़ोटो',
    photoHint: 'JPEG, PNG या WebP, अधिकतम 2 MB।',
    photoFailed: 'रिकॉर्ड सहेजा गया, पर फ़ोटो अपलोड नहीं हुई।',
    fieldMedical: 'चिकित्सा टिप्पणियाँ',
    fieldCounsellor: 'परामर्शदाता टिप्पणियाँ',
    withheldFromYou: (fields) => `आपकी भूमिका में ${fields} शामिल नहीं है, इसलिए यहाँ नहीं दिखाया गया।`,
    formSectionsLabel: 'रिकॉर्ड के भाग',
    formSections: {
      personal: 'व्यक्तिगत',
      contact: 'संपर्क',
      health: 'स्वास्थ्य',
      ids: 'पहचान संख्याएँ',
      background: 'पृष्ठभूमि',
    },
    sectionHasError: 'यहाँ कुछ सुधारना है',
    detailField: {
      addressLine: 'पता',
      city: 'शहर या कस्बा',
      state: 'राज्य',
      pinCode: 'पिन कोड',
      emergencyContactName: 'आपातकालीन संपर्क',
      emergencyContactPhone: 'आपातकालीन संपर्क फ़ोन',
      bloodGroup: 'रक्त समूह',
      allergies: 'एलर्जी',
      aadhaar: 'आधार संख्या',
      apaarId: 'APAAR आईडी',
      pen: 'PEN (UDISE+)',
      rollNumber: 'अनुक्रमांक',
      religion: 'धर्म',
      socialCategory: 'सामाजिक वर्ग',
      motherTongue: 'मातृभाषा',
      nationality: 'राष्ट्रीयता',
      previousSchool: 'पिछला विद्यालय',
    },
    detailProblem: {
      pin: 'पिन कोड छह अंकों का होता है और 0 से शुरू नहीं होता।',
      phone: 'भारतीय फ़ोन नंबर दें: दस अंक, +91 के साथ या बिना।',
      aadhaar: 'यह आधार संख्या नहीं है: बारह अंक होते हैं, और अंतिम जाँच अंक इससे मेल नहीं खाता। कार्ड से फिर से लिखें।',
      apaar: 'APAAR आईडी बारह अंकों की होती है।',
      category: 'सामान्य, OBC, SC, ST या EWS में से चुनें।',
      tooLong: 'यह इस खाने की सीमा से लंबा है।',
    },
    socialCategories: { General: 'सामान्य', OBC: 'OBC', SC: 'SC', ST: 'ST', EWS: 'EWS' },
    pinHint: 'छह अंक, जैसे 600040।',
    phoneHint: 'दस अंक; +91 अपने आप जुड़ जाता है।',
    aadhaarHint: 'कार्ड से पूरे बारह अंक।',
    chooseOne: 'चुनें',
    hiddenFromRole: 'आपकी भूमिका से छिपा हुआ',
    aadhaarMaskedNote: 'आपकी भूमिका को केवल अंतिम चार अंक दिखते हैं, और आप इसे बदल नहीं सकते।',
    nameRequired: 'विद्यार्थी का नाम दें।',
    admissionRequired: 'प्रवेश संख्या दें।',
    statuses: {
      enrolled: 'नामांकित',
      suspended: 'निलंबित',
      withdrawn: 'नाम वापस',
      alumni: 'पूर्व छात्र',
    },
    admit: 'प्रवेश दें',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है…',
    cancel: 'रद्द करें',
    saveFailed: 'यह सहेजा नहीं जा सका।',
    counted: (from, to, total) => `${total} में से ${from}–${to} · पंक्ति पर क्लिक कर प्रोफ़ाइल खोलें`,
    countedAll: (total) => `${total} · पंक्ति पर क्लिक कर प्रोफ़ाइल खोलें`,
    loadingRoll: 'सूची लोड हो रही है',
    nothingToShow: 'दिखाने को कुछ नहीं',
    noMatch: (query) => `“${query}” से कोई विद्यार्थी नहीं मिला।`,
    noneInClass: 'उस कक्षा में कोई विद्यार्थी नहीं।',
    clearSearch: 'खोज हटाएँ',
    emptyRoll: 'अभी सूची में कोई विद्यार्थी नहीं',
    emptyRollNote:
      'स्प्रेडशीट की हर पंक्ति में प्रवेश संख्या और नाम होना चाहिए। कक्षा और अनुभाग आपके विद्यालय के अपने नामों से मिलाए जाते हैं।',
    addStudent: 'विद्यार्थी जोड़ें',
    importShort: 'आयात',
    importTitle: 'स्प्रेडशीट से विद्यार्थी आयात करें',
    importLead:
      'जब तक आप देख न लें कि क्या होगा, कुछ भी सहेजा नहीं जाता। नीचे की जाँच असली आयात ही है, जिसे चलाकर वापस लौटा दिया जाता है।',
    importDoneLead: 'वे सूची में आ गए हैं।',
    importDrop: 'फ़ाइल यहाँ छोड़ें',
    importFormats:
      'CSV या टैब से अलग की गई फ़ाइल। Excel फ़ाइल हो तो File → Save As से CSV चुनें — .xlsx पढ़ने वाला पुस्तकालय इस पन्ने पर उसके लाभ से कहीं अधिक भार डालेगा।',
    photoResizing: 'आकार बदला जा रहा है…',
    photoResized: (from, to) => `अपलोड के लिए छोटा किया — ${from} → ${to}`,
    photoTooBig:
      'रिकॉर्ड सहेजा गया। फ़ोटो छोटा करने के बाद भी बहुत बड़ी है — 5 MB से कम की कोई फ़ोटो लें।',
    photoWrongType: 'रिकॉर्ड सहेजा गया। वह फ़ाइल JPEG, PNG या WebP नहीं है, इसलिए अपलोड नहीं हुई।',
    photoNotAllowed: 'रिकॉर्ड सहेजा गया। आपकी भूमिका विद्यार्थी की फ़ोटो नहीं बदल सकती।',
    openNotAllowed:
      'यह विद्यार्थी आपकी भूमिका के अनुभागों से बाहर है, इसलिए उनका रिकॉर्ड यहाँ नहीं खुल सकता।',
    openFailed: 'वह रिकॉर्ड खुल नहीं सका। फिर से प्रयास करें।',
    importChoose: 'फ़ाइल चुनें',
    importTemplate: 'नमूना फ़ाइल लें',
    importNoClasses:
      'नमूने में कक्षा और अनुभाग खाली हैं, क्योंकि इस विद्यालय में अभी कोई कक्षा नहीं है। विद्यार्थी अभी भी आयात किए जा सकते हैं और बाद में रखे जा सकते हैं, या पहले शैक्षणिक सेटिंग्स में कक्षाएँ जोड़ें।',
    importEmpty: 'उस फ़ाइल में कोई पंक्ति नहीं है।',
    importUnreadable: 'वह फ़ाइल पाठ के रूप में पढ़ी नहीं जा सकी।',
    importFailed: 'आयात जाँचा नहीं जा सका।',
    importRowCount: (n) => (n === 1 ? '1 पंक्ति' : `${n} पंक्तियाँ`),
    importColumn: 'आपकी फ़ाइल का स्तंभ',
    importFirstValue: 'पहला मान',
    importIsA: 'यह है',
    importIgnore: 'इस स्तंभ को छोड़ें',
    importNeedsBoth: 'आगे बढ़ने के लिए प्रवेश संख्या और नाम के स्तंभ चुनें।',
    importField: {
      admissionNo: 'प्रवेश संख्या',
      fullName: 'नाम',
      dateOfBirth: 'जन्म तिथि',
      gender: 'लिंग',
      campus: 'परिसर',
      className: 'कक्षा',
      section: 'अनुभाग',
    },
    importCheck: 'फ़ाइल जाँचें',
    importCommit: (n) => (n === 1 ? '1 विद्यार्थी आयात करें' : `${n} विद्यार्थी आयात करें`),
    importClean: (n) =>
      n === 1 ? '1 विद्यार्थी आयात के लिए तैयार है।' : `सभी ${n} विद्यार्थी आयात के लिए तैयार हैं।`,
    importReadTitle: 'आपकी फ़ाइल से जैसा पढ़ा गया',
    importReadNote: 'आयात से पहले तिथियाँ और कक्षाएँ जाँच लें। तिथि पहले दिन से पढ़ी जाती है: 12-06-2014 का अर्थ 12 जून 2014 है।',
    importNotPlaced: 'अभी कोई कक्षा नहीं',
    importNoDate: '—',
    importProblems: (n) =>
      n === 1
        ? '1 पंक्ति ठीक करनी है। तब तक कुछ भी आयात नहीं होगा।'
        : `${n} पंक्तियाँ ठीक करनी हैं। तब तक कुछ भी आयात नहीं होगा।`,
    importLine: (n) => `पंक्ति ${n}`,
    importLanded: (n) => (n === 1 ? '1 विद्यार्थी जोड़ा गया' : `${n} विद्यार्थी जोड़े गए`),
    importNext: 'फ़ोटो और अभिभावक बाद में हर रिकॉर्ड में जोड़े जा सकते हैं।',
    importBack: 'दूसरी फ़ाइल चुनें',
    importClose: 'हो गया',
    withheld: (fields) =>
      `${fields} आपकी भूमिका के कारण छिपे हैं, खाली नहीं। आपका स्कूल एडमिन यह बदल सकता है।`,
    failed: 'विद्यार्थी लोड नहीं हो सके।',

    admittedVia: 'प्रवेश का स्रोत',
    openApplication: 'आवेदन खोलें',
    tookDays: (days) =>
      days === 0
        ? 'उसी दिन प्रवेश'
        : `${days} दिन लगे`,
    cameFrom: (source) => `स्रोत: ${source}`,
  },
  settings: {
    title: 'सेटिंग्स',
    lead: 'आपके विद्यालय की सूचियाँ। एक बदलने पर उसे उपयोग करने वाला हर फ़ॉर्म बदलता है।',
    optionCount: (n) => (n === 1 ? '1 विकल्प' : `${n} विकल्प`),
    label: 'नाम',
    value: 'संग्रहीत मान',
    addOption: 'विकल्प जोड़ें',
    retire: 'हटाएँ',
    restore: 'वापस लाएँ',
    retired: 'हटाया गया',
    retireNote:
      'हटाया गया विकल्प सूची से निकल जाता है, पर जिन रिकॉर्ड में पहले से है वहाँ बना रहता है। कुछ भी मिटाया नहीं जाता।',
    moveUp: 'ऊपर',
    moveDown: 'नीचे',
    save: 'सूची सहेजें',
    saving: 'सहेजा जा रहा है…',
    saved: 'सहेजा गया',
    saveFailed: 'यह सहेजा नहीं जा सका।',
    loadFailed: 'सेटिंग्स लोड नहीं हो सकीं।',
    systemCode: 'सिस्टम कोड',
    status: 'स्थिति',
    actions: 'कार्रवाई',
    active: 'सक्रिय',
    reorder: 'क्रम बदलें',
    addTo: (list) => `${list} जोड़ें`,
    editOption: (label) => `${label} का नाम बदलें`,
    retireOption: (label) => `${label} हटाएँ`,
    restoreOption: (label) => `${label} वापस लाएँ`,
    dragOption: (label) =>
      `${label} का क्रम बदलें। उठाने के लिए स्पेस, ले जाने के लिए तीर, छोड़ने के लिए स्पेस।`,
    newOption: 'यह विकल्प',
    deleteList: (name) => `${name} सूची हटाएँ`,
    deleteTitle: 'यह सूची हटाएँ',
    deleteBody: (name) =>
      `“${name}” और उसके सभी विकल्प हमेशा के लिए हट जाएँगे। जिन रिकॉर्ड में कोई मान पहले से है, वह बना रहेगा, पर उसका नाम फिर कहीं नहीं दिखेगा।`,
    typeToConfirm: (name) => `पुष्टि के लिए “${name}” टाइप करें`,
    deleteConfirm: 'सूची हटाएँ',
    deleteFailed: 'यह हटाया नहीं जा सका।',
    deleteOption: (label) => `${label} हमेशा के लिए हटाएँ`,
    deleteOptionTitle: 'यह विकल्प हटाएँ',
    deleteOptionBody: (label) =>
      `“${label}” हमेशा के लिए हट जाएगा। इसके बजाय इसे हटाकर रखने (retire) पर यह सूची से निकल जाता है और रिकॉर्ड पढ़े जाते रहते हैं — यह वैसा नहीं है। जिन रिकॉर्ड में यह मान है, वहाँ आगे सिर्फ़ कोड दिखेगा।`,
    deleteOptionConfirm: 'विकल्प हटाएँ',
    accentTitle: 'विद्यालय का रंग',
    accentLead:
      'बटन, लिंक और नेव रेल के लिए, पूरे विद्यालय हेतु। हल्का या गहरा रूप हर व्यक्ति की अपनी पसंद रहती है।',
  },
  academic: {
    title: 'शैक्षणिक',
    lead: 'चुने हुए शैक्षणिक वर्ष की कक्षाएँ, अनुभाग और विषय यहाँ सँभालें। हर कक्षा एक ही वर्ष की होती है — अगले वर्ष की कक्षा 8 दूसरे बच्चों की है, यही पंक्ति बदली हुई नहीं।',
    year: 'शैक्षणिक वर्ष',
    campus: 'परिसर',
    allCampuses: 'सभी परिसर',
    classes: 'कक्षाएँ',
    sections: 'अनुभाग',
    subjects: 'विषय',
    addClass: 'कक्षा जोड़ें',
    className: 'कक्षा का नाम',
    classHint: 'जो भी आपका विद्यालय कहता है: कक्षा 8, VIII, Std 8।',
    addSection: 'अनुभाग जोड़ें',
    sectionName: 'अनुभाग',
    sectionHint: 'A, B, गुलाब — जो दरवाज़े पर लिखा है।',
    room: 'कक्ष',
    capacity: 'स्थान',
    noCapacity: 'कोई सीमा नहीं',
    addSubject: 'विषय जोड़ें',
    subjectCode: 'कोड',
    subjectCodeHint: 'जहाँ पूरा नाम नहीं समाता वहाँ यही छपता है: MATH, SCI-8।',
    subjectName: 'विषय',
    taughtTo: 'किन्हें पढ़ाया जाता है',
    taughtToNobody: 'अभी कोई कक्षा नहीं',
    classCount: (n) => (n === 1 ? '1 कक्षा' : `${n} कक्षाएँ`),
    subjectCount: (n) => (n === 1 ? '1 विषय' : `${n} विषय`),
    sectionCount: (n) => (n === 1 ? '1 अनुभाग' : `${n} अनुभाग`),
    studentCount: (n) => (n === 1 ? '1 विद्यार्थी' : `${n} विद्यार्थी`),
    seats: (taken, capacity) => `${capacity} में से ${taken} स्थान`,
    pickClass: 'अनुभाग देखने के लिए कोई कक्षा चुनें।',
    noClasses: 'अभी कोई कक्षा नहीं',
    noClassesLead:
      'इस वर्ष चलने वाली कक्षाएँ जोड़ें। अनुभाग, विषय और कंसोल के हर कक्षा-फ़िल्टर यहीं से पढ़ते हैं।',
    noSections: 'इस कक्षा में अभी कोई अनुभाग नहीं।',
    noSubjects: 'अभी कोई विषय नहीं',
    noSubjectsLead: 'इस शैक्षणिक वर्ष में विषय जोड़कर शुरू करें।',
    sectionsLead: 'इस कक्षा के अनुभाग जोड़ें और सँभालें।',
    subjectsLead: 'इस वर्ष पढ़ाए जाने वाले विषय जोड़ें, फिर चुनें कि कौन-सी कक्षाएँ कौन-सा विषय लेती हैं।',
    classDetails: 'कक्षा का विवरण',
    searchClasses: 'कक्षाएँ खोजें…',
    noMatch: (query) => `“${query}” से कोई कक्षा नहीं मिली।`,
    dragClass: (name) =>
      `${name} का क्रम बदलें। उठाने के लिए स्पेस, हिलाने के लिए तीर, छोड़ने के लिए स्पेस।`,
    dragNeedsCampus: 'क्रम बदलने के लिए कोई परिसर चुनें — हर परिसर का अपना क्रम होता है।',
    studentsWord: 'विद्यार्थी',
    sortOrder: 'क्रम',
    status: 'स्थिति',
    active: 'सक्रिय',
    onRoll: 'नामांकित',
    actions: 'क्रियाएँ',
    deleteWord: 'मिटाएँ',
    optional: 'वैकल्पिक',
    done: 'हो गया',
    manageSubjects: 'विषय सँभालें',
    manageSubjectsLead:
      'चुनें कि कौन-सी कक्षाएँ कौन-सा विषय लेती हैं, या पूरी पंक्ति एक साथ चुनने के लिए “सभी” दबाएँ। हर बदलाव अपने आप सहेजा जाता है, इसलिए आप इसे कभी भी बंद कर सकते हैं।',
    everyClass: 'सभी कक्षाएँ',
    selectAll: 'सभी',
    clear: 'हटाएँ',
    ofTotal: (on, total) => `${total} में से ${on}`,
    tickEveryClass: (subject) => `${subject} दिख रही हर कक्षा को दें`,
    clearEveryClass: (subject) => `${subject} दिख रही हर कक्षा से हटाएँ`,
    noClassesToTeach: 'पहले कोई कक्षा जोड़ें — विषय किसी को तो पढ़ाया जाना है।',
    subjectCodePlaceholder: 'विषय कोड (जैसे MATH)',
    addClassLead: (year) => `${year} में नई कक्षा। यह बन जाने पर अनुभाग जोड़े जा सकते हैं।`,
    addSectionLead: (klass) => `${klass} का नया अनुभाग।`,
    editSection: 'अनुभाग बदलें',
    editSectionLead: (section) => `${section} का नाम, कमरा और सीटें।`,
    roomHint: 'वैकल्पिक। एक कमरे में एक ही अनुभाग।',
    retire: 'हटाकर रखें',
    restore: 'वापस लाएँ',
    retired: 'हटाया हुआ',
    rename: 'नाम बदलें',
    save: 'सहेजें',
    cancel: 'रद्द करें',
    saving: 'सहेजा जा रहा है…',
    deleteClass: (name) => `${name} मिटाएँ`,
    deleteClassTitle: 'यह कक्षा मिटाएँ',
    deleteClassBody: (name) =>
      `“${name}” हमेशा के लिए हट जाएगी। यह तभी होगा जब कक्षा में कोई अनुभाग न हो — इसके बजाय इसे हटाकर रखने पर यह हर सूची से निकल जाती है और इसका इतिहास बना रहता है।`,
    deleteClassConfirm: 'कक्षा मिटाएँ',
    deleteSection: (name) => `${name} मिटाएँ`,
    deleteSectionTitle: 'यह अनुभाग मिटाएँ',
    deleteSectionBody: (name) =>
      `“${name}” हमेशा के लिए हट जाएगा। यह तभी होगा जब किसी विद्यार्थी का रिकॉर्ड इसका नाम न लेता हो — उनका भी नहीं जो विद्यालय छोड़ चुके हैं।`,
    deleteSectionConfirm: 'अनुभाग मिटाएँ',
    deleteSubject: (name) => `${name} मिटाएँ`,
    deleteSubjectTitle: 'यह विषय मिटाएँ',
    deleteSubjectBody: (name) =>
      `“${name}” हमेशा के लिए हट जाएगा। यह तभी होगा जब कोई कक्षा इसे न लेती हो — इसके बजाय हटाकर रखने पर हर समय-सारणी और अंक-पत्र पढ़े जाते रहते हैं।`,
    deleteSubjectConfirm: 'विषय मिटाएँ',
    typeToConfirm: (name) => `पुष्टि के लिए “${name}” लिखें`,
    readOnly: 'आप विद्यालय की कक्षाएँ और विषय यहाँ पढ़ सकते हैं। इन्हें बदलना प्रधानाचार्य का अधिकार है।',
    loadFailed: 'शैक्षणिक सेटिंग्स लोड नहीं हो सकीं।',
  },
  certificates: {
    title: 'प्रमाणपत्र',
    lead: 'संख्याएँ क्रम से चलती हैं और दोबारा नहीं दी जातीं। गलती रद्द होती है, मिटाई नहीं जाती।',
    issueTitle: 'नया जारी करें',
    type: 'किस तरह का',
    chooseType: 'प्रमाणपत्र चुनें',
    meansLeaving: 'यह जारी करने का अर्थ है कि बच्चा स्कूल छोड़ रहा है।',
    noTypes: 'इस स्कूल में प्रमाणपत्र के प्रकार तय नहीं हैं, इसलिए कुछ जारी नहीं हो सकता।',
    noSeries: (type) =>
      `${type} के लिए कोई क्रमांक शृंखला नहीं खुली है। आपका कार्यालय हर वर्ष उपसर्ग और अंकों की चौड़ाई के साथ एक खोलता है।`,
    year: 'शैक्षणिक वर्ष',
    chooseYear: 'वर्ष चुनें',
    student: 'छात्र',
    findStudent: 'नाम या प्रवेश संख्या से खोजें',
    particulars: 'इसमें क्या लिखा हो',
    particularsHint: 'कक्षा: 8 A\nप्रयोजन: पासपोर्ट आवेदन',
    willBeNumbered: (number) => `इसकी संख्या ${number} होगी।`,
    issue: 'प्रमाणपत्र जारी करें',
    issuing: 'जारी हो रहा है…',
    noSeriesForYear:
      'इस परिसर में उस वर्ष की कोई क्रमांक शृंखला नहीं है। उपसर्ग और चौड़ाई आपके स्कूल की पसंद है।',
    noSuchStudent: 'वह छात्र नहीं मिला।',
    cannotIssue:
      'आपकी भूमिका यह प्रमाणपत्र जारी नहीं कर सकती: वह केवल रजिस्टर देख सकती है, या यह विद्यार्थी उसके अनुभागों से बाहर है।',
    issueFailed: 'यह सर्वर तक नहीं पहुँचा।',
    documentLabel: 'दस्तावेज़',
    nothingToShow: 'कोई जारी करें, या रजिस्टर से कोई प्रमाणपत्र खोलें, तो वह यहाँ दिखेगा।',
    documentFailed: 'दस्तावेज़ लोड नहीं हो सका।',
    documentNotAllowed:
      'यह प्रमाणपत्र ऐसे विद्यार्थी का है जो आपकी भूमिका के अनुभागों से बाहर है, इसलिए यह यहाँ नहीं खुल सकता।',
    cancelled: 'रद्द',
    registerTitle: 'रजिस्टर',
    noneIssued: 'अभी तक कुछ जारी नहीं हुआ।',
    refresh: 'फिर देखें',
    registerFailed: 'रजिस्टर लोड नहीं हो सका।',
    cancelledFor: (reason) => `रद्द — ${reason}`,
    view: 'पढ़ें',
    cancelIt: 'रद्द करें',
    whyCancel: 'किस कारण रद्द किया जा रहा है',
    confirmCancel: 'रद्द करना पक्का करें',
    cancel: 'रहने दें',
    alreadyCancelled: 'यह प्रमाणपत्र पहले ही रद्द है।',
    cannotCancel:
      'आपकी भूमिका यह प्रमाणपत्र रद्द नहीं कर सकती: वह केवल रजिस्टर देख सकती है, या विद्यार्थी उसके अनुभागों से बाहर है।',
    cancelFailed: 'यह सर्वर तक नहीं पहुँचा।',
  },
  hr: {
    title: 'स्टाफ़ और वेतन',
    tabRegister: 'रजिस्टर',
    tabPayroll: 'वेतन',
    tabLeave: 'छुट्टी',
    search: 'नाम या कर्मचारी संख्या',
    statusFilter: 'स्थिति',
    everybody: 'सभी',
    staffStatus: {
      active: 'कार्यरत',
      on_leave: 'छुट्टी पर',
      suspended: 'निलंबित',
      left: 'छोड़ चुके',
    },
    colPerson: 'व्यक्ति',
    colRole: 'पद',
    colJoined: 'कब जुड़े',
    colLogin: 'लॉगिन',
    colStatus: 'स्थिति',
    notRecorded: 'दर्ज नहीं',
    hasLogin: 'है',
    noLogin: 'नहीं',
    nobodyMatches: 'इससे कोई मेल नहीं खाता।',
    nobodyOnRegister: 'रजिस्टर में अभी कोई नहीं है।',
    clear: 'छँटनी हटाएँ',
    refresh: 'फिर देखें',
    registerFailed: 'रजिस्टर लोड नहीं हो सका।',
    pickACampus: 'वेतन चलाने के लिए ऊपर से एक परिसर चुनें।',
    openFor: (campus) => `${campus} के लिए नया वेतन-चक्र`,
    openRun: 'चक्र खोलें',
    opening: 'खोला जा रहा है…',
    runExists: 'इस परिसर के लिए उस महीने का चक्र पहले से है।',
    noRuns: 'अभी तक वेतन नहीं चला।',
    runsFailed: 'वेतन-चक्र लोड नहीं हो सके।',
    payslipCount: (n) => (n === 1 ? '1 पर्ची' : `${n} पर्चियाँ`),
    runStatus: {
      draft: 'मसौदा',
      approved: 'स्वीकृत',
      paid: 'भुगतान हो गया',
      cancelled: 'रद्द',
    },
    nobodyOnRun: 'इस चक्र में अभी कोई नहीं है।',
    payslipsCaption: 'इस चक्र की पर्चियाँ',
    colGross: 'सकल',
    colDeductions: 'कटौती',
    colNet: 'शुद्ध',
    lop: (days) => (days === 1 ? '1 दिन बिना वेतन' : `${days} दिन बिना वेतन`),
    totals: (gross, deductions, net) => `${gross} सकल · ${deductions} कटौती · ${net} शुद्ध`,
    approveRun: 'चक्र स्वीकृत करें',
    markPaid: 'भुगतान दर्ज करें',
    cancelRun: 'चक्र रद्द करें',
    runSealed: 'आपके देखते-देखते इस चक्र का भुगतान हो गया, और भुगतान हो चुका चक्र बदला नहीं जा सकता।',
    sealedExplained: 'भुगतान हो चुका चक्र सील है — न बदला जा सकता है, न पलटा, न मिटाया।',
    decisionFailed: 'यह सर्वर तक नहीं पहुँचा।',
    addSomebody: 'इस चक्र में किसी को जोड़ें',
    whoToAdd: 'कौन',
    chooseSomebody: 'कोई कर्मचारी चुनें',
    noComponents: 'इस स्कूल में वेतन के घटक तय नहीं हैं, इसलिए किसी को भुगतान नहीं हो सकता। उन्हें वेतन घटक टैब पर जोड़ें।',
    deduction: 'कटौती',
    statutory: 'वैधानिक',
    lopDays: 'बिना वेतन के दिन',
    addToRun: 'चक्र में जोड़ें',
    alreadyOnRun: 'यह व्यक्ति पहले से इस चक्र में है।',
    everyRequest: 'सभी अनुरोध',
    leavePending: 'प्रतीक्षा में',
    leaveApproved: 'स्वीकृत',
    leaveRejected: 'अस्वीकृत',
    noLeavePending: 'आपके पास कोई छुट्टी लंबित नहीं है।',
    noLeaveAtAll: 'किसी ने छुट्टी नहीं माँगी।',
    leaveFailed: 'छुट्टी के अनुरोध लोड नहीं हो सके।',
    leaveDates: (from, to, days) =>
      days === 1 ? `${from} · 1 दिन` : `${from} से ${to} · ${days} दिन`,
    leaveStatus: {
      pending: 'प्रतीक्षा में',
      approved: 'स्वीकृत',
      rejected: 'अस्वीकृत',
    },
    approve: 'स्वीकृत करें',
    reject: 'अस्वीकार करें',
    noteOptional: 'चाहें तो रिकॉर्ड के लिए एक टिप्पणी',
    confirmApprove: 'स्वीकृति पक्की करें',
    confirmReject: 'अस्वीकृति पक्की करें',
    cancel: 'रहने दें',
    deciding: 'दर्ज हो रहा है…',
    leaveClash: 'इस व्यक्ति की स्वीकृत छुट्टी उनमें से कुछ दिनों को पहले ही कवर करती है।',
    outOfReach:
      'यह ऐसे परिसर का है जो आपकी भूमिका में शामिल नहीं है, इसलिए कुछ नहीं बदला गया। आपके प्रधानाचार्य भूमिका का दायरा बढ़ा सकते हैं।',
    runOutOfReach: 'यह चक्र ऐसे परिसर का है जो आपकी भूमिका में शामिल नहीं है।',
    runFailed: 'यह चक्र खुल नहीं सका।',
    addStaff: 'स्टाफ़ जोड़ें',
    editStaff: 'संपादित करें',
    markStatus: 'छोड़ा या छुट्टी पर चिह्नित करें',
    deleteStaff: 'प्रविष्टि हटाएँ',
    rowActions: (name) => `${name} की कार्रवाइयाँ`,
    addTitle: 'स्टाफ़ सदस्य जोड़ें',
    addLead: 'वे हेडर में चुने गए कैंपस के रजिस्टर में जुड़ेंगे।',
    editTitle: (name) => `${name} संपादित करें`,
    fldName: 'पूरा नाम',
    fldEmpNo: 'कर्मचारी संख्या',
    fldDesignation: 'भूमिका / पदनाम',
    fldCategory: 'श्रेणी',
    fldDepartment: 'विभाग',
    fldPhone: 'फ़ोन',
    fldEmail: 'ईमेल',
    fldJoined: 'जुड़ने की तिथि',
    colDepartment: 'विभाग',
    colDesignation: 'पद',
    colCategory: 'श्रेणी',
    colActions: 'कार्रवाई',
    anyOption: 'कोई भी',
    categoryFilter: 'श्रेणी',
    departmentFilter: 'विभाग',
    designationFilter: 'पद',
    loginFilter: 'ऐप लॉगिन',
    pay: {
      lead: 'यह व्यक्ति हर महीने किस घटक में कितना पाता है। वेतन चक्र महीने की 1 तारीख़ के आँकड़ों से बनता है।',
      none: 'अभी कोई वेतन नहीं। नीचे घटक जोड़ें, वरना सबको जोड़ते समय ये छूट जाएँगे।',
      noComponents: 'इस स्कूल में अभी कोई वेतन घटक नहीं है। पहले स्टाफ़ → वेतन घटक में जोड़ें।',
      earning: 'आय',
      deduction: 'कटौती',
      since: (from: string) => `${from} से`,
      between: (from: string, to: string) => `${from} से ${to} तक`,
      end: 'समाप्त करें',
      endConfirm: 'समाप्त करें',
      lastDay: 'अंतिम दिन',
      remove: 'हटाएँ',
      removeAsk: 'ग़लती से जोड़ा था?',
      raiseHow: 'वेतन वृद्धि: पुराना आँकड़ा एक दिन पहले समाप्त करें, फिर उस तारीख़ से नया जोड़ें। पुराना आँकड़ा इतिहास में रहता है।',
      component: 'घटक',
      choose: 'चुनें',
      amount: 'मासिक राशि (₹)',
      from: 'से',
      note: 'टिप्पणी',
      notePlaceholder: 'वार्षिक वृद्धि, 10%',
      add: 'वेतन में जोड़ें',
      history: 'पहले के आँकड़े',
      failed: 'यह सहेजा नहीं गया। फिर से कोशिश करें।',
      loadFailed: 'वेतन लोड नहीं हो सका।',
      noPermission: 'आपकी भूमिका वेतन नहीं देख सकती। प्रधानाचार्य भूमिकाएँ और अनुमतियाँ में इसे बदल सकते हैं।',
      retry: 'फिर से कोशिश करें',
    },
    draft: {
      button: 'सबको चक्र में जोड़ें',
      drafting: 'सबको जोड़ा जा रहा है…',
      lead: 'हर व्यक्ति को महीने की 1 तारीख़ के वेतन से। जो पहले से चक्र में हैं, वे जैसे हैं वैसे रहते हैं।',
      summary: (added: number, already: number) => `${added} वेतन पर्चियाँ जोड़ी गईं${already ? `; ${already} पहले से चक्र में` : ''}।`,
      skipped: (n: number) => `${n} लोगों का कोई वेतन नहीं है, इसलिए उन्हें शून्य पर नहीं जोड़ा गया। उनका वेतन जोड़ें, या हाथ से जोड़ें:`,
      omitted: 'घटक सेवानिवृत्त होने के कारण छोड़ा गया:',
      failed: 'किसी को नहीं जोड़ा गया। फिर से कोशिश करें।',
    },
    tabComponents: 'वेतन घटक',
    sc: {
      lead: 'वेतन पर्ची किससे बनती है। आय वेतन में जुड़ती है, कटौती उसमें से घटती है; वैधानिक कटौतियाँ वे हैं जो कानून माँगता है: पीएफ, ईएसआई, व्यवसाय कर, टीडीएस।',
      earnings: 'आय',
      deductions: 'कटौतियाँ',
      add: 'घटक जोड़ें',
      addTitle: 'वेतन घटक जोड़ें',
      editTitle: (name: string) => `${name} बदलें`,
      name: 'नाम',
      nameNeeded: 'घटक का नाम दें।',
      kind: 'जोड़ता है या घटाता है',
      earning: 'आय: वेतन में जुड़ता है',
      deduction: 'कटौती: वेतन से घटता है',
      statutory: 'वैधानिक कटौती (पीएफ, ईएसआई, व्यवसाय कर, टीडीएस)',
      fixedNote: 'यह पहले से किसी वेतन पर्ची या वेतन पर है, इसलिए यह जोड़ता है या घटाता है, और वैधानिक है या नहीं, बदला नहीं जा सकता: चुकाई गई पर्चियाँ इसी तरह जोड़ी गई थीं। इसे सेवानिवृत्त करें और नया घटक जोड़ें।',
      save: 'सहेजें',
      saving: 'सहेजा जा रहा है…',
      usual: 'सामान्य घटकों से शुरू करें',
      usualLead: 'बेसिक, एचआरए, डीए, वाहन और विशेष भत्ता; पीएफ, ईएसआई, व्यवसाय कर और टीडीएस। केवल वे जोड़े जाते हैं जो आपके पास नहीं हैं।',
      none: 'अभी कोई वेतन घटक नहीं है, इसलिए किसी को वेतन नहीं दिया जा सकता।',
      noneOfKind: 'अभी कोई नहीं।',
      failed: 'वेतन घटक',
      writeFailed: 'यह सहेजा नहीं गया। फिर से कोशिश करें।',
      edit: 'बदलें',
      retire: 'सेवानिवृत्त करें',
      restore: 'वापस लाएँ',
      del: 'हटाएँ',
      up: (name: string) => `${name} ऊपर ले जाएँ`,
      down: (name: string) => `${name} नीचे ले जाएँ`,
      actions: (name: string) => `${name} के लिए कार्रवाई`,
      statutoryBadge: 'वैधानिक',
      inUseBadge: 'उपयोग में',
      retiredBadge: 'सेवानिवृत्त',
      deleteTitle: (name: string) => `${name} हटाएँ?`,
      deleteBody: 'अभी इसका कोई उपयोग नहीं है, इसलिए इसे हमेशा के लिए हटाया जा सकता है।',
      typePrompt: 'पुष्टि के लिए इसका नाम लिखें',
    },
    categories: { teaching: 'शिक्षण', administration: 'प्रशासन', support: 'सहायक', transport: 'परिवहन' },
    save: 'सहेजें',
    saving: 'सहेज रहे हैं…',
    staffDuplicate: 'यह कर्मचारी संख्या रजिस्टर में पहले से है।',
    staffInvalid: 'विवरण जाँचें: कोई तिथि या कारण छूटा या गलत है।',
    markTitle: (name) => `${name} को चिह्नित करें`,
    markLead: 'छोड़ने वाला रजिस्टर में बना रहता है ताकि पुराना वेतन मिलता रहे, और उसका ऐप लॉगिन समाप्त हो जाता है।',
    markNewStatus: 'नई स्थिति',
    markLeftOn: 'छोड़ने की तिथि',
    markReason: 'कारण',
    markSave: 'दर्ज करें',
    deleteTitle: (name) => `${name} को हटाएँ?`,
    deleteBody: 'केवल गलती से बनी प्रविष्टि हटाई जा सकती है, और तब तक जब तक कोई वेतन पर्ची, छुट्टी या समय-सारणी उससे जुड़ी न हो। बाकी को छोड़ा हुआ चिह्नित करें।',
    deleteReason: 'इसे क्यों हटाया जा रहा है?',
    deleteConfirm: 'प्रविष्टि हटाएँ',
    noWrite: 'आपकी भूमिका रजिस्टर देख सकती है, बदल नहीं सकती।',
    sd: {
      addTitle: 'स्टाफ़ सदस्य जोड़ें',
      sections: 'रिकॉर्ड के भाग',
      tabs: {
        personal: 'व्यक्तिगत',
        job: 'नौकरी',
        contact: 'संपर्क',
        quals: 'योग्यता और पहचान',
        docs: 'दस्तावेज़',
        salary: 'वेतन',
      },
      tabHasError: 'यहाँ कुछ ठीक करना है',
      choose: 'चुनें',
      tooBig: 'फ़ाइल बहुत बड़ी है। चित्र 10 MB और PDF 20 MB तक हो सकते हैं।',
      wrongType: 'यह फ़ाइल प्रकार मान्य नहीं है। PDF, या JPEG, PNG, WebP चित्र दें।',
      errName: 'पूरा नाम लिखें।',
      errEmpNo: 'कर्मचारी संख्या लिखें।',
      errDesignation: 'पदनाम चुनें।',
      errJoined: 'जुड़ने की तारीख लिखें।',
      errPan: 'PAN इस तरह होता है: ABCDE1234F।',
      errAadhaar: 'अंतिम चार अंक लिखें, या पूरे बारह।',
      errExperience: 'अनुभव के वर्ष 0 से 60 के बीच की संख्या होनी चाहिए।',
      errEmail: 'यह ईमेल पता सही नहीं लगता।',
      listGender: 'लिंग',
      listBlood: 'रक्त समूह',
      listDesignation: 'पदनाम',
      listDepartment: 'विभाग',
      listEmpType: 'नियुक्ति के प्रकार',
      listDocType: 'दस्तावेज़ के प्रकार',
      addInSettings: (list) => `सेटिंग्स में ${list} जोड़ें`,
      reloadLists: 'सूचियाँ फिर लाएँ',
      optionsFailed: 'इस फ़ॉर्म की सूचियाँ नहीं आ सकीं।',
      photoTitle: 'फ़ोटो',
      photoHint: 'JPEG, PNG या WebP, 10 MB तक। रिकॉर्ड सहेजने पर सहेजी जाएगी।',
      photoChoose: 'फ़ोटो अपलोड करें',
      photoReplace: 'फ़ोटो बदलें',
      photoRemove: 'फ़ोटो हटाएँ',
      photoWrongType: 'फ़ोटो JPEG, PNG या WebP होनी चाहिए।',
      fldGender: 'लिंग',
      fldDob: 'जन्म तिथि',
      fldBlood: 'रक्त समूह',
      fldFather: 'पिता या पति/पत्नी का नाम',
      fldAddress: 'पता',
      fldCampus: 'कैंपस',
      fldEmpType: 'नियुक्ति का प्रकार',
      fldExperience: 'जुड़ने से पहले का अनुभव (वर्ष)',
      hintExperience: 'जैसे 6.5। 0 से 60 के बीच।',
      fldAltPhone: 'दूसरा फ़ोन',
      emergency: 'आपातकाल में',
      fldEmergencyName: 'आपातकालीन संपर्क का नाम',
      fldEmergencyPhone: 'आपातकालीन संपर्क का फ़ोन',
      fldQualification: 'उच्चतम योग्यता',
      fldSpecialization: 'विशेषज्ञता',
      fldPan: 'PAN',
      fldUan: 'UAN (भविष्य निधि)',
      fldAadhaar: 'आधार संख्या',
      hintAadhaar: 'केवल अंतिम चार अंक रखे जाते हैं।',
      docType: 'दस्तावेज़ का प्रकार',
      docTitle: 'शीर्षक (वैकल्पिक)',
      docTitleHint: 'B.Ed., मद्रास विश्वविद्यालय, 2012',
      docFile: 'दस्तावेज़ फ़ाइल',
      docChoose: 'फ़ाइल चुनें',
      docLimits: '20 MB तक PDF, या 10 MB तक चित्र',
      docUpload: 'अपलोड करें',
      docQueueAdd: 'सूची में जोड़ें',
      docQueueNote: 'अभी जोड़े गए दस्तावेज़ रिकॉर्ड सहेजने पर अपलोड होंगे।',
      docsFailed: 'दस्तावेज़ नहीं आ सके।',
      docsEmpty: 'अभी कोई दस्तावेज़ नहीं',
      docsEmptyLine: 'प्रमाणपत्र जोड़ने के लिए ऊपर प्रकार और फ़ाइल चुनें।',
      docsEmptyRead: 'इस व्यक्ति के लिए कुछ अपलोड नहीं हुआ है।',
      docsTitle: 'दस्तावेज़',
      docRemove: 'हटाएँ',
      docQueued: 'अपलोड की प्रतीक्षा',
      docFailed: 'अपलोड नहीं हुआ',
      preview: 'पूर्वावलोकन',
      previewFailed: 'यह फ़ाइल खुल नहीं सकी।',
      download: 'डाउनलोड',
      close: 'बंद करें',
      failedFile: (name, why) => `${name}: ${why}`,
      savedButFiles: 'रिकॉर्ड सहेजा गया, पर ये फ़ाइलें अपलोड नहीं हुईं:',
      fixTheMarked: 'लाल निशान वाले भाग ठीक करें।',
    },
    statTotal: 'कुल स्टाफ़',
    statTotalNote: (n) => `${n} सक्रिय`,
    statOnLeave: 'आज छुट्टी पर',
    statOnLeaveNote: 'आज की स्वीकृत छुट्टी',
    statLeaveWaiting: 'प्रतीक्षित छुट्टी',
    statLeaveWaitingNote: 'निर्णय हेतु अनुरोध',
    statLastRun: 'पिछला वेतन चक्र',
    leaveAll: 'सभी',
    daysChip: (n) => (n === 1 ? '1 दिन' : `${n} दिन`),
    rejectTitle: (name) => `${name} की छुट्टी अस्वीकार करें`,
    rejectReason: 'कारण, निर्णय के साथ दिखेगा',
    noLeaveTitle: 'आपके पास कुछ लंबित नहीं है',
    noLeaveTitleAll: 'कोई छुट्टी अनुरोध नहीं',
    colMonth: 'माह',
    colStaffCount: 'स्टाफ़',
    colRunStatus: 'स्थिति',
    openRunTitle: 'वेतन चलाएँ',
    openRunLead: 'माह चुनें। प्रति कैंपस प्रति माह एक चक्र; बाद में उसमें वेतन पर्चियाँ जोड़ें।',
    viewRun: 'चक्र खोलें',
    emptyRegisterTitle: 'आपका रजिस्टर खाली है',
    emptyRegisterLine: 'वेतन और छुट्टी शुरू करने के लिए पहला स्टाफ़ सदस्य जोड़ें।',
    emptyRunsTitle: 'अभी कोई वेतन चक्र नहीं',
    emptyRunsLine: 'किसी माह का वेतन चलाएँ, वह यहाँ दिखेगा।',
    loginYes: 'ऐप लॉगिन है',
    loginNo: 'ऐप लॉगिन नहीं',
    joinedOn: (date) => `जुड़े ${date}`,
    tabCount: (n) => `${n} पर कार्रवाई चाहिए`,
  },
  admissions: {
    title: 'प्रवेश',
    inFunnel: (n) =>
      n === 1 ? 'प्रक्रिया में 1 आवेदन' : `प्रक्रिया में ${n.toLocaleString('en-IN')} आवेदन`,
    loadingFunnel: 'गिनती हो रही है…',
    search: 'नाम, संदर्भ या फ़ोन',
    stripLabel: 'चरण से छाँटें',
    everyStage: 'सभी चरण',
    lead: 'आवेदन प्रबंधित करें, प्रगति देखें और नए विद्यार्थियों को जोड़ें',
    newApplication: 'नया आवेदन',
    everyStageNote: 'कुल आवेदन',
    stageNotes: {
      enquiry: 'शुरुआती रुचि',
      applied: 'प्राप्त आवेदन',
      assessment: 'समीक्षा में',
      waitlisted: 'प्रतीक्षा में',
      offered: 'प्रस्ताव भेजे गए',
      accepted: 'पुष्ट प्रवेश',
      enrolled: 'पूर्ण',
      rejected: 'चयनित नहीं',
      withdrawn: 'आवेदक ने वापस लिया',
    },
    applications: 'आवेदन',
    applicationsLead: 'प्रवेश प्रक्रिया के हाल के आवेदन',
    viewAll: 'सभी देखें',
    noneYet: 'अभी कोई आवेदन नहीं',
    noneYetLead: 'अभिभावकों के आवेदन भेजते ही वे यहाँ दिखेंगे।',
    addFirst: 'पहला आवेदन जोड़ें',
    startedTitle: 'प्रवेश प्रक्रिया शुरू करें',
    startedLead: 'आगे आप यह कर सकते हैं',
    step1: 'प्रवेश फ़ॉर्म साझा करें',
    step1Detail: 'अपनी वेबसाइट पर लिंक डालें, या अभिभावकों को भेजें।',
    step2: 'आवेदनों की समीक्षा करें',
    step2Detail: 'आवेदकों का मूल्यांकन कर उन्हें अगले चरण में बढ़ाएँ।',
    step3: 'प्रस्ताव भेजें',
    step3Detail: 'चयनित उम्मीदवारों को प्रस्ताव पत्र जारी करें।',
    step4: 'प्रवेश पूरा करें',
    step4Detail: 'प्रवेश की पुष्टि कर विद्यार्थियों को नामावली में जोड़ें।',
    newTitle: 'नया आवेदन',
    newLead: 'उस परिवार के लिए जिसने फ़ोन किया, आकर मिला या फ़ॉर्म भेजा। वेबसाइट फ़ॉर्म भी यहीं लिखता है।',
    theChild: 'विद्यार्थी',
    theGuardian: 'अभिभावक',
    theApplication: 'आवेदन',
    childName: 'पूरा नाम',
    dob: 'जन्म तिथि',
    gender: 'लिंग',
    choose: 'चुनें',
    seekingClass: 'किस कक्षा के लिए',
    seekingHint: 'यदि परिवार ने तय नहीं किया है तो खाली छोड़ें।',
    notDecided: 'अभी तय नहीं',
    campus: 'परिसर',
    guardianName: 'अभिभावक का नाम',
    guardianPhone: 'अभिभावक का फ़ोन',
    phoneHint: 'देश कोड के साथ, जैसे +91…',
    guardianEmail: 'अभिभावक का ईमेल',
    sourceLabel: 'हम तक कैसे पहुँचे',
    sources: {
      walk_in: 'स्वयं आए',
      phone: 'फ़ोन किया',
      website: 'वेबसाइट',
      referral: 'किसी के कहने पर',
      event: 'विद्यालय कार्यक्रम',
    },
    startAt: 'किस चरण से',
    startHint: 'आगे के चरण निर्णय हैं, जो आवेदन पर ही लिए जाते हैं।',
    stages: { enquiry: 'पूछताछ', applied: 'आवेदित' },
    notes: 'टिप्पणी',
    createIt: 'आवेदन बनाएँ',
    creating: 'बनाया जा रहा है…',
    createFailed: 'यह आवेदन नहीं बनाया जा सका।',
    listLabel: 'आवेदन',
    colApplicant: 'आवेदक',
    colSeeking: 'किस कक्षा के लिए',
    colGuardian: 'अभिभावक',
    colStage: 'चरण',
    noClassNamed: 'कक्षा नहीं बताई',
    detailLabel: 'आवेदन',
    pickSomebody: 'इतिहास देखने और आगे बढ़ाने के लिए कोई आवेदक चुनें।',
    detailFailed: 'यह आवेदन लोड नहीं हो सका।',
    close: 'बंद करें',
    seeking: 'किस कक्षा के लिए',
    guardian: 'अभिभावक',
    phone: 'फ़ोन',
    source: 'कहाँ से आया',
    unknownSource: 'दर्ज नहीं',
    moveTo: 'आगे बढ़ाएँ',
    enrolTitle: 'इस बच्चे का प्रवेश करें',
    enrolLead: (name) => `${name} विद्यालय में भर्ती होंगे। बाकी सब आवेदन में पहले से है।`,
    enrolAction: 'प्रवेश करें',
    enrolNote:
      'इससे उनका विद्यार्थी रिकॉर्ड बनता है। वे तुरंत सूची में दिखेंगे, और आवेदन का इतिहास बना रहता है।',
    enrolFailed: 'प्रवेश पूरा नहीं हो सका।',
    enrolNotAllowed:
      'आपकी भूमिका इस बच्चे का प्रवेश वहाँ नहीं कर सकती: वह अनुभाग, या इस आवेदन का परिसर, उसके दायरे से बाहर है। अपना कोई अनुभाग चुनें, या पूरे परिसर वाले किसी व्यक्ति से कहें।',
    admissionNo: 'प्रवेश संख्या',
    admissionNoHint: 'आपके विद्यालय की अपनी संख्या। यह किसी और की न हो।',
    placeIn: 'कहाँ रखें',
    placeInHint: 'वैकल्पिक — कहाँ बैठेंगे यह तय होने से पहले भी प्रवेश हो सकता है।',
    appliedForHint: (klass) => `उन्होंने ${klass} के लिए आवेदन किया था।`,
    decideLater: 'बाद में तय करें',
    placeLoading: 'वे सेक्शन खोजे जा रहे हैं जिनमें आप बच्चे को रख सकते हैं…',
    placeNone:
      'इस परिसर का कोई भी सेक्शन ऐसा नहीं है जिसमें आपकी भूमिका बच्चे को रख सके। अगर आपकी भूमिका पूरे परिसर को कवर करती है तो बिना सेक्शन के प्रवेश दें, या किसी ऐसे व्यक्ति से कहें जिसकी करती हो।',
    placeFailed: 'सेक्शन लोड नहीं हो सके। आप अभी प्रवेश देकर बाद में सेक्शन तय कर सकते हैं।',
    nowhereToGo: (stage) => `${stage} से आगे कुछ नहीं है।`,
    whyRequired: (stage) => `कारण — ${stage} के लिए ज़रूरी`,
    whyOptional: (stage) => `कारण — ${stage} के लिए वैकल्पिक`,
    reasonPlaceholder: '14 सितंबर को मूल्यांकन; इस वर्ष में स्थान नहीं…',
    confirmMove: (stage) => `पक्का करें: ${stage}`,
    cancel: 'रहने दें',
    moving: (stage) => `${stage} किया जा रहा है…`,
    noLongerAllowed: (stage) =>
      `किसी और ने यह आवेदन बढ़ा दिया, इसलिए ${stage} अब इसका विकल्प नहीं है।`,
    reasonRequired: 'इस बदलाव के लिए कारण चाहिए।',
    cannotMove: 'आप प्रवेश देख सकते हैं, किसी को आगे नहीं बढ़ा सकते।',
    moveFailed: 'यह सर्वर तक नहीं पहुँचा।',
    timelineLabel: 'इतिहास',
    movedFromTo: (from, to) => `${from} → ${to}`,
    started: (stage) => `${stage} के रूप में आया`,
    noneHere: 'इससे कुछ मेल नहीं खाता।',
    nobodyYet: 'अभी किसी ने आवेदन नहीं किया।',
    clear: 'छँटनी हटाएँ',
    refresh: 'फिर देखें',
    listFailed: 'आवेदन लोड नहीं हो सके।',

    onTheRoll: 'रजिस्टर में दर्ज',
    openOnRoster: 'इस बच्चे को रजिस्टर में खोलें',
  },
  ops: {
    title: 'स्कूल',
    lead: 'सहायता के लिए कोई स्कूल खोलें। स्कूल को पता चलता है कि आप कौन हैं और क्यों आए हैं, और आपका हर कार्य उन्हें दिखता है।',
    open: 'खोलें',
    resume: 'जारी रखें',
    alreadyOpen: 'सत्र खुला है',
    openTitle: (school) => `${school} खोलें`,
    openLead:
      'नीचे लिखा कारण इस स्कूल के अपने ऑडिट रिकॉर्ड में जाता है, जहाँ उनके प्रधानाचार्य इसे पढ़ सकते हैं। सत्र एक घंटे तक चलता है, जब तक आप इसे पहले बंद न करें।',
    reasonLabel: 'आप इसे क्यों खोल रहे हैं',
    reasonPlaceholder: 'शुल्क संरचना में गलत कुल दिख रहा है, टिकट 412।',
    reasonTooShort: 'कारण एक वाक्य होता है, एक शब्द नहीं।',
    confirm: (school) => `${school} खोलें`,
    opening: 'खोला जा रहा है…',
    cancel: 'रद्द करें',
    openFailed: 'यह नहीं खुला। कुछ भी दर्ज नहीं हुआ।',
    noSchools: 'इस परिनियोजन पर अभी कोई स्कूल नहीं',
    noSchoolsAction: 'जैसे-जैसे बनेंगे, यहाँ दिखेंगे',
    failed: 'स्कूलों की सूची लोड नहीं हो सकी।',
  },
  community: {
    title: 'समीक्षाएँ और शंकाएँ',
    lead: 'शिक्षार्थी पाठ्यक्रम पर जो लिखते हैं। शिकायत की गई शंकाएँ और जवाब यहाँ निर्णय की प्रतीक्षा करते हैं; हर समीक्षा सूचीबद्ध है, और नियम तोड़ने वाली समीक्षा कारण के साथ छिपाई जा सकती है।',
    module: 'समीक्षाएँ और शंकाएँ',
    sectionLabel: 'दिखाएँ',
    sections: { reports: 'शिकायत की गई शंकाएँ', reviews: 'समीक्षाएँ' },
    stats: { open: 'खुली शिकायतें', visible: 'पाठ्यक्रमों पर समीक्षाएँ', hidden: 'छिपाई गई समीक्षाएँ', waiting: 'शिक्षक के जवाब की प्रतीक्षा' },
    search: 'शब्द, पाठ्यक्रम या शिक्षक खोजें',
    reportStatusLabel: 'ऐसी शिकायतें',
    reportStatus: { open: 'खुली', actioned: 'कार्रवाई हुई', dismissed: 'खारिज', all: 'सभी' },
    reviewStatusLabel: 'ऐसी समीक्षाएँ',
    reviewStatus: { all: 'सभी', visible: 'दिखाई देने वाली', hidden: 'छिपाई गई' },
    starsLabel: 'स्टार',
    stars: (n) => `${n} ★`,
    repliedLabel: 'शिक्षक का जवाब',
    replied: { any: 'कोई भी', yes: 'जवाब दिया', no: 'प्रतीक्षा में' },
    col: { reported: 'किसकी शिकायत', reason: 'क्यों', when: 'शिकायत', status: 'स्थिति', stars: 'स्टार', review: 'समीक्षा', course: 'पाठ्यक्रम', written: 'लिखी गई', actions: '' },
    kind: { doubt: 'शंका', reply: 'जवाब' },
    reasons: { inappropriate: 'अनुचित', spam: 'स्पैम', unsafe_for_children: 'बच्चों के लिए असुरक्षित', off_topic: 'विषय से हटकर', other: 'अन्य' },
    by: (name) => `${name} द्वारा`,
    courseOf: (title, seller) => `${title} · ${seller}`,
    noWords: 'केवल स्टार, कोई शब्द नहीं',
    reply: (seller) => `${seller} का जवाब`,
    hiddenBecause: (reason, by) => `${by} ने छिपाया: ${reason}`,
    dismiss: 'खारिज करें',
    hideDoubt: 'शंका छिपाएँ',
    hideReply: 'जवाब छिपाएँ',
    hide: 'छिपाएँ',
    show: 'फिर दिखाएँ',
    showing: 'दिखा रहे हैं…',
    dialog: {
      dismiss: { title: 'यह शिकायत खारिज करें', lead: 'शंका जैसी है वैसी रहेगी। कारण शिकायत के साथ रखा जाता है।', confirm: 'शिकायत खारिज करें' },
      hideDoubt: { title: 'यह शंका छिपाएँ', lead: 'शंका और उसके जवाब पाठ्यक्रम से हट जाते हैं। उस पर हर खुली शिकायत कार्रवाई के रूप में बंद होती है।', confirm: 'शंका छिपाएँ' },
      hideReply: { title: 'यह जवाब छिपाएँ', lead: 'केवल यह जवाब चर्चा से हटता है। उस पर हर खुली शिकायत कार्रवाई के रूप में बंद होती है।', confirm: 'जवाब छिपाएँ' },
      hideReview: { title: 'यह समीक्षा छिपाएँ', lead: 'यह पाठ्यक्रम पृष्ठ और रेटिंग से हट जाती है। इसे फिर दिखाया जा सकता है।', confirm: 'समीक्षा छिपाएँ' },
    },
    reasonLabel: 'कारण',
    reasonHint: 'आपके नाम के साथ ऑडिट में रखा जाता है।',
    reasonShort: 'कम से कम 3 अक्षरों का कारण लिखें।',
    cancel: 'रद्द करें',
    working: 'सहेज रहे हैं…',
    done: { dismissed: 'शिकायत खारिज हुई।', hidden: 'छिपा दिया। अब शिक्षार्थियों को नहीं दिखता।', shown: 'समीक्षा फिर दिखती है।' },
    stale: 'किसी और ने यह पहले ही तय कर दिया। सूची ताज़ा की गई।',
    offline: 'यह लोड नहीं हो सका: आप ऑफ़लाइन लगते हैं।',
    failed: 'यह लोड नहीं हो सका।',
    offlineAction: 'आप ऑफ़लाइन लगते हैं। कुछ नहीं बदला।',
    decideFailed: 'यह सहेजा नहीं गया। कुछ नहीं बदला।',
    emptyReports: { open: 'कोई खुली शिकायत नहीं', actioned: 'अभी किसी शिकायत पर कार्रवाई नहीं', dismissed: 'कोई खारिज शिकायत नहीं', all: 'अभी कोई शिकायत नहीं' },
    emptyReviews: 'अभी कोई समीक्षा नहीं',
    emptyFiltered: 'इन फ़िल्टरों से कुछ नहीं मिला',
    emptyAction: 'जब शिक्षार्थी लिखेंगे या शिकायत करेंगे, यहाँ दिखेगा',
  },
  shorts: {
    title: 'शॉर्ट्स समीक्षा',
    lead: 'रचनाकार शॉर्ट्स फ़ीड के लिए जो लंबवत क्लिप भेजते हैं। लाइव होने से पहले हर एक देखें; यह फ़ीड बच्चे देखते हैं। अस्वीकृति का कारण रचनाकार पढ़ता है।',
    module: 'शॉर्ट्स समीक्षा',
    filterLabel: 'ये शॉर्ट्स दिखाएँ',
    tabs: { pending: 'प्रतीक्षा में', listed: 'लाइव', rejected: 'अस्वीकृत', delisted: 'हटाए गए', withdrawn: 'वापस लिए गए' },
    stats: { pending: 'समीक्षा की प्रतीक्षा', live: 'फ़ीड पर लाइव', reports: 'लाइव शॉर्ट्स पर खुली शिकायतें', rejected: 'अस्वीकृत', shown: 'इस सूची में' },
    by: (name) => `${name} द्वारा`,
    course: (title) => `“${title}” से जुड़ा`,
    noCourse: 'कोई पाठ्यक्रम नहीं जुड़ा',
    length: (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`),
    reports: (n) => `${n} खुली शिकायत`,
    submitted: (by, day) => `${day} को ${by} ने भेजा`,
    decided: (by, day) => `${day} को ${by} ने तय किया`,
    reasonIs: 'दिया गया कारण',
    watch: 'देखें',
    approve: 'स्वीकृत करें',
    reject: 'अस्वीकार करें',
    delist: 'हटाएँ',
    cancel: 'रद्द करें',
    close: 'बंद करें',
    rejectTitle: (c) => `“${c}” अस्वीकार करें`,
    delistTitle: (c) => `“${c}” हटाएँ`,
    reasonLabel: 'कारण, जो रचनाकार पढ़ेगा',
    reasonHint: 'बताएँ क्या बदलना है, ताकि वे सुधार कर फिर भेज सकें।',
    reasonShort: 'कम से कम 5 अक्षरों का कारण लिखें।',
    confirmReject: 'शॉर्ट अस्वीकार करें',
    confirmDelist: 'हटाएँ',
    approving: 'स्वीकृत हो रहा है…',
    rejecting: 'अस्वीकार हो रहा है…',
    delisting: 'हटाया जा रहा है…',
    done: { approved: 'स्वीकृत। यह शॉर्ट्स फ़ीड पर है।', rejected: 'अस्वीकृत। रचनाकार आपका कारण देखेगा।', delisted: 'हटाया गया। इसकी खुली शिकायतें बंद हो गईं।' },
    stale: 'किसी और ने पहले तय कर दिया, या रचनाकार ने इसे वापस ले लिया। सूची ताज़ा कर दी गई।',
    offline: 'शॉर्ट्स लोड नहीं हो सके: आप ऑफ़लाइन लगते हैं।',
    failed: 'शॉर्ट्स लोड नहीं हो सके।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ तय नहीं हुआ।',
    decideFailed: 'यह नहीं हुआ। कुछ तय नहीं हुआ; फिर कोशिश करें।',
    watchFailed: 'वीडियो नहीं चल सका।',
    emptyWhat: { pending: 'समीक्षा के लिए कोई शॉर्ट नहीं', listed: 'अभी कोई शॉर्ट लाइव नहीं', rejected: 'कोई अस्वीकृत शॉर्ट नहीं', delisted: 'कोई हटाया गया शॉर्ट नहीं', withdrawn: 'कोई वापस लिया गया शॉर्ट नहीं' },
    emptyAction: 'रचनाकार जैसे भेजेंगे, नए यहाँ दिखेंगे',
    noThumb: 'कोई थंबनेल नहीं',
  },
  reported: {
    title: 'शिकायत वाले पाठ्यक्रम',
    lead: 'जिन पाठ्यक्रमों की शिक्षार्थियों और अभिभावकों ने शिकायत की है। शिकायत को पाठ्यक्रम और उसके समीक्षा इतिहास के साथ पढ़ें, फिर उसे खारिज करें, पाठ्यक्रम की बिक्री बंद करें, या रचनाकार को निलंबित करें। हर निर्णय का कारण ऑडिट में रहता है।',
    module: 'शिकायत वाले पाठ्यक्रम',
    filterLabel: 'ये शिकायतें दिखाएँ',
    tabs: { open: 'खुली', actioned: 'कार्रवाई हुई', dismissed: 'खारिज' },
    stats: { open: 'खुली शिकायतें', courses: 'शिकायत वाले पाठ्यक्रम', actioned: 'कार्रवाई हुई', dismissed: 'खारिज' },
    reasons: {
      misleading: 'भ्रामक',
      inappropriate: 'अनुचित',
      copyright: 'कॉपीराइट',
      unsafe_for_children: 'बच्चों के लिए असुरक्षित',
      spam: 'स्पैम',
      other: 'अन्य',
    },
    sellerKind: { school: 'विद्यालय', creator: 'रचनाकार' },
    entryStatus: { listed: 'बिक्री पर', under_review: 'समीक्षा में', withdrawn: 'वापस लिया गया', delisted: 'बिक्री बंद' },
    by: (name) => `${name} द्वारा`,
    reported: (day) => `${day} को शिकायत`,
    decided: (by, day) => `${day} को ${by} ने तय किया`,
    detailsIs: 'शिकायतकर्ता ने क्या देखा',
    decisionIs: 'दर्ज कारण',
    open: 'समीक्षा करें',
    detailTitle: (course) => course,
    onCourse: (n) => (n === 1 ? 'इस पाठ्यक्रम पर अकेली शिकायत' : `इस पाठ्यक्रम पर ${n} शिकायतें`),
    reportsLabel: 'शिकायतें',
    onShelf: 'पाठ्यक्रम की स्थिति',
    suspended: 'रचनाकार निलंबित',
    history: 'समीक्षा इतिहास',
    historyEmpty: 'इस पाठ्यक्रम का कोई समीक्षा निर्णय दर्ज नहीं।',
    revision: (n, decision) => `संशोधन ${n} · ${decision}`,
    detailFailed: 'शिकायत लोड नहीं हो सकी। कुछ तय नहीं हुआ।',
    dismiss: 'खारिज करें',
    delist: 'बिक्री बंद करें',
    suspend: 'रचनाकार निलंबित करें',
    cancel: 'रद्द करें',
    actionTitle: {
      dismiss: (c) => `“${c}” पर शिकायत खारिज करें`,
      delist: (c) => `“${c}” की बिक्री बंद करें`,
      suspend: (n) => `${n} को निलंबित करें`,
    },
    actionLead: {
      dismiss: 'शिकायत सही नहीं निकली। पाठ्यक्रम बिक्री पर रहेगा।',
      delist: 'पाठ्यक्रम सूची से हट जाएगा। जिन्होंने पहले खरीदा है, उनकी पहुँच बनी रहेगी।',
      suspend: 'उनके सभी पाठ्यक्रम हट जाएँगे और चेकआउट उन्हें मना करेगा। जो पैसा निपट चुका है, वह उनका रहेगा।',
    },
    reasonLabel: 'कारण, जो ऑडिट में रहेगा',
    reasonShort: 'कम से कम 3 अक्षरों का कारण लिखें।',
    confirmLabel: {
      delist: 'मैं समझता/समझती हूँ कि यह पाठ्यक्रम अभी से नहीं बिकेगा।',
      suspend: 'मैं समझता/समझती हूँ कि इस रचनाकार का कोई पाठ्यक्रम अभी से नहीं बिकेगा।',
    },
    confirmNeeded: 'पुष्टि के लिए बॉक्स चुनें।',
    confirm: { dismiss: 'शिकायत खारिज करें', delist: 'बिक्री बंद करें', suspend: 'रचनाकार निलंबित करें' },
    working: 'सहेजा जा रहा है…',
    done: {
      dismissed: 'खारिज। पाठ्यक्रम बिक्री पर है।',
      delisted: 'बिक्री बंद। खरीदारों की पहुँच बनी है।',
      suspended: (n) => `निलंबित। ${n} पाठ्यक्रम हटाए गए।`,
    },
    stale: 'किसी और ने यह शिकायत पहले तय कर दी। सूची ताज़ा कर दी गई।',
    offline: 'शिकायतें लोड नहीं हो सकीं: आप ऑफ़लाइन लगते हैं।',
    failed: 'शिकायतें लोड नहीं हो सकीं।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ तय नहीं हुआ।',
    decideFailed: 'यह नहीं हुआ। कुछ तय नहीं हुआ; फिर कोशिश करें।',
    emptyWhat: { open: 'कोई खुली शिकायत नहीं', actioned: 'अभी किसी शिकायत पर कार्रवाई नहीं', dismissed: 'कोई खारिज शिकायत नहीं' },
    emptyAction: { open: 'खारिज शिकायतें देखें', other: 'खुली शिकायतों पर लौटें' },
  },
  brands: {
    title: 'व्हाइट-लेबल ब्रांड',
    lead: 'LMS साइट पर ग्राहक का नाम, लोगो, रंग और डोमेन। जब तक TXT रिकॉर्ड यह साबित न करे कि डोमेन ग्राहक का है, उस डोमेन पर कुछ नहीं दिखाया जाता।',
    module: 'व्हाइट-लेबल ब्रांड',
    stats: { brands: 'ब्रांड', live: 'लाइव', waiting: 'DNS की प्रतीक्षा', paused: 'रुके हुए' },
    statsNote: { live: 'अपने डोमेन पर चल रहे', waiting: 'TXT रिकॉर्ड अभी नहीं मिला', paused: 'कुछ नहीं दिखा रहे' },
    col: { brand: 'ब्रांड', seller: 'विक्रेता', domain: 'डोमेन', shows: 'सूची', actions: 'कार्रवाई' },
    states: { live: 'लाइव', waiting: 'DNS की प्रतीक्षा', noDomain: 'कोई डोमेन नहीं', paused: 'रुका हुआ' },
    showsMarketplace: 'पूरा मार्केटप्लेस',
    showsOwn: 'केवल अपने कोर्स',
    add: 'नया ब्रांड',
    edit: 'बदलें',
    check: 'DNS जाँचें',
    pause: 'रोकें',
    resume: 'फिर शुरू करें',
    formNew: 'नया व्हाइट-लेबल ब्रांड',
    formEdit: (name) => `${name} बदलें`,
    seller: 'विक्रेता',
    sellerHint: 'ग्राहक: मार्केटप्लेस का विक्रेता, या इस ब्रांड के लिए खोला गया स्कूल।',
    sellerPick: 'विक्रेता चुनें',
    sellerNone: 'कोई ब्रांड की प्रतीक्षा में नहीं है। नया ग्राहक से ग्राहक खोलें।',
    sellerUnsold: (name) => `${name} - अभी कुछ बिक्री पर नहीं`,
    newCustomer: 'नया ग्राहक',
    newCustomerLead: 'अभी प्लेटफ़ॉर्म पर नहीं हैं? उनका खाता यहीं खोलें: उनका स्कूल, पहला व्यवस्थापक और एक प्लान। उनका ब्रांड इसी फ़ॉर्म पर बनता है, और डोमेन सिद्ध होते ही साइट चलने लगती है - प्रकाशित करने तक खाली।',
    name: 'साइट पर नाम',
    logo: 'लोगो का पता',
    logoHint: 'https वाली छवि का पता। खाली छोड़ें तो उनके रंगों में पत्ती का चिह्न दिखेगा।',
    colours: 'रंग',
    colour: { primary: 'मुख्य', deep: 'गहरा', cta: 'कार्रवाई बटन', ink: 'पाठ' },
    pickColour: (label) => `${label} रंग चुनें`,
    colourHint: {
      primary: 'बटन, लिंक, चुना हुआ टैब',
      deep: 'ऊपरी भाग और फ़ुटर',
      cta: 'नामांकन और ख़रीद',
      ink: 'मुख्य पाठ: सफ़ेद पर पढ़ा जाना चाहिए',
    },
    domain: 'डोमेन',
    domainHint: 'learn.customer.in जैसा होस्ट नाम - https:// और पाथ के बिना। बदलने पर फिर से साबित करना होगा।',
    showMarketplace: 'पूरा मार्केटप्लेस दिखाएँ',
    showMarketplaceHint: 'बंद: साइट पर केवल उनके अपने कोर्स, शॉर्ट्स नहीं।',
    preview: 'पूर्वावलोकन',
    previewCta: 'अभी नामांकन करें',
    previewLead: 'आपके पाठ्यक्रम को जानने वाले शिक्षकों के कोर्स',
    record: 'डोमेन साबित करें',
    recordLead: 'ग्राहक से कहें कि वे अपने DNS में यह TXT रिकॉर्ड जोड़ें, फिर यहाँ जाँचें।',
    recordName: 'रिकॉर्ड का नाम',
    recordValue: 'मान',
    copy: 'कॉपी करें',
    copied: 'कॉपी हो गया',
    proven: (day) => `${day} को साबित`,
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है…',
    cancel: 'रद्द करें',
    checking: 'जाँच हो रही है…',
    invalidHex: (label) => `${label} #1F6FEB जैसा रंग होना चाहिए।`,
    nameMissing: 'ब्रांड को एक नाम दें।',
    sellerMissing: 'चुनें कि यह ब्रांड किस विक्रेता का है।',
    created: (name) => `${name} बन गया। TXT रिकॉर्ड की जाँच के बाद उसका डोमेन लाइव होगा।`,
    saved: (name) => `${name} सहेजा गया।`,
    provenNow: (domain) => `${domain} साबित हो गया। ब्रांड लाइव है।`,
    pausedNow: (name) => `${name} रोका गया: उसके डोमेन पर मार्केटप्लेस दिखेगा।`,
    resumedNow: (name) => `${name} फिर से चल रहा है।`,
    conflict: 'उस विक्रेता का ब्रांड पहले से है, या वह डोमेन किसी और ब्रांड का है।',
    offline: 'ब्रांड लोड नहीं हो सके: लगता है आप ऑफ़लाइन हैं।',
    failed: 'ब्रांड लोड नहीं हो सके।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं सहेजा गया।',
    saveFailed: 'यह नहीं हो सका। कुछ नहीं सहेजा गया; फिर कोशिश करें।',
    emptyWhat: 'अभी कोई व्हाइट-लेबल ब्रांड नहीं',
    emptyAction: 'पहला ब्रांड बनाएँ',
  },
  moduleUsage: {
    title: 'मॉड्यूल उपयोग',
    lead: 'हर स्कूल कौन-से मॉड्यूल इस्तेमाल करता है, और कौन-से उसके पास हैं पर छुए नहीं गए। हर स्कूल के अपने ऑडिट ट्रेल से गिना गया।',
    module: 'स्कूल और प्लान (प्लेटफ़ॉर्म)',
    statUnused: 'पास हैं, 30 दिन से अप्रयुक्त',
    statUnusedNote: 'अपसेल या छोड़ने का संकेत',
    statDaily: 'रोज़ इस्तेमाल',
    statDailyNote: '30 में से 20 या अधिक दिन सक्रिय',
    statSchools: 'मापे गए स्कूल',
    filterLabel: 'दिखाएँ',
    filterAll: 'सभी स्कूल',
    filterUnused: 'अप्रयुक्त मॉड्यूल वाले',
    filterDaily: 'रोज़ इस्तेमाल वाले',
    search: 'स्कूल खोजें',
    noMatch: 'कोई स्कूल मेल नहीं खाता।',
    signIns: (signedIn, accounts) => `पिछले 30 दिन में ${accounts} में से ${signedIn} खातों ने साइन इन किया`,
    notHeld: (n) => `${n} मॉड्यूल पास नहीं`,
    unusedCount: (n) => `${n} अप्रयुक्त मॉड्यूल`,
    allInUse: 'हर मॉड्यूल इस्तेमाल में',
    flagUnused: 'अप्रयुक्त',
    flagDaily: 'रोज़',
    actions: 'कार्य',
    weekly: (n) => `इस सप्ताह ${n} लोग`,
    days: (active, window, last) => `${window} में से ${active} दिन सक्रिय · आखिरी ${last}`,
    never: (window) => `${window} दिन में कुछ नहीं`,
    offline: 'आप ऑफ़लाइन हैं, इसलिए मॉड्यूल उपयोग लोड नहीं हुआ।',
    failed: 'मॉड्यूल उपयोग लोड नहीं हुआ।',
    emptyWhat: 'अभी कोई स्कूल नहीं, इसलिए दिखाने को उपयोग नहीं।',
    emptyAction: 'एक स्कूल खोलें, वह यहाँ दिखेगा।',
  },
  quotes: {
    title: 'कोटेशन बनाएँ',
    lead: 'उत्पाद, उनके वैकल्पिक मॉड्यूल और विद्यार्थी चुनें; कीमत साथ-साथ दिखती है। इसे किसी लीड या स्कूल के लिए सहेजें और प्रधानाचार्य के लिए प्रिंट करें।',
    module: 'स्कूल और प्लान (प्लेटफ़ॉर्म)',
    statSaved: 'सहेजे गए कोटेशन',
    statOpen: 'अभी मान्य',
    statOpenValue: 'मान्य कोटेशन, प्रति माह',
    statOpenValueNote: 'GST से पहले',
    statExpired: 'अवधि समाप्त',
    stepProducts: '1. उत्पाद',
    stepModules: '2. वैकल्पिक मॉड्यूल',
    modulesLead: 'हर उत्पाद के साथ मुख्य मॉड्यूल आते हैं। स्कूल जो वैकल्पिक मॉड्यूल चाहे, वे जोड़ें।',
    pickProductFirst: 'वैकल्पिक मॉड्यूल देखने के लिए कोई उत्पाद चुनें।',
    noOptional: 'इन उत्पादों में कोई वैकल्पिक मॉड्यूल नहीं है।',
    unpriced: 'कीमत तय नहीं',
    perStudent: (amount) => `${amount} प्रति विद्यार्थी प्रति माह`,
    stepFor: '3. विद्यार्थी और किसके लिए',
    studentsLabel: 'विद्यार्थी',
    languageLabel: 'कोटेशन की भाषा',
    forLabel: 'किसके लिए',
    forLead: 'लीड',
    forSchool: 'स्कूल',
    leadLabel: 'लीड',
    schoolLabel: 'स्कूल',
    pick: 'एक चुनें',
    noneToPick: 'अभी चुनने को कुछ नहीं',
    validLabel: 'कब तक मान्य',
    validHint: 'खाली: आज से 30 दिन।',
    noteLabel: 'कोटेशन पर टिप्पणी (वैकल्पिक)',
    summaryTitle: 'कीमत',
    perMonthBeforeGst: 'प्रति माह, GST से पहले',
    nothingPicked: 'शुरू करने के लिए कोई उत्पाद चुनें।',
    perStudentLabel: 'प्रति विद्यार्थी प्रति माह',
    studentsTimes: (n) => `× ${n.toLocaleString('hi-IN')} विद्यार्थी`,
    gst: 'GST 18%',
    monthWithGst: 'GST सहित प्रति माह',
    yearWithGst: 'GST सहित प्रति वर्ष',
    save: 'कोटेशन सहेजें और नंबर दें',
    working: 'सहेजा जा रहा है…',
    basis: 'आज की सूची कीमतें। कीमतें बाद में बदलें तो भी सहेजा गया कोटेशन वही रहता है।',
    saved: (number) => `कोटेशन ${number} सहेजा गया।`,
    savedTitle: 'सहेजे गए कोटेशन',
    noQuotes: 'अभी कोई कोटेशन नहीं। पहला सहेजते ही यहाँ दिखेगा।',
    validTill: (day) => `${day} तक मान्य`,
    expiredOn: (day) => `${day} को समाप्त`,
    monthFor: (students) => `${students.toLocaleString('hi-IN')} विद्यार्थियों के लिए प्रति माह`,
    print: 'प्रिंट के लिए खोलें',
    printNow: 'प्रिंट करें या PDF सहेजें',
    closeSheet: 'बंद करें',
    problems: {
      products: 'कम से कम एक उत्पाद चुनें।',
      students: 'विद्यार्थियों की संख्या लिखें, 1 या अधिक।',
      recipient: 'वह लीड या स्कूल चुनें जिसके लिए यह है।',
    },
    mayNotWrite: 'आप कोटेशन देख सकते हैं, सहेज नहीं सकते।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं सहेजा गया।',
    failed: 'यह नहीं हो सका। कुछ नहीं सहेजा गया।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए कोटेशन बिल्डर लोड नहीं हुआ।',
    loadFailed: 'कोटेशन बिल्डर लोड नहीं हुआ।',
    emptyWhat: 'अभी किसी उत्पाद की कीमत तय नहीं, इसलिए कोटेशन नहीं बन सकता।',
    emptyAction: 'पहले स्कूल पेज पर उत्पादों की कीमत तय करें।',
    sheet: {
      title: 'कोटेशन',
      from: 'स्कूल प्रबंधन सॉफ़्टवेयर, Campus OS द्वारा',
      to: 'इनके लिए तैयार',
      dated: (day) => `दिनांक ${day}`,
      valid: (day) => `${day} तक मान्य`,
      forStudents: (n) => `${n.toLocaleString('hi-IN')} विद्यार्थियों के लिए`,
      item: 'मद',
      perStudent: 'प्रति विद्यार्थी प्रति माह',
      monthly: 'प्रति माह',
      includes: (modules) => `शामिल: ${modules}`,
      optional: 'वैकल्पिक मॉड्यूल',
      monthBeforeGst: 'प्रति माह, GST से पहले',
      terms: 'कीमतें प्रति नामांकित विद्यार्थी प्रति माह हैं, GST सहित मासिक बिल। यह कोटेशन ऊपर दी गई तारीख तक मान्य है।',
    },
  },
  moduleTiles: {
    title: (school) => `${school} के मॉड्यूल`,
    lead: 'मुख्य मॉड्यूल उत्पाद के साथ आते हैं। वैकल्पिक मॉड्यूल किसी तारीख से चालू या बंद करें; बंद होने पर कुछ मिटाया नहीं जाता।',
    open: 'मॉड्यूल',
    close: 'बंद करें',
    module: 'स्कूल और प्लान (प्लेटफ़ॉर्म)',
    names: {
      administrative: 'प्रशासन', academics: 'शैक्षणिक', examinations: 'परीक्षाएँ', accounts: 'लेखा',
      library: 'पुस्तकालय', inventory: 'इन्वेंटरी', hostel: 'छात्रावास', events: 'कार्यक्रम', sports: 'खेल',
      communication: 'संचार', learning: 'लर्निंग', transport: 'परिवहन', store: 'स्टोर', careers: 'करियर',
    },
    states: { included: 'शामिल', on: 'चालू', off: 'बंद', not_held: 'उत्पाद नहीं लिया', coming: 'जल्द आ रहा है' },
    modulesCount: (n) => `${n} मॉड्यूल`,
    perStudent: 'प्रति विद्यार्थी प्रति माह',
    monthly: 'प्रति माह',
    studentsLabel: 'विद्यार्थी',
    onPlanNote: 'यह स्कूल प्लान पर है, उत्पादों पर नहीं: इसके मॉड्यूल प्लान तय करता है। मॉड्यूल बदलने के लिए इसे कोई उत्पाद दें।',
    inBase: 'उत्पाद की कीमत में शामिल',
    notPriced: 'वैकल्पिक, अभी कीमत तय नहीं',
    priceAdd: (amount) => `+${amount} प्रति विद्यार्थी प्रति माह`,
    needs: (names) => `${names} ज़रूरी है`,
    needsWhenFees: (names) => `फ़ीस हमारे ज़रिए ली जाए तो ${names} ज़रूरी है`,
    neededBy: (names) => `${names} को इसकी ज़रूरत है`,
    scheduledOn: (day) => `${day} को चालू होगा`,
    scheduledOff: (day) => `${day} को बंद होगा`,
    switchOn: 'चालू करें',
    switchOff: 'बंद करें',
    switchTitleOn: (module, school) => `${school} के लिए ${module} चालू करें`,
    switchTitleOff: (module, school) => `${school} के लिए ${module} बंद करें`,
    switchLeadOn: 'चुनी तारीख से स्कूल इस तक पहुँचता है, जितना उसकी भूमिकाएँ अनुमति दें।',
    switchLeadOff: 'चुनी तारीख से यह छिपा और बंद रहेगा। कुछ मिटाया नहीं जाता; चालू करने पर सब लौट आता है।',
    priceNow: 'अभी',
    priceAfterLabel: 'बाद में',
    perStudentMonth: 'प्रति विद्यार्थी प्रति माह',
    fromLabel: 'कब से',
    fromHint: 'अभी के लिए खाली छोड़ें। एक वर्ष के भीतर।',
    reasonLabel: 'क्यों',
    closesNote: 'डेटा रखा जाता है और मॉड्यूल चालू होने पर लौट आता है। आगे बढ़ने के लिए पुष्टि करें।',
    switchedOn: (module) => `${module} चालू किया गया।`,
    switchedOff: (module) => `${module} बंद किया गया।`,
    neededByRefusal: (needing, module) => `${needing} को ${module} की ज़रूरत है। पहले उसे बंद करें।`,
    needsRefusal: (module, missing) => `${module} के लिए ${missing} ज़रूरी है। पहले उसे चालू करें।`,
    problems: { start: 'अभी या आगे का समय चुनें, या अभी के लिए खाली छोड़ें।', reason: 'कुछ शब्दों में कारण बताएँ।' },
    working: 'सहेजा जा रहा है…',
    cancel: 'रद्द करें',
    mayNotWrite: 'आप मॉड्यूल देख सकते हैं, बदल नहीं सकते।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
    failed: 'यह नहीं हो सका। कुछ नहीं बदला।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए मॉड्यूल लोड नहीं हो सके।',
    loadFailed: 'मॉड्यूल लोड नहीं हो सके।',
    emptyWhat: 'दिखाने के लिए कोई मॉड्यूल नहीं।',
    emptyAction: 'थोड़ी देर में फिर कोशिश करें।',
    myTitle: 'मॉड्यूल',
    myLead: 'आपके स्कूल के पास क्या है, और वह क्या माँग सकता है। बंद मॉड्यूल छिपता है; कुछ मिटाया नहीं जाता।',
    statOn: 'चालू मॉड्यूल',
    statOff: 'आप माँग सकते हैं',
    statOffNote: 'माँगें, हम जवाब देंगे',
    statComing: 'जल्द आ रहे हैं',
    coreNote: 'आपके उत्पाद के साथ आता है।',
    optionalNote: 'वैकल्पिक: प्रति विद्यार्थी कीमत।',
    ask: 'यह मॉड्यूल माँगें',
    askTitle: (module) => `${module} माँगें`,
    askLead: 'यह हमारी टीम को सपोर्ट टिकट के रूप में जाता है। हम वहीं कीमत और शुरू होने की तारीख बताएँगे।',
    noteLabel: 'कुछ और बताना हो (वैकल्पिक)',
    sendAsk: 'अनुरोध भेजें',
    asked: (module, ticket) => `${module} माँगा गया। आपका टिकट #${ticket} है।`,
    mayNotAsk: 'मॉड्यूल वही माँग सकता है जो सपोर्ट टिकट बना सकता है।',
  },
  productSales: {
    title: 'उत्पाद',
    lead: 'हम जो पाँच उत्पाद बेचते हैं, अलग-अलग या साथ में। स्कूल किसी तारीख से उत्पाद रखता है; एक भी हो तो उसके मॉड्यूल उसके उत्पाद तय करते हैं, प्लान नहीं।',
    module: 'स्कूल और प्लान (प्लेटफ़ॉर्म)',
    names: { school_erp: 'स्कूल ERP', lms: 'LMS', transport: 'परिवहन', marketplace: 'मार्केटप्लेस', careers: 'करियर' },
    blurbs: {
      school_erp: 'प्रवेश, उपस्थिति, फ़ीस, परीक्षा, समय-सारणी, HR और बाकी सब।',
      lms: 'कोर्स और असाइनमेंट, Learn ऐप और मार्केटप्लेस।',
      transport: 'रूट, स्टॉप, बसें, स्टाफ़, लाइव ट्रैकिंग और बोर्डिंग।',
      marketplace: 'अभिभावकों के लिए हमारा विक्रेता कैटलॉग और विक्रेता पोर्टल।',
      careers: 'हमारा करियर नेटवर्क और उम्मीदवार पोर्टल। सबसे बाद में।',
    },
    mrrTitle: 'उत्पाद के अनुसार मासिक आय',
    perMonth: 'प्रति माह',
    perYearLabel: 'एक वर्ष',
    schoolsWithProducts: 'उत्पादों पर स्कूल',
    byProduct: 'उत्पाद के अनुसार',
    schoolsCount: (n) => `${n} स्कूल`,
    studentsCount: (n) => `${n.toLocaleString('hi-IN')} विद्यार्थी`,
    monthlyOf: (amount) => `${amount} प्रति माह`,
    notPriced: 'अभी कीमत तय नहीं',
    perStudentMonth: 'प्रति विद्यार्थी प्रति माह',
    statSchools: 'स्कूल',
    statStudents: 'विद्यार्थी',
    statMonthly: 'प्रति माह',
    setPrice: 'कीमत तय करें',
    priceLabel: 'प्रति विद्यार्थी प्रति माह, रुपये में',
    priceHint: 'सूची कीमत। वैकल्पिक मॉड्यूल की कीमत अलग से तय होती है।',
    priceProblem: 'रुपये में कीमत लिखें, 0 या अधिक।',
    savePrice: 'कीमत सहेजें',
    priceSaved: (product) => `${product} की कीमत सहेजी गई।`,
    schoolsTitle: 'स्कूल और उनके उत्पाद',
    schoolsLead: 'किसी स्कूल को उत्पाद दें या बंद करें, अभी से या किसी तारीख से। हर बदलाव ऑडिट ट्रेल में रहता है।',
    onPlan: 'प्लान पर',
    heldSince: (day) => `${day} से`,
    startsOn: (day) => `${day} से शुरू`,
    endsOn: (day) => `${day} को बंद`,
    add: 'जोड़ें',
    end: 'बंद करें',
    addTitle: (product, school) => `${school} को ${product} दें`,
    endTitle: (product, school) => `${school} के लिए ${product} बंद करें`,
    addLead: 'चुनी तारीख से स्कूल इसके मॉड्यूल तक पहुँचता है, जितना उसकी भूमिकाएँ अनुमति दें।',
    endLead: 'चुनी तारीख से इसके मॉड्यूल बंद होते हैं। कुछ मिटाया नहीं जाता; उत्पाद लौटे तो सब लौट आता है।',
    fromLabel: 'कब से',
    fromHint: 'अभी के लिए खाली छोड़ें। एक वर्ष के भीतर।',
    reasonLabel: 'क्यों',
    closesTitle: 'इससे वे मॉड्यूल बंद होंगे जिनमें स्कूल का डेटा है:',
    closesNote: 'डेटा रखा जाता है और उत्पाद फिर लेने पर लौट आता है। आगे बढ़ने के लिए पुष्टि करें।',
    confirmClose: 'बंद करें और आगे बढ़ें',
    added: (product, school) => `${school} को ${product} दिया गया।`,
    ended: (product, school) => `${school} के लिए ${product} बंद किया गया।`,
    problems: { start: 'अभी या आगे का समय चुनें, या अभी के लिए खाली छोड़ें।', reason: 'कुछ शब्दों में कारण बताएँ।' },
    working: 'सहेजा जा रहा है…',
    cancel: 'रद्द करें',
    already: 'कुछ नहीं बदला: उस समय स्कूल पहले से ऐसा है, या उसी समय दूसरा बदलाव शुरू होता है।',
    mayNotWrite: 'आप उत्पाद देख सकते हैं, बदल नहीं सकते।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
    failed: 'यह नहीं हो सका। कुछ नहीं बदला।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए उत्पाद लोड नहीं हो सके।',
    loadFailed: 'उत्पाद लोड नहीं हो सके।',
    emptyWhat: 'अभी कोई स्कूल नहीं, इसलिए कोई उत्पाद नहीं।',
    emptyAction: 'एक स्कूल खोलें, फिर यहाँ उसे उत्पाद दें।',
  },
  payouts: {
    title: 'रचनाकार भुगतान',
    lead: 'हर रचनाकार को कितना देय है और उनके बैंक तक क्या पहुँचा, हर निपटान आयात के बाद उनकी अपनी बही से। विफल और उलटी पंक्तियाँ पहले। फ़्लैग केवल ध्यान दिलाता है; कोई पैसा नहीं हिलता।',
    module: 'रचनाकार भुगतान',
    filterLabel: 'ये भुगतान पंक्तियाँ दिखाएँ',
    tabs: { all: 'सभी', failed: 'विफल', reversed: 'उलटे', pending: 'रास्ते में', settled: 'निपटे' },
    stats: { attention: 'ध्यान चाहिए', pending: 'रास्ते में शुद्ध राशि', settled: 'निपटी शुद्ध राशि', flagged: 'फ़्लैग किए' },
    statsNote: {
      attention: (f) => `${f} पहले से फ़्लैग`,
      pending: (n) => `${n} पंक्तियाँ`,
      settled: (n) => `${n} पंक्तियाँ`,
    },
    states: { pending: 'रास्ते में', settled: 'निपटा', failed: 'विफल', reversed: 'उलटा' },
    col: { creator: 'रचनाकार', state: 'स्थिति', orders: 'बिक्री', sales: 'शिक्षार्थियों ने दिया', commission: 'कमीशन + GST', refunds: 'रिफ़ंड', net: 'रचनाकार की शुद्ध राशि', settled: 'बैंक पहुँचा', follow: 'अनुवर्ती' },
    statement: (name) => `विवरण: ${name}`,
    statementLead: 'इस रचनाकार की हर भुगतान पंक्ति, हर स्थिति में।',
    statementBack: 'सभी रचनाकार',
    openStatement: (name) => `${name} का विवरण खोलें`,
    short: (diff) => `शुद्ध राशि से ${diff} कम`,
    ref: (ref) => `संदर्भ ${ref}`,
    flagged: (by, day) => `${day} को ${by} ने फ़्लैग किया`,
    flag: 'फ़्लैग करें',
    flagTitle: (name) => `${name} के भुगतान को फ़्लैग करें`,
    flagLead: 'बताएँ क्या गलत है, जो भी इसे देखे उसके लिए। कुछ नहीं हिलता।',
    noteLabel: 'टिप्पणी',
    noteShort: 'कम से कम 3 अक्षरों की टिप्पणी लिखें।',
    confirmFlag: 'पंक्ति फ़्लैग करें',
    flagging: 'फ़्लैग हो रहा है…',
    cancel: 'रद्द करें',
    done: 'अनुवर्ती के लिए फ़्लैग किया गया।',
    stale: 'किसी और ने यह पंक्ति पहले फ़्लैग कर दी। सूची ताज़ा कर दी गई।',
    offline: 'भुगतान लोड नहीं हो सके: आप ऑफ़लाइन लगते हैं।',
    failed: 'भुगतान लोड नहीं हो सके।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ फ़्लैग नहीं हुआ।',
    flagFailed: 'यह नहीं हुआ। कुछ फ़्लैग नहीं हुआ; फिर कोशिश करें।',
    emptyWhat: { all: 'अभी कोई भुगतान पंक्ति नहीं', failed: 'कोई विफल भुगतान नहीं', reversed: 'कोई उलटा भुगतान नहीं', pending: 'रास्ते में कुछ नहीं', settled: 'अभी कुछ नहीं निपटा' },
    emptyAction: { all: 'फिर से देखें', filtered: 'सभी पंक्तियाँ दिखाएँ' },
  },
  reviews: {
    title: 'पाठ्यक्रम समीक्षा',
    lead: 'विद्यालयों और स्वतंत्र क्रिएटरों ने जो पाठ्यक्रम नेटवर्क पर बेचने के लिए प्रस्तुत किए हैं। स्वीकृति से वह खुले शिक्षार्थियों को दिखता है; अस्वीकृति का नोट विक्रेता पढ़ता है।',
    filterLabel: 'अनुरोध',
    tabs: { pending: 'प्रतीक्षारत', approved: 'स्वीकृत', rejected: 'अस्वीकृत' },
    seller: (name) => name,
    meta: (lessons, revision) => `${lessons} पाठ · संशोधन ${revision}`,
    submitted: (by, at) => `${by} ने ${at} को प्रस्तुत किया`,
    decidedBy: (by, at) => `${by} ने ${at} को निर्णय लिया`,
    noteIs: 'समीक्षक का नोट',
    preview: 'शिक्षार्थी की तरह देखें',
    approve: 'स्वीकृत करें',
    reject: 'अस्वीकृत करें',
    previewTitle: (course) => `${course} देखें`,
    previewLead: (minutes) =>
      `यह इस पाठ्यक्रम के पाठों का ${minutes} मिनट का केवल-पढ़ने वाला पूर्वावलोकन खोलता है, विद्यालय का और कुछ नहीं। नीचे का कारण विद्यालय के अपने ऑडिट रिकॉर्ड में लिखा जाता है, जहाँ वे आपका नाम और कारण पढ़ सकते हैं।`,
    previewReasonLabel: 'आप इसे क्यों खोल रहे हैं',
    previewReason: (course, revision) => `नेटवर्क समीक्षा: ${course}, संशोधन ${revision}।`,
    previewReasonShort: 'कारण एक वाक्य है, एक शब्द नहीं।',
    previewOpen: 'पूर्वावलोकन खोलें',
    previewOpening: 'खोल रहे हैं…',
    previewFailed: 'यह नहीं खुला। कुछ दर्ज नहीं हुआ।',
    previewClosed:
      'यह पाठ्यक्रम अब समीक्षा की प्रतीक्षा में नहीं है: इस पर निर्णय हो चुका है, या इसे वापस लिया या बदला गया। सूची ताज़ा की गई है। कुछ दर्ज नहीं हुआ।',
    previewPlayerLead:
      'नेटवर्क समीक्षा के लिए इस पाठ्यक्रम का केवल-पढ़ने वाला पूर्वावलोकन। यह अपने आप समाप्त होता है, और किसी शिक्षार्थी के लिए कुछ दर्ज नहीं होता।',
    previewBack: 'समीक्षा सूची पर वापस',
    previewEnded: 'यह पूर्वावलोकन समाप्त हो गया है। समीक्षा सूची से इसे फिर खोलें।',
    approveTitle: (course) => `${course} स्वीकृत करें`,
    approveNoteLabel: 'विद्यालय के लिए नोट (वैकल्पिक)',
    approveNoteHint: 'विद्यालय इसे पाठ्यक्रम के नेटवर्क स्थिति में पढ़ेगा।',
    confirmApprove: 'स्वीकृत करें और सूची में डालें',
    approving: 'स्वीकृत हो रहा है…',
    rejectTitle: (course) => `${course} अस्वीकृत करें`,
    rejectNoteLabel: 'विद्यालय को क्या बदलना है',
    rejectNoteHint: 'आवश्यक। विद्यालय इसे जस का तस पढ़ता है।',
    noteRequired: 'अस्वीकृति के साथ नोट आवश्यक है: विद्यालय को बताएँ कि क्या बदलना है।',
    confirmReject: 'नोट के साथ अस्वीकृत करें',
    rejecting: 'अस्वीकृत हो रहा है…',
    cancel: 'रद्द करें',
    stale: 'यह समीक्षा पुरानी है: विद्यालय ने पाठ्यक्रम बदल दिया या किसी और ने निर्णय ले लिया। सूची ताज़ा की गई है। कुछ दर्ज नहीं हुआ।',
    decideFailed: 'निर्णय दर्ज नहीं हुआ। कृपया फिर प्रयास करें।',
    offlineAction: 'आप ऑफ़लाइन हैं। निर्णय और पूर्वावलोकन के लिए कनेक्शन चाहिए; कुछ भेजा नहीं गया।',
    decided: { approved: 'स्वीकृत किया गया।', rejected: 'नोट के साथ अस्वीकृत किया गया।' },
    emptyWhat: { pending: 'कोई पाठ्यक्रम समीक्षा की प्रतीक्षा में नहीं है', approved: 'अभी कुछ स्वीकृत नहीं', rejected: 'अभी कुछ अस्वीकृत नहीं' },
    emptyAction: 'विद्यालयों के प्रस्तुत करते ही वे यहाँ आएँगे',
    failed: 'समीक्षा सूची लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए समीक्षा सूची लोड नहीं हो सकी।',
    module: 'प्लेटफ़ॉर्म संचालन',
    sellerFilterLabel: 'विक्रेता',
    sellerTabs: { all: 'सभी विक्रेता', school: 'विद्यालय', creator: 'क्रिएटर' },
    creatorBadge: 'स्वतंत्र क्रिएटर',
    kyc: (state) => `KYC: ${state}`,
    kycHint: 'क्रिएटर का पाठ्यक्रम तभी बिकता है जब उनका KYC सक्रिय हो।',
    openCreator: 'क्रिएटर प्रोफ़ाइल',
  },
  creators: {
    title: 'क्रिएटर',
    lead: 'मार्केटप्लेस पर बेचने वाले स्वतंत्र शिक्षक। क्रिएटर तभी बिक्री पर आता है जब Route उनका लिंक्ड खाता सक्रिय कर दे और आप उनका KYC स्वीकृत करें; जानकारी माँगने, अस्वीकृत करने और निलंबित करने के लिए ऐसा कारण चाहिए जिसे क्रिएटर पढ़ता है।',
    filterLabel: 'KYC स्थिति',
    states: {
      submitted: 'प्रतीक्षारत',
      needs_info: 'जानकारी चाहिए',
      active: 'सक्रिय',
      suspended: 'निलंबित',
      rejected: 'अस्वीकृत',
      draft: 'जमा नहीं किया',
    },
    pan: 'PAN',
    bank: 'बैंक खाता',
    bankLast4: (last4) => `•••• ${last4}`,
    ifsc: 'IFSC',
    route: 'Route',
    routeNone: 'नहीं खुला',
    submittedOn: (at) => `${at} को जमा किया`,
    changedOn: (at) => `${at} को बदला`,
    notYet: '—',
    openProfile: 'प्रोफ़ाइल खोलें',
    canSell: 'बिक्री पर',
    cannotSell: 'बिक्री पर नहीं',
    emptyWhat: {
      submitted: 'कोई क्रिएटर KYC निर्णय की प्रतीक्षा में नहीं है',
      needs_info: 'किसी से और जानकारी नहीं माँगी गई',
      active: 'अभी कोई क्रिएटर सक्रिय नहीं है',
      suspended: 'कोई क्रिएटर निलंबित नहीं है',
      rejected: 'कोई क्रिएटर अस्वीकृत नहीं हुआ',
      draft: 'साइन अप करने वाले हर क्रिएटर ने जमा कर दिया है',
    },
    emptyAction: 'क्रिएटर स्टूडियो में अपना PAN और बैंक खाता जमा करते ही यहाँ दिखेंगे',
    failed: 'क्रिएटर सूची लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए क्रिएटर सूची लोड नहीं हो सकी।',
    module: 'क्रिएटर KYC',
    back: 'सभी क्रिएटर',
    profileLead: 'क्रिएटर ने जो जमा किया, जैसा API रखता है, और Route उनके लिंक्ड खाते के बारे में क्या कहता है।',
    factsTitle: 'KYC',
    legalName: 'कानूनी नाम',
    stateCode: 'राज्य कोड',
    revision: 'संशोधन',
    submitted: 'जमा किया',
    changed: 'स्थिति बदली',
    masked: 'जैसा रखा गया, छिपाकर। पूरा PAN और खाता संख्या Route के पास गए और यहाँ नहीं रखे जाते।',
    routeTitle: 'Route लिंक्ड खाता',
    routeAccount: 'खाता',
    routeStatus: 'Route कहता है',
    routeError: 'Route का पिछला इनकार',
    routeNotOpened: 'अभी कोई लिंक्ड खाता नहीं। क्रिएटर के जमा करने पर खुलता है।',
    routeReady: 'Route ने सक्रिय किया',
    routePending: 'Route ने अभी सक्रिय नहीं किया',
    reasonIs: 'क्रिएटर जो कारण पढ़ता है',
    actionsTitle: 'निर्णय',
    noActions: (state) => `KYC के ${state} रहते कोई निर्णय नहीं लेना है।`,
    decisions: { approve: 'स्वीकृत करें', ask_for_info: 'जानकारी माँगें', reject: 'अस्वीकृत करें', suspend: 'निलंबित करें' },
    decisionTitle: {
      approve: (name) => `${name} को स्वीकृत करें`,
      ask_for_info: (name) => `${name} से जानकारी माँगें`,
      reject: (name) => `${name} को अस्वीकृत करें`,
      suspend: (name) => `${name} को निलंबित करें`,
    },
    reasonLabel: {
      ask_for_info: 'क्रिएटर को क्या भेजना या सुधारना है',
      reject: 'KYC क्यों अस्वीकृत है',
      suspend: 'क्रिएटर क्यों निलंबित है',
    },
    reasonHint: 'आवश्यक। क्रिएटर इसे जस का तस पढ़ता है।',
    reasonRequired: 'इसके लिए ऐसा कारण चाहिए जिसे क्रिएटर पढ़ सके: एक वाक्य, एक शब्द नहीं।',
    approveHint: 'क्रिएटर को बिक्री पर लाता है। उनके पाठ्यक्रम फिर भी एक-एक कर समीक्षा से गुज़रते हैं।',
    approveNeedsRoute: 'Route ने अभी इस क्रिएटर का लिंक्ड खाता सक्रिय नहीं किया है, इसलिए स्वीकृति अस्वीकार होगी। Route की प्रतीक्षा करें, या क्रिएटर से जानकारी माँगें।',
    confirm: {
      approve: 'स्वीकृत करें और बिक्री पर लाएँ',
      ask_for_info: 'अनुरोध भेजें',
      reject: 'इस कारण से अस्वीकृत करें',
      suspend: 'इस कारण से निलंबित करें',
    },
    deciding: 'दर्ज हो रहा है…',
    cancel: 'रद्द करें',
    decided: {
      approve: 'स्वीकृत। क्रिएटर बिक्री पर है।',
      ask_for_info: 'भेजा गया। दोबारा जमा करने तक क्रिएटर बिक्री पर नहीं है।',
      reject: 'आपके कारण के साथ अस्वीकृत।',
      suspend: 'निलंबित। क्रिएटर बिक्री पर नहीं है।',
    },
    stale: 'आपके खोलने के बाद यह KYC बदल गया: क्रिएटर ने दोबारा जमा किया या किसी और ने निर्णय लिया। इसे फिर से लोड किया गया है। कुछ दर्ज नहीं हुआ।',
    decideFailed: 'निर्णय दर्ज नहीं हुआ। कृपया फिर प्रयास करें।',
    offlineAction: 'आप ऑफ़लाइन हैं। निर्णय के लिए कनेक्शन चाहिए; कुछ भेजा नहीं गया।',
    coursesTitle: 'समीक्षा में पाठ्यक्रम',
    coursesLead: 'पाठ्यक्रम समीक्षा सूची में इस क्रिएटर के पाठ्यक्रम।',
    coursesEmpty: 'इस क्रिएटर ने अभी समीक्षा के लिए कोई पाठ्यक्रम नहीं दिया है।',
    coursesHidden: 'पाठ्यक्रम समीक्षा आपकी अनुमतियों में नहीं है, इसलिए इस क्रिएटर के पाठ्यक्रम नहीं दिखाए गए।',
    coursesFailed: 'क्रिएटर के पाठ्यक्रम लोड नहीं हो सके।',
    openReviews: 'पाठ्यक्रम समीक्षा खोलें',
    notFound: 'ऐसा कोई क्रिएटर नहीं',
    notFoundAction: 'लिंक पुराना हो सकता है। क्रिएटर सूची पर वापस जाएँ।',
    profileFailed: 'यह क्रिएटर लोड नहीं हो सका।',
    profileOffline: 'आप ऑफ़लाइन हैं, इसलिए यह क्रिएटर लोड नहीं हो सका।',
    detailsTitle: 'पूरा विवरण',
    detailsLead: 'पूरा PAN, बैंक खाता और पता समीक्षा के लिए रखे गए हैं। इन्हें देखना आपके नाम से दर्ज होता है।',
    revealDetails: 'पूरा विवरण देखें',
    hideDetails: 'छिपाएँ',
    revealTitle: (name) => `${name} का पूरा विवरण देखें`,
    revealWarning: 'किसी क्रिएटर का पूरा PAN और बैंक खाता देखने पर हर बार आपका नाम दर्ज किया जाता है।',
    revealConfirm: 'दर्ज करें और देखें',
    revealing: 'खोल रहे हैं…',
    revealFailed: 'विवरण नहीं खुल सका। कुछ नहीं दिखाया गया; कृपया फिर कोशिश करें।',
    detailsNotKept: 'इस क्रिएटर ने विवरण रखे जाने से पहले जमा किया था। उन्हें एक बार फिर जमा करना होगा।',
    needsAccess: 'क्रिएटर KYC पर इसके लिए ज़रूरी अधिकार आपके पास नहीं है।',
    email: 'ईमेल',
    accountNumber: 'खाता संख्या',
    address: 'पता',
    routeNotSetUp: 'Razorpay अभी Campus OS पर सेट नहीं है।',
    connectTitle: 'Razorpay',
    connectLead: 'इस क्रिएटर के रखे गए विवरण Razorpay को भेजें ताकि उनका लिंक्ड खाता खोला जा सके।',
    connectSend: 'Razorpay को भेजें',
    connecting: 'भेज रहे हैं…',
    connected: 'Razorpay को भेज दिया गया।',
    connectRefused: 'Razorpay ने ये विवरण अस्वीकार कर दिए।',
    connectSilent: 'Razorpay ने जवाब नहीं दिया। कुछ नहीं बदला; आप फिर कोशिश कर सकते हैं।',
  },
  disputes: {
    title: 'धनवापसी विवाद',
    lead: 'नेटवर्क धनवापसी नीति से बाहर के अनुरोध। स्वीकृति से शिक्षार्थी को विक्रेता के खाते से पूरी राशि लौटती है; अस्वीकृति का नोट शिक्षार्थी पढ़ता है।',
    refusal: {
      not_paid: 'भुगतान नहीं मिला',
      window_closed: 'धनवापसी की अवधि समाप्त',
      watched_too_much: 'बहुत अधिक देखा गया',
    },
    paidOn: 'भुगतान की तिथि',
    refundUntil: 'धनवापसी योग्य तिथि तक',
    watched: 'देखा गया',
    askedOn: 'अनुरोध की तिथि',
    reasonIs: 'शिक्षार्थी का कारण',
    approve: 'स्वीकृत करें',
    refuse: 'अस्वीकार करें',
    approveTitle: (course) => `${course} की धनवापसी`,
    approveNoteLabel: 'नोट (वैकल्पिक)',
    approveNoteHint: (amount) => `${amount} पूरी लौटाई जाएगी, विक्रेता के चालान के विरुद्ध जीएसटी क्रेडिट नोट के साथ।`,
    confirmApprove: 'स्वीकृत करें और लौटाएँ',
    approving: 'लौटा रहे हैं…',
    refuseTitle: (course) => `${course} की धनवापसी अस्वीकार करें`,
    refuseNoteLabel: 'अस्वीकार करने का कारण',
    refuseNoteHint: 'आवश्यक। शिक्षार्थी इसे जैसा लिखा है वैसा ही पढ़ता है।',
    noteRequired: 'अस्वीकृति के लिए नोट चाहिए: शिक्षार्थी को कारण बताएँ।',
    confirmRefuse: 'इस नोट के साथ अस्वीकार करें',
    refusing: 'अस्वीकार कर रहे हैं…',
    cancel: 'रद्द करें',
    stale: 'इस विवाद पर किसी और ने पहले ही निर्णय ले लिया है। सूची ताज़ा की गई। कुछ दर्ज नहीं हुआ।',
    decideFailed: 'यह निर्णय दर्ज नहीं हुआ। कृपया फिर कोशिश करें।',
    aggregator: 'भुगतान एग्रीगेटर ने धनवापसी पूरी नहीं की। कुछ नहीं काटा गया; आप फिर कोशिश कर सकते हैं।',
    offlineAction: 'आप ऑफ़लाइन हैं। निर्णय के लिए कनेक्शन चाहिए; कुछ नहीं भेजा गया।',
    decided: { approved: 'स्वीकृत। धनवापसी शुरू हो गई।', refused: 'आपके नोट के साथ अस्वीकृत।' },
    emptyWhat: 'कोई धनवापसी विवाद प्रतीक्षा में नहीं',
    emptyAction: 'जब कोई शिक्षार्थी नीति से बाहर माँगेगा, वह यहाँ दिखेगा',
    failed: 'विवाद सूची लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए विवाद सूची लोड नहीं हो सकी।',
    module: 'नेटवर्क धनवापसी विवाद',
  },
  marketplace: {
    title: 'मार्केटप्लेस',
    lead: 'शिक्षार्थियों ने मार्केटप्लेस पर कितना चुकाया, प्लेटफ़ॉर्म ने कितना रखा, रिफ़ंड, कौन जुड़ा, और कौन-से कोर्स बिकते और पूरे होते हैं। लोगों की छोटी गिनती छिपाई जाती है ताकि किसी की पहचान न हो।',
    module: 'मार्केटप्लेस विश्लेषण',
    rangeLabel: 'अवधि',
    ranges: { d7: 'पिछले 7 दिन', d30: 'पिछले 30 दिन', d90: 'पिछले 90 दिन', year: 'पिछले 12 महीने' },
    periodLabel: 'के अनुसार',
    periods: { day: 'दिन', week: 'सप्ताह', month: 'महीना' },
    kpi: { gmv: 'शिक्षार्थियों ने चुकाया (GMV)', commission: 'प्लेटफ़ॉर्म कमीशन', refunds: 'रिफ़ंड', orders: 'ऑर्डर' },
    kpiNote: {
      gmv: (net) => `रिफ़ंड के बाद ${net}`,
      commission: (gst) => `साथ में ${gst} GST, रिफ़ंड घटाकर`,
      refunds: (n) => `${n} रिफ़ंड`,
      orders: (school, creator) => `स्कूलों से ${school} · क्रिएटरों से ${creator}`,
    },
    salesTitle: 'अवधि के अनुसार बिक्री',
    seriesGmv: 'शिक्षार्थियों ने चुकाया (₹)',
    seriesCommission: 'कमीशन (₹)',
    seriesRefunds: 'रिफ़ंड (₹)',
    sellersTitle: 'किसने बेचा',
    sellers: { school: 'स्कूल', creator: 'क्रिएटर' },
    sellersCentre: 'ऑर्डर',
    signupsTitle: 'कौन जुड़ा',
    signups: { adults: 'वयस्क', children: 'माता-पिता द्वारा जोड़े गए बच्चे', creators: 'नए क्रिएटर' },
    withheld: 'छिपा',
    withheldNote: (n) => `1 से ${n - 1} तक की गिनती छिपाई जाती है, ताकि किसी की पहचान न हो।`,
    completionTitle: 'कोर्स पूरा किया',
    completionLabel: '90% या अधिक देखा',
    completionNote: (learners) => `इस अवधि में खरीदने वाले ${learners} शिक्षार्थियों में से`,
    completionWithheld: 'इस अवधि में दिखाने लायक शिक्षार्थी नहीं।',
    topSalesTitle: 'बिक्री में शीर्ष कोर्स',
    topCompletionTitle: 'सबसे ज़्यादा पूरे हुए कोर्स',
    orders: (n) => `${n} ऑर्डर`,
    completed: (pct) => `${pct} पूरा`,
    noCourses: 'इस अवधि में कोई बिक्री नहीं।',
    noCompletion: 'इस अवधि में किसी कोर्स के 5 शिक्षार्थी नहीं।',
    refundsTitle: 'रिफ़ंड अनुरोध',
    refundPolicy: 'तुरंत रिफ़ंड (वादे के भीतर)',
    refundDispute: 'Campus OS को भेजे गए (वादे के बाहर)',
    refundOpen: 'निर्णय की प्रतीक्षा',
    refundDeclined: 'अस्वीकृत',
    creatorsTitle: 'बिक्री के अनुसार क्रिएटर',
    colCreator: 'क्रिएटर',
    colOrders: 'ऑर्डर',
    colSales: 'शिक्षार्थियों ने चुकाया',
    colCommission: 'कमीशन',
    noCreators: 'इस अवधि में किसी क्रिएटर ने कुछ नहीं बेचा।',
    emptyWhat: 'इस अवधि में मार्केटप्लेस पर कोई गतिविधि नहीं',
    emptyAction: 'लंबी अवधि चुनें',
    failed: 'मार्केटप्लेस के आँकड़े लोड नहीं हो सके।',
    offline: 'मार्केटप्लेस के आँकड़े लोड नहीं हो सके: आप ऑफ़लाइन लगते हैं।',
  },
  commission: {
    stats: { schools: 'स्कूलों का डिफ़ॉल्ट', creators: 'क्रिएटरों का डिफ़ॉल्ट', overrides: 'लागू ओवरराइड', promos: 'चल रहे प्रमोशन' },
    statNone: 'तय नहीं',
    kindLabel: 'किसकी बिक्री',
    kinds: { school: 'स्कूल', creator: 'क्रिएटर' },
    scopeLabel: 'किस पर लागू',
    scopes: { default: 'सभी (डिफ़ॉल्ट)', category: 'एक श्रेणी', creator: 'एक क्रिएटर', course: 'एक कोर्स' },
    scopeShort: { default: 'डिफ़ॉल्ट', category: 'श्रेणी', creator: 'क्रिएटर', course: 'कोर्स' },
    defaultName: (kind) => (kind === 'creator' ? 'हर क्रिएटर' : 'हर स्कूल'),
    targetLabel: 'कौन-सा',
    targetSearch: 'शीर्षक या नाम से खोजें',
    targetPick: 'एक चुनें',
    targetNone: 'कुछ नहीं मिला',
    targetFailed: 'सूची लोड नहीं हो सकी।',
    endLabel: 'समाप्ति (वैकल्पिक)',
    endHint: 'प्रमोशन के लिए। समाप्त होने पर, उसके नीचे जो लागू था वही फिर लागू होता है।',
    promoLabel: 'प्रमोशन का नाम (वैकल्पिक)',
    pastSales: 'केवल इसकी शुरुआत से खुले ऑर्डर इसे लेते हैं। पिछली बिक्री, उनके रिफ़ंड और इनवॉइस उसी दर पर रहते हैं जिस पर बिके थे।',
    colAppliesTo: 'किस पर लागू',
    colUntil: 'तक',
    runsOn: 'चलता रहता है',
    overlaps: 'दूसरे से टकराता है',
    filterAll: 'सभी',
    filterScope: 'दायरा',
    filterStatus: 'स्थिति',
    previewTitle: 'कौन-सी दर लागू होगी',
    previewLead: 'एक कोर्स चुनें, और अभी नहीं तो एक समय। लागू सबसे विशिष्ट नियम जीतता है: कोर्स, फिर उसका क्रिएटर, फिर उसकी श्रेणी, फिर डिफ़ॉल्ट।',
    previewCourse: 'कोर्स',
    previewAt: 'समय',
    previewAtHint: 'अभी के लिए खाली छोड़ें।',
    previewWins: 'लागू',
    previewOffers: 'यहाँ लागू',
    previewNothing: 'यहाँ कुछ नहीं',
    previewNone: 'इस कोर्स पर कोई नियम लागू नहीं: चेकआउट बिक्री से इनकार करेगा।',
    previewFailed: 'पूर्वावलोकन लोड नहीं हो सका।',
    previewPick: 'कोर्स चुनें और देखें कि उसकी बिक्री कौन-सी दर लेगी।',
    title: 'नेटवर्क कमीशन',
    lead: 'नेटवर्क पर पाठ्यक्रम की बिक्री से प्लेटफ़ॉर्म जो लेता है। एक संचालक किसी आगे के समय से दर प्रस्तावित करता है और कोई दूसरा उसे स्वीकृत करता है। पहले से खुले ऑर्डर अपनी दर पर ही रहते हैं।',
    inForce: 'नए ऑर्डरों पर लागू',
    noneInForce: 'अभी कोई दर शुरू नहीं हुई।',
    terms: (gst, account, from) => `जीएसटी ${gst} · ${account} को · ${from} से`,
    noAccount: 'कोई खाता नहीं',
    pendingTitle: (rate, from) => `प्रस्तावित: ${from} से ${rate}`,
    proposedBy: (by, at, expires) => `${by} ने ${at} को प्रस्तावित किया। कोई स्वीकृत न करे तो यह ${expires} को समाप्त हो जाएगा।`,
    waitingOnAnother: 'यह आपका प्रस्ताव है, इसलिए किसी दूसरे संचालक को इसे स्वीकृत करना होगा।',
    state: { pending: 'स्वीकृति की प्रतीक्षा' },
    approve: 'स्वीकृत करें',
    withdraw: 'वापस लें',
    working: 'हो रहा है…',
    approved: 'स्वीकृत। दर अपने शुरू होने के बाद खुले ऑर्डरों पर लागू होगी।',
    withdrawn: 'वापस लिया गया। लागू दर नहीं बदली।',
    proposed: 'प्रस्तावित। दूसरे संचालकों को सूचना भेजी गई; उनमें से किसी के स्वीकृत करने तक कुछ नहीं बदलता।',
    stale: 'किसी और ने पहले निर्णय ले लिया, या यह समाप्त हो गया। पेज ताज़ा किया गया है। कुछ दर्ज नहीं हुआ।',
    ownProposal: 'यह दर आपने प्रस्तावित की है, इसलिए किसी और को इसे स्वीकृत करना होगा।',
    mayNotPropose: 'आप दर देख सकते हैं, पर प्रस्तावित नहीं कर सकते।',
    actFailed: 'यह दर्ज नहीं हुआ। कृपया फिर प्रयास करें।',
    offlineAction: 'आप ऑफ़लाइन हैं। प्रस्ताव और स्वीकृति के लिए कनेक्शन चाहिए; कुछ भेजा नहीं गया।',
    proposeTitle: 'नई दर प्रस्तावित करें',
    proposeLead: 'प्रतीक्षा में पड़ा कोई प्रस्ताव इससे बदल जाएगा। किसी दूसरे संचालक को सात दिन के भीतर और दर शुरू होने से पहले इसे स्वीकृत करना होगा।',
    rateLabel: 'कमीशन (%)',
    rateHint: 'जीएसटी से पहले पाठ्यक्रम मूल्य का। 0 से 50।',
    gstLabel: 'कमीशन पर जीएसटी (%)',
    accountLabel: 'प्लेटफ़ॉर्म का लिंक्ड खाता',
    accountHint: 'acc_… 0% से ऊपर की दर के लिए आवश्यक।',
    startLabel: 'शुरू',
    startHint: 'अभी के बाद, और एक वर्ष के भीतर।',
    noteLabel: 'क्यों',
    propose: 'प्रस्तावित करें',
    problems: {
      rate: 'कमीशन 0 से 50 के बीच की संख्या है।',
      gst: 'कमीशन पर जीएसटी 0 से 28 के बीच की संख्या है।',
      account: 'लिंक्ड खाते की आईडी acc_ से शुरू होती है।',
      needsAccount: '0% से ऊपर की दर के लिए प्लेटफ़ॉर्म का लिंक्ड खाता चाहिए।',
      start: 'नई दर अभी के बाद शुरू होती है।',
      note: 'कुछ शब्दों में कारण लिखें: स्वीकृत करने वाला इसे पढ़ता है।',
     target: 'यह किस श्रेणी, क्रिएटर या कोर्स पर लागू है, चुनें।', end: 'समाप्ति शुरुआत के बाद होनी चाहिए, और डिफ़ॉल्ट कभी समाप्त नहीं होता।' },
    historyTitle: 'सभी दरें',
    colRate: 'दर',
    colFrom: 'से',
    colStatus: 'स्थिति',
    colDecided: 'निर्णयकर्ता',
    rateStatus: { scheduled: 'निर्धारित', in_force: 'लागू', ended: 'समाप्त', past: 'पिछली' },
    emptyWhat: 'कोई कमीशन शर्तें दर्ज नहीं हैं',
    emptyAction: 'शर्तें माइग्रेशन से आती हैं; इंजीनियरिंग से पूछें',
    failed: 'कमीशन लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए कमीशन लोड नहीं हो सका।',
    module: 'नेटवर्क कमीशन',
  },
  claudeAddon: {
    title: 'Claude ऐड-ऑन',
    lead: 'चुनें कि आपके स्कूल के लिए कौन-सा Claude मॉडल पढ़े और, चाहें तो, मासिक खर्च की सीमा। ऐड-ऑन प्लेटफ़ॉर्म चालू करता है; Claude केवल सुझाव देता है, और निर्णय व्यक्ति लेता है।',
    module: 'claude ऐड-ऑन',
    chooseTitle: 'मॉडल',
    estimateNote: 'दिखाई गई लागत प्रति विद्यार्थी प्रति वर्ष का मोटा अनुमान है, हमारे योजना-आँकड़ों से। यह कोटेशन नहीं है; बिल वास्तविक उपयोग के अनुसार आएगा।',
    defaultNote: 'आपने अभी चुना नहीं है, इसलिए Sonnet उपयोग में है।',
    tierName: { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', auto: 'ऑटो' },
    tierBlurb: {
      haiku: 'सबसे तेज़ और सस्ता। टाइप किए या साफ़ लिखे काम के लिए अच्छा।',
      sonnet: 'हर काम के लिए संतुलित विकल्प।',
      opus: 'सबसे सावधान पाठक। कठिन लिखावट और लंबे उत्तरों के लिए सबसे अच्छा।',
      auto: 'हर काम के लिए मॉडल खुद चुनता है, ताकि आसान काम सस्ते रहें।',
    },
    perStudent: (cost) => `लगभग ${cost} प्रति विद्यार्थी प्रति वर्ष (अनुमान)`,
    modelIs: (model) => `मॉडल: ${model}`,
    autoModel: 'मॉडल: हर काम के लिए अलग',
    capLabel: 'मासिक सीमा (अमेरिकी डॉलर)',
    capHint: 'वैकल्पिक। सीमा न चाहें तो खाली छोड़ें। महीने का खर्च सीमा तक पहुँचते ही सशुल्क Claude काम अगले महीने या ऊँची सीमा तक रुक जाता है।',
    capApprox: (inr, rate) => `लगभग ${inr} (अनुमानित दर ₹${rate} प्रति डॉलर, लाइव दर नहीं)`,
    noCap: 'कोई सीमा नहीं: खर्च पर रोक नहीं है।',
    problems: {
      notNumber: 'सीमा डॉलर की संख्या होनी चाहिए।',
      negative: 'सीमा 0 से कम नहीं हो सकती।',
      zero: 'सीमा कम से कम $0.01 होनी चाहिए। सीमा न चाहें तो खाली छोड़ें।',
      tooHigh: 'सीमा प्रति माह $100,000 से अधिक नहीं हो सकती।',
      cents: 'सीमा में दशमलव के बाद अधिकतम दो अंक हो सकते हैं।',
    },
    spendTitle: (since) => `इस महीने का खर्च (${since} से)`,
    spendNoCap: (inr) => `लगभग ${inr}। कोई सीमा तय नहीं है।`,
    spendOfCap: (cap, inr) => `${cap} की सीमा में से · लगभग ${inr}`,
    capReached: 'मासिक सीमा पूरी हो गई है। सशुल्क Claude काम अगले महीने तक या सीमा बढ़ाने तक रुका है।',
    save: 'सहेजें',
    working: 'हो रहा है…',
    saved: 'सहेज दिया गया।',
    stale: 'आपके बदलाव के दौरान ऐड-ऑन बंद कर दिया गया, इसलिए कुछ सहेजा नहीं गया। पेज फिर से लोड हो गया है।',
    mayNotChange: 'आप इसे पढ़ सकते हैं, बदल नहीं सकते।',
    actFailed: 'यह सहेजा नहीं जा सका। कुछ नहीं बदला।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ सहेजा नहीं गया; जुड़ने पर फिर कोशिश करें।',
    off: 'बंद',
    askTitle: 'Claude ऐड-ऑन चालू नहीं है',
    askBody: 'प्लेटफ़ॉर्म से अपने स्कूल के लिए इसे चालू करने को कहें। चालू होने पर आप यहीं मॉडल और मासिक सीमा चुन सकेंगे।',
    emptyWhat: 'अभी कोई मॉडल उपलब्ध नहीं है।',
    emptyAction: 'प्लेटफ़ॉर्म से पूछें',
    failed: 'Claude ऐड-ऑन लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए Claude ऐड-ऑन लोड नहीं हो सका।',
  },
  schoolSupport: {
    title: 'सहायता',
    lead: 'प्लेटफ़ॉर्म टीम से मदद मांगें और बातचीत यहीं देखें।',
    module: 'सहायता',
    raise: 'टिकट बनाएं',
    colNumber: 'क्र.',
    colSubject: 'विषय',
    colStatus: 'स्थिति',
    colUpdated: 'आख़िरी गतिविधि',
    status: { open: 'खुला', inProgress: 'प्रगति में', waitingOnSchool: 'आपके उत्तर की प्रतीक्षा', closed: 'बंद' },
    categoryLabel: 'श्रेणी',
    category: { billing: 'बिलिंग', bug: 'कुछ काम नहीं कर रहा', howTo: 'कैसे करें', data: 'मेरा डेटा', other: 'अन्य' },
    priorityLabel: 'प्राथमिकता',
    priority: { low: 'कम', normal: 'सामान्य', urgent: 'अत्यावश्यक' },
    subjectLabel: 'विषय',
    bodyLabel: 'क्या हुआ',
    send: 'भेजें',
    cancel: 'रद्द करें',
    back: 'सभी टिकट',
    ticketTitle: (n) => `टिकट #${n}`,
    fromSchool: 'आप',
    fromSupport: 'सहायता',
    replyLabel: 'आपका उत्तर',
    replySend: 'उत्तर दें',
    closedNote: 'यह टिकट बंद है। और मदद चाहिए तो नया टिकट बनाएं।',
    rateTitle: 'इसमें मिली सहायता कैसी थी?',
    rateStar: (n) => `5 में से ${n}`,
    rateComment: 'कुछ और कहना है? (वैकल्पिक)',
    rateSend: 'रेटिंग भेजें',
    rated: (n, comment) => `आपने इसे 5 में से ${n} दिए${comment ? `: ${comment}` : '।'}`,
    rateFailed: 'रेटिंग नहीं भेजी जा सकी। फिर कोशिश करें।',
    raised: 'आपका टिकट भेज दिया गया।',
    replied: 'आपका उत्तर भेज दिया गया।',
    closedConflict: 'इसी बीच यह टिकट बंद हो गया। नया टिकट बनाएं।',
    sendFailed: 'यह भेजा नहीं जा सका। कुछ सहेजा नहीं गया।',
    emptyWhat: 'आपने अभी कोई टिकट नहीं बनाया है।',
    emptyAction: 'टिकट बनाएं',
    failed: 'आपके टिकट लोड नहीं हो सके।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए आपके टिकट लोड नहीं हो सके।',
    threadFailed: 'यह टिकट लोड नहीं हो सका।',
    listSearch: 'विषय या टिकट संख्या खोजें...',
    raisedFrom: 'बना (से)',
    raisedTo: 'बना (तक)',
    filterAll: 'सभी',
    listNoMatch: 'इन फ़िल्टर से कोई टिकट मेल नहीं खाता।',
    clearFilters: 'फ़िल्टर हटाएँ',
  },
  supportImages: {
    attach: 'तस्वीर जोड़ें',
    hint: (count, max) => `${max} में से ${count} तस्वीरें। आप संदेश में तस्वीर पेस्ट या ड्रॉप भी कर सकते हैं।`,
    remove: (name) => `${name} हटाएं`,
    tooMany: 'एक संदेश के साथ केवल 5 तस्वीरें जा सकती हैं।',
    notImage: (name) => `${name} JPEG, PNG या WebP तस्वीर नहीं है, इसलिए छोड़ दी गई।`,
    tooBig: (name) => `${name} छोटी करने के बाद भी 10 MB से बड़ी है, इसलिए छोड़ दी गई।`,
    offline: 'आप ऑफ़लाइन हैं, इसलिए तस्वीरें नहीं जोड़ी जा सकतीं।',
    imageFailed: 'लोड नहीं हो सकी।',
    retry: 'फिर कोशिश करें',
    open: (name) => `${name} पूरे आकार में खोलें`,
    messageImages: 'इस संदेश की तस्वीरें',
    refused: 'सर्वर ने एक तस्वीर स्वीकार नहीं की। कुछ भेजा नहीं गया।',
  },
  supportDesk: {
    priorityLabel: 'प्राथमिकता',
    internalTag: 'आंतरिक नोट - स्कूल इसे नहीं देखता',
    addNote: 'आंतरिक नोट जोड़ें',
    noteAdded: 'आंतरिक नोट जुड़ गया।',
    savedReplies: 'सहेजा उत्तर डालें',
    noSavedReplies: 'अभी कोई सहेजा उत्तर नहीं।',
    manageReplies: 'सहेजे उत्तर',
    repliesTitle: 'सहेजे उत्तर',
    repliesLead: 'डेस्क के अक्सर दिए जाने वाले उत्तर। उत्तर में डालें, ज़रूरत हो तो बदलें, फिर भेजें।',
    replyTitle: 'शीर्षक',
    replyBody: 'उत्तर',
    newReply: 'नया सहेजा उत्तर',
    saveReply: 'सहेजें',
    editReply: 'बदलें',
    deleteReply: 'हटाएँ',
    assignTo: 'इन्हें सौंपें...',
    assignedTo: (name) => `${name} को सौंपा गया।`,
    markWaiting: 'स्कूल की प्रतीक्षा',
    markedWaiting: 'स्कूल की प्रतीक्षा में चिह्नित।',
    reopen: 'फिर खोलें',
    reopenReason: 'फिर से क्यों खुला (आंतरिक नोट के रूप में)',
    reopenNeedsReason: 'एक वाक्य में कारण बताएँ।',
    reopened: 'फिर से खुला।',
    priorityChanged: 'प्राथमिकता बदली गई।',
    late: 'देर',
    lateNoReply: (over) => `उत्तर नहीं, लक्ष्य से ${over} अधिक`,
    lateUnresolved: (over) => `हल नहीं, लक्ष्य से ${over} अधिक`,
    lateOnly: 'केवल देर वाले',
    listSearch: 'स्कूल, टिकट संख्या या विषय खोजें...',
    priorityAll: 'कोई भी प्राथमिकता',
    priorities: { urgent: 'तत्काल', normal: 'सामान्य', low: 'कम' },
    assigneeAny: 'कोई भी',
    assigneeMine: 'मेरे',
    assigneeNone: 'किसी को नहीं सौंपा',
    raisedFrom: 'बना (से)',
    raisedTo: 'बना (तक)',
    colPriority: 'प्राथमिकता',
    colRaised: 'बना',
    listNoMatch: 'इन फ़िल्टर से कोई टिकट मेल नहीं खाता।',
    title: 'सहायता डेस्क',
    lead: 'सभी स्कूलों के टिकट। किसी को सौंपें, उत्तर दें और काम पूरा होने पर बंद करें।',
    module: 'प्लेटफ़ॉर्म सहायता',
    filterAll: 'सभी',
    colSchool: 'स्कूल',
    colNumber: 'क्र.',
    colSubject: 'विषय',
    colStatus: 'स्थिति',
    colAssigned: 'जिसे सौंपा',
    colUpdated: 'आख़िरी गतिविधि',
    unassigned: 'अभी कोई नहीं',
    open: 'देखें',
    assignToMe: 'मुझे सौंपें',
    assigned: 'आपको सौंप दिया गया।',
    replyLabel: 'स्कूल को उत्तर',
    replySend: 'उत्तर भेजें',
    closeTicket: 'टिकट बंद करें',
    closeNoteLabel: 'आख़िरी संदेश (वैकल्पिक)',
    closed: (by) => `${by} ने बंद किया।`,
    closedConflict: 'यह टिकट पहले ही बंद है।',
    actionFailed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    emptyWhat: 'किसी स्कूल ने कोई टिकट नहीं बनाया।',
    emptyAction: 'ताज़ा करें',
    failed: 'कतार लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए कतार लोड नहीं हो सकी।',
    threadFailed: 'यह टिकट लोड नहीं हो सका।',
    counts: (open, inProgress, waiting) => `${open} खुले, ${inProgress} प्रगति में, ${waiting} स्कूल के उत्तर की प्रतीक्षा में`,
  },
  adoption: {
    howTitle: 'अपनाने की स्थिति कैसे पढ़ें',
    howLead: (days) => `हर स्कूल को 0 से 100 तक स्कोर मिलता है: पिछले ${days} दिनों के चार संकेतों का औसत, स्कूल के दर्ज किए गए डेटा से। जिस संकेत को मापने को कुछ नहीं, उसे शून्य नहीं गिना जाता।`,
    bandRange: { healthy: '70 से 100', watch: '40 से 69', atRisk: '40 से कम', noData: 'अभी कुछ दर्ज नहीं' },
    signal: {
      logins: { what: 'स्कूल के सक्रिय खातों में से कितनों ने साइन इन किया।', low: 'लॉगिन हैं पर उपयोग नहीं: प्रशिक्षण दें, स्वागत संदेश फिर भेजें।' },
      attendance: { what: 'कितने कार्यदिवसों पर किसी कक्षा की उपस्थिति लगी।', low: 'उपस्थिति अभी कागज़ पर: शिक्षक ऐप से शुरू करवाएँ।' },
      online_fees: { what: 'जमा शुल्क में से कितना ऑनलाइन आया (UPI, कार्ड, नेटबैंकिंग)।', low: 'अभिभावक नकद दे रहे हैं: ऑनलाइन भुगतान चालू करें और बताएँ।' },
      homework: { what: 'कितने सेक्शन को कोई गृहकार्य दिया गया।', low: 'शिक्षक गृहकार्य का उपयोग नहीं कर रहे: एक छोटे सत्र में दिखाएँ।' },
    },
    averageScore: 'औसत स्कोर',
    colWeakest: 'सबसे कमज़ोर संकेत, और क्या करें',
    weakest: (name, score) => `${name}: ${score}%`,
    allStrong: 'हर संकेत मज़बूत है।',
    search: 'स्कूल खोजें...',
    bandFilter: { all: 'सभी', healthy: 'स्वस्थ', watch: 'ध्यान दें', at_risk: 'जोखिम में', no_data: 'कोई डेटा नहीं' },
    noMatch: 'इन फ़िल्टर से कोई स्कूल मेल नहीं खाता।',
    title: 'अपनाने का स्वास्थ्य',
    lead: 'हर स्कूल उत्पाद का कितना उपयोग करता है, उसके दर्ज किए रिकॉर्ड से गिना गया। कोई अनुमान नहीं।',
    module: 'प्लेटफ़ॉर्म स्कूल',
    window: (days) => `पिछले ${days} दिन`,
    colSchool: 'स्कूल',
    colScore: 'अंक',
    colBand: 'स्वास्थ्य',
    colComponents: 'किससे बना है',
    band: { healthy: 'स्वस्थ', watch: 'निगरानी', atRisk: 'जोखिम में', noData: 'कोई डेटा नहीं' },
    component: { logins: 'साइन-इन', attendance: 'दर्ज की गई उपस्थिति', onlineFees: 'ऑनलाइन वसूली गई फ़ीस', homework: 'दिया गया गृहकार्य' },
    share: (n, d) => `${d} में से ${n}`,
    noMeasure: 'मापने को कुछ नहीं',
    noScore: 'अभी कोई अंक नहीं',
    sandboxBadge: 'सैंडबॉक्स',
    resetButton: 'सीड डेटा पर लौटाएं',
    resetTitle: (name) => `${name} रीसेट करें`,
    resetLead: 'इससे इस सैंडबॉक्स स्कूल का दर्ज किया सब कुछ मिट जाएगा और सीड डेटा वापस आ जाएगा। इसे पलटा नहीं जा सकता।',
    resetConfirmLabel: (slug) => `पुष्टि के लिए ${slug} लिखें`,
    resetDo: 'सैंडबॉक्स रीसेट करें',
    cancel: 'रद्द करें',
    resetDone: (rows) => `सैंडबॉक्स रीसेट हो गया। ${rows} पंक्तियाँ बदली गईं।`,
    mismatch: 'यह स्कूल का स्लग नहीं है। कुछ रीसेट नहीं हुआ।',
    notSandbox: 'यह स्कूल सैंडबॉक्स नहीं है और रीसेट नहीं किया जा सकता।',
    blocked: 'इस सैंडबॉक्स में ऐसे रिकॉर्ड हैं जिन्हें मिटाया नहीं जा सकता। कुछ बदला नहीं गया।',
    resetFailed: 'रीसेट नहीं हो सका। कुछ बदला नहीं गया।',
    emptyWhat: 'अभी कोई स्कूल नहीं है।',
    emptyAction: 'ताज़ा करें',
    failed: 'अपनाने का स्वास्थ्य लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए अपनाने का स्वास्थ्य लोड नहीं हो सका।',
  },
  platformAddon: {
    title: 'Claude ऐड-ऑन',
    lead: 'किसी स्कूल के लिए Claude ऐड-ऑन अभी या किसी तारीख़ से चालू या बंद करें। यह बिलिंग का कार्य है: हर स्विच दर्ज रहता है, और गलत स्विच को बाद के स्विच से सुधारा जाता है।',
    module: 'प्लेटफ़ॉर्म एआई ऐड-ऑन',
    colSchool: 'स्कूल',
    colState: 'ऐड-ऑन',
    colSince: 'कब से',
    manage: 'प्रबंधित करें',
    on: 'चालू',
    off: 'बंद',
    neverSwitched: 'कभी स्विच नहीं हुआ',
    sumOn: 'चालू',
    sumOff: 'बंद',
    sumScheduled: 'निर्धारित बदलाव',
    sumSpend: 'इस माह खर्च',
    sumSpendHint: 'सूची मूल्य, सभी स्कूल',
    tierLabel: 'मॉडल',
    sinceLabel: 'कब से',
    seeUsage: 'उपयोग और जानकारी देखें',
    close: 'बंद करें',
    rowFailed: 'लोड नहीं हो सका',
    scheduledAt: (on, at) => `${at} से ${on ? 'चालू' : 'बंद'}`,
    scheduledBadge: 'निर्धारित',
    spendNoCap: (spent) => `इस महीने का खर्च: ${spent}। कोई सीमा तय नहीं।`,
    spendOfCap: (spent, cap) => `इस महीने का खर्च: ${spent}, ${cap} की सीमा में से।`,
    capReached: 'सीमा पूरी हो गई।',
    historyTitle: 'स्विच का इतिहास',
    noHistory: 'इस स्कूल को कभी स्विच नहीं किया गया।',
    colFrom: 'से',
    colSwitch: 'स्विच',
    colReason: 'कारण',
    colBy: 'किसने',
    formTitle: 'स्विच करें',
    formLead: 'बंद करना अपने क्षण से लागू होता है, महीने के बीच में भी: उसके बाद Claude का काम नकार दिया जाता है।',
    optOn: 'चालू करें',
    optOff: 'बंद करें',
    fromLabel: 'कब से',
    fromHint: 'अभी के लिए खाली छोड़ें। आगे की तारीख़ एक वर्ष तक निर्धारित की जा सकती है।',
    reasonLabel: 'कारण',
    apply: 'स्विच लागू करें',
    working: 'हो रहा है…',
    problems: {
      reason: 'कारण बताएँ, 1 से 500 अक्षरों में।',
      date: 'यह मान्य तारीख़ और समय नहीं है।',
      past: 'समय बीता हुआ नहीं हो सकता। अभी के लिए खाली छोड़ें।',
      far: 'समय एक वर्ष से आगे का नहीं हो सकता।',
    },
    switched: (school) => `${school} के लिए स्विच दर्ज हुआ।`,
    stale: 'उस क्षण पर वह पहले से उसी स्थिति में है, या वह क्षण लिया जा चुका है। स्कूल फिर से लोड हुआ; कुछ दर्ज नहीं हुआ।',
    mayNotSwitch: 'आपकी भूमिका इसे पढ़ सकती है, ऐड-ऑन स्विच नहीं कर सकती।',
    actFailed: 'यह दर्ज नहीं हो सका। कुछ नहीं बदला।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ दर्ज नहीं हुआ; जुड़ने पर फिर कोशिश करें।',
    emptyWhat: 'इस डिप्लॉयमेंट पर अभी कोई स्कूल नहीं है।',
    emptyAction: 'स्कूल और प्लान खोलें',
    failed: 'स्कूल लोड नहीं हो सके।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए स्कूल लोड नहीं हो सके।',
  },
  platformTenants: {
    title: 'स्कूल',
    lead: 'हर स्कूल किस योजना पर है, कौन से मॉड्यूल उसे मिलते हैं, और योजनाओं से बनने वाली वार्षिक आय (ARR)। योजना बदलना एक तारीख से लागू होता है और लेखा-परीक्षा में दर्ज होता है।',
    mrrTitle: 'वार्षिक आवर्ती राजस्व (सूची मूल्य)',
    mrrNow: 'अभी',
    mrrAfter: 'सभी निर्धारित बदलाव लागू होने पर',
    mrrOnPlan: (n) => `${n} स्कूल किसी योजना पर`,
    mrrNoPlan: (n) => `${n} स्कूल बिना योजना के, शून्य गिने गए`,
    tenantsTitle: 'स्कूल',
    plansPageTitle: 'योजनाएँ',
    plansLead: 'स्कूल किस योजना पर हो सकता है: मूल्य, प्रति विद्यार्थी प्रति वर्ष या प्रति स्कूल प्रति माह, और उससे खुलने वाले मॉड्यूल। योजना में हर बदलाव लेखा-परीक्षा में दर्ज होता है।',
    searchSchools: 'स्कूल खोजें...',
    searchPlans: 'योजनाएँ खोजें...',
    planFilterLabel: 'योजना',
    planFilterAll: 'सभी योजनाएँ',
    planFilterNone: 'कोई योजना नहीं',
    noMatch: 'खोज से कुछ नहीं मिला।',
    clearFilters: 'हटाएँ',
    colJoined: 'जुड़ा',
    colCreated: 'बनाई गई',
    colUpdated: 'पिछला बदलाव',
    joinedFrom: 'जुड़ा: से',
    joinedTo: 'जुड़ा: तक',
    createdFrom: 'बनाई गई: से',
    createdTo: 'बनाई गई: तक',
    viewCards: 'कार्ड',
    viewTable: 'तालिका',
    perStudentYearUnit: 'प्रति विद्यार्थी / वर्ष',
    perMonthUnit: 'प्रति स्कूल / माह',
    modulesCount: (n) => `${n} मॉड्यूल`,
    schoolsCount: (n) => `${n} स्कूल`,
    campusesCount: (n) => `${n} कैंपस`,
    closedCampuses: (n) => `${n} बंद`,
    colCampuses: 'कैंपस',
    capShort: 'विद्यार्थी सीमा',
    moreModules: (n) => `+${n} और`,
    kpiSchools: 'स्कूल',
    kpiOnPlan: 'योजना पर',
    kpiNoPlan: 'बिना योजना',
    kpiNoPlanHint: 'शून्य गिने गए',
    byPlan: 'योजना के अनुसार',
    noRevenueYet: 'अभी कोई स्कूल किसी योजना पर नहीं है।',
    perMonthShort: '/ वर्ष',
    joinedOn: (day) => `जुड़ा ${day}`,
    modulesMeter: 'खुले मॉड्यूल',
    colSchool: 'स्कूल',
    colPlan: 'पैकेज',
    colModules: 'मॉड्यूल',
    colScheduled: 'निर्धारित',
    noPlan: 'कोई योजना नहीं: कुछ बंद नहीं',
    modulesOpen: (open, closed) => `${open} खुले, ${closed} बंद`,
    closedMore: (n) => `+${n} और`,
    scheduledAt: (plan, at) => `${at} से ${plan}`,
    since: (at) => `${at} से`,
    changePlan: 'पैकेज बदलें',
    productsAdded: 'जुड़ने वाले उत्पाद:',
    productsClosed: 'बंद होने वाले उत्पाद:',
    modulesOpened: 'खुलने वाले मॉड्यूल:',
    modulesClosed: 'बंद होने वाले मॉड्यूल:',
    changeTitle: (plan) => `${plan} पर जाने से क्या बदलेगा`,
    changeNone: 'उत्पाद और मॉड्यूल वही रहेंगे जो अभी हैं।',
    assignTitle: (school) => `${school} के लिए पैकेज`,
    assignLeadOn: (plan) => `अभी ${plan} पर। वह पैकेज चुनें जिस पर यह जाएगा, और कब से।`,
    assignLeadNone: 'वह पैकेज चुनें जिस पर यह स्कूल रहेगा, और कब से।',
    planLabel: 'पैकेज',
    planPick: 'पैकेज चुनें',
    fromLabel: 'कब से',
    fromHint: 'खाली छोड़ें तो अभी से। बीते समय से नहीं, और एक वर्ष के भीतर।',
    reasonLabel: 'क्यों',
    assign: 'इस पैकेज पर रखें',
    confirmClose: 'पुष्टि करें और ये मॉड्यूल बंद करें',
    closesData: (modules) => `इससे ${modules} बंद होंगे, जिनमें स्कूल का डेटा है। डेटा रखा जाता है, मिटाया नहीं जाता, और योजना में मॉड्यूल लौटते ही वापस आ जाता है।`,
    assigned: 'योजना दर्ज हुई। यह चुनी हुई तारीख से लागू होगी।',
    already: 'स्कूल उस समय पहले से इसी योजना पर है, या वह क्षण पहले से लिया जा चुका है। कुछ दर्ज नहीं हुआ।',
    cancel: 'रद्द करें',
    plansTitle: 'योजनाएँ',
    newPlan: 'नया पैकेज',
    editPlan: 'संपादित करें',
    colKey: 'कुंजी',
    colName: 'नाम',
    colPrice: 'मूल्य',
    colCap: 'विद्यार्थी सीमा',
    colSchools: 'स्कूल',
    uncapped: 'असीमित',
    retired: 'बंद',
    planFormTitle: (editing) => (editing ? 'पैकेज संपादित करें' : 'नया पैकेज'),
    planFormLead: 'चुनें कि पैकेज में क्या शामिल है और स्कूल इसके लिए कितना देता है।',
    pricingLabel: 'मूल्य',
    basisShortStudent: 'प्रति छात्र',
    basisShortSchool: 'प्रति स्कूल',
    unitPerStudentYear: 'प्रति छात्र / वर्ष',
    unitPerSchoolMonth: 'प्रति स्कूल / माह',
    summaryTitle: 'सारांश',
    summaryProducts: (n) => `${n} उत्पाद`,
    summaryOptional: (n) => `${n} वैकल्पिक मॉड्यूल`,
    summaryExample: (students, amount) => `${students} छात्रों वाला स्कूल साल में ${amount} देता है`,
    summaryNoPrice: 'स्कूल कितना देगा, यह देखने के लिए मूल्य डालें।',
    keyLabel: 'कुंजी',
    keyHint: 'छोटे अक्षर, अंक और _। बाद में नहीं बदलती।',
    nameLabel: 'नाम',
    priceLabel: 'प्रति माह मूल्य (₹)',
    basisLabel: 'मूल्य का आधार',
    basisPerSchool: 'प्रति स्कूल, प्रति माह',
    basisPerStudent: 'प्रति विद्यार्थी, प्रति वर्ष',
    pricePerStudentLabel: 'प्रति विद्यार्थी प्रति वर्ष मूल्य (₹)',
    perStudentYear: (rupees) => `${rupees} प्रति विद्यार्थी / वर्ष`,
    perMonth: (rupees) => `${rupees} / माह`,
    capLabel: 'विद्यार्थी सीमा',
    capHint: 'दर्ज होती है और दिखती है; अभी लागू नहीं की जाती।',
    modulesLabel: 'शामिल मॉड्यूल',
    packageLabel: 'पैकेज में क्या है',
    packageHint: 'उत्पाद चुनें। हर उत्पाद के नीचे, जो वैकल्पिक मॉड्यूल इस पैकेज में नहीं हैं उन्हें बंद करें।',
    coreIncluded: (n) => `${n} मुख्य मॉड्यूल, शामिल`,
    optionalIncluded: (n) => `${n} वैकल्पिक मॉड्यूल शामिल`,
    colProducts: 'उत्पाद',
    planAppliesTo: (n) => `बदलाव इस पैकेज पर मौजूद ${n === 1 ? '1 स्कूल' : `${n} स्कूलों`} पर लागू होंगे।`,
    packageClosesLead:
      'सहेजने से वे मॉड्यूल बंद होंगे जिनमें इन स्कूलों का डेटा है। डेटा रखा जाता है, पहुँच से बाहर, और पैकेज में मॉड्यूल फिर से शामिल होने पर वापस आ जाता है।',
    packageClosesConfirm: 'इन्हें बंद करें और सहेजें',
    savedApplied: (n, scheduled) =>
      `योजना सहेजी गई। ${n === 1 ? '1 स्कूल' : `${n} स्कूलों`} को नए पैकेज पर ले जाया गया` +
      (scheduled > 0 ? `, और इस पर निर्धारित ${scheduled} स्कूलों को यह उनकी शुरुआत से मिलेगा।` : '।'),
    retireLabel: 'योजना बंद करें (किसी नए स्कूल को नहीं दी जाएगी)',
    save: 'सहेजें',
    saved: 'योजना सहेजी गई।',
    working: 'हो रहा है…',
    problems: {
      key: 'कुंजी 2 से 32 अक्षर की हो: पहले एक अक्षर, फिर अक्षर, अंक या _।',
      name: 'योजना को एक नाम दें।',
      price: 'मूल्य शून्य या अधिक रुपये हो।',
      cap: 'सीमा एक पूर्ण संख्या हो, या खाली।',
      products: 'कम से कम एक उत्पाद चुनें।',
      reason: 'कारण कुछ शब्दों में बताएँ: यह लेखा-परीक्षा में रहता है।',
      plan: 'पहले एक पैकेज चुनें।',
      start: 'योजना बीते समय से शुरू नहीं हो सकती।',
    },
    offlineAction: 'आप ऑफ़लाइन हैं। इसके लिए कनेक्शन चाहिए; कुछ नहीं भेजा गया।',
    mayNotWrite: 'आप स्कूल और योजनाएँ देख सकते हैं, बदल नहीं सकते।',
    actFailed: 'यह दर्ज नहीं हुआ। कृपया फिर कोशिश करें।',
    emptyWhat: 'अभी कोई स्कूल या योजना नहीं है',
    emptyAction: 'स्कूल प्लेटफ़ॉर्म पर बनते ही यहाँ दिखेंगे',
    failed: 'स्कूल और योजनाएँ लोड नहीं हो सकीं।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए स्कूल और योजनाएँ लोड नहीं हो सकीं।',
    module: 'स्कूल और योजनाएँ',
  },
  actingAs: {
    act: 'उपयोगकर्ता के रूप में काम करें',
    stop: 'रूप में काम बंद करें',
    formTitle: (school) => `${school} के किसी उपयोगकर्ता के रूप में काम करें`,
    lead: 'आप कंसोल ठीक वैसा देखेंगे जैसा वह व्यक्ति देखता है। स्कूल आपका कारण पढ़ता है, और हर कार्य उसके ऑडिट रिकॉर्ड में आप दोनों के नाम से दर्ज होता है। पैसा, सहमति, भूमिकाएँ और AI पुष्टि कभी अनुमत नहीं; अभिभावक या विद्यार्थी केवल-पढ़ने योग्य है।',
    loginLabel: 'उनका ईमेल या फ़ोन',
    loginHint: 'जिससे वे साइन इन करते हैं, जैसे head@school.example या +919876543210।',
    reasonLabel: 'क्यों (स्कूल इसे पढ़ता है)',
    minutesLabel: 'कितनी देर के लिए',
    minutes: (n) => `${n} मिनट`,
    start: (school) => `${school} में उनके रूप में काम करें`,
    working: 'शुरू हो रहा है…',
    cancel: 'रद्द करें',
    problems: {
      login: 'वह ईमेल या फ़ोन दें जिससे व्यक्ति साइन इन करता है।',
      reason: 'कारण एक वाक्य में बताएँ: कम से कम आठ अक्षर।',
    },
    refused: {
      notFound: 'उस स्कूल में इससे कोई साइन इन नहीं करता।',
      noRole: 'वह खाता बंद है या उसकी कोई भूमिका नहीं, इसलिए उसके रूप में काम करने को कुछ नहीं।',
      conflict: 'इस स्कूल में आपका एक सत्र पहले से खुला है। पहले उसे बंद करें।',
      schoolRefuses: 'इस स्कूल ने अपने उपयोगकर्ताओं के रूप में काम करना बंद कर रखा है।',
      platformUser: 'प्लेटफ़ॉर्म उपयोगकर्ता के रूप में काम नहीं किया जा सकता।',
      mayNot: 'आप किसी स्कूल के उपयोगकर्ताओं के रूप में काम नहीं कर सकते।',
      offline: 'आप ऑफ़लाइन हैं। इसके लिए कनेक्शन चाहिए; कुछ नहीं भेजा गया।',
      failed: 'यह शुरू नहीं हुआ। कृपया फिर कोशिश करें।',
    },
    stopped: (ended) => (ended > 0 ? 'बंद हुआ। सत्र स्कूल के ऑडिट में समाप्त दर्ज हुआ।' : 'बंद करने को कोई चालू सत्र नहीं था।'),
    banner: (user, school) => `आप ${school} में ${user} के रूप में काम कर रहे हैं। आपका हर कार्य उनके ऑडिट रिकॉर्ड में आप दोनों के नाम से दर्ज है।`,
    bannerReadOnly: 'केवल पढ़ने योग्य',
    bannerUntil: (time) => `${time} तक`,
    bannerStop: 'रूप में काम बंद करें',
  },
  network: {
    heading: 'नेटवर्क सूची',
    lead: 'नेटवर्क पर आपका पाठ्यक्रम खुले शिक्षार्थियों को दिखता है और आप ही विक्रेता रहते हैं। हमारी टीम सूची में आने से पहले, और पाठ बदलने पर फिर, हर पाठ्यक्रम देखती है।',
    state: {
      not_submitted: 'अभी नेटवर्क पर प्रस्तुत नहीं किया गया।',
      pending: 'हमारी टीम की समीक्षा की प्रतीक्षा में।',
      approved: 'स्वीकृत और नेटवर्क पर सूचीबद्ध।',
      rejected: 'अस्वीकृत। नीचे का नोट बताता है कि क्या बदलना है।',
      changed: 'पाठ या मूल्य बदला, इसलिए यह नेटवर्क से हट गया है। फिर से प्रस्तुत करने पर नई समीक्षा होगी।',
      withdrawn: 'आपने नेटवर्क से वापस ले लिया। पहले से खरीदी गई सीटें प्रभावित नहीं हुईं।',
    },
    badge: {
      not_submitted: 'प्रस्तुत नहीं',
      pending: 'समीक्षा में',
      approved: 'सूचीबद्ध',
      rejected: 'अस्वीकृत',
      changed: 'बदला, फिर प्रस्तुत करें',
      withdrawn: 'वापस लिया',
    },
    revision: (n) => `संशोधन ${n}`,
    submittedAt: (at) => `प्रस्तुत: ${at}`,
    reviewedAt: (at) => `समीक्षा: ${at}`,
    noteHeading: 'समीक्षक का नोट',
    offer: 'नेटवर्क को प्रस्तुत करें',
    resubmit: 'फिर से प्रस्तुत करें',
    working: 'भेज रहे हैं…',
    withdraw: 'नेटवर्क से वापस लें',
    withdrawing: 'वापस ले रहे हैं…',
    needsPrice: 'पहले ऊपर मूल्य तय करें और बिक्री पर रखें। नेटवर्क पर प्रस्तुत करने के लिए मूल्य चाहिए।',
    needsApprover: 'नेटवर्क पर प्रस्तुत करने और वापस लेने के लिए स्मार्ट LMS में अनुमोदक स्तर चाहिए।',
    failed: 'नेटवर्क स्थिति लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए नेटवर्क स्थिति लोड नहीं हो सकी।',
    notSentOffline: 'आप ऑफ़लाइन हैं। कुछ भेजा नहीं गया।',
    refused: 'विद्यालय ने यह नहीं माना। कुछ दर्ज नहीं हुआ।',
    conflict: 'इस पाठ्यक्रम की स्थिति अभी बदल गई है। स्थिति ताज़ा की गई है।',
    module: 'स्मार्ट LMS',
  },
  courseSales: {
    heading: 'बिक्री और GST दस्तावेज़',
    lead: 'इस पाठ्यक्रम की हर बिक्री, उस दस्तावेज़ के साथ जिस पर उसका बिल बना। वापस की गई कर-योग्य बिक्री पर वह क्रेडिट नोट दिखता है जिसने उसका टैक्स इनवॉइस उलटा।',
    taxInvoice: (number) => `टैक्स इनवॉइस ${number}`,
    billOfSupply: (number) => `बिल ऑफ़ सप्लाई ${number}`,
    notInvoiced: 'इनवॉइस नहीं बना: भुगतान नहीं हुआ',
    kind: {
      self: 'अपने लिए',
      student: 'बच्चे के लिए',
      section: 'सेक्शन के लिए',
      class: 'कक्षा के लिए',
      network: 'नेटवर्क बिक्री',
    },
    status: { pending: 'भुगतान की प्रतीक्षा', paid: 'भुगतान हुआ', failed: 'विफल', refunded: 'वापस किया' },
    seats: (n) => (n === 1 ? '1 सीट' : `${n.toLocaleString('en-IN')} सीटें`),
    creditNote: (number, on, amount) => `क्रेडिट नोट ${number}, ${on} को जारी, ${amount} का`,
    exemptNoNote: 'कोई क्रेडिट नोट नहीं: छूट-प्राप्त बिक्री के बिल ऑफ़ सप्लाई पर कोई कर नहीं लगा था जिसे उलटा जाए।',
    awaitingNote: 'कोई क्रेडिट नोट नहीं: यह विद्यालय की बिक्री पर क्रेडिट नोट शुरू होने से पहले वापस की गई थी। अपने लेखाकार से एक जारी करवाएँ।',
    more: (shown, total) => `${total.toLocaleString('en-IN')} में से नवीनतम ${shown} बिक्री दिखाई जा रही है।`,
    empty: 'अभी तक किसी ने यह पाठ्यक्रम नहीं खरीदा',
    failed: 'बिक्री लोड नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए बिक्री लोड नहीं हो सकी।',
    module: 'स्मार्ट LMS',
  },
  fees: {
    title: 'शुल्क संरचना',
    lead: 'हर कक्षा से कितना शुल्क लिया जाता है, और कितनी किस्तों में। यह बिल की गई राशि नहीं है।',
    plansTitle: 'संरचनाएँ',
    statusFilter: 'स्थिति',
    anyStatus: 'कोई भी स्थिति',
    statusOf: { draft: 'मसौदा', active: 'लागू', archived: 'निवृत्त' },
    campusDefault: 'परिसर का सामान्य',
    plan: (name, year) => `${name} · ${year}`,
    nothingChosen: 'कोई संरचना नहीं चुनी गई',
    chooseOne: 'शुल्क देखने के लिए कोई संरचना चुनें।',
    gridTitle: (name) => name,
    gridCaption: (name) => `${name} के शुल्क मद और किस्तें`,
    gridMeta: (instalments, year) => `${instalments} किस्तें · ${year}`,
    instalment: (n) => `किस्त ${n}`,
    cellLabel: (head, instalment) => `${head}, किस्त ${instalment}, रुपयों में`,
    colHead: 'शुल्क मद',
    colYear: 'वर्ष',
    colTotal: 'कुल',
    notWaivable: 'माफ़ी योग्य नहीं',
    save: 'राशियाँ सहेजें',
    saving: 'सहेजा जा रहा है…',
    activate: 'लागू करें',
    reopen: 'मसौदे में वापस लें',
    bulkOpen: (drafts) => `मसौदे लागू करें (${drafts})`,
    bulkTitle: 'मसौदे लागू करें',
    bulkLead: 'हर चुनी गई संरचना अपनी कक्षा के हर परिवार पर लागू हो जाएगी - हर एक पर "लागू करें" दबाने जैसा। पुष्टि से पहले कुल राशि जाँच लें।',
    bulkAll: 'सभी मूल्य-निर्धारित मसौदे',
    bulkNothingPriced: 'अभी कोई राशि नहीं',
    bulkConfirm: (ticked) => `${ticked} लागू करें`,
    bulkDone: (count) => `${count} शुल्क संरचनाएँ अब लागू हैं।`,
    bulkSkipped: (count) => `${count} लागू नहीं हो सकीं:`,
    bulkNoneWent: 'इनमें से कोई भी लागू नहीं हो सकी। क्या कमी है, देखने के लिए हर एक खोलें।',
    bulkNotAllowed: 'संरचना लागू करने के लिए शुल्क संरचना पर स्वीकृति का अधिकार चाहिए।',
    archive: 'निवृत्त करें',
    frozen: (status) => `यह संरचना ${status} है, इसलिए इसकी राशियाँ बंद हैं।`,
    nothingToSave: 'सहेजने से पहले कम से कम एक राशि भरें।',
    nothingToBill: 'इस संरचना में कोई राशि नहीं है, इसलिए लागू करने पर कुछ भी बिल नहीं होगा।',
    closedForEditing: 'यह संरचना अब मसौदा नहीं है, इसलिए राशियाँ नहीं बदली जा सकतीं।',
    saveFailed: 'सहेजा नहीं जा सका। कुछ भी नहीं बदला।',
    noPlans: 'अभी कोई शुल्क संरचना नहीं',
    noPlansAction: 'किसी कक्षा और वर्ष के लिए एक बनाएँ',
    failedPlans: 'शुल्क संरचनाएँ लोड नहीं हो सकीं।',

    // --------------------------------------------------- the screen itself

    statPriced: 'शुल्क तय कक्षाएँ',
    statPricedNote: (priced, classes) => `${classes} में से ${priced}`,
    statYear: 'वर्ष का कुल शुल्क',
    statYearNote: (year) => `लागू संरचनाएँ · ${year}`,
    statAverage: 'प्रति कक्षा औसत',
    statAverageNote: (n) => `${n} कक्षाओं पर`,
    statSchemes: 'उपलब्ध छूटें',
    statSchemesNote: (granted) =>
      granted === 0
        ? 'अभी किसी को नहीं दी गई'
        : `${granted} को दी गई`,

    tabClasses: 'कक्षाएँ',
    tabHeads: 'शुल्क मद',
    tabSchemes: 'छूट और छात्रवृत्ति',

    searchLabel: 'संरचनाएँ खोजें',
    searchPlaceholder: 'कक्षा या संरचना खोजें',
    addStructure: 'नई संरचना',
    nothingFound: 'इससे कुछ मेल नहीं खाता',
    nothingFoundAction: 'खोज और स्थिति फ़िल्टर हटाएँ',

    colNo: '#',
    colClass: 'कक्षा',
    colTotalFee: 'कुल शुल्क',
    colInstalments: 'किस्तें',
    colHeads: 'शुल्क मद',
    colStatus: 'स्थिति',
    colActions: 'क्रियाएँ',
    instalmentCount: (n) =>
      n === 1 ? 'एक बार में' : `${n} किस्तें`,
    moreHeads: (n) => `+${n}`,
    unpriced: 'अभी कोई राशि नहीं',
    edit: 'राशियाँ बदलें',
    duplicate: 'दूसरी कक्षा में कॉपी करें',
    remove: 'हटाएँ',
    backToList: 'सभी संरचनाएँ',

    addTitle: 'नई शुल्क संरचना',
    addLead:
      'यह मसौदे के रूप में बनती है। लागू करने तक कोई बिल नहीं बनता।',
    fieldName: 'नाम',
    fieldNameHint:
      'स्कूल इसे जिस नाम से जानता है: “कक्षा 6 — सामान्य”।',
    fieldClass: 'कक्षा',
    fieldClassHint:
      'परिसर के सामान्य पर छोड़ें तो जिन कक्षाओं की अपनी संरचना नहीं है, उन सब पर लागू होगी।',
    campusWide: 'परिसर का सामान्य',
    alreadyPriced: 'पहले से तय',
    fieldYear: 'शैक्षणिक वर्ष',
    fieldInstalments: 'किस्तें',
    fieldInstalmentsHint:
      'साल में कितनी बार बिल बनेगा। अधिकांश स्कूल सत्र के हिसाब से बिल बनाते हैं।',
    create: 'मसौदा बनाएँ',
    cancel: 'रद्द करें',
    nameTaken:
      'इस कक्षा और वर्ष में इसी नाम की संरचना पहले से है।',

    duplicateTitle: (name) => `${name} की कॉपी`,
    duplicateLead:
      'राशियाँ दूसरी कक्षा पर नए मसौदे के रूप में कॉपी होंगी। मूल संरचना नहीं बदलेगी।',
    fieldUplift: 'प्रतिशत बढ़ाएँ',
    fieldUpliftHint:
      'हर राशि इतनी बढ़ जाएगी, रुपये तक पूर्णांकित। जस का तस कॉपी करने के लिए 0 रहने दें।',
    upliftPreview: (from, to) => `${from} से ${to} हो जाएगा`,
    noClassLeft:
      'हर कक्षा की अपनी संरचना पहले से है।',

    deleteTitle: 'यह संरचना हटाएँ?',
    deleteBody: (name) =>
      `${name} और इसकी राशियाँ हमेशा के लिए चली जाएँगी। जिस संरचना से किसी का बिल बन चुका है, ` +
      'वह हटाई नहीं जा सकती — उसे निवृत्त करें, ताकि बने हुए बिलों का हिसाब बना रहे।',
    deleteConfirm: 'संरचना हटाएँ',
    typeToConfirm: (name) => `पुष्टि के लिए ${name} लिखें`,
    onlyDraftsGo:
      'यह संरचना लागू है, इसलिए हटाई नहीं जा सकती। इसे निवृत्त करें।',

    headsLead:
      'शुल्क पर्ची किन मदों से बनती है। मद एक बार बनती है और हर संरचना उसी को लेती है, ' +
      'जिससे पूरे स्कूल का परिवहन शुल्क एक साथ जोड़ा जा सके।',
    colKey: 'कुंजी',
    colWaivable: 'माफ़ी योग्य',
    colInUse: 'उपयोग में',
    addHead: 'नई मद',
    headKey: 'कुंजी',
    headKeyHint:
      'छोटे अक्षरों में, वर्षों तक स्थिर। रिपोर्ट इसी पर जुड़ती है: “tuition”, “lab_fee”।',
    headName: 'नाम',
    mayBeWaived: 'माफ़ की जा सकती है',
    mayNotBeWaived: 'कभी माफ़ नहीं',
    charged: (n) => `${n} संरचनाओं में`,
    chargedByNothing: 'अभी कहीं नहीं',
    noHeads: 'अभी कोई शुल्क मद नहीं',
    noHeadsAction:
      'पहले ट्यूशन जोड़ें — हर संरचना मदों से ही बनती है',
    keyTaken:
      'यह कुंजी पहले से है। रिपोर्ट इसी पर वर्षों तक जुड़ती है, इसलिए इसे दोबारा नहीं लिया जाता।',

    schemesLead:
      'स्कूल क्या छूट देता है, किसी परिवार को देने से पहले। किसी परिवार को छूट देना उनके ' +
      'बिल पर होता है और उसे कोई स्वीकृत करता है।',
    addScheme: 'नई छूट',
    editScheme: 'छूट बदलें',
    colScheme: 'छूट',
    colKind: 'प्रकार',
    colTakesOff: 'कितनी कम',
    colAppliesTo: 'किस पर',
    colGranted: 'दी गई',
    wholeBill: 'पूरा बिल',
    offered: 'उपलब्ध',
    retired: 'निवृत्त',
    grantedTo: (n) => `${n} परिवार`,
    grantedToNobody: 'अभी किसी को नहीं',
    noSchemes: 'अभी कोई छूट या छात्रवृत्ति नहीं',
    noSchemesAction:
      'जो छूटें स्कूल पहले से देता है, वे जोड़ें — जैसे भाई-बहन छूट',
    schemeName: 'नाम',
    schemeKind: 'प्रकार',
    schemeKindHint:
      'रिपोर्ट में किस समूह में आएगी: भाई-बहन, स्टाफ़, मेधा, आवश्यकता, ट्रस्ट।',
    schemeAbout: 'किसके लिए',
    schemeMeasure: 'कितनी कम करती है',
    measurePercent: 'प्रतिशत',
    measureAmount: 'निश्चित राशि',
    schemePercent: 'प्रतिशत',
    schemeAmount: 'राशि रुपयों में',
    schemeHead: 'किस मद पर',
    schemeHeadHint:
      'जब तक छूट किसी एक मद पर ही न हो, पूरे बिल पर रहने दें।',
    schemeOffered: 'अब भी उपलब्ध',
    schemeOfferedHint:
      'बंद करने पर यह आगे नहीं दी जाएगी, पर पहले दी गई छूटें बनी रहेंगी।',
    saveScheme: 'छूट सहेजें',
    failedSchemes: 'छूटें लोड नहीं हो सकीं।',
    deleteSchemeTitle: 'यह छूट हटाएँ?',
    deleteSchemeBody: (name) =>
      `${name} हमेशा के लिए चली जाएगी। जो छूट किसी को दी जा चुकी है वह हटाई नहीं जा सकती, ` +
      'क्योंकि वे रियायतें इसी की ओर इशारा करती हैं।',
    retireInstead:
      'इसके बजाय निवृत्त करें: आगे नहीं दी जाएगी और दी जा चुकी छूटों का कारण बना रहेगा।',
  },
  finance: {
    title: 'बिल और भुगतान',
    scope: (campus, year) => `${campus} · ${year}`,
    everyCampus: 'आपके सभी परिसर',
    collectionTitle: 'वसूली',
    billed: 'बिल किया',
    collected: 'वसूल हुआ',
    outstanding: 'बकाया',
    donutLabel: (percent, collected, billed) =>
      `${percent.toFixed(1)}% वसूल — ${billed} में से ${collected}`,
    invoiceCount: (n, year) =>
      n === 1 ? `${year} में 1 बिल` : `${year} में ${n.toLocaleString('en-IN')} बिल`,
    nothingBilled: 'इस वर्ष का अभी कोई बिल नहीं बना।',
    failedCollection: 'वसूली के आँकड़े लोड नहीं हो सके।',
    settlementsTitle: 'निपटान',
    inEscrow: 'वसूल हुआ, स्कूल के खाते में अभी नहीं',
    settledSoFar: (amount) => `${amount} निपट चुका है`,
    paymentCount: (n) => (n === 1 ? '1 भुगतान' : `${n.toLocaleString('en-IN')} भुगतान`),
    latest: (date) => `अंतिम ${date}`,
    noPayments: 'अभी कोई भुगतान नहीं आया।',
    through: (provider) => `${provider} के ज़रिए।`,
    noProviderYet: 'भुगतान एग्रीगेटर अभी तय नहीं — DEC-02।',
    failedSettlements: 'निपटान के आँकड़े लोड नहीं हो सके।',
    escrow: {
      held: 'रोका हुआ',
      settling: 'निपट रहा',
      settled: 'निपट गया',
      failed: 'विफल',
    },
    owingTitle: 'किन पर बकाया है',
    owedBy: (amount, students) =>
      students === 1 ? `1 छात्र से ${amount}` : `${students} छात्रों से ${amount}`,
    colStudent: 'छात्र',
    colOwed: 'बकाया',
    colOverdue: 'देरी',
    colInvoices: 'बिल',
    unplaced: 'अभी कक्षा नहीं',
    notYetDue: 'अभी देय नहीं',
    daysLate: (days) => (days === 1 ? '1 दिन देर' : `${days} दिन देर`),
    nobodyOwes: 'इस वर्ष किसी पर कुछ बकाया नहीं।',
    pastTheEnd: 'इस पृष्ठ पर कुछ नहीं है।',
    refresh: 'फिर देखें',
    failedOwing: 'बकाया सूची लोड नहीं हो सकी।',
  },
  approvals: {
    title: 'आपके निर्णय की प्रतीक्षा',
    counted: (n) => (n === 1 ? '1 निर्णय' : `${n} निर्णय`),
    andMore: (n) => (n === 1 ? 'और एक।' : `और ${n}।`),
    askedBy: (who) => `${who} ने माँगा`,
    approve: 'स्वीकृत करें',
    reject: 'अस्वीकार करें',
    whyApprove: 'आप इसे क्यों स्वीकृत कर रहे हैं',
    whyReject: 'आप इसे क्यों अस्वीकार कर रहे हैं',
    reasonPlaceholder: '12 सितंबर की समिति में दर्ज…',
    confirmApprove: 'स्वीकृति पक्की करें',
    confirmReject: 'अस्वीकृति पक्की करें',
    cancel: 'रहने दें',
    oncePressed: 'निर्णय एक ही बार दर्ज होता है और बाद में बदला नहीं जा सकता।',
    approving: 'स्वीकृत कर रहे हैं…',
    rejecting: 'अस्वीकार कर रहे हैं…',
    approved: 'स्वीकृत',
    rejected: 'अस्वीकृत',
    alreadyDecided: (who) => `${who} ने अभी-अभी इसका निर्णय कर दिया।`,
    somebody: 'किसी और',
    didNotSend: 'यह सर्वर तक नहीं पहुँचा।',
    tryAgain: 'फिर भेजें',
    allClear: 'आपके लिए कुछ भी लंबित नहीं है।',
    refresh: 'फिर देखें',
    failed: 'निर्णय सूची लोड नहीं हो सकी।',
    modules: {
      student_records: 'छात्र रिकॉर्ड',
      attendance: 'उपस्थिति',
      exams_grading: 'परीक्षा और अंकन',
      fee_structure: 'शुल्क संरचना',
      invoicing_payments: 'बिल और भुगतान',
      staff_hr_payroll: 'स्टाफ़ और वेतन',
      ai_student_insights: 'छात्र अंतर्दृष्टि',
      smart_lms: 'पढ़ाई',
      transport: 'परिवहन',
      roles_audit: 'भूमिकाएँ और ऑडिट',
    },
  },
  claudeUsage: {
    title: 'Claude उपयोग',
    lead: 'स्कूल Claude ऐड-ऑन का कितना उपयोग करते हैं, सूची मूल्य पर उसका खर्च, और शिक्षक उसके प्रस्ताव कितनी बार स्वीकार करते हैं।',
    module: 'platform ai addon',
    window: (days) => `${days} दिन`,
    windowLabel: 'अवधि',
    custom: 'कस्टम',
    customFrom: 'से',
    customTo: 'तक',
    clearDate: 'हटाएँ',
    spend: 'खर्च',
    proposals: 'प्रस्ताव',
    acceptance: 'स्वीकृत',
    tokens: 'टोकन',
    approxInr: (rupees) => `लगभग ${rupees}`,
    vsBefore: (pct, days) => `पिछले ${days} दिनों से ${pct > 0 ? '+' : ''}${pct}%`,
    noBefore: 'तुलना के लिए पिछली अवधि में कुछ नहीं',
    acceptedOfDecided: (accepted, decided) => `${decided.toLocaleString()} में से ${accepted.toLocaleString()} तय`,
    tokensSplit: (input, output) => `${input} इनपुट, ${output} आउटपुट`,
    dailyTitle: 'हर दिन',
    dailyLegendAccepted: 'स्वीकृत',
    dailyLegendRejected: 'अस्वीकृत',
    dailyLegendPending: 'प्रतीक्षा में',
    dailyLegendCost: 'खर्च',
    dayTip: (day, proposals, cost) => `${day}: ${proposals} प्रस्ताव, ${cost}`,
    insightsTitle: 'जानकारी',
    noInsights: 'इस अवधि में कुछ खास नहीं।',
    byKindTitle: 'काम के प्रकार से',
    byModelTitle: 'मॉडल से',
    schoolsTitle: 'स्कूल',
    colSchool: 'स्कूल',
    colState: 'ऐड-ऑन',
    colTier: 'मॉडल',
    colProposals: 'प्रस्ताव',
    colAccepted: 'स्वीकृत',
    colSpend: 'खर्च',
    colMonth: 'इस माह',
    colLastUsed: 'अंतिम उपयोग',
    on: 'चालू',
    off: 'बंद',
    noCap: 'कोई सीमा नहीं',
    capOf: (spent, cap) => `${cap} में से ${spent}`,
    never: 'कभी नहीं',
    shareOfSpend: (pct) => `खर्च का ${pct}%`,
    proposalsCount: (n) => `${n.toLocaleString()} प्रस्ताव`,
    acceptedPct: (pct) => `${pct}% स्वीकृत`,
    kinds: {
      ocr: 'उत्तर पुस्तिकाएँ पढ़ना',
      paper: 'प्रश्नपत्र बनाना',
      notes: 'पाठ नोट्स',
      quiz: 'क्विज़',
      risk: 'जोखिम संकेत',
      nudge: 'संदेश',
      practice: 'अभ्यास सेट',
      route: 'परिवहन रूट',
      reading: 'विद्यार्थियों के आकलन',
    },
    insight: {
      spendUp: (pct, days) => `पिछले ${days} दिनों की तुलना में खर्च ${pct}% बढ़ा है।`,
      spendDown: (pct, days) => `पिछले ${days} दिनों की तुलना में खर्च ${pct}% घटा है।`,
      pace: (usd, inr) => `इस सप्ताह की रफ़्तार से स्कूल लगभग ${usd} प्रति माह (${inr}) खर्च करते हैं।`,
      opus: (proposalPct, spendPct, saving) =>
        `Opus ${proposalPct}% काम करता है पर ${spendPct}% खर्च लेता है। यही काम Sonnet पर ${saving} कम में होता।`,
      lowAccept: (kind, pct) => `${kind}: शिक्षक केवल ${pct}% स्वीकार करते हैं, सबसे कम। इसके प्रस्ताव देखने लायक हैं।`,
      highAccept: (kind, pct) => `${kind}: ${pct}% स्वीकृत। शिक्षक इस पर सबसे अधिक भरोसा करते हैं।`,
      pending: (n) => `${n.toLocaleString()} प्रस्ताव शिक्षक के निर्णय की प्रतीक्षा में हैं।`,
      nearCap: (school, pct, cap) => `${school} ने इस माह अपनी ${cap} सीमा का ${pct}% उपयोग कर लिया है।`,
      capReached: (school) => `${school} अपनी मासिक सीमा तक पहुँच गया है: 1 तारीख तक Claude उसका सशुल्क काम नहीं करेगा।`,
      idle: (n, days) => `${n} स्कूलों में ऐड-ऑन चालू है पर ${days} दिनों में कोई उपयोग नहीं हुआ।`,
      topSchool: (school, pct) => `खर्च का ${pct}% ${school} का है।`,
    },
    empty: 'इस परिनियोजन में अभी कोई स्कूल नहीं है।',
    emptyAction: 'एक स्कूल जोड़ें, फिर उसका Claude ऐड-ऑन चालू करें।',
    failed: 'Claude उपयोग लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर Claude उपयोग लोड होगा।',
  },
  platformProducts: {
    title: 'उत्पाद',
    lead: 'इस स्कूल को क्या बेचा गया है। किसी उत्पाद से उसके मॉड्यूल और साझा रोस्टर खुलते हैं; जिस स्कूल के पास कोई उत्पाद नहीं, उसका फ़ैसला उसकी योजना करती है। हर बदलाव एक तारीख से शुरू होता है और लेखा-परीक्षा में दर्ज होता है।',
    names: { school_erp: 'स्कूल ERP', lms: 'LMS', transport: 'परिवहन', marketplace: 'मार्केटप्लेस', careers: 'करियर' },
    blurbs: {
      school_erp: 'प्रवेश, उपस्थिति, फ़ीस, परीक्षा, समय-सारिणी, HR और बाकी सब।',
      lms: 'कोर्स और असाइनमेंट, Learn ऐप और कोर्स स्टोर।',
      transport: 'रूट, स्टॉप, वाहन, कर्मचारी, लाइव ट्रैकिंग और बोर्डिंग।',
      marketplace: 'हमारा विक्रेता कैटलॉग, स्कूल के अभिभावकों के लिए।',
      careers: 'करियर नेटवर्क और उम्मीदवार पोर्टल।',
    },
    soldBy: {
      products: 'इसके उत्पाद तय करते हैं',
      plan: 'इसकी योजना तय करती है: अभी कोई उत्पाद नहीं',
      none: 'न योजना, न उत्पाद: कुछ बंद नहीं',
    },
    students: (n) => `${n} विद्यार्थी`,
    perStudentMonth: (rupees) => `${rupees} प्रति विद्यार्थी प्रति माह`,
    monthly: (rupees) => `${rupees} प्रति माह`,
    yearly: (rupees) => `${rupees} प्रति वर्ष`,
    noPrice: 'अभी कोई मूल्य तय नहीं: शून्य गिना गया',
    notOnSale: 'अभी बिक्री में नहीं: इसमें कोई मॉड्यूल नहीं है, यह सबसे अंत में बनेगा।',
    since: (day) => `${day} से`,
    notHeld: 'नहीं लिया',
    scheduledAdd: (day) => `${day} से शुरू`,
    scheduledEnd: (day) => `${day} से समाप्त`,
    modulesCount: (n) => `${n} मॉड्यूल`,
    add: 'जोड़ें',
    end: 'समाप्त करें',
    formTitle: (action, product) => (action === 'add' ? `${product} जोड़ें` : `${product} समाप्त करें`),
    fromLabel: 'से',
    fromHint: 'आज का अर्थ है अभी। बाद का दिन भारतीय समय की आधी रात से शुरू होता है।',
    reasonLabel: 'कारण (लेखा-परीक्षा में रखा जाता है)',
    review: 'देखें क्या बदलेगा',
    reviewing: 'जाँच हो रही है…',
    opens: 'खुलेंगे',
    closes: 'बंद होंगे',
    opensNothing: 'कुछ नया नहीं खुलेगा।',
    closesNothing: 'कुछ बंद नहीं होगा।',
    holdsData: 'डेटा है',
    acknowledgeLead: 'स्कूल के पास इनमें डेटा है। वह रखा रहेगा, पहुँच से बाहर, जब तक कोई उत्पाद मॉड्यूल फिर न खोले। आगे बढ़ने के लिए हर एक पर टिक करें।',
    acknowledge: (module) => `मैं समझता/समझती हूँ कि ${module} बंद होगा`,
    confirm: (action) => (action === 'add' ? 'उत्पाद जोड़ें' : 'उत्पाद समाप्त करें'),
    cancel: 'रद्द करें',
    working: 'सहेजा जा रहा है…',
    done: (action, product, day) => (action === 'add' ? `${product} ${day} से जोड़ा गया।` : `${product} ${day} से समाप्त होगा।`),
    problems: { reason: 'कम से कम 3 अक्षरों का कारण दें।', ack: 'पहले डेटा वाले हर मॉड्यूल पर टिक करें।' },
    already: 'कुछ दर्ज नहीं हुआ: उस समय स्कूल के पास यह पहले से है, या नहीं है, या उसी समय कोई और बदलाव शुरू होता है।',
    mayNotWrite: 'आपकी भूमिका इसे पढ़ सकती है, बदल नहीं सकती।',
    offlineAction: 'आप ऑफ़लाइन हैं। कुछ दर्ज नहीं हुआ; जुड़ने पर फिर कोशिश करें।',
    actFailed: 'यह दर्ज नहीं हो सका। कुछ नहीं बदला।',
    monthTotal: 'प्रति माह',
    yearTotal: 'प्रति वर्ष',
    shared: (modules) => `हर उत्पाद के साथ साझा रोस्टर आता है: ${modules}।`,
    historyTitle: 'उत्पाद इतिहास',
    historyEmpty: 'इस स्कूल के लिए अभी कोई उत्पाद जोड़ा या समाप्त नहीं किया गया।',
    searchHistory: 'कारण या व्यक्ति खोजें',
    filterAll: 'सभी',
    filterAdded: 'जोड़े गए',
    filterEnded: 'समाप्त',
    colProduct: 'उत्पाद',
    colAction: 'बदलाव',
    colFrom: 'से',
    colReason: 'कारण',
    colBy: 'किसने',
    actionAdd: 'जोड़ा',
    actionEnd: 'समाप्त',
    fromDay: 'इस दिन से',
    toDay: 'इस दिन तक',
    acknowledged: (modules) => `बंद होना स्वीकार किया: ${modules}`,
    byProduct: 'उत्पाद अनुसार',
    onProducts: (n) => `${n} उत्पादों पर`,
    colProducts: 'उत्पाद',
    noProducts: 'कोई उत्पाद नहीं',
    planReplaced: 'इस स्कूल का फ़ैसला इसके उत्पाद करते हैं: इसकी योजना न मॉड्यूल खोलती है, न आय में गिनी जाती है।',
    pricesTitle: 'उत्पाद मूल्य',
    pricesLead: 'प्रति नामांकित विद्यार्थी प्रति माह सूची मूल्य। मालिक ने अभी ये तय नहीं किए हैं (DEC-10): जिस मूल्य पर बेचते हैं वह रखें, और जब चाहें बदलें। हर बदलाव लेखा-परीक्षा में दर्ज होता है।',
    editPrice: 'मूल्य बदलें',
    priceLabel: 'प्रति विद्यार्थी प्रति माह, रुपये में',
    priceHint: 'इसे रखने वाले हर स्कूल पर अभी से लागू।',
    savePrice: 'मूल्य सहेजें',
    priceSaved: (product) => `${product} का मूल्य सहेजा गया।`,
    priceInvalid: '0 रुपये या उससे अधिक मूल्य दर्ज करें।',
    schoolsHolding: (n) => `${n} स्कूल`,
    module: 'स्कूल और योजनाएँ',
    failed: 'उत्पाद लोड नहीं हो सके।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए उत्पाद लोड नहीं हो सके।',
  },
  platformSchool: {
    tabsLabel: 'स्कूल के अनुभाग',
    tabs: { overview: 'सारांश', people: 'लोग', roles: 'भूमिकाएँ' },
    applyTemplate: 'बोर्ड की कक्षाएँ, विषय और ग्रेडिंग, और राज्य की छुट्टियाँ अभी लगाएँ',
    add: 'स्कूल जोड़ें',
    formTitle: 'स्कूल जोड़ें',
    formLead: 'स्कूल एक कैंपस, मानक भूमिकाओं और सूचियों, और उसके प्रधानाचार्य के साथ खुलता है। सब कुछ ऑडिट होता है।',
    name: 'स्कूल का नाम',
    slug: 'पता',
    slugHint: 'छोटे अक्षर, अंक और हाइफ़न। स्कूल इसी से साइन इन करता है।',
    board: 'बोर्ड',
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'राज्य बोर्ड', ib: 'IB', igcse: 'IGCSE', other: 'अन्य' },
    city: 'शहर',
    stateCode: 'GST राज्य कोड',
    stateCodeHint: 'दो अंक, जैसे तमिलनाडु के लिए 33।',
    campus: 'पहला कैंपस',
    adminName: 'प्रधानाचार्य का नाम',
    adminPhone: 'प्रधानाचार्य का फ़ोन',
    adminPhoneHint: '+91 के साथ।',
    adminEmail: 'प्रधानाचार्य का ईमेल',
    adminEmailHint: 'वैकल्पिक। इससे उन्हें पासवर्ड मिलता है; इसके बिना वे फ़ोन कोड से साइन इन करते हैं।',
    plan: 'पैकेज',
    packageNone: 'अभी कोई सक्रिय पैकेज नहीं है। पहले योजनाएँ पेज पर एक पैकेज बनाएँ।',
    packageCurrent: 'वर्तमान',
    openSchool: (name) => `${name} खोलें`,
    noPlan: 'अभी कोई योजना नहीं',
    trialDays: 'ट्रायल दिन',
    trialHint: '0 से 90; ट्रायल न हो तो 0।',
    open: 'स्कूल खोलें',
    opening: 'खोला जा रहा है...',
    cancel: 'रद्द करें',
    problems: {
      name: 'स्कूल का कम से कम 3 अक्षरों का नाम दें।',
      slug: 'पता 3 से 40 छोटे अक्षर, अंक और हाइफ़न का हो।',
      plan: 'एक पैकेज चुनें: हर स्कूल किसी पैकेज पर ही खुलता है।',
      admin: 'प्रधानाचार्य का नाम दें।',
      phone: 'फ़ोन +91 और दस अंक का हो।',
      email: 'यह ईमेल सही नहीं लगता।',
    },
    taken: 'यह पता लिया जा चुका है। दूसरा चुनें।',
    failed: 'स्कूल नहीं खुल सका। कुछ सहेजा नहीं गया; फिर कोशिश करें।',
    notAllowed: 'स्कूल खोलने के लिए Tenants अनुमति A स्तर पर चाहिए। कुछ सहेजा नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    openedTitle: (name) => `${name} खुल गया`,
    openedLead: 'प्रधानाचार्य को ये दें। पासवर्ड केवल इस बार दिखता है।',
    login: 'साइन इन',
    password: 'अस्थायी पासवर्ड',
    passwordNote: 'साइन इन के बाद इसे बदलने को कहें।',
    phoneOnly: 'कोई ईमेल नहीं दिया गया: वे फ़ोन पर आए कोड से साइन इन करेंगे।',
    copy: 'कॉपी',
    copied: 'कॉपी हुआ',
    view: 'स्कूल देखें',
    done: 'हो गया',
    back: 'सभी स्कूल',
    status: { active: 'सक्रिय', suspended: 'निलंबित', closed: 'बंद' },
    trialUntil: (day) => `${day} तक ट्रायल`,
    trialOver: 'ट्रायल समाप्त',
    sandbox: 'सैंडबॉक्स',
    created: 'जुड़ा',
    lastActivity: 'अंतिम गतिविधि',
    never: 'कभी नहीं',
    counts: { students: 'विद्यार्थी', staff: 'स्टाफ़', users: 'खाते', campuses: 'कैंपस', classes: 'कक्षाएँ' },
    principals: 'प्रधानाचार्य',
    noPrincipal: 'किसी के पास प्रधानाचार्य की भूमिका नहीं है।',
    planCard: 'योजना',
    noPlanYet: 'किसी योजना पर नहीं: कुछ बंद नहीं, शून्य गिना गया।',
    claudeCard: 'Claude ऐड-ऑन',
    claudeOn: 'चालू',
    claudeOff: 'बंद',
    spendMonth: (spent) => `इस माह ${spent} खर्च`,
    manageClaude: 'Claude प्रबंधित करें',
    managePlans: 'योजना बदलें',
    dangerTitle: 'पहुँच',
    suspendLead: 'निलंबन से अभी से इस स्कूल में कोई साइन इन नहीं कर सकेगा। इसमें कुछ बदला या हटाया नहीं जाता।',
    reopenLead: 'यह स्कूल निलंबित है: कोई साइन इन नहीं कर सकता। फिर से खोलने पर सब तुरंत लौट सकेंगे।',
    suspend: 'स्कूल निलंबित करें',
    reopen: 'स्कूल फिर खोलें',
    reason: 'कारण',
    suspended: (name) => `${name} निलंबित है।`,
    reopened: (name) => `${name} फिर से खुला है।`,
    already: 'यह पहले से उसी स्थिति में था। फिर से लोड किया।',
    reasonShort: 'कम से कम 3 अक्षरों में कारण बताएँ: स्कूल इसे पढ़ता है।',
    notFound: 'ऐसा कोई स्कूल नहीं है।',
    exportTitle: 'इसका पूरा डेटा',
    exportLead: 'इस स्कूल के पास जो कुछ है, एक फ़ाइल में: जब यह छोड़े, या जब माँगे। पासवर्ड और साइन इन कोड इसमें कभी नहीं होते। स्कूल अपनी ट्रेल में देखता है कि आपने इसे लिया।',
    exportButton: 'पूरा डेटा डाउनलोड करें',
    exporting: 'फ़ाइल तैयार हो रही है...',
    exported: 'डाउनलोड शुरू हो गया है।',
    module: 'platform tenants',
  },
  platformHome: {
    title: 'होम',
    greeting: (name) => `आपका स्वागत है, ${name}`,
    lead: 'प्लेटफ़ॉर्म के हर स्कूल की झलक: आय, ट्रायल पर कौन है, Claude, सहायता और आपके लिए क्या ज़रूरी है।',
    mrr: 'वार्षिक आवर्ती राजस्व',
    perMonth: '/ वर्ष',
    schools: 'स्कूल',
    active: 'सक्रिय',
    trialling: 'ट्रायल पर',
    suspended: 'निलंबित',
    newThisMonth: (n) => `इस माह ${n} नए`,
    claude: 'Claude, 30 दिन',
    claudeSub: (proposals, pct) => `${proposals.toLocaleString()} प्रस्ताव, ${pct}% स्वीकृत`,
    support: 'खुली सहायता',
    supportSub: (waiting, inProgress) => `${waiting} स्कूल की प्रतीक्षा में, ${inProgress} प्रगति में`,
    alerts: 'आपके लिए',
    noAlerts: 'अभी आपके लिए कुछ नहीं।',
    alert: {
      trialEnding: (school, days) => `${school}: ट्रायल ${days} दिन में समाप्त। इसे किसी योजना पर रखें।`,
      trialOver: (school) => `${school}: ट्रायल समाप्त और किसी योजना पर नहीं।`,
      suspended: (school) => `${school} निलंबित है: कोई साइन इन नहीं कर सकता।`,
      noPlan: (n) => `${n} स्कूल किसी योजना पर नहीं, शून्य गिने गए।`,
      capReached: (school) => `${school} इस माह अपनी Claude सीमा तक पहुँच गया है।`,
      accountFailures: (person, school, n) => `${school} में ${person}: पिछले एक घंटे में ${n} असफल साइन-इन।`,
      schoolFailures: (school, n) => `${school}: पिछले एक घंटे में अलग-अलग खातों पर ${n} असफल साइन-इन।`,
      newCountry: (person, school, country) => `${school} में ${person} ने ${country} से साइन इन किया, जो इस खाते के लिए नया देश है।`,
      manyDevices: (person, school, n) => `${school} की प्रिंसिपल ${person}: एक दिन में ${n} पतों से साइन इन।`,
      openTickets: (n) => `${n} सहायता टिकट खुले हैं।`,
    },
    quick: 'त्वरित कार्य',
    addSchool: 'स्कूल जोड़ें',
    plans: 'योजनाएँ',
    usage: 'Claude उपयोग',
    desk: 'सहायता डेस्क',
    recent: 'नए स्कूल',
    joined: (day) => `जुड़ा ${day}`,
    open: 'खोलें',
    failed: 'होम पेज लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर होम पेज लोड होगा।',
    module: 'platform tenants',
  },
  platformAudit: {
    title: 'ऑडिट ट्रेल',
    lead: 'प्लेटफ़ॉर्म ने जो कुछ किया: योजनाएँ, खोले और निलंबित स्कूल, Claude स्विच, उपयोगकर्ता के रूप में कार्य, भूमिकाएँ। किसने, कब और क्यों।',
    window: (days) => `${days} दिन`,
    windowLabel: 'अवधि',
    search: 'ट्रेल खोजें...',
    signIns: 'साइन इन शामिल करें',
    kinds: { all: 'सभी', schools: 'स्कूल', plans: 'योजनाएँ', claude: 'Claude', access: 'उपयोगकर्ता के रूप में', team: 'टीम और भूमिकाएँ', signins: 'साइन इन', other: 'अन्य' },
    platformTrail: 'प्लेटफ़ॉर्म ट्रेल',
    schoolTrail: 'स्कूल ट्रेल',
    by: (actor) => `${actor} द्वारा`,
    count: (n) => `${n.toLocaleString()} प्रविष्टियाँ`,
    none: 'इस अवधि में कुछ मेल नहीं खाता।',
    today: 'आज',
    yesterday: 'कल',
    failed: 'ऑडिट ट्रेल लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर ट्रेल लोड होगा।',
    module: 'platform tenants',
  },
  govList: {
    from: 'से',
    to: 'तक',
    clearDate: 'तारीख़ हटाएँ',
    clear: 'फ़िल्टर हटाएँ',
    download: 'CSV डाउनलोड करें',
    downloading: 'फ़ाइल तैयार हो रही है...',
    downloadFailed: 'फ़ाइल डाउनलोड नहीं हो सकी। फिर कोशिश करें।',
    tooMany: 'एक फ़ाइल के लिए पंक्तियाँ बहुत ज़्यादा हैं। तारीख़ें या खोज सीमित करके फिर डाउनलोड करें।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर फ़ाइल डाउनलोड करें।',
    forbidden: 'आप यह सूची डाउनलोड नहीं कर सकते।',
    pages: 'पृष्ठ',
    previous: 'पिछला',
    next: 'अगला',
    pageN: (page) => `पृष्ठ ${page}`,
    pageOf: (page, pages) => `पृष्ठ ${page} / ${pages}`,
    perPage: 'प्रति पृष्ठ',
    total: (n) => `${n} मेल`,
    nothingInRange: 'इन तारीख़ों या इस खोज से कुछ नहीं मिला।',
    searchRoles: 'नाम से भूमिकाएँ खोजें',
  },
  people: {
    title: 'लोग और पहुँच',
    lead: 'इस स्कूल में जिनके पास लॉगिन है और हर किसी की भूमिकाएँ। भूमिका पूरे स्कूल, एक कैंपस या कुछ कक्षाओं को दें। हर बदलाव ऑडिट होता है।',
    add: 'लॉगिन जोड़ें',
    search: 'नाम, फ़ोन या ईमेल से खोजें',
    module: 'भूमिकाएँ और लेखा',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर सूची लोड होगी।',
    failed: 'लोगों की सूची लोड नहीं हो सकी।',
    emptyTitle: 'अभी किसी के पास लॉगिन नहीं है',
    emptyLine: 'पहला लॉगिन जोड़ें और उन्हें एक भूमिका दें।',
    noMatch: (q) => `"${q}" से कोई मेल नहीं खाता।`,
    loadMore: 'और दिखाएँ',
    lastSignIn: (when) => `आख़िरी साइन-इन ${when}`,
    neverSignedIn: 'कभी साइन इन नहीं किया',
    disabled: 'बंद',
    giveRole: 'भूमिका दें',
    noRoles: 'अभी कोई भूमिका नहीं',
    removeRole: (role) => `भूमिका ${role} हटाएँ`,
    wholeSchool: 'पूरा स्कूल',
    classesCount: (n) => `${n} कक्षाएँ`,
    ownSections: 'अपने सेक्शन',
    until: (day) => `${day} तक`,
    giveTitle: (name) => `${name} को भूमिका दें`,
    giveLead: 'भूमिका चुनें, फिर बताएँ कि वह कहाँ लागू होगी। अगली बार ऐप खोलने पर उन्हें मिल जाएगी।',
    rolesLabel: 'भूमिका',
    rolesLoading: 'भूमिकाएँ लोड हो रही हैं...',
    reachLabel: 'कहाँ लागू होगी',
    reachWhole: 'पूरा स्कूल',
    reachCampus: 'एक कैंपस',
    reachClasses: 'कुछ कक्षाएँ',
    campusLabel: 'कैंपस',
    classesLabel: 'कक्षाएँ',
    noClasses: 'इस कैंपस की कक्षाएँ अभी बनी नहीं हैं।',
    endLabel: 'समाप्ति तिथि',
    endHint: 'वैकल्पिक। बिना अंत के लिए खाली छोड़ें।',
    give: 'भूमिका दें',
    giving: 'दी जा रही है...',
    cancel: 'रद्द करें',
    chooseRole: 'एक भूमिका चुनें।',
    chooseCampus: 'एक कैंपस चुनें।',
    chooseClasses: 'कम से कम एक कक्षा चुनें।',
    given: (role, name) => `${name} के पास अब ${role} भूमिका है।`,
    removeTitle: (role, name) => `${name} से ${role} हटाएँ?`,
    removeBody: 'इस भूमिका से मिली पहुँच तुरंत चली जाएगी। उनकी बाकी भूमिकाएँ बनी रहेंगी। बदलाव ऑडिट होगा।',
    remove: 'भूमिका हटाएँ',
    removing: 'हटाई जा रही है...',
    removed: (role, name) => `${name} के पास अब ${role} भूमिका नहीं है।`,
    addTitle: 'लॉगिन जोड़ें',
    addLead: 'कोई नया व्यक्ति जिसे साइन इन करना है। फ़ोन नंबर या ईमेल काफ़ी है।',
    name: 'नाम',
    phone: 'फ़ोन',
    email: 'ईमेल',
    contactHint: 'दोनों में से एक ज़रूरी है।',
    nameNeeded: 'नाम लिखें।',
    contactNeeded: 'फ़ोन नंबर या ईमेल लिखें।',
    firstRole: 'पहली भूमिका',
    firstRoleHint: 'वैकल्पिक। भूमिकाएँ बाद में भी दी जा सकती हैं।',
    create: 'लॉगिन जोड़ें',
    creating: 'जोड़ा जा रहा है...',
    created: (name) => `${name} अब साइन इन कर सकते हैं।`,
    personExists: 'इस फ़ोन या ईमेल वाले व्यक्ति का लॉगिन पहले से है।',
    giveToExisting: 'उन्हें भूमिका दें',
    editDetails: 'विवरण बदलें',
    editTitle: (name) => `${name} का विवरण बदलें`,
    editLead: 'उनका नाम, मोबाइल नंबर और ईमेल। किसी खाने को हटाने के लिए उसे खाली छोड़ें, पर मोबाइल या ईमेल में से कम से कम एक रखें।',
    editSignOutNote: 'मोबाइल नंबर या ईमेल बदलने पर वे हर डिवाइस से साइन आउट हो जाएँगे और नए नंबर या ईमेल से फिर साइन इन करेंगे।',
    phoneHint: 'देश कोड के साथ, जैसे +91 98765 43210।',
    nameLength: 'नाम 2 से 120 अक्षरों का होना चाहिए।',
    nothingChanged: 'अभी कुछ नहीं बदला है।',
    save: 'सहेजें',
    saving: 'सहेज रहे हैं...',
    saved: (name) => `${name} का विवरण सहेज लिया गया।`,
    moreActions: (name) => `${name} के लिए और कार्य`,
    resetPassword: 'पासवर्ड रीसेट करें',
    resetTitle: (name) => `${name} का पासवर्ड रीसेट करें?`,
    resetBody: 'वे हर डिवाइस से साइन आउट हो जाएँगे और उन्हें नया अस्थायी पासवर्ड मिलेगा। पुराना पासवर्ड तुरंत बंद हो जाएगा।',
    resetNoEmail: 'यह व्यक्ति केवल मोबाइल नंबर से साइन इन करता है, इसलिए रीसेट करने के लिए कोई पासवर्ड नहीं है। पहले "विवरण बदलें" में ईमेल जोड़ें।',
    resetting: 'रीसेट हो रहा है...',
    resetDone: (name) => `${name} का पासवर्ड रीसेट हो गया।`,
    resetDoneLead: 'ये साइन-इन विवरण उन्हें भेजें। साइन इन करने के बाद उन्हें पासवर्ड बदल लेना चाहिए।',
    disableLogin: 'लॉगिन बंद करें',
    disableTitle: (name) => `${name} का लॉगिन बंद करें?`,
    disableBody: 'वे हर जगह से साइन आउट हो जाएँगे और लॉगिन चालू करने तक फिर साइन इन नहीं कर सकेंगे। उनकी भूमिकाएँ और रिकॉर्ड बने रहेंगे।',
    disabling: 'बंद हो रहा है...',
    disabledDone: (name) => `${name} अब साइन इन नहीं कर सकते।`,
    enableLogin: 'चालू करें',
    enableTitle: (name) => `${name} का लॉगिन चालू करें?`,
    enableBody: 'वे अपनी मौजूदा भूमिकाओं के साथ फिर साइन इन कर सकेंगे।',
    enabling: 'चालू हो रहा है...',
    enabledDone: (name) => `${name} फिर साइन इन कर सकते हैं।`,
    disabledNote: 'यह लॉगिन बंद है। फिर साइन इन करने देने के लिए इसे चालू करें।',
    handoverTitle: (name) => `${name} का साइन-इन`,
    handoverLead: 'ये चार बातें उन्हें भेजें। पासवर्ड बदले जाने तक जिसके पास भी यह पासवर्ड है, वह उनके रूप में साइन इन कर सकता है।',
    handoverOnce: 'यह पासवर्ड आपको दोबारा नहीं दिखेगा। अभी कॉपी कर लें।',
    handoverAddress: 'कंसोल का पता',
    handoverCode: 'स्कूल कोड',
    handoverLogin: 'लॉगिन (ईमेल)',
    handoverPassword: 'अस्थायी पासवर्ड',
    handoverMustChange: 'साइन इन करने के बाद इसे बदल लें।',
    copy: 'कॉपी करें',
    copied: 'कॉपी हो गया',
    copyAll: 'संदेश के रूप में सब कॉपी करें',
    copiedAll: 'संदेश कॉपी हो गया',
    copyFailed: 'यहाँ कॉपी की अनुमति नहीं है। टेक्स्ट चुनकर हाथ से कॉपी करें।',
    handoverMessage: (name, address, code, login, password) =>
      `${name} के लिए Campus OS साइन-इन: ${address} · स्कूल कोड ${code} · ${login} · अस्थायी पासवर्ड ${password} — साइन इन करने के बाद इसे बदल लें।`,
    done: 'हो गया',
    editErrors: {
      phone_taken: 'यह मोबाइल नंबर कोई और इस्तेमाल कर रहा है।',
      email_taken: 'यह ईमेल कोई और इस्तेमाल कर रहा है।',
      needs_phone_or_email: 'मोबाइल नंबर या ईमेल में से कम से कम एक रखें, ताकि वे साइन इन कर सकें।',
      above_your_own: 'आप ऐसे व्यक्ति को नहीं बदल सकते जिसकी पहुँच आपसे ज़्यादा है।',
      not_editable_here: 'यह लॉगिन यहाँ नहीं बदला जा सकता। छात्र और अभिभावक के लॉगिन छात्र के रिकॉर्ड से आते हैं।',
      bad_format: 'मोबाइल नंबर और ईमेल जाँचें। उनमें से एक सही रूप में नहीं है।',
      gone: 'वह व्यक्ति अब यहाँ नहीं है। सूची ताज़ा कर दी गई है।',
    },
    errors: {
      above_your_own: 'आप ऐसी भूमिका नहीं दे सकते जिसकी पहुँच आपकी अपनी पहुँच से ज़्यादा हो।',
      already_granted: 'उनके पास यह भूमिका इसी दायरे में पहले से है।',
      bad_reach: 'वह कैंपस या कक्षा इस स्कूल की नहीं है।',
      last_admin: 'यह आख़िरी एडमिन है। पहले यह भूमिका किसी और को दें।',
      own_admin: 'आप अपनी एडमिन भूमिका खुद नहीं हटा सकते।',
      no_email: 'इस व्यक्ति का ईमेल नहीं है, इसलिए रीसेट करने के लिए कोई पासवर्ड नहीं है। पहले "विवरण बदलें" में ईमेल जोड़ें।',
      use_change_password: 'यह आपका अपना लॉगिन है। इसके बजाय प्रोफ़ाइल मेनू में "पासवर्ड बदलें" का उपयोग करें।',
      not_yourself: 'आप अपना लॉगिन खुद बंद नहीं कर सकते।',
      forbidden: 'आपको पहुँच बदलने की अनुमति नहीं है।',
      staff_has_login: 'इस स्टाफ़ सदस्य का लॉगिन पहले से है। उसे भूमिका दें।',
      pupil_login: 'यह छात्र का अपना लॉगिन है। छात्रों की पहुँच छात्र के ऐप एक्सेस से मिलती है।',
      not_grantable_here: 'अभिभावक और छात्र की भूमिकाएँ छात्र के ऐप एक्सेस से दी जाती हैं, यहाँ से नहीं।',
      past_end: 'समाप्ति तिथि भविष्य में होनी चाहिए।',
      gone: 'वह व्यक्ति या भूमिका अब यहाँ नहीं है। सूची ताज़ा कर दी गई है।',
      offline: 'आप ऑफ़लाइन हैं। कुछ नहीं बदला।',
      generic: 'यह नहीं हो सका और कुछ नहीं बदला। फिर कोशिश करें।',
    },
  },
  platformTeam: {
    title: 'प्लेटफ़ॉर्म टीम',
    lead: 'प्लेटफ़ॉर्म पर कौन काम करता है, हर कोई क्या कर सकता है, और क्या वे साइन इन कर सकते हैं। हर बदलाव ऑडिट होता है।',
    add: 'सदस्य जोड़ें',
    formTitle: 'प्लेटफ़ॉर्म टीम में किसी को जोड़ें',
    name: 'नाम',
    email: 'ईमेल',
    phone: 'फ़ोन',
    phoneHint: 'वैकल्पिक, +91 के साथ।',
    roles: 'भूमिकाएँ',
    roleText: {
      platform_operator: 'स्कूल, योजनाएँ, Claude, सहायता और सैंडबॉक्स।',
      lms_operator: 'Learn मार्केटप्लेस: समीक्षा, क्रिएटर, भुगतान और विवाद।',
    },
    invite: 'टीम में जोड़ें',
    inviting: 'जोड़ा जा रहा है...',
    cancel: 'रद्द करें',
    invited: (name) => `${name} टीम में है`,
    passwordOnce: 'उनका अस्थायी पासवर्ड, केवल इस बार दिखता है। साइन इन के बाद इसे बदलने को कहें।',
    copy: 'कॉपी',
    copied: 'कॉपी हुआ',
    done: 'हो गया',
    you: 'आप',
    status: { invited: 'आमंत्रित', active: 'सक्रिय', disabled: 'निष्क्रिय' },
    lastSignIn: (when) => `अंतिम साइन इन ${when}`,
    neverSignedIn: 'कभी साइन इन नहीं किया',
    joined: (day) => `जुड़े ${day}`,
    editRoles: 'भूमिकाएँ बदलें',
    saveRoles: 'भूमिकाएँ सहेजें',
    disable: 'निष्क्रिय करें',
    enable: 'फिर सक्रिय करें',
    reason: 'कारण',
    reasonShort: 'कम से कम 3 अक्षरों में कारण बताएँ।',
    pickRole: 'कम से कम एक भूमिका चुनें।',
    problems: { name: 'उनका नाम दें।', email: 'यह ईमेल सही नहीं लगता।', phone: 'फ़ोन +91 और दस अंक का हो।' },
    taken: 'प्लेटफ़ॉर्म पर किसी के पास पहले से यह ईमेल है।',
    yourself: 'आप अपनी पहुँच नहीं बदल सकते। किसी दूसरे ऑपरेटर से कहें।',
    stale: 'यह पहले ही बदल चुका था। फिर से लोड किया।',
    failed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    saved: (name) => `${name} की भूमिकाएँ सहेजी गईं।`,
    twoFactorOn: 'टू-फ़ैक्टर चालू',
    twoFactorOff: 'टू-फ़ैक्टर सेट नहीं',
    resetTwoFactor: 'टू-फ़ैक्टर रीसेट करें',
    resetTwoFactorLead: 'फ़ोन खो जाने पर। उनका ऑथेंटिकेटर ऐप और रिकवरी कोड हटा दिए जाएँगे, वे हर जगह से साइन आउट होंगे और अगले साइन-इन पर ऐप फिर सेट करेंगे।',
    resetTwoFactorSaid: (name) => `${name} का टू-फ़ैक्टर रीसेट हो गया और वे हर जगह से साइन आउट हो गए।`,
    disabledSaid: (name) => `${name} निष्क्रिय हैं और हर जगह से साइन आउट हो गए।`,
    enabledSaid: (name) => `${name} फिर से साइन इन कर सकते हैं।`,
    counts: (active, disabled) => `${active} सक्रिय, ${disabled} निष्क्रिय`,
    module: 'platform tenants',
  },
  announcements: {
    title: 'घोषणाएँ',
    lead: 'सभी स्कूलों को एक साथ बताएँ: नियोजित रखरखाव, कुछ नया, या कोई सूचना। यह हर स्कूल कंसोल के ऊपर बैनर के रूप में दिखती है।',
    newTitle: 'नई घोषणा',
    heading: 'शीर्षक',
    body: 'संदेश',
    tone: 'प्रकार',
    tones: { info: 'सूचना', maintenance: 'रखरखाव', feature: 'नई सुविधा' },
    toneText: {
      info: 'जो हर स्कूल को पता होना चाहिए।',
      maintenance: 'नियोजित डाउनटाइम या धीमा समय।',
      feature: 'कुछ नया जिसका वे उपयोग कर सकते हैं।',
    },
    starts: 'शुरू',
    startsHint: 'अभी के लिए खाली छोड़ें।',
    ends: 'समाप्त',
    endsHint: 'वापस लेने तक चलाने के लिए खाली छोड़ें।',
    preview: 'स्कूल इसे ऐसे देखेंगे',
    publish: 'सभी स्कूलों में प्रकाशित करें',
    publishing: 'प्रकाशित हो रहा है...',
    published: 'प्रकाशित। हर स्कूल कंसोल इसे अभी दिखाता है।',
    withdraw: 'वापस लें',
    withdrawn: 'वापस ले लिया गया। अब नहीं दिखता।',
    states: { scheduled: 'निर्धारित', live: 'चालू', ended: 'समाप्त', withdrawn: 'वापस लिया' },
    by: (who) => `${who} द्वारा`,
    onlySchool: (school) => `केवल ${school}`,
    until: (when) => `${when} तक`,
    from: (when) => `${when} से`,
    none: 'अभी तक कोई घोषणा नहीं।',
    problems: {
      heading: 'कम से कम 3 अक्षरों का शीर्षक दें।',
      body: 'संदेश लिखें, कम से कम 3 अक्षर।',
      ends: 'इसे शुरू होने के बाद समाप्त होना चाहिए।',
    },
    failed: 'यह नहीं हो सका। कुछ प्रकाशित नहीं हुआ।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    dismiss: 'बंद करें',
    module: 'platform tenants',
  },
  platformSystem: {
    integrationsTitle: 'इंटीग्रेशन',
    integrationsLead: 'यह परिनियोजन किससे जुड़ा है: भुगतान, साइन इन, संदेश, वीडियो, स्टोरेज और Claude। यहाँ कोई गुप्त कुंजी कभी नहीं दिखती।',
    healthTitle: 'सिस्टम स्वास्थ्य',
    healthLead: 'प्लेटफ़ॉर्म अभी कैसा चल रहा है: डेटाबेस, Claude सेवा, API, पृष्ठभूमि कार्य और बैकअप।',
    integration: { connected: 'जुड़ा', log_only: 'केवल लॉग', not_set: 'सेट नहीं' },
    check: { ok: 'स्वस्थ', warn: 'ध्यान दें', down: 'बंद', unknown: 'अज्ञात' },
    summary: (connected, total) => `${total} में से ${connected} जुड़े`,
    healthSummary: (ok, total) => `${total} में से ${ok} स्वस्थ`,
    checkedAt: (when) => `${when} पर जाँचा`,
    environment: (env, version) => `${env}, संस्करण ${version}`,
    refresh: 'फिर जाँचें',
    secretsNote:
      'कुंजियाँ सर्वर के गुप्त भंडार में रहती हैं, इस कंसोल में कभी नहीं। एक बदलने के लिए: नई कुंजी Secrets Manager में रखें, <NAME>_ROTATED_AT को आज पर सेट करें, API फिर से चालू करें, फिर यहाँ कनेक्शन जाँचें दबाएँ।',
    inUse: 'उपयोग में',
    rotated: (when) => `${when} को बदली गई`,
    rotationUnknown: 'बदलने की तारीख दर्ज नहीं',
    lastTest: (when, by) => `${when} को ${by} ने जाँचा`,
    neverTested: 'यहाँ से अभी तक नहीं जाँचा गया।',
    working: 'चल रहा है',
    failing: 'विफल',
    test: 'कनेक्शन जाँचें',
    testing: 'जाँच हो रही है...',
    pause: 'भेजना रोकें',
    resume: 'भेजना फिर शुरू करें',
    pausing: 'सहेजा जा रहा है...',
    paused: 'रुका हुआ',
    pausedDetail: 'इस कंसोल से रोका गया: संदेश लॉग में लिखे जाते हैं, किसी को भेजे नहीं जाते।',
    pauseHint: 'जब प्रदाता गलत चीज़ भेज रहा हो। साइन-इन कोड कभी नहीं रुकते।',
    note: 'ऑपरेटर नोट',
    notePlaceholder: 'खाता किसका है, रनबुक कहाँ है। कभी कोई कुंजी नहीं।',
    noNote: 'कोई नोट नहीं।',
    editNote: 'नोट बदलें',
    saveNote: 'नोट सहेजें',
    cancel: 'रद्द करें',
    mayNotChange: 'आप इंटीग्रेशन पढ़ सकते हैं, बदल नहीं सकते।',
    changeFailed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    changeOffline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    alertsTitle: (n) => `${n} जाँच 5 मिनट या उससे अधिक से बंद है`,
    downSince: (when) => `${when} से बंद`,
    vitalsTitle: 'API, पिछले 15 मिनट',
    vitalsLead: (minutes) => `पिछले ${minutes} मिनट में इस सर्वर ने जिन अनुरोधों का उत्तर दिया। विफल का अर्थ 5xx है: हमारी गलती।`,
    requests: 'अनुरोध',
    failed5xx: 'विफल (5xx)',
    p50: 'सामान्य (p50)',
    p95: 'सबसे धीमे 5% (p95)',
    perMinuteTip: (when, requests, errors, p95) => `${when}: ${requests} अनुरोध, ${errors} विफल, p95 ${p95}`,
    noTraffic: 'इस अवधि में अभी कोई अनुरोध नहीं।',
    databaseTitle: 'डेटाबेस',
    size: 'आकार',
    connections: (used, max) => `${max} में से ${used} कनेक्शन उपयोग में`,
    migration: 'माइग्रेशन',
    jobsTitle: 'पृष्ठभूमि कार्य',
    jobsLead: 'इस सर्वर का हर कार्य: वह आखिरी बार कब और कैसे चला। तीन अंतराल की देरी बंद मानी जाती है।',
    every: (text) => `हर ${text}`,
    lastRun: (ago) => `${ago} पहले चला`,
    neverRan: 'अभी तक नहीं चला',
    runsFailures: (runs, failures) => `${runs} बार चला, ${failures} विफल`,
    jobState: { ok: 'समय पर', warn: 'पिछली बार विफल', down: 'देर से' },
    noJobs: 'इस सर्वर में कोई पृष्ठभूमि कार्य नहीं चलता।',
    workTitle: 'अटका हुआ काम',
    workLead: 'जो जमा होने पर स्कूलों को नुकसान देता है, सभी स्कूलों में गिना गया।',
    stuck: 'अटका',
    failedToday: 'आज विफल',
    nothingStuck: 'कुछ नहीं अटका',
    atSchools: 'कहाँ',
    historyTitle: 'इतिहास',
    historyLead: 'हर जाँच समय के साथ, प्लेटफ़ॉर्म के दर्ज हर बदलाव से। यह हर मिनट देखता है।',
    periods: { day: '24 घंटे', week: '7 दिन', month: '30 दिन', custom: 'कस्टम' },
    customFrom: 'से',
    customTo: 'तक',
    uptime: (pct) => `${pct}% चालू`,
    noData: 'कोई डेटा नहीं',
    outages: (n) => `${n} बार बंद`,
    segmentTip: (state, from, to, detail) => `${state}, ${from} से ${to} तक। ${detail}`,
    historyFailed: 'इतिहास पढ़ा नहीं जा सका।',
    historyEmpty: 'इस अवधि में अभी कुछ दर्ज नहीं।',
    recordedSince: (when) => `रिकॉर्डिंग ${when} को शुरू हुई; उससे पहले का धूसर भाग वह समय है जब प्लेटफ़ॉर्म देख नहीं रहा था।`,
    failed: 'स्थिति पढ़ी नहीं जा सकी।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर स्थिति लोड होगी।',
    module: 'platform tenants',
  },
  billing: {
    title: 'बिलिंग',
    lead: 'हर स्कूल को हर माह उसकी योजना के मूल्य पर GST सहित जो बिल किया गया: क्या वसूला गया, क्या बकाया है और कौन देर से है।',
    periods: { month: 'इस माह', quarter: 'पिछले 3 माह', year: 'इस वर्ष', custom: 'कस्टम' },
    customFrom: 'से',
    customTo: 'तक',
    billed: 'बिल किया',
    collected: 'वसूला',
    outstanding: 'बकाया',
    overdue: 'देय तिथि पार',
    overdueSchools: (n) => `${n} स्कूल देय तिथि पार`,
    gst: 'GST',
    invoicesCount: (n) => `${n.toLocaleString()} बिल`,
    run: 'बिल बनाएँ',
    runMonth: 'माह के लिए',
    running: 'बनाए जा रहे हैं...',
    ran: (made, already, trial, noPlan, nothingDue) =>
      `${made} बिल बने। छोड़े गए: ${already} पहले से बिल, ${trial} ट्रायल पर, ${noPlan} बिना योजना, ${nothingDue} पर कुछ देय नहीं।`,
    download: 'GST रिपोर्ट (CSV)',
    search: 'बिल खोजें...',
    filters: { all: 'सभी', unpaid: 'अदत्त', overdue: 'देय तिथि पार', paid: 'भुगतान हुआ', void: 'रद्द' },
    col: {
      number: 'बिल',
      school: 'स्कूल',
      month: 'माह',
      plan: 'योजना',
      students: 'विद्यार्थी',
      taxable: 'कर योग्य',
      tax: 'GST',
      total: 'कुल',
      status: 'स्थिति',
      due: 'देय / भुगतान',
    },
    status: { issued: 'अदत्त', paid: 'भुगतान हुआ', void: 'रद्द', overdue: 'देय तिथि पार' },
    dueOn: (day) => `देय ${day}`,
    paidOn: (day) => `भुगतान ${day}`,
    perStudent: 'प्रति विद्यार्थी / वर्ष',
    perMonth: 'प्रति माह',
    markPaid: 'भुगतान दर्ज करें',
    reference: 'संदर्भ',
    referenceHint: 'बैंक, UPI या चेक संदर्भ।',
    save: 'सहेजें',
    voidIt: 'रद्द करें',
    reason: 'कारण',
    cancel: 'रद्द',
    paidSaid: (number) => `${number} का भुगतान दर्ज हुआ।`,
    voidSaid: (number) => `${number} रद्द है।`,
    none: 'इस अवधि में कोई बिल नहीं। ऊपर किसी माह के लिए बनाएँ।',
    noMatch: 'कोई बिल मेल नहीं खाता।',
    razorpayNote: 'Razorpay जुड़ने तक भुगतान हाथ से दर्ज होते हैं (इंटीग्रेशन)।',
    problems: { reference: 'भुगतान संदर्भ दें, कम से कम 3 अक्षर।', reason: 'कम से कम 3 अक्षरों में कारण बताएँ।' },
    stale: 'यह पहले ही बदल चुका था। फिर से लोड किया।',
    failed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  flags: {
    title: 'फ़ीचर फ़्लैग',
    lead: 'नई सुविधा पहले कुछ स्कूलों के लिए चालू करें। हर फ़्लैग का एक डिफ़ॉल्ट है; किसी भी स्कूल को उसके विपरीत चालू या बंद किया जा सकता है।',
    add: 'नया फ़्लैग',
    key: 'कुंजी',
    keyHint: 'छोटे अक्षर, अंक और अंडरस्कोर; कोड इसे जाँचता है।',
    name: 'नाम',
    description: 'यह क्या चालू करता है',
    defaultOn: 'डिफ़ॉल्ट रूप से हर स्कूल के लिए चालू',
    create: 'फ़्लैग बनाएँ',
    cancel: 'रद्द करें',
    onFor: (n, of) => `${of} में से ${n} स्कूलों के लिए चालू`,
    byDefault: 'डिफ़ॉल्ट',
    on: 'चालू',
    off: 'बंद',
    settings: { default: 'डिफ़ॉल्ट', on: 'चालू', off: 'बंद' },
    none: 'अभी कोई फ़्लैग नहीं। कोई सुविधा पहले कुछ स्कूलों तक पहुँचाने के लिए एक बनाएँ।',
    problems: { key: 'कुंजी 2 से 48 छोटे अक्षर, अंक और अंडरस्कोर की हो, अक्षर से शुरू।', name: 'इसे एक नाम दें।' },
    taken: 'इस कुंजी का फ़्लैग पहले से है।',
    failed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    saved: 'सहेजा गया। स्कूल इसे अगली बार पेज लोड होने पर देखेंगे।',
    module: 'platform tenants',
  },
  dataRequests: {
    explainTitle: 'डीपीडीपी अधिनियम 2023 के तहत अभिभावक क्या माँग सकते हैं',
    explain: {
      access: 'डेटा देखें: स्कूल के पास बच्चे के बारे में जो कुछ है उसकी प्रति - रिकॉर्ड, अंक, उपस्थिति, शुल्क।',
      correct: 'डेटा सुधारें: गलत या पुरानी जानकारी ठीक करें, जैसे जन्म तिथि या पता।',
      erase: 'डेटा हटाएँ: जो स्कूल को अब ज़रूरी नहीं उसे हटाएँ। कानूनन रखने वाले रिकॉर्ड (शुल्क, परिणाम) कारण सहित मना किए जा सकते हैं।',
    },
    explainClock: 'स्कूल के पास अभिभावक के माँगने के दिन से 30 दिन हैं। अभिभावक स्कूल का उत्तर ऐप में पढ़ते हैं।',
    dueSoon: '7 दिन में देय',
    refusedCount: 'मना किए',
    averageDays: 'उत्तर का औसत समय',
    averageDaysValue: (n) => (n === null ? '-' : `${n} दिन`),
    listSearch: 'बच्चा, अभिभावक या स्कूल खोजें...',
    kindAll: 'कोई भी प्रकार',
    schoolAll: 'कोई भी स्कूल',
    raisedFrom: 'माँगा (से)',
    raisedTo: 'माँगा (तक)',
    colRaised: 'माँगा',
    colSchool: 'स्कूल',
    colChild: 'बच्चा',
    colKind: 'अनुरोध',
    colAskedBy: 'किसने माँगा',
    colDue: 'उत्तर की तिथि',
    colStatus: 'स्थिति',
    view: 'देखें',
    daysLeft: (n) => (n === 0 ? 'आज देय' : `${n} दिन बाकी`),
    daysOver: (n) => `${n} दिन से अधिक`,
    answeredIn: (n) => `${n} दिन में उत्तर`,
    detailAsked: 'अभिभावक ने क्या लिखा',
    detailAnswer: 'स्कूल का उत्तर',
    noAnswerYet: 'अभी उत्तर नहीं।',
    timeline: (raised, due, closed) => `${raised} को माँगा · देय ${due}${closed ? ` · ${closed} को बंद` : ''}`,
    platformTitle: 'डेटा अनुरोध',
    platformLead: 'अभिभावक जो स्कूल के पास अपने बच्चे के डेटा को देखना, सुधारना या मिटाना चाहते हैं (DPDP अधिनियम 2023)। हर स्कूल 30 दिनों में उत्तर देता है; देरी वाले पहले।',
    schoolTitle: 'डेटा अनुरोध',
    schoolLead: 'अभिभावक जो स्कूल के पास अपने बच्चे के डेटा को देखना, सुधारना या मिटाना चाहते हैं। हर एक का 30 दिनों में उत्तर दें और बताएँ क्या किया।',
    kinds: { access: 'डेटा देखना', correct: 'डेटा सुधारना', erase: 'डेटा मिटाना' },
    status: { open: 'खुला', in_progress: 'प्रगति में', done: 'पूरा', refused: 'अस्वीकृत', overdue: 'देरी' },
    counts: { open: 'खुले', overdue: 'देरी', done: 'उत्तर दिए' },
    about: (child) => `${child} के बारे में`,
    by: (who) => `${who} ने पूछा`,
    due: (day) => `देय ${day}`,
    closed: (day) => `बंद ${day}`,
    start: 'शुरू करें',
    done: 'पूरा करें',
    refuse: 'अस्वीकार करें',
    answer: 'क्या किया, या क्यों नहीं',
    answerHint: 'अभिभावक इसे पढ़ते हैं।',
    cancel: 'रद्द करें',
    filters: { open: 'खुले', overdue: 'देरी', closed: 'बंद', all: 'सभी' },
    none: 'अभी कोई डेटा अनुरोध नहीं।',
    noMatch: 'कुछ मेल नहीं खाता।',
    problems: { answer: 'कम से कम 3 अक्षरों में बताएँ क्या किया, या क्यों नहीं।' },
    saved: 'सहेजा गया। अभिभावक इसे देखते हैं।',
    stale: 'यह पहले ही बंद हो चुका था। फिर से लोड किया।',
    failed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'consent',
  },
  campuses: {
    title: 'कैंपस',
    lead: 'स्कूल का हर कैंपस। हर एक की अपनी कक्षाएँ, स्टाफ़ और बच्चे हैं; ऊपर का कैंपस चयनकर्ता उनके बीच बदलता है।',
    add: 'कैंपस जोड़ें',
    formTitle: 'नया कैंपस',
    name: 'कैंपस का नाम',
    code: 'छोटा कोड',
    codeHint: 'बड़े अक्षर और अंक, जैसे NORTH। खाली छोड़ने पर नाम से बनता है।',
    address: 'पता',
    stateCode: 'GST राज्य कोड',
    stateCodeHint: 'दो अंक, जैसे तमिलनाडु के लिए 33।',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है...',
    cancel: 'रद्द करें',
    edit: 'बदलें',
    close: 'कैंपस बंद करें',
    reopen: 'फिर खोलें',
    closed: 'बंद',
    open: 'खुला',
    students: 'विद्यार्थी',
    staff: 'स्टाफ़',
    classes: 'कक्षाएँ',
    count: (open, closed) => `${open} खुले${closed ? `, ${closed} बंद` : ''}`,
    added: (name) => `${name} जुड़ गया। यह अब कैंपस चयनकर्ता में है।`,
    changed: (name) => `${name} सहेजा गया।`,
    closedSaid: (name) => `${name} बंद है। वहाँ दर्ज सब कुछ रहता है।`,
    reopenedSaid: (name) => `${name} फिर से खुला है।`,
    problems: {
      name: 'कैंपस को एक नाम दें।',
      code: 'कोड 1 से 16 बड़े अक्षर, अंक और हाइफ़न का हो।',
      state: 'राज्य कोड दो अंक का हो।',
    },
    taken: 'किसी दूसरे कैंपस का यह कोड पहले से है।',
    failed: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'roles audit',
  },
  appVersions: {
    title: 'ऐप संस्करण',
    lead: 'हर स्कूल में फ़ोन हर ऐप के किस बिल्ड पर हैं, और सबसे पुराना बिल्ड जो अभी चलता है। उससे नीचे का फ़ोन अपडेट के लिए स्टोर भेजा जाता है।',
    apps: { parent: 'अभिभावक ऐप', student: 'विद्यार्थी ऐप', teacher: 'शिक्षक ऐप', learn: 'लर्न ऐप' },
    devicesAll: 'फ़ोन पंजीकृत, सभी ऐप',
    belowAll: 'अभी अपडेट के लिए कहे गए',
    devices: 'फ़ोन',
    active: '7 दिन में दिखे',
    newest: 'नवीनतम बिल्ड',
    noFloor: 'कोई न्यूनतम बिल्ड नहीं: हर बिल्ड चलता है।',
    floor: (build) => `${build} से नीचे के बिल्ड को अपडेट के लिए कहा जाता है।`,
    noDevices: 'किसी फ़ोन ने अभी यह ऐप पंजीकृत नहीं किया।',
    older: 'पुराने',
    buildTip: (build, devices, active) => `बिल्ड ${build}: ${devices} फ़ोन, ${active} 7 दिन में दिखे`,
    retired: 'अपडेट',
    served: 'चलता है',
    retiredLegend: 'न्यूनतम से नीचे: अपडेट के लिए कहा गया',
    setTitle: 'न्यूनतम बिल्ड',
    buildPlaceholder: 'बिल्ड, जैसे 57',
    storePlaceholder: 'स्टोर लिंक (वैकल्पिक, https)',
    set: 'न्यूनतम सेट करें',
    saving: 'सहेजा जा रहा है...',
    confirm: (n) => `हाँ, ${n} फ़ोन को अपडेट के लिए कहें`,
    wouldStop: (devices, active) => `इससे ${devices} फ़ोन को उपयोग से पहले अपडेट के लिए कहा जाएगा (इनमें से ${active} इस सप्ताह दिखे)।`,
    stopsNone: 'कोई फ़ोन इस बिल्ड से नीचे नहीं है: कोई नहीं रुकेगा।',
    saved: (app, build) => `${app}: ${build} से नीचे के बिल्ड को अब अपडेट के लिए कहा जाता है।`,
    badBuild: 'बिल्ड एक पूर्ण संख्या है, जैसे 57।',
    badStore: 'स्टोर लिंक https:// से शुरू होना चाहिए।',
    mayNotChange: 'आप न्यूनतम बिल्ड नहीं बदल सकते।',
    failedSave: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    failed: 'ऐप संस्करण पढ़े नहीं जा सके।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  onboarding: {
    title: 'ऑनबोर्डिंग',
    lead: 'हर स्कूल की तैयारी, उसके अपने डेटा से: कोई चरण तब पूरा है जब उसका प्रमाण हो, न कि जब कोई बॉक्स टिक हो। अटके स्कूल पहले - आज उन्हें फ़ोन करना है।',
    stuckCount: 'अटके',
    stuckHint: (days) => `अगला चरण ${days} दिन से अधिक से रुका`,
    settingUp: 'तैयारी में',
    settingUpHint: 'आगे बढ़ रहे हैं',
    live: 'चालू',
    liveHint: 'हर चरण पूरा',
    median: 'चालू होने में दिन',
    medianHint: 'मध्यिका, चालू स्कूलों पर',
    days: (n) => `${n} दिन`,
    search: 'स्कूल खोजें...',
    filters: { all: 'सभी', stuck: 'अटके', setting_up: 'तैयारी में', live: 'चालू' },
    openedFrom: 'खुला (से)',
    openedTo: 'खुला (तक)',
    noneMatch: 'इन फ़िल्टर से कोई स्कूल मेल नहीं खाता।',
    demo: 'डेमो',
    opened: (when, days) => `${when} को खुला · ${days === 0 ? 'आज' : `${days} दिन पहले`}`,
    stepsDone: (done, total) => `${total} में से ${done} चरण`,
    steps: {
      profile: 'प्रोफ़ाइल',
      classes: 'कक्षाएँ',
      students: 'विद्यार्थी',
      staff: 'स्टाफ़',
      fees: 'शुल्क',
      parents_linked: 'अभिभावक जुड़े',
      parents_active: 'अभिभावकों ने साइन इन किया',
    },
    isLive: 'चालू: हर चरण पूरा है।',
    stuckAt: (step, days) => `${step} पर ${days} दिन से अटका।`,
    nextUp: (step, days) => `अगला: ${step}, ${days === 0 ? 'आज से' : `${days} दिन से प्रतीक्षा`}।`,
    emptyTitle: 'अभी कोई स्कूल नहीं',
    emptyBody: 'फिर जाँचें',
    failed: 'ऑनबोर्डिंग पढ़ी नहीं जा सकी।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर लोड होगा।',
    module: 'platform tenants',
  },
  renewals: {
    title: 'नवीनीकरण',
    lead: 'प्लान सालाना हैं: हर स्कूल अपने पहले प्लान की वर्षगाँठ पर नवीनीकरण करता है, और ट्रायल वाला स्कूल ट्रायल खत्म होने पर। किसका समय आया, उनका मूल्य, उनके रुकने की संभावना, और क्या किया गया।',
    periods: { d30: '30 दिन', d90: '90 दिन', year: '12 महीने', custom: 'कस्टम' },
    from: 'से',
    to: 'तक',
    buckets: { lapsed: 'समाप्त', d30: '30 दिन में', d60: '31 से 60 दिन में', d90: '61 से 90 दिन में', later: 'बाद में' },
    perYear: 'प्रति वर्ष',
    atRisk: 'जोखिम में ARR',
    ofTotal: (total) => `इस अवधि में देय ${total} में से`,
    search: 'स्कूल खोजें...',
    riskFilter: { all: 'सभी', high: 'उच्च जोखिम', medium: 'मध्यम', low: 'कम' },
    risk: { high: 'उच्च जोखिम', medium: 'मध्यम जोखिम', low: 'कम जोखिम' },
    noConcern: 'कोई चिंता नहीं',
    kinds: { renewal: 'नवीनीकरण', trial_end: 'ट्रायल समाप्त' },
    noPlan: 'कोई प्लान नहीं',
    daysUntil: (n) => (n < 0 ? `${-n} दिन पहले` : n === 0 ? 'आज' : `${n} दिन में`),
    touched: (outcome, by, when, note) => `${outcome}, ${by} द्वारा, ${when}${note ? `: ${note}` : ''}`,
    untouched: 'अभी कोई संपर्क दर्ज नहीं।',
    remindedOn: (when) => `${when} को याद दिलाया`,
    outcomes: { contacted: 'संपर्क किया', committed: 'नवीनीकरण का वादा', at_risk: 'जोखिम में', lost: 'खो दिया', note: 'नोट', reminded: 'याद दिलाया' },
    logOutreach: 'संपर्क दर्ज करें',
    remind: 'स्कूल को याद दिलाएँ',
    notePlaceholder: 'क्या कहा गया, और आगे क्या होगा।',
    noteNeedsWords: 'नोट में शब्द चाहिए।',
    remindHow: (school) => `केवल ${school} के कंसोल पर एक बैनर, देय तिथि के अगले दिन तक। कोई दूसरा स्कूल इसे नहीं देखता।`,
    messagePlaceholder: 'तारीख और सालाना कीमत वाले मानक संदेश के लिए खाली छोड़ें।',
    sendRemind: 'याद दिलाना लगाएँ',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है...',
    cancel: 'रद्द करें',
    noneMatch: 'इन फ़िल्टर से कोई नवीनीकरण मेल नहीं खाता।',
    empty: 'इस अवधि में कुछ देय नहीं।',
    wider: '12 महीने दिखाएँ',
    mayNotChange: 'आप नवीनीकरण पढ़ सकते हैं, बदल नहीं सकते।',
    failedSave: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    failed: 'नवीनीकरण पढ़े नहीं जा सके।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  nps: {
    question: 'आप किसी दूसरे स्कूल को Campus OS की सिफ़ारिश करने की कितनी संभावना रखते हैं?',
    questionHint: 'तिमाही में एक बार, कुछ सेकंड। 0 यानी बिल्कुल नहीं, 10 यानी निश्चित रूप से।',
    unlikely: 'बिल्कुल संभावना नहीं',
    likely: 'बहुत अधिक संभावना',
    notNow: 'अभी नहीं',
    commentPlaceholder: 'हमें कौन सी एक बात बेहतर करनी चाहिए? (वैकल्पिक)',
    mayContact: 'इस बारे में आप मुझे फ़ोन कर सकते हैं',
    send: 'भेजें',
    thanks: 'धन्यवाद - यह सीधे इसे बनाने वालों तक पहुँचता है।',
    title: 'NPS',
    lead: 'प्रधानाचार्य और अभिभावक हमारी सिफ़ारिश करने की कितनी संभावना रखते हैं, 0 से 10, तिमाही में एक बार। 9-10 प्रमोटर, 0-6 डिट्रैक्टर; NPS प्रमोटर घटा डिट्रैक्टर है। नाम तभी दिखता है जब व्यक्ति ने फ़ोन की अनुमति दी हो।',
    period: 'अवधि',
    months: (n) => `${n} महीने`,
    kpi: { all: 'NPS', staff: 'प्रधानाचार्य', parents: 'अभिभावक', detractors: 'डिट्रैक्टर' },
    answers: (n) => `${n} उत्तर`,
    split: (p, m, d) => `${p} प्रमोटर, ${m} तटस्थ, ${d} डिट्रैक्टर`,
    noAnswers: 'अभी कोई उत्तर नहीं',
    toCall: (n) => `${n} ने फ़ोन की अनुमति दी`,
    trend: 'तिमाही अनुसार',
    splitTitle: 'प्रधानाचार्य और अभिभावक',
    parts: { promoters: 'प्रमोटर (9-10)', passives: 'तटस्थ (7-8)', detractors: 'डिट्रैक्टर (0-6)' },
    bySchool: 'हर स्कूल, सबसे कम पहले',
    columns: { all: 'सभी', staff: 'प्रधानाचार्य', parents: 'अभिभावक' },
    none: 'अभी नहीं',
    last: (when) => `अंतिम उत्तर ${when}`,
    detractorsTitle: 'जिन्हें फ़ोन करना है',
    noDetractors: 'इस अवधि में कोई डिट्रैक्टर नहीं।',
    commentsTitle: 'उन्होंने क्या कहा',
    noComments: 'इस अवधि में कोई टिप्पणी नहीं।',
    audiences: { staff: 'प्रधानाचार्य', parent: 'अभिभावक' },
    callable: (name, phone) => `फ़ोन कर सकते हैं: ${name}, ${phone}`,
    noPhone: 'फ़ोन नंबर नहीं',
    anonymous: 'फ़ोन की अनुमति नहीं दी',
    empty: 'इस अवधि में अभी कोई उत्तर नहीं।',
    wider: '24 महीने दिखाएँ',
    failedSave: 'यह नहीं हो पाया। फिर से कोशिश करें।',
    failed: 'NPS नहीं पढ़ा जा सका।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    offlineRead: 'आप ऑफ़लाइन हैं। वापस ऑनलाइन होने पर NPS खुलेगा।',
    module: 'platform tenants',
  },
  templates: {
    title: 'बोर्ड टेम्पलेट',
    lead: 'नया स्कूल किससे शुरू करता है: हर बोर्ड के लिए कक्षाएँ, हर कक्षा के विषय और ग्रेडिंग स्केल; हर राज्य के लिए उसकी छुट्टियाँ। स्कूल खोलते समय उसका बोर्ड और राज्य लागू होते हैं। लागू करना केवल जोड़ता है - स्कूल का चुना कुछ नहीं बदलता।',
    kpi: { boards: 'बोर्ड', classes: 'कक्षाएँ', subjects: 'विषय', states: 'छुट्टियों वाले राज्य' },
    kpiNote: { edited: (n) => (n === 0 ? 'सभी अंतर्निहित, कोई बदला नहीं' : `${n} प्लेटफ़ॉर्म ने बदले`), states: (year) => `${year} में, तीन राष्ट्रीय छुट्टियों के अलावा` },
    board: 'बोर्ड',
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'राज्य बोर्ड', ib: 'IB', igcse: 'IGCSE', other: 'अन्य' },
    editedBy: (by) => `${by} ने बदला`,
    builtIn: 'अंतर्निहित टेम्पलेट, अभी बदला नहीं गया',
    matrix: 'कक्षाएँ और उनके विषय',
    matrixHint: 'हर कक्षा जो पढ़ती है उस पर निशान लगाएँ।',
    classCol: 'कक्षा',
    removeSubject: (code) => `${code} हटाएँ`,
    removeClass: (name) => `${name} हटाएँ`,
    newCode: 'कोड',
    newSubject: 'विषय',
    addSubject: 'विषय जोड़ें',
    newClass: 'कक्षा',
    addClass: 'कक्षा जोड़ें',
    grading: 'ग्रेडिंग स्केल',
    gradingName: 'स्केल का नाम',
    band: 'ग्रेड',
    from: 'से %',
    to: 'तक %',
    point: 'ग्रेड पॉइंट',
    passes: 'पास',
    terms: 'रिपोर्ट कार्ड सत्र',
    termsNote: 'टेम्पलेट के साथ रखे गए हैं। अभी स्कूलों पर लागू नहीं: टाइमटेबल आने तक स्कूल के अपने सत्र नहीं होते।',
    removeTerm: (term) => `${term} हटाएँ`,
    newTerm: 'एक सत्र',
    addTerm: 'जोड़ें',
    saved: 'सहेजा गया। अब से खुलने वाले स्कूलों को यह टेम्पलेट मिलेगा।',
    unsaved: 'बदलाव अभी सहेजे नहीं गए।',
    noChanges: 'कोई बदलाव नहीं।',
    undo: 'बदलाव वापस लें',
    save: 'टेम्पलेट सहेजें',
    saving: 'सहेजा जा रहा है...',
    holidays: (year) => `राज्य की छुट्टियाँ, ${year}`,
    state: 'राज्य',
    holidaysFailed: 'छुट्टियाँ नहीं पढ़ी जा सकीं।',
    national: 'राष्ट्रीय',
    removeHoliday: (title) => `${title} हटाएँ`,
    date: 'तारीख',
    holidayTitle: 'छुट्टी',
    addHoliday: 'छुट्टी जोड़ें',
    applyTitle: 'किसी स्कूल पर लागू करें',
    applyLead: 'पहले देखें कि क्या जुड़ेगा। स्कूल के पास पहले से मौजूद कक्षा, विषय, स्केल या बंद दिन जैसे हैं वैसे ही रहते हैं।',
    school: 'स्कूल',
    pickSchool: 'स्कूल चुनें',
    noSchools: 'अभी कोई स्कूल नहीं',
    nationalOnly: 'केवल राष्ट्रीय छुट्टियाँ',
    preview: 'पूर्वावलोकन',
    apply: 'लागू करें',
    appliedHead: 'लागू हुआ। नीचे दिया सब जोड़ा गया।',
    nothingToAdd: 'जोड़ने को कुछ नहीं: स्कूल के पास यह सब पहले से है।',
    previewHead: (campuses) => `${campuses} कैंपस पर जुड़ेगा:`,
    classesLine: (add, kept) => `${add} कक्षाएँ जुड़ेंगी, ${kept} पहले से हैं`,
    subjectsLine: (add, kept) => `${add} विषय जुड़ेंगे, ${kept} पहले से हैं`,
    linksLine: (n) => `${n} कक्षा-विषय जोड़ियाँ`,
    gradingAdd: (name) => `${name} पूरे स्कूल का स्केल बनेगा`,
    gradingKept: 'इस साल स्कूल का अपना स्केल पहले से है: वही रहेगा।',
    holidaysLine: (add, kept) => `${add} छुट्टियाँ जुड़ेंगी, ${kept} पहले से बंद`,
    termsNotApplied: (terms) => `लागू नहीं: सत्र (${terms})।`,
    empty: 'कोई बोर्ड टेम्पलेट नहीं।',
    reload: 'फिर से खोलें',
    mayNotChange: 'आप टेम्पलेट पढ़ सकते हैं, बदल नहीं सकते।',
    mayNotApply: 'आप पूर्वावलोकन देख सकते हैं, लागू नहीं कर सकते।',
    failedSave: 'यह नहीं हो पाया। कुछ नहीं बदला।',
    failed: 'टेम्पलेट नहीं पढ़े जा सके।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    offlineRead: 'आप ऑफ़लाइन हैं। वापस ऑनलाइन होने पर टेम्पलेट खुलेंगे।',
    module: 'platform tenants',
  },
  sales: {
    title: 'बिक्री पाइपलाइन',
    lead: 'हर वह स्कूल जिसे हम जोड़ना चाहते हैं: वह कहाँ है, अगला कदम क्या है और कौन ज़िम्मेदार है। ट्रायल एक असली स्कूल है, जो लीड से खोला जाता है।',
    views: { board: 'बोर्ड', list: 'सूची' },
    add: 'लीड जोड़ें',
    addTitle: 'नई लीड',
    addLead: 'यह पूछताछ से शुरू होती है। अगला कदम और ज़िम्मेदार व्यक्ति दें ताकि कोई इस पर काम करे।',
    addSave: 'लीड जोड़ें',
    kpi: { open: 'खुली लीड', trials: 'ट्रायल पर', winRate: 'जीत दर', stale: 'अगला कदम बाकी' },
    kpiNote: {
      open: (students) => `कुल ${students} छात्र`,
      trials: 'अभी उत्पाद आज़मा रहे स्कूल',
      winRate: (won, lost) => `${won} जीते, ${lost} खोए`,
      stale: 'कोई अगला कदम नहीं, या उसका दिन बीत गया',
    },
    conversion: 'लीड कितनी आगे बढ़ती हैं',
    enquiryToWon: 'पूछताछ से जीत तक',
    timeInStage: 'हर चरण में समय',
    medianDays: (days, samples) => `${days} दिन (${samples} का माध्यिका)`,
    noMoves: 'अभी कोई लीड आगे नहीं बढ़ी',
    search: 'स्कूल, शहर या संपर्क खोजें...',
    owner: 'ज़िम्मेदार',
    everyOwner: 'सभी',
    unowned: 'अभी कोई नहीं',
    stageFilter: 'चरण',
    openOnly: 'खुली',
    all: 'सभी',
    stages: { enquiry: 'पूछताछ', demo_booked: 'डेमो तय', demo_done: 'डेमो हुआ', trial: 'ट्रायल', won: 'जीते', lost: 'खोए' },
    sources: { website: 'वेबसाइट', referral: 'रेफ़रल', event: 'कार्यक्रम', call: 'कॉल', partner: 'पार्टनर', other: 'अन्य' },
    boards: { cbse: 'CBSE', icse: 'ICSE', state: 'राज्य बोर्ड', ib: 'IB', igcse: 'IGCSE', other: 'अन्य बोर्ड' },
    lostReasons: { price: 'कीमत', timing: 'समय', competitor: 'कहीं और गए', no_response: 'जवाब बंद', not_a_fit: 'उपयुक्त नहीं', other: 'अन्य' },
    students: (n) => `${n.toLocaleString('en-IN')} छात्र`,
    days: (n) => (n === 0 ? 'आज' : `${n} दिन से यहाँ`),
    closedOn: (when) => `${when} को बंद`,
    noNextStep: 'कोई अगला कदम नहीं',
    noneHere: 'यहाँ कोई नहीं',
    noneMatch: 'इन फ़िल्टर से कोई लीड नहीं मिली।',
    open: 'खोलें',
    fields: {
      schoolName: 'स्कूल',
      city: 'शहर',
      board: 'बोर्ड',
      students: 'छात्र (लगभग)',
      contactName: 'संपर्क',
      contactPhone: 'फ़ोन',
      contactEmail: 'ईमेल',
      source: 'हमें कहाँ से पता चला',
      nextStep: 'अगला कदम',
      nextStepOn: 'अगले कदम की तारीख',
    },
    nextStepHint: 'डेमो के लिए प्रधानाचार्य को फ़ोन करें',
    problems: {
      name: 'स्कूल का नाम दें।',
      students: 'छात्र एक पूर्ण संख्या हो, या खाली।',
      phone: 'यह फ़ोन नंबर सही नहीं लगता।',
      email: 'यह ईमेल सही नहीं लगता।',
    },
    staleBadge: 'अगला कदम बाकी',
    trialSchool: 'ट्रायल स्कूल खोलें',
    contact: 'संपर्क',
    noContact: 'अभी कोई नाम नहीं',
    edit: 'विवरण, अगला कदम या ज़िम्मेदार बदलें',
    saveChanges: 'बदलाव सहेजें',
    moveTo: 'यहाँ ले जाएँ',
    markLost: 'खोई हुई मानें',
    whyLost: 'यह क्यों खोई?',
    notePlaceholder: 'अगली बार के लिए याद रखने योग्य बात।',
    trialHow: 'ट्रायल एक असली स्कूल है। इसे यहीं खोलें - लीड का विवरण भरा हुआ है - और लीड इसके साथ ट्रायल में चली जाएगी।',
    history: 'क्या हुआ',
    moved: (from, to) => `${from} से ${to}`,
    added: 'पूछताछ में जोड़ी गई',
    saving: 'सहेजा जा रहा है...',
    cancel: 'रद्द करें',
    empty: 'अभी कोई लीड नहीं। जिस पहले स्कूल से बात चल रही है उसे जोड़ें।',
    mayNotChange: 'आप पाइपलाइन पढ़ सकते हैं, बदल नहीं सकते।',
    failedSave: 'यह नहीं हो पाया। कुछ नहीं बदला।',
    failed: 'पाइपलाइन नहीं पढ़ी जा सकी।',
    offlineRead: 'आप ऑफ़लाइन हैं। वापस ऑनलाइन होने पर पाइपलाइन खुलेगी।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  rollover: {
    title: 'वर्ष परिवर्तन',
    lead: 'हर स्कूल अप्रैल या जून में अगले शैक्षणिक वर्ष में जाता है, और तभी सहायता लाइन बजती है। हर स्कूल के लिए: अगले वर्ष की कक्षाएँ बनी या नहीं, कितने बच्चे उनमें गए, और बाकी को क्या रोक रहा है।',
    closing: (year) => year,
    moving: (year, next) => `${year} से ${next}`,
    startsOn: (when) => `नया वर्ष ${when} को शुरू`,
    countdown: (days) => (days > 0 ? `${days} दिन में` : days === 0 ? 'आज' : `${-days} दिन पहले शुरू हुआ`),
    childrenMoved: (moved, enrolled) => `सभी स्कूलों में ${enrolled} में से ${moved} बच्चे आगे बढ़े`,
    states: { not_started: 'शुरू नहीं', classes_ready: 'कक्षाएँ तैयार', in_progress: 'जारी', done: 'पूरा', no_students: 'अभी बच्चे नहीं' },
    search: 'स्कूल खोजें...',
    legend: { moved: (year) => `${year} में`, waiting: (year) => `अभी ${year} में`, unplaced: 'किसी सेक्शन में नहीं' },
    classesNext: (year) => `${year} की कक्षाएँ`,
    sections: (n) => `${n} सेक्शन`,
    moved: 'आगे बढ़े',
    waiting: 'बाकी',
    unplaced: 'किसी सेक्शन में नहीं',
    owing: (year) => `${year} का शुल्क बकाया`,
    barLabel: (moved, waiting, unplaced) => `${moved} आगे बढ़े, ${waiting} बाकी, ${unplaced} किसी सेक्शन में नहीं`,
    noneMatch: 'इन फ़िल्टर से कोई स्कूल मेल नहीं खाता।',
    toolNote: 'स्कूल बच्चों को अगले वर्ष के सेक्शन में रखकर आगे बढ़ाते हैं। पूरी कक्षा को एक साथ बढ़ाने का टूल अलग से योजना में है।',
    empty: 'अभी कोई सक्रिय स्कूल नहीं।',
    checkAgain: 'फिर जाँचें',
    failed: 'वर्ष परिवर्तन पढ़ा नहीं जा सका।',
    offline: 'आप ऑफ़लाइन हैं। वापस आने पर लोड होगा।',
    module: 'platform tenants',
  },
  importCentre: {
    title: 'आयात केंद्र',
    lead: 'नए स्कूल की स्प्रेडशीट लाएँ: बच्चे, स्टाफ़, फिर ऐप पर अभिभावक। कुछ भी रखने से पहले हर फ़ाइल पंक्ति दर पंक्ति जाँची जाती है, और या तो सब आता है या कुछ नहीं।',
    step1: '1. कौन सा स्कूल, और क्यों',
    school: 'स्कूल',
    pickSchool: 'स्कूल चुनें',
    reasonPlaceholder: 'प्लेटफ़ॉर्म यह क्यों कर रहा है, जैसे "ऑनबोर्डिंग: 2 नवंबर को भेजा गया प्रवेश रजिस्टर"',
    visitNote: 'यह एक प्लेटफ़ॉर्म सहायता यात्रा के रूप में दर्ज होता है जिसे स्कूल आपके नाम और इस कारण के साथ देख सकता है।',
    reasonLabel: 'आयात का कारण',
    reasonShort: 'एक वाक्य लिखें: कम से कम 8 अक्षर, जैसे टिकट संख्या और स्कूल ने क्या भेजा।',
    guideTitle: 'शुरू करने से पहले',
    guideSteps: ['विद्यार्थियों या स्टाफ़ का टेम्पलेट डाउनलोड करें', 'हर व्यक्ति की एक पंक्ति भरें; * वाले कॉलम ज़रूरी हैं', 'स्कूल चुनें और कारण बताएँ', 'फ़ाइल अपलोड करें, जाँचें, फिर आयात करें'],
    requiredNote: '* वाले कॉलम हर पंक्ति में भरे होने चाहिए। कैंपस, कक्षा और सेक्शन स्कूल के अपने नामों से ठीक मेल खाएँ - उन्हें देखने के लिए स्कूल चुनें।',
    templateFor: (school) => `${school} का टेम्पलेट`,
    campusesAre: 'कैंपस:',
    classesAre: (year) => `कक्षाएँ ${year}:`,
    noClassesYet: 'इस स्कूल में अभी कोई कक्षा नहीं। कैंपस में विद्यार्थियों को दर्ज करने के लिए कक्षा और सेक्शन खाली छोड़ें, या पहले स्कूल से कक्षाएँ बनवाएँ।',
    step2: '2. क्या लाना है',
    kinds: { students: 'विद्यार्थी', staff: 'स्टाफ़', parents: 'ऐप पर अभिभावक' },
    needsWho: 'पहले स्कूल चुनें और कारण लिखें (एक वाक्य)।',
    chooseFile: 'फ़ाइल चुनें',
    chooseAnother: 'दूसरी फ़ाइल चुनें',
    template: 'टेम्पलेट डाउनलोड करें',
    formats: 'CSV या Excel (.xlsx); पहली शीट पढ़ी जाती है।',
    emptyFile: 'इस फ़ाइल में शीर्षकों के नीचे कोई पंक्ति नहीं है।',
    unreadable: 'यह फ़ाइल पढ़ी नहीं जा सकी। इसे CSV या .xlsx के रूप में सहेजकर फिर कोशिश करें।',
    fileSummary: (name, rows) => `${name}: ${rows} पंक्तियाँ। जाँचें कि हर कॉलम सही फ़ील्ड है।`,
    unnamed: '(कोई शीर्षक नहीं)',
    mapTo: (header) => `${header} के लिए फ़ील्ड`,
    ignore: 'छोड़ें',
    fields: {
      admissionNo: 'प्रवेश संख्या',
      fullName: 'नाम',
      dateOfBirth: 'जन्म तिथि',
      gender: 'लिंग',
      campus: 'कैंपस',
      className: 'कक्षा',
      section: 'सेक्शन',
      employeeNo: 'कर्मचारी संख्या',
      joinedOn: 'जुड़ने की तिथि',
      category: 'श्रेणी',
      designation: 'पद',
      department: 'विभाग',
      phone: 'फ़ोन',
      email: 'ईमेल',
    },
    missingColumns: (fields) => `${fields} के लिए कोई कॉलम नहीं चुना गया।`,
    preview: 'फ़ाइल जाँचें',
    checking: 'जाँच हो रही है...',
    importN: (n, kind, school) => `${school} में ${n} ${kind} आयात करें`,
    importing: 'आयात हो रहा है...',
    cleanPreview: (n) => `सभी ${n} पंक्तियाँ तैयार हैं। अभी कुछ रखा नहीं गया।`,
    problems: (n) => `${n} समस्याएँ। कुछ नहीं रखा गया: फ़ाइल ठीक करके फिर जाँचें।`,
    line: (n) => `पंक्ति ${n}`,
    imported: (n, kind, school) => `${school} में ${n} ${kind} आयात हुए।`,
    parentsLead: (school) => `${school} के प्रवेश पर मोबाइल वाले हर अभिभावक को उनके बच्चे से जुड़ा ऐप लॉगिन मिलता है। बाद में फिर चलाने पर पहले से हो चुके लोगों के लिए कुछ नहीं बदलता।`,
    sendWelcome: 'हर नए अभिभावक को स्वागत संदेश भेजें',
    giveAccess: 'अभिभावकों को ऐप दें',
    parentsResult: (children, created, linked, existing, noPhone) =>
      `${children} बच्चे देखे गए: ${created} नए अभिभावक लॉगिन, ${linked} मौजूदा लॉगिन से जुड़े, ${existing} पहले से, ${noPhone} बिना उपयोगी मोबाइल के।`,
    historyTitle: 'प्लेटफ़ॉर्म ने क्या आयात किया',
    from: 'से',
    to: 'तक',
    historyEmpty: 'इस अवधि में कुछ आयात नहीं हुआ।',
    historyFailed: 'आयात लॉग पढ़ा नहीं जा सका।',
    createdOf: (created, rows) => `${rows} में से ${created}`,
    mayNotImport: 'आप स्कूलों के लिए आयात नहीं कर सकते।',
    failedRun: 'यह नहीं हो सका। कुछ नहीं रखा गया।',
    noSchools: 'अभी कोई स्कूल नहीं खोला गया।',
    checkAgain: 'फिर जाँचें',
    failed: 'आयात केंद्र लोड नहीं हो सका।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  messageUsage: {
    title: 'संदेश उपयोग',
    lead: 'हर स्कूल ने वास्तव में कितने SMS और WhatsApp संदेश भेजे, उसके प्लान की सीमा के मुकाबले, और अतिरिक्त का मूल्य - प्रदाता का बिल आने से पहले।',
    periods: { month: 'यह महीना', last: 'पिछला महीना', quarter: '3 महीने', custom: 'कस्टम' },
    from: 'से',
    to: 'तक',
    texts: 'SMS (सेगमेंट)',
    whatsapp: 'WhatsApp',
    push: 'पुश (निःशुल्क)',
    failedMessages: 'विफल',
    schoolsOver: 'सीमा से अधिक स्कूल',
    overage: 'अतिरिक्त शुल्क',
    basis: (days) =>
      `${days} दिन। SMS उन सेगमेंट में गिना जाता है जिनका प्रदाता बिल करता है: 160 अक्षर, या किसी हिंदी या गैर-लैटिन अक्षर के साथ 70। मासिक सीमा अवधि के अनुपात में (सीमा x दिन / 30)। विफल संदेशों का कोई शुल्क नहीं।`,
    bySchool: 'स्कूल के अनुसार, सबसे अधिक संदेश पहले',
    noPlan: 'कोई प्लान नहीं',
    usedOf: (used, allowance) => `${allowance} में से ${used}`,
    usedUnlimited: (used) => `${used} · असीमित`,
    overBy: (n) => `${n} अधिक`,
    allowancesTitle: 'प्लान के अनुसार सीमा',
    allowancesLead: 'हर प्लान में शामिल एक महीने के SMS और WhatsApp संदेश, और उससे अधिक हर संदेश की कीमत। खाली का अर्थ असीमित। हर बदलाव ऑडिट होता है।',
    textsMonth: 'SMS प्रति माह',
    whatsappMonth: 'WhatsApp प्रति माह',
    textRate: '₹ प्रति अतिरिक्त SMS',
    whatsappRate: '₹ प्रति अतिरिक्त WhatsApp',
    unlimited: 'असीमित',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है...',
    saved: (plan) => `${plan}: सीमा सहेजी गई।`,
    badNumbers: 'सीमा पूर्ण संख्या है, कीमत रुपये में जैसे 0.25।',
    mayNotChange: 'आप प्लान नहीं बदल सकते।',
    failedSave: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    empty: 'अभी कोई स्कूल नहीं।',
    checkAgain: 'फिर जाँचें',
    failed: 'संदेश उपयोग पढ़ा नहीं जा सका।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  findPerson: {
    title: 'व्यक्ति खोजें',
    lead: 'यह नंबर किस स्कूल में है? एक सटीक फ़ोन नंबर या ईमेल खोजें, कारण बताएँ, और देखें किन स्कूलों में इसका खाता है और किस प्रकार का।',
    termPlaceholder: 'फ़ोन नंबर या ईमेल',
    reasonPlaceholder: 'क्यों, जैसे "टिकट 418: अभिभावक शुल्क नहीं देख पा रहे"',
    find: 'खोजें',
    finding: 'खोज रहे हैं...',
    rules: 'केवल सटीक मिलान - नंबर या नाम का हिस्सा कभी नहीं - और नाम छिपा हुआ आता है। हर खोज प्लेटफ़ॉर्म में और हर उस स्कूल में दर्ज होती है जहाँ कोई मिला।',
    badTerm: 'पूरा फ़ोन नंबर (10 अंक, या +देश कोड के साथ) या ईमेल पता लिखें।',
    needReason: 'एक वाक्य में कारण बताएँ।',
    found: (n, searched) => (n === 0 ? `${searched} वाला कोई नहीं` : `${searched} वाले ${n} खाते`),
    none: 'किसी स्कूल में इस नंबर या ईमेल का खाता नहीं है।',
    kinds: { staff: 'स्टाफ़', pupil: 'विद्यार्थी लॉगिन', other: 'अन्य' },
    parentOf: (n) => `${n} बच्चों के अभिभावक`,
    noRoles: 'कोई भूमिका नहीं',
    status: (s) => (s === 'active' ? 'सक्रिय' : s === 'disabled' ? 'अक्षम' : s),
    lastSignIn: (when) => `आखिरी साइन इन ${when}`,
    neverSignedIn: 'कभी साइन इन नहीं किया',
    audited: 'यह खोज आपके नाम और कारण के साथ ऑडिट ट्रेल में है।',
    failed: 'खोज नहीं हो सकी।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं खोजा गया।',
    module: 'platform tenants',
  },
  overdue: {
    title: 'बकाया अनुवर्ती',
    lead: 'जिन स्कूलों के प्लेटफ़ॉर्म इनवॉइस देय तिथि से पार हैं: उन्हें याद दिलाएँ, समय-सारणी से या हाथ से, और किसी को तभी निलंबित करें जब कोई व्यक्ति तय करे।',
    cancel: 'रद्द करें',
    owed: 'बकाया',
    remindDue: 'याद दिलाना बाकी',
    proposed: 'निलंबन हेतु प्रस्तावित',
    policyTitle: 'अनुवर्ती नीति',
    policyBy: (who) => `आखिरी बार ${who} ने सेट किया।`,
    policyDefault: 'डिफ़ॉल्ट; अभी किसी ने सेट नहीं किया।',
    remindAfter: 'इतने दिन बकाया के बाद याद दिलाएँ',
    remindEvery: 'फिर हर (दिन)',
    suspendAfter: 'इतने दिन बाद निलंबन प्रस्तावित करें',
    auto: 'देय याद दिलाना अपने आप भेजें',
    neverSuspends: 'याद दिलाना केवल उस स्कूल के कंसोल पर एक बैनर है। स्वचालित याद दिलाना हर घंटे चलता है; कुछ भी अपने आप निलंबित नहीं होता।',
    wholeDays: 'दिन पूर्ण संख्या हैं।',
    suspendAfterRemind: 'निलंबन पहली याद दिलाने के बाद होना चाहिए।',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है...',
    noneOwed: 'किसी स्कूल का कुछ बकाया नहीं है।',
    invoicesCount: (n) => `${n} इनवॉइस`,
    daysLate: (n) => `${n} दिन बकाया`,
    lastReminded: (when, automatic) => `${when} को याद दिलाया${automatic ? ' (स्वचालित)' : ''}`,
    neverReminded: 'अभी याद नहीं दिलाया',
    states: {
      grace: 'छूट अवधि में',
      remind_due: 'याद दिलाना बाकी',
      reminded: 'याद दिलाया',
      propose_suspension: 'निलंबन हेतु प्रस्तावित',
      snoozed: 'स्थगित',
      suspended: 'निलंबित',
    },
    snoozedUntil: (when, note) => `${when} तक: ${note}`,
    remind: 'अभी याद दिलाएँ',
    snooze: 'स्थगित करें',
    suspend: 'स्कूल निलंबित करें',
    remindHow: (school) => `केवल ${school} के कंसोल पर एक सप्ताह के लिए बैनर, इनवॉइस और राशि के साथ।`,
    messagePlaceholder: 'इनवॉइस संख्याओं वाले मानक संदेश के लिए खाली छोड़ें।',
    sendRemind: 'याद दिलाना लगाएँ',
    snoozeFor: 'अनुवर्ती रोकें',
    daysWord: 'दिन',
    snoozePlaceholder: 'स्कूल ने क्या वादा किया, जैसे "15 तारीख को चेक से भुगतान, बर्सर ने पुष्टि की"।',
    snoozeDays: '1 से 60 दिन के लिए स्थगित करें।',
    snoozeWhy: 'कारण बताएँ, ताकि अगला व्यक्ति जाने।',
    suspendWarn: (school) => `${school} दोबारा खोले जाने तक अपने कंसोल और ऐप तक पहुँच खो देता है। उसका डेटा रखा जाता है।`,
    suspendPlaceholder: 'कारण, जो स्कूल को दिखेगा और रिकॉर्ड में रहेगा।',
    suspendWhy: 'एक वाक्य में कारण दें।',
    confirmSuspend: (school) => `${school} को निलंबित करें`,
    mayNotChange: 'आप इसे पढ़ सकते हैं पर कार्रवाई नहीं कर सकते।',
    failedSave: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    failed: 'बकाया सूची पढ़ी नहीं जा सकी।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  supportTimes: {
    title: 'सहायता प्रतिक्रिया समय',
    lead: 'प्लेटफ़ॉर्म स्कूल के टिकट का कितनी जल्दी उत्तर और समाधान करता है, हर प्राथमिकता के लक्ष्य के मुकाबले, अभी क्या देर से है, और स्कूलों ने सहायता को कैसे आँका।',
    periods: { week: '7 दिन', month: '30 दिन', quarter: '90 दिन', custom: 'कस्टम' },
    from: 'से',
    to: 'तक',
    tickets: 'टिकट बने',
    answeredResolved: (answered, resolved) => `${answered} उत्तर, ${resolved} हल`,
    firstReply: 'पहला उत्तर',
    p90: (v) => `मध्यिका; 90% ${v} में`,
    replyOnTarget: 'लक्ष्य पर उत्तर',
    ofAnswered: 'उत्तर दिए गए टिकटों में से',
    resolve: 'समाधान',
    median: 'मध्यिका',
    resolveOnTarget: 'लक्ष्य पर हल',
    ofResolved: 'हल हुए टिकटों में से',
    satisfaction: 'संतुष्टि',
    ratingsCount: (n) => `${n} रेटिंग से`,
    breachesTitle: (n) => (n === 0 ? 'अभी देर से' : `अभी देर से: ${n}`),
    noBreaches: 'कोई खुला टिकट अपने लक्ष्य से पार नहीं है।',
    priorities: { urgent: 'तत्काल', normal: 'सामान्य', low: 'कम' },
    noReplyOver: (v) => `उत्तर नहीं, ${v} अधिक`,
    unresolvedOver: (v) => `हल नहीं, ${v} अधिक`,
    unassigned: 'किसी को नहीं सौंपा',
    byOperator: 'ऑपरेटर के अनुसार: टिकट, हल, पहले उत्तर की मध्यिका, रेटिंग',
    noTickets: 'इस अवधि में कोई टिकट नहीं।',
    ticketsN: (n) => `${n} टिकट`,
    resolvedN: (n) => `${n} हल`,
    ratingsTitle: 'स्कूलों ने सहायता को कैसे आँका',
    noRatings: 'इस अवधि में अभी कोई बंद टिकट रेट नहीं हुआ।',
    starsTip: (stars, n) => `${n} ने 5 में से ${stars} दिए`,
    targetsTitle: 'लक्ष्य',
    targetsLead: 'प्लेटफ़ॉर्म हर प्राथमिकता के टिकट का कितनी जल्दी उत्तर और समाधान करना चाहता है। बदलाव ऑडिट होते हैं।',
    replyWithin: 'पहला उत्तर इतने में',
    resolveWithin: 'समाधान इतने में',
    timeHint: '45m, 2h, 1d या 1d4h लिखें।',
    badTime: 'हर समय मिनट, घंटे या दिन में लिखें: 45m, 2h, 1d।',
    resolveAfterReply: (priority) => `${priority}: समाधान पहले उत्तर से तेज़ नहीं हो सकता।`,
    save: 'लक्ष्य सहेजें',
    saving: 'सहेजा जा रहा है...',
    mayNotChange: 'आप लक्ष्य पढ़ सकते हैं, बदल नहीं सकते।',
    failedSave: 'यह नहीं हो सका। कुछ बदला नहीं गया।',
    failed: 'सहायता समय पढ़ा नहीं जा सका।',
    offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
    module: 'platform tenants',
  },
  planModules: {
    selectedCount: (n, of) => `${of} में से ${n} मॉड्यूल`,
    groupCount: (n, of) => `${n}/${of}`,
    selectAll: 'सभी चुनें',
    clearAll: 'सभी हटाएँ',
    selectGroup: 'समूह चुनें',
    clearGroup: 'समूह हटाएँ',
    groups: {
      people: 'लोग',
      academics: 'पढ़ाई',
      learning: 'लर्निंग',
      money: 'पैसा',
      operations: 'संचालन',
      community: 'समुदाय',
      admin: 'समूह और प्रशासन',
      other: 'अन्य',
    },
    items: {
      student_records: { name: 'विद्यार्थी', text: 'प्रवेश, प्रोफ़ाइल और रिकॉर्ड' },
      staff_hr_payroll: { name: 'स्टाफ़ और वेतन', text: 'स्टाफ़ रजिस्टर, छुट्टी और वेतन' },
      appraisal: { name: 'शिक्षक मूल्यांकन', text: 'समीक्षा और विकास योजना' },
      consent: { name: 'सहमति', text: 'बच्चों के डेटा के लिए अभिभावक की सहमति' },
      attendance: { name: 'उपस्थिति', text: 'रोज़ की हाज़िरी, ऑफ़लाइन भी' },
      exams_grading: { name: 'परीक्षा और ग्रेड', text: 'प्रश्नपत्र, अंक और रिपोर्ट कार्ड' },
      homework_submissions: { name: 'गृहकार्य', text: 'देना, जमा करना और जाँचना' },
      events: { name: 'कार्यक्रम और कैलेंडर', text: 'छुट्टियाँ, कार्यक्रम और सूचनाएँ' },
      smart_lms: { name: 'लर्निंग', text: 'पाठ, वीडियो और नोट्स' },
      chat: { name: 'चैट', text: 'स्कूल, शिक्षकों और परिवारों के बीच संदेश' },
      learning_progress: { name: 'सीखने की प्रगति', text: 'हर बच्चा कहाँ तक पहुँचा' },
      course_purchases: { name: 'कोर्स स्टोर', text: 'परिवार कोर्स खरीदते हैं' },
      ai_student_insights: { name: 'AI जानकारी', text: 'जिन बच्चों पर ध्यान चाहिए, समय रहते' },
      fee_structure: { name: 'फ़ीस संरचना', text: 'फ़ीस मद, सत्र और छूट' },
      invoicing_payments: { name: 'बिल', text: 'बिल और रसीदें' },
      fee_payments: { name: 'ऑनलाइन फ़ीस', text: 'अभिभावक ऐप में भुगतान करते हैं' },
      school_store: { name: 'स्कूल स्टोर', text: 'यूनिफ़ॉर्म, किताबें और अधिक' },
      transport: { name: 'परिवहन', text: 'रूट, बसें और लाइव ट्रैकिंग' },
      transport_requests: { name: 'बस अनुरोध', text: 'अभिभावक बताते हैं कि बच्चा बस से नहीं जाएगा, या दूसरा स्टॉप माँगते हैं' },
      library: { name: 'पुस्तकालय', text: 'किताबें, देना और लौटाना' },
      hostel: { name: 'छात्रावास', text: 'कमरे और छात्र' },
      facilities: { name: 'सुविधाएँ', text: 'कमरे, लैब और बुकिंग' },
      alumni: { name: 'पूर्व छात्र', text: 'पुराने विद्यार्थियों से जुड़ाव' },
      donations: { name: 'दान', text: '80G रसीद के साथ दान' },
      careers: { name: 'करियर', text: 'नौकरियाँ पोस्ट करें और आवेदकों पर नज़र रखें' },
      support: { name: 'सहायता', text: 'प्लेटफ़ॉर्म से मदद माँगें' },
      roles_audit: { name: 'भूमिकाएँ और ऑडिट', text: 'कौन क्या कर सकता है, और हर बदलाव' },
      group_benchmarking: { name: 'समूह तुलना', text: 'समूह के स्कूलों की तुलना' },
      group_finance: { name: 'समूह वित्त', text: 'पूरे समूह का पैसा' },
    },
  },
  dash: {
    asAt: (date) => `${date} तक`,
    today: 'आज',
    failed: 'डैशबोर्ड लोड नहीं हो सका।',
    attendanceTitle: (days) => `उपस्थिति · पिछले ${days} स्कूल दिन`,
    noRegisters: 'अभी कोई हाज़िरी दर्ज नहीं हुई। जिस दिन कोई भेजेगा, वह यहाँ दिखेगी।',
    notYours: 'आपकी भूमिका का हिस्सा नहीं।',
    notBought: 'आपके स्कूल ने यह चालू नहीं किया है।',
    notBuilt: (item) => `अभी बना नहीं — ${item}।`,
    welcomeBack: 'वापसी पर स्वागत है',
    tagline: 'एक बेहतर कल के लिए, साथ मिलकर',
    welcomeName: (name) => `वापसी पर स्वागत, ${name}`,
    yearLabel: (year) => `शैक्षणिक वर्ष ${year}`,
    waitingClear: 'आपके निर्णय के लिए कुछ भी लंबित नहीं है।',
    waitingLeave: (name, days) => `${name} ने ${days} दिन की छुट्टी माँगी है`,
    waitingPayroll: (period) => `${period} की वेतन-सूची मंज़ूरी का इंतज़ार कर रही है`,
    waitingLeaveKind: 'स्टाफ़ की छुट्टी',
    waitingPayrollKind: 'वेतन',
    badgePending: 'लंबित',
    badgeDraft: 'मसौदा',
    review: 'देखें',
    feeTitle: 'फ़ीस वसूली',
    feeCollected: 'वसूल',
    feeBilled: 'बिल किया',
    feeOutstanding: 'बकाया',
    feeInvoices: (n) => `इस वर्ष ${n.toLocaleString()} चालान`,
    eventsTitle: 'आगामी कार्यक्रम',
    noticesTitle: 'सूचनाएँ',
    admissionsTitle: 'प्रवेश प्रक्रिया',
    admissionsConversion: 'रूपांतरण दर',
    admissionsNone: 'अभी कोई आवेदन नहीं। स्कूल की वेबसाइट की पूछताछ यहाँ दिखेगी।',
    attendanceSeries: 'उपस्थिति (%)',
    panelUnavailable: 'अभी उपलब्ध नहीं।',
    panelRetry: 'फिर कोशिश करें',
    openAll: 'सब देखें',
    quote: 'हर दिन के छोटे कदम बड़ा अंतर लाते हैं।',
    liveAttendance: 'उपस्थिति · लाइव',
    markAttendance: 'उपस्थिति दर्ज करें',
    noRegistersLead: 'जिस दिन कोई रजिस्टर जमा करेगा, वह यहाँ दिखेगा।',
    quickActions: 'त्वरित कार्य',
    addStudent: 'विद्यार्थी जोड़ें',
    addStudentWhy: 'नया विद्यार्थी पंजीकृत करें',
    addStaff: 'स्टाफ़ जोड़ें',
    addStaffWhy: 'नए कर्मचारी को जोड़ें',
    generateReport: 'रिपोर्ट बनाएँ',
    generateReportWhy: 'उपस्थिति, शुल्क, परीक्षा',
    schoolSettings: 'विद्यालय सेटिंग्स',
    schoolSettingsWhy: 'विद्यालय की सूचियाँ प्रबंधित करें',
    announcements: 'घोषणाएँ',
    noAnnouncements: 'अभी कोई घोषणा नहीं',
    noAnnouncementsLead: 'विद्यार्थियों, अभिभावकों और स्टाफ़ के लिए ज़रूरी सूचनाएँ पोस्ट करें।',
    createAnnouncement: 'घोषणा बनाएँ',
    viewAll: 'सभी देखें',
    recentActivity: 'हाल की गतिविधि',
    noActivity: 'अभी कुछ नहीं हुआ',
    noActivityLead: 'कोई भी जो बदलाव करता है, वह यहाँ सबसे नया पहले दिखता है।',
    notMarkedToday: (last) =>
      last
        ? `आज की उपस्थिति अभी नहीं लगी। पिछला रजिस्टर: ${last}।`
        : 'आज की उपस्थिति अभी नहीं लगी।',
    notYet: 'अभी बना नहीं है।',
    activityFailed: 'हाल की गतिविधि लोड नहीं हो सकी।',
    activityOffline: 'आप ऑफ़लाइन हैं। वापस जुड़ते ही हाल की गतिविधि फिर लोड होगी।',
    activityRefresh: 'फिर देखें',
    activityOpen: (what, who) => `${what}, ${who} द्वारा। ऑडिट ट्रेल खोलें।`,
    someone: 'कोई',
  },
  register: {
    title: 'उपस्थिति',
    everyone: 'आप जिन्हें पढ़ाते हैं',
    classLabel: 'कक्षा',
    present: (n) => `${n} उपस्थित`,
    absent: (n) => `${n} अनुपस्थित`,
    late: (n) => `${n} देर से`,
    submit: 'हाज़िरी भेजें',
    sent: 'हाज़िरी भेज दी',
    waiting: (count) =>
      count === 1
        ? 'एक हाज़िरी इस डिवाइस पर सहेजी है और वापस आने पर भेजी जाएगी।'
        : `${count} हाज़िरियाँ इस डिवाइस पर सहेजी हैं और वापस आने पर भेजी जाएँगी।`,
    nobodyHere: 'इस कक्षा में अभी कोई नहीं है',
    openStudents: 'विद्यार्थी रिकॉर्ड खोलें',
    failed: 'सूची लोड नहीं हो सकी।',
    statePresent: 'उपस्थित',
    stateAbsent: 'अनुपस्थित',
    stateLate: 'देर से',
    colStudent: 'छात्र',
    colMark: 'दर्ज करें',
    search: 'नाम या प्रवेश संख्या',
    showing: 'दिखाएँ',
    everybody: 'सभी',
    stateName: {
      present: 'केवल उपस्थित',
      absent: 'केवल अनुपस्थित',
      late: 'केवल देर से',
    },
    showEveryone: 'सभी दिखाएँ',
    lead: 'रोज़ाना उपस्थिति देखें और विद्यार्थियों को सही राह पर रखें',
    take: 'उपस्थिति लें',
    presentLabel: 'उपस्थित',
    absentLabel: 'अनुपस्थित',
    lateLabel: 'देर से',
    totalLabel: 'कुल विद्यार्थी',
    rateNote: (rate) => `${rate}% उपस्थिति दर`,
    ofRoll: (percent) => `इस रजिस्टर का ${percent}%`,
    forSelection: 'चुनी हुई कक्षा और अनुभाग के लिए',
    colAdmission: 'प्रवेश संख्या',
    colClass: 'कक्षा',
    colStatus: 'स्थिति',
    colRemarks: 'टिप्पणी',
    notPlaced: 'कक्षा नहीं मिली',
    addRemark: 'टिप्पणी जोड़ें…',
    remarkFor: (name) => `${name} के लिए टिप्पणी`,
    remarkSaved: 'सहेजा गया',
    remarkSaving: 'सहेजा जा रहा है',
    remarkFailed: 'अभी सहेजा नहीं गया। यह हाज़िरी के साथ भी जाएगा।',
    remarkRetry: 'फिर से कोशिश करें',
    remarkHeld: 'हाज़िरी अभी दर्ज नहीं हुई, इसलिए यह रजिस्टर जमा करने पर उसके साथ जाएगी।',
    dayNotTaken: 'आज की हाज़िरी अभी नहीं ली गई। सभी उपस्थित से शुरू होते हैं।',
    dayRecorded: (marked, of) =>
      marked >= of
        ? 'आज की हाज़िरी ली जा चुकी है। यह वैसी ही है जैसी दर्ज की गई थी।'
        : `आज ${of} में से ${marked} की हाज़िरी ली गई। बाकी उपस्थित से शुरू होते हैं।`,
    marksUnread: 'आज की हाज़िरी पढ़ी नहीं जा सकी, इसलिए रजिस्टर उसके ऊपर नहीं खोला गया।',
    noneMatch: 'इस कक्षा में इससे कोई मेल नहीं खाता।',
    sendingAll: (n) =>
      n === 1 ? '1 बच्चा भेजा जाएगा, केवल यह पृष्ठ नहीं।' : `सभी ${n} बच्चे भेजे जाएँगे, केवल यह पृष्ठ नहीं।`,
  },
  audit: {
    title: 'ऑडिट ट्रेल',
    lead:
      'हर बदलाव, किसने किया, और पहले क्या था। केवल जोड़ा जाता है: गलत रिकॉर्ड नया लिखकर ' +
      'सुधारा जाता है, पुराना बदलकर कभी नहीं।',
    exportTitle: 'सब कुछ की एक प्रति लें',
    exportLead:
      'इस स्कूल का हर रिकॉर्ड, एक फ़ाइल में, अभी। लॉगिन जानकारी और सत्र इसमें नहीं हैं — ' +
      'वे यह जाँचने के लिए हैं कि कौन कौन है, आपके रखने की चीज़ नहीं।',
    exportAction: 'सब कुछ निर्यात करें',
    exportStarted: 'डाउनलोड शुरू',
    kind: 'रिकॉर्ड का प्रकार',
    everything: 'सब कुछ',
    kindStudents: 'विद्यार्थी',
    kindAttendance: 'उपस्थिति',
    kindPeople: 'लोग',
    kindRoles: 'भूमिकाएँ',
    colWhat: 'क्या हुआ',
    colWhen: 'कब',
    colWho: 'किसने',
    dateFrom: 'से',
    dateTo: 'तक',
    today: 'आज',
    last7: 'पिछले 7 दिन',
    last30: 'पिछले 30 दिन',
    rangeLabel: 'तारीख़ें',
    previous: 'पिछला',
    next: 'अगला',
    page: (n) => `पृष्ठ ${n}`,
    rowsPerPage: 'प्रति पृष्ठ पंक्तियाँ',
    download: 'CSV डाउनलोड करें',
    downloading: 'फ़ाइल तैयार हो रही है…',
    downloadFailed: 'फ़ाइल डाउनलोड नहीं हो सकी। फिर कोशिश करें।',
    downloadOffline: 'आप ऑफ़लाइन हैं। जुड़कर डाउनलोड फिर आज़माएँ।',
    showOlder: 'पुराने दिखाएँ',
    nothingYet: 'अभी कुछ नहीं हुआ',
    noMatch: 'इन फ़िल्टरों से कुछ नहीं मिला',
    clearFilters: 'फ़िल्टर हटाएँ',
    failed: 'लेखा सूची लोड नहीं हो सकी।',
    close: 'बंद करें',
    reasonGiven: 'दिया गया कारण:',
    noValues:
      'यह बदलाव उस मॉड्यूल में है जो आपकी भूमिका में नहीं है, इसलिए इसके मान नहीं दिखाए गए। ' +
      'घटना स्वयं दिखाई गई है।',
    noReader: 'इस प्रकार के रिकॉर्ड का अभी कोई पाठक नहीं, इसलिए इसके मान नहीं दिखाए गए।',
    nothingRecorded: 'इस घटना के लिए कुछ दर्ज नहीं हुआ।',
    colField: 'फ़ील्ड',
    colBefore: 'पहले',
    colAfter: 'बाद में',
    empty: 'खाली',
    hidden: (fields) =>
      `${fields} आपकी भूमिका के कारण छिपे हैं, खाली नहीं। वे बदले या नहीं, यह भी नहीं दिखाया गया।`,
    impersonated: 'प्रतिरूपण',
    system: 'सिस्टम',
  },
  roles: {
    title: 'भूमिकाएँ',
    levels: { N: 'कोई पहुँच नहीं', R: 'देखें', W: 'बदलें', A: 'पूरी' },
    levelHints: {
      N: 'इसे बिल्कुल नहीं खोल सकते।',
      R: 'खोलकर पढ़ सकते हैं, पर कुछ बदल नहीं सकते।',
      W: 'पढ़ सकते हैं और प्रविष्टियाँ जोड़ या बदल सकते हैं।',
      A: 'सब कुछ, स्वीकृति देना और हटाना भी।',
    },
    legendTitle: 'रंगों का अर्थ',
    legendHidden: 'वे फ़ील्ड जो यह भूमिका मॉड्यूल खोल पाने पर भी नहीं देख सकती, जैसे मेडिकल नोट्स।',
    lead:
      'हर भूमिका क्या खोल सकती है, और कौन से फ़ील्ड नहीं देख सकती। एक पंक्ति बदलने से वह ' +
      'सबके लिए एक साथ बदल जाती है जिनके पास वह भूमिका है।',
    approvals:
      'पूरी पहुँच में स्वीकृति देना शामिल है। हर स्वीकृति एक निर्णय है, उस मॉड्यूल पर पूरी पहुँच वाले किसी भी व्यक्ति का; ' +
      'हस्ताक्षरों की श्रृंखला, जैसे किसी राशि से ऊपर दूसरा स्वीकर्ता, योजना में है।',
    heldByNobody: 'किसी के पास नहीं',
    heldBy: (count) => (count === 1 ? '1 व्यक्ति के पास है' : `${count} लोगों के पास है`),
    opensNothing: 'कुछ नहीं खोलती',
    without: (fields) => `नहीं देख सकते: ${fields}`,
    edit: (role) => `${role} क्या खोल सकती है, बदलें`,
    affects: (count) =>
      count === 1
        ? 'सहेजते ही यह 1 व्यक्ति की पहुँच बदल देगा।'
        : `सहेजते ही यह ${count} लोगों की पहुँच बदल देगा।`,
    affectsNobody: 'यह भूमिका किसी के पास नहीं है, इसलिए आज किसी के लिए कुछ नहीं बदलेगा।',
    colModule: 'मॉड्यूल',
    colLevel: 'स्तर',
    colHidden: 'नहीं देख सकते',
    why: 'क्यों (वैकल्पिक, पर यह रिकॉर्ड में जाता है)',
    whyPlaceholder: 'वर्ष प्रमुखों को पूरे वर्ग की उपस्थिति चाहिए',
    save: 'यह पंक्ति सहेजें',
    saving: 'सहेजा जा रहा है',
    cancel: 'रद्द करें',
    noRoles: 'इस स्कूल में अभी कोई भूमिका नहीं',
    askPresets: 'हमसे प्रीसेट माँगें',
    failed: 'अनुमति सूची लोड नहीं हो सकी।',
  },
  lms: {
    title: 'स्मार्ट LMS',
    lead: 'खुला सामग्री नेटवर्क + बंद कक्षा स्थान',
    library: 'सामग्री पुस्तकालय',
    tabsLabel: 'किसके साथ साझा है',
    tabs: { all: 'सभी', network: 'नेटवर्क', school: 'स्कूल', premium: 'प्रीमियम' },
    search: 'पुस्तकालय में खोजें',
    kinds: {
      video: 'वीडियो',
      notes: 'नोट्स',
      question_bank: 'प्रश्न बैंक',
      pack: 'पैक',
      checkpoint: 'चेकपॉइंट',
      text: 'पाठ',
      quiz: 'क्विज़',
      assignment: 'असाइनमेंट',
    },
    visibility: { school: 'केवल स्कूल', network: 'नेटवर्क', premium: 'प्रीमियम' },
    aiNotes: 'AI नोट्स',
    awaitingReview: 'समीक्षा बाकी',
    turnedDown: 'अस्वीकृत',
    minutes: (n) => `${n} मिनट`,
    libraryFailed: 'पुस्तकालय लोड नहीं हो सका।',
    libraryOffline: 'यह डिवाइस ऑफ़लाइन है, इसलिए पुस्तकालय तक नहीं पहुँचा जा सकता।',
    libraryModule: 'सामग्री पुस्तकालय',
    libraryEmpty: 'पुस्तकालय में अभी कुछ नहीं',
    libraryEmptyLead:
      'शिक्षक के जोड़ने और स्वीकृत होने के बाद पाठ, नोट्स और प्रश्न बैंक यहाँ दिखते हैं।',
    tabEmpty: (tab) => `${tab} के रूप में अभी कुछ साझा नहीं`,
    searchEmpty: (q) => `“${q}” से पुस्तकालय में कुछ नहीं मिला`,
    showAll: 'सब दिखाएँ',
    refresh: 'फिर से लोड करें',
    shown: (from, to, total) => `${total} में से ${from}–${to}`,
    previous: 'पिछला',
    next: 'अगला',
    channel: 'कक्षा चैनल',
    channelPick: 'बातचीत',
    channelKinds: {
      section: 'कक्षा चैनल',
      group: 'अध्ययन समूह',
      announcement: 'घोषणाएँ',
      direct: 'आमने-सामने',
    },
    members: (n) => `${n} सदस्य`,
    noChannels: 'आप अभी किसी कक्षा चैनल में नहीं हैं',
    noChannelsLead:
      'स्कूल जब आपको किसी चैनल में जोड़ता है तब वह खुलता है। आपकी कोई कक्षा न दिखे तो कार्यालय से पूछें।',
    channelFailed: 'यह बातचीत लोड नहीं हो सकी।',
    channelOffline: 'यह डिवाइस ऑफ़लाइन है, इसलिए यह बातचीत लोड नहीं हो सकती।',
    noMessages: 'यहाँ अभी कोई संदेश नहीं।',
    placeholder: (name) => `${name} को संदेश…`,
    messageLabel: 'संदेश',
    send: 'भेजें',
    sending: 'भेजा जा रहा है…',
    queued: 'इस डिवाइस पर कतार में — कनेक्शन लौटते ही जाएगा',
    held: (time) => `शांत समय के लिए रोका गया · ${time} पर जाएगा`,
    withdrawn: (reason) => `वापस लिया गया · ${reason}`,
    withdrawnText: 'समीक्षा के लिए रखा गया पाठ:',
    withdrawnHidden: 'पाठ रिकॉर्ड में रखा है, पर आपकी भूमिका को नहीं दिखाया जाता।',
    withdraw: 'वापस लें',
    withdrawReason: 'इसे वापस लेने का कारण',
    withdrawPlaceholder: 'कक्षा समूह में एक अभिभावक का फ़ोन नंबर डाल दिया',
    withdrawConfirm: 'संदेश वापस लें',
    cancel: 'रद्द करें',
    pendingModerator:
      'यह समूह किसी शिक्षक के ज़िम्मा लेने की प्रतीक्षा में है। तब तक कुछ पोस्ट नहीं हो सकता।',
    archived: 'संग्रहित। बातचीत पढ़ी जा सकती है, नया कुछ पोस्ट नहीं होता।',
    observer: 'आप यह बातचीत पर्यवेक्षक के रूप में पढ़ते हैं और इसमें पोस्ट नहीं कर सकते।',
    notSent: (why) => `नहीं भेजा गया। ${why}`,
    notSentPlain: 'नहीं भेजा गया। कुछ पोस्ट नहीं हुआ — फिर कोशिश करें।',
    rules: 'स्कूलों के बीच DM नहीं · छात्रों में निजी चैट नहीं · ऑडिट के लिए पूरा रिकॉर्ड',
    quick: ['गृहकार्य पोस्ट किया ✓', 'शुक्रवार को कक्षा परीक्षा', 'आज बढ़िया काम'],
    earlier: 'पहले के संदेश',
    replyingTo: (name) => `${name} को उत्तर`,
    you: 'आप',
    unread: (n) => `${n} अपठित`,
  },
  doubts: {
    title: 'शंकाएँ और अध्ययन समूह',
    lead: 'शिक्षक-संचालित प्रश्नोत्तर और छोटे समूह — स्कूल तक सीमित, छात्रों में कभी निजी DM नहीं',
    filtersLabel: 'कौन सी शंकाएँ',
    filters: { open: 'खुली', answered: 'उत्तर मिला', escalated: 'आगे बढ़ाई गई' },
    listLabel: 'शंकाएँ',
    replies: (n) => `${n} उत्तर`,
    classmate: 'सहपाठी',
    teacher: 'शिक्षक',
    answerPlaceholder: 'कक्षा चैनल में उत्तर दें…',
    answerNote: (channel) =>
      `उत्तर ${channel} में सबको दिखते हैं। वापस लिया गया उत्तर रिकॉर्ड में रहता है।`,
    noDoubts: 'अभी कोई शंका नहीं पूछी गई',
    noDoubtsLead:
      'कक्षा चैनल या अध्ययन समूह में छात्र का पूछा प्रश्न यहाँ आता है, और शिक्षक के उत्तर देने तक खुला रहता है।',
    noneOpen: 'हर शंका का उत्तर मिल चुका है',
    noneAnswered: 'अभी किसी का उत्तर नहीं',
    noneEscalated: 'कोई समूह शिक्षक की प्रतीक्षा में नहीं',
    seeAnswered: 'उत्तर मिली शंकाएँ देखें',
    seeOpen: 'खुली शंकाएँ देखें',
    refresh: 'फिर से लोड करें',
    failed: 'शंकाएँ लोड नहीं हो सकीं।',
    offline: 'यह डिवाइस ऑफ़लाइन है, इसलिए शंकाएँ लोड नहीं हो सकतीं।',
    module: 'शंकाएँ और अध्ययन समूह',
    escalated: 'आगे बढ़ाई गई',
    needsTeacher: 'शिक्षक प्रभारी चाहिए',
    needsTeacherLead:
      'छात्रों ने यह समूह माँगा है। जब तक कोई स्टाफ़ सदस्य ज़िम्मा न ले, यह बंद रहता है और इसमें कोई संदेश नहीं जाता।',
    takeOn: 'यह समूह सँभालें',
    takingOn: 'सँभाला जा रहा है…',
    groups: 'अध्ययन समूह',
    groupsLead: 'हर समूह खुलने से पहले उसका संचालन करने वाला शिक्षक तय होता है।',
    noGroups: 'अभी कोई अध्ययन समूह नहीं',
    newGroup: 'नया अध्ययन समूह',
    groupName: 'नाम',
    groupNamePlaceholder: 'द्विघात पुनरावृत्ति · 9-B',
    groupTopic: 'किसलिए है (वैकल्पिक)',
    groupTopicPlaceholder: 'मंगल और गुरु, शाम 4 बजे',
    create: 'समूह बनाएँ',
    cancel: 'रद्द करें',
    archive: 'संग्रहित करें',
    states: { open: 'सक्रिय', pending_moderator: 'शिक्षक चाहिए', archived: 'संग्रहित' },
    moderatedBy: (name) => `${name} संचालन करते हैं`,
    requestedBy: 'छात्रों ने माँगा',
    refused: (why) => `नहीं हुआ। ${why}`,
    refusedPlain: 'नहीं हुआ। कुछ नहीं बदला — फिर कोशिश करें।',
    pick: 'कोई शंका चुनें और उसके उत्तर पढ़ें।',
  },
  appAccess: {
    title: 'अभिभावक ऐप पहुँच',
    lead: 'वे अभिभावक जो अपने फ़ोन से अभिभावक ऐप में साइन इन करके इस बच्चे को देख सकते हैं।',
    module: 'छात्र रिकॉर्ड',
    loadFailed: 'ऐप पहुँच लोड नहीं हो सकी।',
    offline: 'यह डिवाइस ऑफ़लाइन है, इसलिए ऐप पहुँच लोड नहीं हो सकती।',
    none: 'अभी किसी अभिभावक को ऐप पहुँच नहीं है',
    noneLead: 'पहुँच दें — वे अपने मोबाइल नंबर और स्कूल कोड से साइन इन करेंगे।',
    add: 'अभिभावक को पहुँच दें',
    name: 'नाम',
    phone: 'मोबाइल नंबर',
    phoneHint: 'दस अंक, +91 के साथ या बिना।',
    relationship: 'संबंध',
    primary: 'मुख्य संपर्क',
    sendWelcome: 'स्कूल कोड और ऐप लिंक के साथ स्वागत SMS भेजें',
    prefilled: 'प्रवेश फ़ॉर्म से भरा गया।',
    save: 'पहुँच दें',
    saving: 'पहुँच दी जा रही है…',
    cancel: 'रद्द करें',
    status: { invited: 'अभी साइन इन नहीं किया', signed_in: 'साइन इन किया', disabled: 'बंद' },
    primaryTag: 'मुख्य',
    noParentRole: 'अभिभावक भूमिका नहीं',
    lastSignIn: (when) => `आख़िरी साइन इन ${when}`,
    resend: 'स्वागत फिर भेजें',
    resending: 'भेजा जा रहा है…',
    remove: 'हटाएँ',
    removeConfirm: (name) => `${name} की इस बच्चे तक पहुँच हटाएँ?`,
    removing: 'हटाया जा रहा है…',
    welcome: {
      sent: 'स्वागत SMS भेजा गया।',
      failed: (why) => `स्वागत SMS विफल रहा: ${why}`,
      not_sent: (why) => `स्वागत SMS नहीं भेजा गया। ${why}`,
      skipped: 'कोई स्वागत SMS नहीं भेजा गया।',
    },
    granted: (name) => `${name} अब अभिभावक ऐप में साइन इन कर सकते हैं।`,
    removed: (name) => `${name} की अब इस बच्चे तक पहुँच नहीं है।`,
    revoked: 'इस स्कूल में उनका कोई और बच्चा नहीं है, इसलिए उनकी अभिभावक ऐप पहुँच समाप्त हो गई।',
    refused: (why) => `नहीं हुआ। ${why}`,
    refusedPlain: 'नहीं हुआ। कुछ नहीं बदला — फिर कोशिश करें।',
    bulk: 'अभिभावक ऐप पहुँच',
    bulkTitle: 'अभिभावकों को ऐप पहुँच दें',
    bulkLead: (scope) =>
      `${scope} के प्रवेश रिकॉर्ड पर जिन अभिभावकों का मोबाइल नंबर है, सबको लॉगिन मिलेगा। दोबारा चलाने पर जिनके पास पहले से है उनके लिए कुछ नहीं बदलता।`,
    bulkSchool: 'आपको दिखने वाले सभी छात्र',
    bulkWelcome: 'हर नए लॉगिन को स्वागत SMS भेजें',
    bulkRun: 'पहुँच दें',
    bulkRunning: 'पहुँच दी जा रही है…',
    bulkResult: (r) =>
      `${r.students} छात्र: ${r.created} नए लॉगिन, ${r.linked} मौजूदा लॉगिन से जोड़े गए, ${r.existing} के पास पहले से पहुँच थी, ${r.skippedNoPhone} बिना मोबाइल नंबर` +
      (r.skippedDisabled ? `, ${r.skippedDisabled} बंद` : '') +
      `। ${r.welcomed} स्वागत SMS भेजे गए।`,
    close: 'बंद करें',
    staffTitle: 'ऐप लॉगिन फ़ोन',
    staffLead: (name) => `वह मोबाइल नंबर जिससे ${name} शिक्षक ऐप में साइन इन करते हैं।`,
    staffNone: 'अभी कोई ऐप लॉगिन नहीं। नंबर देने पर लॉगिन बन जाएगा; भूमिकाएँ भूमिका स्क्रीन पर दी जाती हैं।',
    staffCurrent: (phone) => `अभी ${phone}`,
    staffSave: 'नंबर सहेजें',
    staffSaved: (phone) => `सहेजा गया। वे ${phone} से साइन इन कर सकते हैं।`,
    staffLoadFailed: 'उनका लॉगिन लोड नहीं हो सका।',
    staffModule: 'स्टाफ़, HR और वेतन',
    staffSet: 'फ़ोन दें',
  },
  gst: {
    title: 'जीएसटी पंजीकरण',
    lead: 'वह GSTIN जिसके अंतर्गत हर कर चालान जारी होता है, विद्यालय के लिए और हर परिसर के लिए। पहले जारी हो चुके चालान उसी GSTIN के साथ रहते हैं जिसके अंतर्गत वे जारी हुए थे।',
    module: 'चालान और भुगतान',
    schoolTitle: 'विद्यालय का पंजीकरण',
    schoolLead: 'यह GSTIN के राज्य के उन सभी परिसरों पर लागू होता है जिनका अपना कोई GSTIN नहीं है। जो विद्यालय केवल छूट प्राप्त आपूर्ति करता है, वह इसे खाली छोड़ सकता है।',
    gstin: 'GSTIN',
    gstinHint: 'इसे पंजीकरण प्रमाणपत्र से देखकर लिखें। खाली स्थान और अक्षरों का रूप (बड़ा या छोटा) चलेगा।',
    state: 'राज्य',
    stateHint: 'GSTIN होने पर राज्य उसी से लिया जाता है। उसके बिना, यह वह राज्य है जहाँ विद्यालय है।',
    stateNone: 'तय नहीं',
    stateFrom: (code, name) => `${code} · ${name}`,
    save: 'पंजीकरण सहेजें',
    saving: 'सहेजा जा रहा है…',
    saved: 'सहेज लिया गया।',
    notRegistered: 'कोई GSTIN दर्ज नहीं है। जब तक वह दर्ज न हो, कर योग्य बिक्री का चालान नहीं बन सकता।',
    campusesTitle: 'परिसर',
    campusesLead: 'पंजीकरण राज्य की सीमा पार नहीं करता: दूसरे राज्य के परिसर को कर चालान जारी करने के लिए अपना GSTIN चाहिए।',
    campus: 'परिसर',
    registration: 'चालान पर दर्ज',
    covers: 'राज्य',
    canInvoice: 'कर चालान जारी कर सकता है',
    cannotInvoice: 'कर चालान जारी नहीं कर सकता',
    schoolsOwn: 'विद्यालय का GSTIN',
    ownRegistration: 'अपना GSTIN',
    edit: 'बदलें',
    cancel: 'रद्द करें',
    useSchools: 'विद्यालय का ही रखें',
    readOnly: 'आप पंजीकरण पढ़ सकते हैं, बदल नहीं सकते। बदलने के लिए चालान और भुगतान पर पूर्ण अधिकार चाहिए।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए पंजीकरण लोड नहीं हो सका।',
    offlineWrite: 'आप ऑफ़लाइन हैं। ऑनलाइन होने पर ही पंजीकरण बदला जा सकेगा।',
    failed: 'जीएसटी पंजीकरण लोड नहीं हो सका।',
    saveFailed: 'पंजीकरण सहेजा नहीं गया। कुछ भी नहीं बदला।',
    empty: 'दिखाने के लिए कोई परिसर नहीं।',
    emptyLead: 'आपकी पहुँच के परिसर यहाँ दिखते हैं, हर एक के साथ वह GSTIN जिसके अंतर्गत उसके चालान बनते हैं।',
    refresh: 'ताज़ा करें',
    problems: {
      length: (n) => `GSTIN 15 अक्षरों का होता है; यह ${n} का है।`,
      shape: 'यह GSTIN के रूप में नहीं है: राज्य के दो अंक, दस अक्षर का PAN, इकाई संख्या, Z और एक जाँच अक्षर।',
      state: (code) => `${code} जीएसटी का राज्य कोड नहीं है।`,
      check: 'इस GSTIN का जाँच अक्षर बाकी अक्षरों से मेल नहीं खाता, इसलिए शायद कोई अक्षर गलत लिखा गया है। इसे पंजीकरण प्रमाणपत्र से दोबारा देखकर लिखें।',
    },
  },
  library: {
    title: 'पुस्तकालय',
    lead: 'सूची में खोजें, किताबें जारी करें और वापस लें, और देखें कि क्या देय तिथि पार कर चुका है। जुर्माना केवल दर्ज होता है, स्कूल अपने काउंटर पर वसूलता है; पैसा प्लेटफ़ॉर्म से नहीं गुज़रता।',
    module: 'पुस्तकालय',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए पुस्तकालय लोड नहीं हो सका। कुछ नहीं बदला।',
    offlineWrite: 'आप ऑफ़लाइन हैं। किताब जारी करने और वापस लेने के लिए कनेक्शन चाहिए।',
    failed: 'पुस्तकालय लोड नहीं हो सका। कुछ नहीं बदला।',
    readOnly: 'आप सूची खोज सकते हैं और उधार देख सकते हैं। किताब जारी करने और वापस लेने के लिए पुस्तकालय में लिखने की अनुमति चाहिए।',
    empty: 'पुस्तकालय में अभी कोई शीर्षक नहीं है।',
    emptyLead: 'शीर्षक और उनकी प्रतियाँ पुस्तकालय API से जोड़ी जाती हैं; वे यहाँ दिखेंगी।',
    stats: {
      titles: 'शीर्षक',
      onLoan: 'उधार पर',
      overdue: 'देय तिथि पार',
      accruing: 'बढ़ता जुर्माना',
      owed: 'वसूली योग्य जुर्माना',
    },
    finesNote: 'देय के रूप में दर्ज, स्कूल स्वयं वसूलता है।',
    searchLabel: 'सूची में खोजें',
    searchPlaceholder: 'शीर्षक, लेखक, ISBN या प्रवेश संख्या',
    noMatches: (query) => `“${query}” से कोई शीर्षक नहीं मिला।`,
    catalogue: 'सूची',
    copies: (available, total) => `${total} में से ${available} शेल्फ़ पर`,
    standing: { available: 'उपलब्ध', allOut: 'सब उधार पर', none: 'कोई प्रति नहीं' },
    issue: 'जारी करें',
    issueTitle: (title) => `“${title}” जारी करें`,
    copyLabel: 'प्रति',
    pupilLabel: 'विद्यार्थी',
    pupilPlaceholder: 'नाम या प्रवेश संख्या',
    noPupils: 'कोई विद्यार्थी नहीं मिला।',
    searchingPupils: 'खोज रहे हैं…',
    staffLabel: 'स्टाफ',
    staffPlaceholder: 'नाम या कर्मचारी संख्या',
    noStaff: 'कोई स्टाफ सदस्य नहीं मिला।',
    staffDenied: 'आप स्टाफ रजिस्टर में खोज नहीं सकते।',
    borrowerKind: 'किसे जारी करें',
    confirmIssue: 'किताब जारी करें',
    issuing: 'जारी हो रही है…',
    issued: (name, due) => `${name} को जारी की गई, देय ${due}।`,
    cancel: 'रद्द करें',
    loansHeading: 'उधार',
    filters: { open: 'उधार पर', overdue: 'देय तिथि पार', owed: 'बकाया जुर्माना', returned: 'लौटाई गई', all: 'सभी' },
    noLoans: 'यहाँ कुछ नहीं है।',
    filteredLoans: 'इस फ़िल्टर में कोई उधार नहीं।',
    dueOn: (day) => `देय ${day}`,
    lateBy: (days) => `${days} दिन देर`,
    returnedOn: (day) => `${day} को लौटाई`,
    lostOn: (day) => `${day} को खोई`,
    returnBook: 'वापस लें',
    returning: 'वापस ली जा रही है…',
    markLost: 'खो गई',
    lostAsk: (title) => `“${title}” को खोई हुई दर्ज करें? प्रति चलन से हट जाएगी और उसकी बदलने की कीमत लगेगी।`,
    confirmLost: 'खोई हुई दर्ज करें',
    keep: 'उधार पर रहने दें',
    returnedDone: (title) => `“${title}” शेल्फ़ पर वापस है।`,
    lostDone: (title) => `“${title}” खोई हुई दर्ज की गई।`,
    fineSoFar: (amount) => `अब तक ${amount}`,
    fineDue: (amount) => `${amount} देय`,
    fineSettled: (amount) => `${amount} वसूल`,
    fineWaived: (amount, why) => `${amount} माफ़: ${why}`,
    settle: 'वसूल हुआ',
    settling: 'सहेज रहे हैं…',
    waive: 'माफ़ करें',
    waiveReason: 'माफ़ करने का कारण',
    waiveConfirm: 'जुर्माना माफ़ करें',
    waiving: 'माफ़ हो रहा है…',
    movedToInventory: 'उपकरण और स्टॉक इन्वेंटरी में चले गए हैं',
    actionFailed: 'यह नहीं हो सका। कुछ नहीं बदला।',
  },
  inventory: {
    title: 'इन्वेंटरी',
    lead: 'स्कूल क्या रखता है, क्या आया और किसके पास क्या है। उधार दी गई चीज़ों की वापसी की तारीख़ होती है; खोई या टूटी चीज़ स्टॉक से घटा दी जाती है और किसी से वसूली नहीं होती।',
    module: 'इन्वेंटरी',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए इन्वेंटरी लोड नहीं हो सकी। कुछ नहीं बदला।',
    offlineWrite: 'आप ऑफ़लाइन हैं। स्टॉक लेने, देने और वापस लेने के लिए कनेक्शन चाहिए।',
    failed: 'इन्वेंटरी लोड नहीं हो सकी। कुछ नहीं बदला।',
    readOnly: 'आप स्टॉक, जारी सामान और खाता पढ़ सकते हैं। स्टॉक लेने, देने और वापस लेने के लिए इन्वेंटरी में लिखने की अनुमति चाहिए।',
    empty: 'अभी कोई स्टॉक दर्ज नहीं है।',
    emptyLead: 'पहले कोई सामान जोड़ें, फिर उसका स्टॉक प्राप्त करें। पुस्तकालय की पुरानी उपकरण-सूची से लाया गया सामान भी यहीं दिखता है।',
    actionFailed: 'यह नहीं हो सका। कुछ नहीं बदला।',
    cancel: 'रद्द करें',
    saving: 'सहेज रहे हैं…',
    campus: 'परिसर',
    pickCampus: 'परिसर चुनें',
    stats: { items: 'सामान', lowStock: 'कम स्टॉक', out: 'उधार दिया', writtenOff: 'बट्टे खाते', overdue: 'देय तिथि पार' },
    statNotes: {
      items: 'उपयोग में',
      lowStock: 'पुनः-मँगाने के स्तर पर या उससे कम',
      out: 'किसी के पास लौटाने योग्य इकाइयाँ',
      writtenOff: (n) => (n === 0 ? 'इस वर्ष' : `इस वर्ष, और ${n} खोई या टूटी`),
      overdue: 'देय तिथि निकल चुकी',
    },
    tabs: { label: 'इन्वेंटरी के भाग', stock: 'स्टॉक', issued: 'जारी', reorder: 'पुनः मँगाएँ', suppliers: 'आपूर्तिकर्ता', movements: 'आवाजाही' },
    actions: {
      addItem: 'सामान जोड़ें',
      receive: 'स्टॉक प्राप्त करें',
      issue: 'जारी करें',
      edit: 'बदलें',
      writeOff: 'बट्टे खाते डालें',
      correct: 'गिनती सुधारें',
      returnIt: 'वापस लें',
      addSupplier: 'आपूर्तिकर्ता जोड़ें',
      rowActions: (name) => `${name} के लिए कार्रवाइयाँ`,
    },
    kinds: { consumable: 'खपत वाला', returnable: 'लौटाने योग्य' },
    stock: {
      searchPlaceholder: 'नाम या श्रेणी से खोजें',
      categoryLabel: 'श्रेणी',
      anyCategory: 'कोई भी श्रेणी',
      kindLabel: 'प्रकार',
      anyKind: 'कोई भी प्रकार',
      lowOnly: 'केवल कम स्टॉक',
      tableLabel: 'स्टॉक',
      cols: { name: 'सामान', category: 'श्रेणी', kind: 'प्रकार', unit: 'इकाई', onHand: 'उपलब्ध', out: 'जारी', reorder: 'पुनः मँगाने का स्तर', status: 'स्थिति' },
      low: 'कम',
      ok: 'स्टॉक में',
      outOfUse: 'उपयोग में नहीं',
      noMatches: 'इन फ़िल्टरों से कोई सामान नहीं मिला।',
      noItems: 'अभी कोई सामान नहीं है।',
    },
    issued: {
      filters: { held: 'किसी के पास', overdue: 'देय तिथि पार', all: 'सब' },
      tableLabel: 'जारी सामान',
      cols: { holder: 'किसके पास', item: 'सामान', qty: 'मात्रा', issuedOn: 'जारी', due: 'देय', state: 'स्थिति' },
      holderKinds: { student: 'विद्यार्थी', staff: 'कर्मचारी', room: 'कक्ष' },
      stillOut: (outstanding, qty) => `${qty} में से ${outstanding} अभी बाहर`,
      dueOn: (day) => `देय ${day}`,
      lateBy: (days) => (days === 1 ? '1 दिन देर' : `${days} दिन देर`),
      forGood: 'हमेशा के लिए सौंपा',
      held: 'बाहर',
      closed: 'पूरा',
      none: 'अभी कुछ भी बाहर नहीं है।',
    },
    reorder: {
      lead: 'वे सामान जो स्कूल के तय किए पुनः-मँगाने के स्तर पर या उससे कम हैं, सबसे कम वाले पहले।',
      tableLabel: 'पुनः मँगाने की सूची',
      cols: { item: 'सामान', campus: 'परिसर', onHand: 'उपलब्ध', level: 'पुनः मँगाने का स्तर', shortBy: 'कमी' },
      none: 'कुछ भी दोबारा मँगाना नहीं है।',
    },
    suppliers: {
      tableLabel: 'आपूर्तिकर्ता',
      cols: { name: 'आपूर्तिकर्ता', phone: 'फ़ोन', email: 'ईमेल', gstin: 'जीएसटीआईएन', status: 'स्थिति' },
      active: 'उपयोग में',
      outOfUse: 'उपयोग में नहीं',
      none: 'अभी कोई आपूर्तिकर्ता दर्ज नहीं है।',
    },
    movements: {
      tableLabel: 'स्टॉक खाता',
      cols: { date: 'तारीख़', item: 'सामान', kind: 'आवाजाही', qty: 'मात्रा', by: 'किसने', detail: 'ब्योरा' },
      kinds: {
        received: 'प्राप्त',
        issued: 'जारी',
        returned: 'वापस',
        lost: 'खोया',
        damaged: 'टूटा',
        written_off: 'बट्टे खाते',
        corrected: 'गिनती सुधारी',
      },
      none: 'अभी कुछ नहीं हिला।',
      previous: 'पिछला',
      next: 'अगला',
      page: (n) => `पृष्ठ ${n}`,
      rowsPerPage: 'प्रति पृष्ठ पंक्तियाँ',
      bill: (ref) => `बिल ${ref}`,
      from: (supplier) => `${supplier} से`,
      cost: (each) => `${each} प्रति नग`,
    },
    itemDialog: {
      addTitle: 'सामान जोड़ें',
      editTitle: 'सामान बदलें',
      addLead: 'जो चीज़ स्कूल रखता है। बाद में उसका स्टॉक प्राप्त करें।',
      editLead: 'सामान का नाम और दोबारा मँगाने का स्तर बदलें। गिनती केवल प्राप्ति, जारी करने और सुधार से बदलती है।',
      name: 'नाम',
      category: 'श्रेणी',
      categoryHint: 'किताबें, लेखन-सामग्री, खेल, उपकरण…',
      unit: 'इकाई',
      unitHint: 'किसमें गिना जाता है: नग, सेट, पैक, रीम।',
      kind: 'प्रकार',
      kindHint: 'खपत वाला हमेशा के लिए सौंपा जाता है। लौटाने योग्य उधार दिया जाता है और वापस आता है।',
      kindFixed: 'सामान बन जाने के बाद उसका प्रकार नहीं बदला जा सकता।',
      reorderLevel: 'पुनः मँगाने का स्तर',
      reorderHint: 'इतने या इससे कम रह जाने पर चेतावनी आती है। 0 का मतलब कोई चेतावनी नहीं।',
      inUse: 'उपयोग में',
      save: 'सामान सहेजें',
      added: (name) => `${name} जोड़ा गया।`,
      saved: (name) => `${name} सहेजा गया।`,
    },
    receiveDialog: {
      title: 'स्टॉक प्राप्त करें',
      lead: 'ख़रीद या दान में आया सामान। गिनती उतनी बढ़ जाएगी जितनी आप लिखेंगे।',
      item: 'सामान',
      qty: 'प्राप्त मात्रा',
      supplier: 'आपूर्तिकर्ता',
      noSupplier: 'कोई आपूर्तिकर्ता नहीं',
      billRef: 'बिल या चालान संख्या',
      unitCost: 'एक की क़ीमत (₹)',
      unitCostHint: 'वैकल्पिक। स्कूल ने रुपयों में कितना दिया, जैसे 125 या 125.50।',
      date: 'प्राप्ति की तारीख़',
      pickDate: 'दिन चुनें',
      save: 'स्टॉक प्राप्त करें',
      done: (qty, name) => `${qty} ${name} प्राप्त हुए।`,
    },
    issueDialog: {
      title: 'सामान जारी करें',
      lead: 'सामान किसी विद्यार्थी, कर्मचारी या कक्ष को दें।',
      item: 'सामान',
      onShelf: (n, unit) => `${n} ${unit} उपलब्ध`,
      qty: 'मात्रा',
      issueTo: 'किसे जारी करें',
      pupil: 'विद्यार्थी',
      staff: 'कर्मचारी',
      room: 'कक्ष',
      pupilPlaceholder: 'नाम या प्रवेश संख्या',
      staffPlaceholder: 'नाम या कर्मचारी संख्या',
      roomPlaceholder: 'भौतिकी प्रयोगशाला, स्टाफ़ रूम…',
      noPupils: 'कोई विद्यार्थी नहीं मिला।',
      noStaff: 'कोई कर्मचारी नहीं मिला।',
      searching: 'खोज रहे हैं…',
      staffDenied: 'आप कर्मचारी रजिस्टर में खोज नहीं सकते।',
      dueOn: 'वापसी की तारीख़',
      dueHintReturnable: 'यह सामान उधार जाता है, इसलिए वापसी की तारीख़ चाहिए।',
      dueHintConsumable: 'यह सामान हमेशा के लिए सौंपा जाता है, इसलिए इसकी कोई वापसी तारीख़ नहीं।',
      pickDate: 'दिन चुनें',
      note: 'टिप्पणी',
      save: 'जारी करें',
      done: (qty, name, holder) => `${qty} ${name} ${holder} को जारी किए गए।`,
    },
    returnDialog: {
      title: 'सामान वापस लें',
      lead: (holder, item) => `${item}, ${holder} के पास।`,
      stillOut: (n) => `${n} अभी बाहर`,
      returned: 'लौटाया',
      lost: 'खोया',
      damaged: 'टूटा',
      reason: 'कारण',
      reasonHint: 'कुछ भी खोया या टूटा हो तो ज़रूरी है।',
      noCharge: 'खोई और टूटी इकाइयाँ स्टॉक से घटा दी जाती हैं। उन्हें दर्ज किया जाता है, विद्यार्थी, कर्मचारी या कक्ष से कोई वसूली नहीं होती।',
      save: 'वापसी दर्ज करें',
      done: (item) => `${item} दर्ज हुआ।`,
      problems: {
        none: 'बताएँ कितना लौटा, खोया या टूटा।',
        tooMany: (n) => `केवल ${n} ही अभी बाहर ${n === 1 ? 'है' : 'हैं'}।`,
        needsReason: 'खोई या टूटी इकाइयों का कारण लिखें।',
        invalid: 'पूर्ण संख्याएँ लिखें, 0 या अधिक।',
      },
    },
    writeOffDialog: {
      title: 'स्टॉक बट्टे खाते डालें',
      lead: (name, onHand) => `${name} की इकाइयाँ हमेशा के लिए शेल्फ़ से हटाएँ। अभी ${onHand} उपलब्ध।`,
      qty: 'बट्टे खाते की इकाइयाँ',
      reason: 'कारण',
      reasonHint: 'स्टॉक क्यों जा रहा है: अवधि पार, ख़राब, घिस गया।',
      save: 'बट्टे खाते डालें',
      done: (qty, name) => `${qty} ${name} बट्टे खाते डाले गए।`,
    },
    correctDialog: {
      title: 'गिनती सुधारें',
      lead: (name, onHand) => `स्टॉक-जाँच में ${name} की संख्या अलग मिली। खाते में ${onHand} है।`,
      counted: 'शेल्फ़ पर गिना',
      countedHint: 'खाते में आपके कारण के साथ अंतर दर्ज होता है।',
      reason: 'कारण',
      reasonHint: 'स्टॉक-जाँच में क्या मिला।',
      save: 'गिनती सुधारें',
      done: (name) => `${name} की गिनती सुधारी गई।`,
    },
    supplierDialog: {
      addTitle: 'आपूर्तिकर्ता जोड़ें',
      editTitle: 'आपूर्तिकर्ता बदलें',
      lead: 'जिससे स्कूल ख़रीदता है। प्राप्ति में वैकल्पिक।',
      name: 'नाम',
      phone: 'फ़ोन',
      email: 'ईमेल',
      gstin: 'जीएसटीआईएन',
      gstinHint: '15 अक्षर और अंक, जैसे 29ABCDE1234F1Z5। वैकल्पिक।',
      address: 'पता',
      notes: 'टिप्पणियाँ',
      inUse: 'उपयोग में',
      save: 'आपूर्तिकर्ता सहेजें',
      added: (name) => `${name} जोड़ा गया।`,
      saved: (name) => `${name} सहेजा गया।`,
    },
    needs: {
      campus: 'परिसर चुनें।',
      name: 'नाम लिखें।',
      item: 'सामान चुनें।',
      qty: 'इकाइयों की पूर्ण संख्या लिखें, 1 या अधिक।',
      cost: 'क़ीमत रुपयों में लिखें, जैसे 125 या 125.50।',
      holder: 'चुनें कि किसे जाएगा।',
      due: 'वापसी का दिन चुनें।',
      reason: 'कारण लिखें।',
      count: 'गिनी हुई संख्या लिखें, 0 या अधिक।',
      level: 'पूर्ण संख्या लिखें, 0 या अधिक।',
    },
  },
  appraisal: {
    title: 'शिक्षक मूल्यांकन',
    lead: 'हर शिक्षक के लिए एक समीक्षा चक्र: ERP में पहले से मौजूद प्रमाण, मूल्यांकनकर्ता द्वारा दिए गए पाँच दक्षता-अंक, शिक्षक की अपनी समीक्षा और पावती। अंतिम होने के बाद यह बंद हो जाता है।',
    module: 'मूल्यांकन',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका। कुछ भी बदला नहीं गया।',
    offlineWrite: 'आप ऑफ़लाइन हैं। अंक देने, समीक्षा लिखने और अंतिम करने के लिए कनेक्शन चाहिए।',
    failed: 'यह लोड नहीं हो सका। कुछ भी बदला नहीं गया।',
    readOnly: 'आप इसे पढ़ सकते हैं, बदल नहीं सकते।',
    actionFailed: 'यह पूरा नहीं हुआ। कुछ भी नहीं बदला।',
    cancel: 'रद्द करें',
    saving: 'सहेजा जा रहा है…',
    hrNotice: 'मूल्यांकन गोपनीय हैं। इन्हें केवल संबंधित शिक्षक और चक्र में नामित मूल्यांकनकर्ता ही पढ़ सकते हैं।',
    noAi: 'अंक लोग देते हैं। कोई मॉडल अंक नहीं देता और न सुझाता है।',
    empty: 'दिखाने के लिए कोई मूल्यांकन नहीं है।',
    emptyLead: 'जब आपके लिए कोई चक्र खुलेगा, या आप उसके मूल्यांकनकर्ता नामित होंगे, तो वह यहाँ दिखेगा।',
    list: {
      heading: 'मूल्यांकन चक्र',
      mine: 'आपका',
      status: { open: 'जारी', finalised: 'अंतिम' },
      scored: (n) => `5 में से ${n} पर अंक दिए गए`,
      overall: (score) => `कुल ${score.toFixed(1)}`,
      selfReviewed: 'स्व-समीक्षा लिखी गई',
      acknowledged: 'पावती दी गई',
      open: 'खोलें',
      period: (from, to) => `${from} से ${to}`,
      appraiser: (name) => `मूल्यांकनकर्ता: ${name}`,
    },
    opening: {
      heading: 'चक्र खोलें',
      teacher: 'शिक्षक',
      pickTeacher: 'शिक्षक चुनें',
      appraiser: 'मूल्यांकनकर्ता',
      pickAppraiser: 'मूल्यांकनकर्ता चुनें',
      titleLabel: 'शीर्षक',
      from: 'अवधि शुरू',
      to: 'अवधि समाप्त',
      submit: 'चक्र खोलें',
      opened: (name) => `${name} के लिए चक्र खोला गया।`,
      noLogin: 'लॉगिन नहीं है: ERP का प्रमाण इस शिक्षक के नाम नहीं जोड़ा जा सकता।',
    },
    detail: {
      back: 'सभी चक्र',
      loading: 'मूल्यांकन लोड हो रहा है…',
      notYours: 'यह मूल्यांकन आपके पढ़ने के लिए नहीं है।',
      evidenceHeading: 'ERP से प्रमाण',
      evidenceLead: 'इस अवधि के लिए स्कूल के अपने रिकॉर्ड से निकाला गया। इसे हाथ से लिखा या बदला नहीं जा सकता।',
      evidenceUnlinked: 'इस शिक्षक का लॉगिन नहीं है, इसलिए ERP में कुछ भी उनके नाम नहीं जोड़ा जा सकता।',
      frozen: 'मूल्यांकन अंतिम होते समय स्थिर किया गया',
      live: 'सीधा: हर बार खोलने पर दोबारा निकाला जाता है',
      computedAt: (when) => `निकाला गया ${when}`,
      source: 'स्रोत',
      ratio: (count, of) => `${of} में से ${count}`,
      nothingToMeasure: 'इस अवधि में मापने को कुछ नहीं',
      unattributed: (n) => `इस नाम की ${n} जमा की गई अंक-शीट जिसका जमा करने वाला दर्ज नहीं है - अनुमान नहीं लगाया, शामिल नहीं की`,
      competenciesHeading: 'पाँच दक्षताएँ',
      score: 'अंक',
      scoreOf: (n) => `5 में से ${n}`,
      comment: 'टिप्पणी',
      saveScore: 'अंक सहेजें',
      saved: (what) => `${what} सहेजा गया।`,
      notScored: 'अभी अंक नहीं दिए गए',
      scoredBy: (name) => `अंक दिए: ${name}`,
      selfHeading: 'स्व-समीक्षा',
      selfLead: 'शिक्षक के अपने शब्दों में।',
      selfPlaceholder: 'क्या अच्छा रहा, आप क्या बदलेंगे, आपको क्या चाहिए।',
      selfSave: 'स्व-समीक्षा सहेजें',
      selfSaved: 'आपकी स्व-समीक्षा सहेज ली गई।',
      selfNone: 'शिक्षक ने अभी स्व-समीक्षा नहीं लिखी है।',
      summaryHeading: 'अंतिम करें',
      summaryLabel: 'शिक्षक के लिए सारांश',
      finalise: 'अंतिम करें और बंद करें',
      finaliseNeeds: 'अंतिम करने के लिए पाँचों दक्षताओं पर अंक दें।',
      finalised: (name) => `${name} का मूल्यांकन अंतिम हुआ और अब बंद है।`,
      locked: 'अंतिम और बंद। यहाँ कुछ भी बदला नहीं जा सकता।',
      acknowledgeHeading: 'पावती',
      acknowledgeLead: 'पावती का अर्थ है कि आपने यह मूल्यांकन पढ़ लिया है। इसका अर्थ सहमति नहीं है।',
      acknowledgeNote: 'टिप्पणी (वैकल्पिक)',
      acknowledge: 'मैंने यह मूल्यांकन पढ़ लिया है',
      acknowledgedOn: (when) => `पावती दी गई ${when}`,
      overall: 'कुल अंक',
      meanSoFar: (score) => `अब तक का औसत ${score.toFixed(1)}`,
    },
    evidence: {
      attendance_on_time: 'समय पर लगाई गई उपस्थिति',
      homework_set: 'दिया गया गृहकार्य',
      homework_checked: 'जाँचा गया गृहकार्य',
      marks_on_time: 'समय पर भरे गए अंक',
    },
    competency: {
      subject_knowledge: { name: 'विषय का ज्ञान', hint: 'जो पढ़ाते हैं उसमें गहराई और सटीकता।' },
      lesson_delivery: { name: 'पाठ प्रस्तुति', hint: 'कक्षा में योजना, स्पष्टता और गति।' },
      assessment_feedback: { name: 'मूल्यांकन और प्रतिक्रिया', hint: 'निष्पक्ष जाँच, विद्यार्थियों को समय पर प्रतिक्रिया।' },
      student_care: { name: 'विद्यार्थी की देखभाल', hint: 'हर बच्चे की ज़रूरतों और भलाई पर ध्यान।' },
      professionalism: { name: 'व्यावसायिकता', hint: 'समय की पाबंदी, रिकॉर्ड, और सहकर्मियों व अभिभावकों के साथ काम।' },
    },
  },
  groupFinance: {
    title: 'समेकित वित्त',
    lead: 'आपके परिसरों की आय, व्यय और शुद्ध राशि, महीने-दर-महीने, और जो अभी बकाया है। हर आँकड़ा स्कूल के दर्ज रिकॉर्ड से पढ़ा जाता है; कुछ भी अनुमान नहीं है, और केवल वही परिसर दिखते हैं जिन तक आपकी भूमिका पहुँचती है।',
    module: 'समूह वित्त',
    loading: 'समूह का हिसाब लोड हो रहा है',
    offline: 'आप ऑफ़लाइन हैं, इसलिए हिसाब लोड नहीं हो सका। कुछ नहीं बदला गया।',
    failed: 'हिसाब लोड नहीं हो सका। कुछ नहीं बदला गया।',
    badPeriod: 'यह अवधि पढ़ी नहीं जा सकी। कोई दूसरी अवधि चुनें।',
    noCampuses: 'आपकी भूमिका में कोई परिसर नहीं है, इसलिए दिखाने के लिए कोई हिसाब नहीं है। भूमिकाएँ सँभालने वाले व्यक्ति से अपनी भूमिका में परिसर जुड़वाएँ।',
    nothingInPeriod: 'इस अवधि में आपके किसी परिसर में कुछ दर्ज नहीं हुआ। लंबी अवधि चुनें।',
    reload: 'फिर से लोड करें',
    widen: 'पिछले 12 महीने दिखाएँ',
    periodLabel: 'अवधि',
    scopeLabel: 'दिखाएँ',
    consolidated: 'सभी परिसर (समेकित)',
    exportCsv: 'CSV निर्यात करें',
    exporting: 'निर्यात हो रहा है…',
    exportFailed: 'CSV निर्यात नहीं हो सका। फिर से कोशिश करें।',
    span: (months) => (months === 1 ? 'यह महीना' : `पिछले ${months} महीने`),
    period: (from, to) => `${from} से ${to}`,
    consolidatedOver: (campuses) => `${campuses} परिसरों पर समेकित`,
    oneCampus: 'एक परिसर',
    kpis: { income: 'आय', expenses: 'व्यय', net: 'शुद्ध', owed: 'बकाया' },
    groupPnl: 'समूह लाभ-हानि',
    campusPnl: 'परिसर लाभ-हानि',
    pnlNote: 'फ़ीस उस महीने में जब भुगतान हुआ, वेतन उस महीने में जिसके लिए है, कोर्स बिक्री भुगतान के महीने में।',
    periodTotal: 'पूरी अवधि',
    columns: { line: 'मद', campus: 'परिसर' },
    sections: { income: 'आय', expense: 'व्यय', restricted_funds: 'प्रतिबंधित निधि (शुद्ध में नहीं)' },
    lines: {
      fees_collected: 'वसूली गई फ़ीस',
      course_sales: 'कोर्स बिक्री (स्कूल का हिस्सा)',
      other_income: 'अन्य आय',
      payroll: 'वेतन',
      platform_commission: 'प्लेटफ़ॉर्म कमीशन',
      other_expenses: 'अन्य व्यय',
      donations_campaign: 'अभियान के लिए दान',
      donations_general: 'सामान्य निधि में दान',
    },
    totalIncome: 'कुल आय',
    totalExpenses: 'कुल व्यय',
    net: 'शुद्ध राशि',
    notRecorded: 'दर्ज नहीं',
    byCampus: 'परिसर के अनुसार, पूरी अवधि',
    ageingTitle: 'बकाया, अवधि के अनुसार',
    asOf: (day) => `${day} तक`,
    noBills: 'दर्ज नहीं: अवधि के अंत तक कोई बिल जारी नहीं हुआ था।',
    owedTotal: 'कुल बकाया',
    buckets: {
      notDuePaise: 'अभी देय नहीं',
      days1To30Paise: '1–30 दिन देर',
      days31To60Paise: '31–60 दिन देर',
      days61To90Paise: '61–90 दिन देर',
      over90Paise: '90 दिन से अधिक देर',
    },
    noEliminations: 'परिसरों के बीच कोई अंतरण दर्ज नहीं है, इसलिए कुछ भी हटाया नहीं गया: समूह के आँकड़े परिसरों का जोड़ हैं।',
    eliminationsApplied: 'परिसरों के बीच अंतरण दोनों ओर से समूह के आँकड़ों से हटाए जाते हैं, ताकि समूह के भीतर घूमता पैसा न आय गिना जाए न व्यय।',
    notRecordedNote: '“दर्ज नहीं” का अर्थ है कि स्कूल उस मद का कोई रिकॉर्ड नहीं रखता - या परिसर ने उसे अभी दर्ज करना शुरू नहीं किया था। इसे कभी शून्य नहीं गिना जाता, इसलिए उसके साथ की शुद्ध राशि केवल दर्ज मदों पर है।',
    restrictedNote: 'दान प्रतिबंधित निधि है: अलग दिखाया जाता है, और कभी आय या शुद्ध राशि में नहीं।',
  },
  groupBenchmark: {
    title: 'समूह तुलना',
    lead: 'आपके परिसर एक साथ: उपस्थिति, फ़ीस वसूली और अंकों का औसत, पूरे महीनों के लिए। केवल वही परिसर दिखते हैं जिन तक आपकी भूमिका पहुँचती है, और केवल आँकड़े - कोई विद्यार्थी कभी नहीं।',
    module: 'समूह तुलना',
    loading: 'तुलना लोड हो रही है',
    offline: 'आप ऑफ़लाइन हैं, इसलिए तुलना लोड नहीं हो सकी। कुछ नहीं बदला गया।',
    failed: 'तुलना लोड नहीं हो सकी। कुछ नहीं बदला गया।',
    badPeriod: 'इस अवधि की तुलना नहीं हो सकी। कोई दूसरी अवधि चुनें।',
    noCampuses: 'आपकी भूमिका में कोई परिसर नहीं है, इसलिए तुलना के लिए कुछ नहीं है। भूमिकाएँ सँभालने वाले व्यक्ति से अपनी भूमिका में परिसर जुड़वाएँ।',
    nothingInPeriod: 'इस अवधि में आपके किसी परिसर में कुछ दर्ज नहीं हुआ। लंबी अवधि चुनें।',
    reload: 'फिर से लोड करें',
    widen: 'पिछले 12 महीनों की तुलना करें',
    metricLabel: 'मापदंड',
    periodLabel: 'अवधि',
    metrics: { attendance: 'उपस्थिति', feeCollection: 'फ़ीस वसूली', marksAverage: 'अंकों का औसत' },
    span: (months) => (months === 1 ? 'यह महीना' : `पिछले ${months} महीने`),
    byCampus: (metric) => `परिसर के अनुसार ${metric}`,
    groupFigure: (value, campuses) => `समूह का आँकड़ा ${value}, दिखाए गए ${campuses} परिसरों पर`,
    groupWithheld: 'समूह का आँकड़ा नहीं: किसी परिसर के पीछे पर्याप्त विद्यार्थी नहीं हैं',
    period: (from, to) => `${from} से ${to}`,
    vsGroup: (delta) => `समूह के आँकड़े से ${delta} अंक`,
    tooFew: (minimum) => `छिपाया गया: ${minimum} से कम विद्यार्थी`,
    noData: 'कोई आँकड़ा नहीं',
    columns: { campus: 'परिसर', pupils: 'विद्यार्थी' },
    suppression: (minimum) =>
      `${minimum} से कम विद्यार्थियों से बना आँकड़ा छिपाया जाता है, ताकि उससे किसी विद्यार्थी की पहचान न हो सके, और छिपाया गया परिसर समूह के आँकड़े से बाहर रहता है। इसी कारण बहुत कम विद्यार्थियों वाले दिन, प्रश्नपत्र या बिलों के महीने परिसर के आँकड़े से बाहर रहते हैं।`,
  },
  feeRisk: {
    title: 'फ़ीस बकाया का जोखिम',
    lead: 'एक मॉडल स्कूल के अपने भुगतान-इतिहास को पढ़कर सुझाता है कि किन बकाया बिलों पर याद दिलाना चाहिए, किसे, किस माध्यम से और कब। वह केवल सुझाव देता है। आपके पुष्टि करने तक कुछ नहीं भेजा जाता, और हर एक पर अलग से निर्णय होता है।',
    module: 'चालान और भुगतान',
    loading: 'फ़ीस बकाया का जोखिम लोड हो रहा है',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका। कुछ भी नहीं बदला गया।',
    offlineWrite: 'आप ऑफ़लाइन हैं। अनुस्मारक की पुष्टि या अस्वीकृति के लिए कनेक्शन चाहिए।',
    failed: 'यह लोड नहीं हो सका। कुछ भी नहीं बदला गया।',
    notAllowed: 'आपके पास चालान और भुगतान में लिखने की अनुमति नहीं है, इसलिए कुछ नहीं बदला गया।',
    serviceDown: 'AI सेवा अभी उपलब्ध नहीं है। कुछ नहीं बदला गया।',
    actionFailed: 'यह पूरा नहीं हुआ। कुछ भी भेजा या दर्ज नहीं हुआ।',
    empty: 'किसी बकाया बिल का कोई खुला अनुस्मारक समीक्षा के लिए नहीं है। मॉडल से बकाया बिलों के बारे में पूछने के लिए स्कोरिंग चलाएँ।',
    run: 'स्कोरिंग चलाएँ',
    running: 'स्कोर हो रहा है',
    runResult: (asked, proposed, replayed, limit) =>
      `${asked} बकाया बिलों के बारे में पूछा गया: ${proposed} नए, ${replayed} आज पहले से दर्ज। एक बार में अधिकतम ${limit} पूछे जाते हैं; बाकी के लिए फिर चलाएँ।`,
    count: (n) => (n === 1 ? 'समीक्षा के लिए 1 अनुस्मारक, सबसे अधिक जोखिम पहले' : `समीक्षा के लिए ${n} अनुस्मारक, सबसे अधिक जोखिम पहले`),
    invoice: (n) => `चालान ${n}`,
    due: (d) => `देय तिथि ${d}`,
    bands: { low: 'कम जोखिम', medium: 'मध्यम जोखिम', high: 'अधिक जोखिम' },
    score: (n) => `100 में से ${n}`,
    points: (n) => `+${n} अंक`,
    total: 'कुल स्कोर',
    reasonsHeading: 'यह स्कोर क्यों',
    noReasons: 'मॉडल ने कोई कारण नहीं दिया, इसलिए इस स्कोर को समझाया नहीं जा सकता। इसे अस्वीकार करें।',
    recipientsHeading: 'किसे याद दिलाएँ',
    guardian: 'अभिभावक',
    channels: { push: 'ऐप सूचना', whatsapp: 'व्हाट्सऐप', sms: 'एसएमएस' },
    optedOut: 'हर माध्यम से बाहर हो चुके हैं',
    nobodyReachable: 'संदेश से किसी तक नहीं पहुँचा जा सकता: हर अभिभावक ने मना किया है। परिवार को फ़ोन करें।',
    sendAfter: (when) => `${when} से पहले नहीं; शांत घंटे फिर भी लागू रहेंगे।`,
    sendAnytime: 'कोई पसंदीदा समय नहीं; शांत घंटे फिर भी लागू रहेंगे।',
    expiresOn: (d) => `${d} तक पुष्टि की जा सकती है`,
    expired: 'यह सुझाव समाप्त हो चुका है। इसे केवल अस्वीकार किया जा सकता है।',
    stale: 'इस अनुस्मारक पर पहले ही निर्णय हो चुका है, या मॉडल के देखने के बाद बिल बदल गया है। स्थिति देखने के लिए ताज़ा करें।',
    refresh: 'सूची ताज़ा करें',
    nothingSent: 'आपके पुष्टि करने तक कुछ नहीं भेजा जाता। पुष्टि करने पर सामान्य फ़ीस अनुस्मारक कतार में जाता है।',
    confirm: 'पुष्टि करें और अनुस्मारक कतार में डालें',
    reject: 'अस्वीकार करें',
    rejectReason: 'यह अनुस्मारक क्यों न भेजा जाए?',
    reasonRequired: 'कारण बताइए। कारण निर्णय के साथ रखा जाता है।',
    rejectSend: 'इस कारण के साथ अस्वीकार करें',
    cancel: 'रद्द करें',
    saving: 'सहेजा जा रहा है',
    confirmed: (name) => `${name} के लिए अनुस्मारक कतार में डाला गया।`,
    rejected: (name) => `${name} के लिए अनुस्मारक अस्वीकार किया गया।`,
  },
  sheets: {
    title: 'उत्तर-पुस्तिकाएँ',
    lead: 'हस्ताक्षरित प्रश्नपत्र की स्कैन की हुई, हाथ से जाँची उत्तर-पुस्तिकाएँ अपलोड करें। Claude अंक पढ़ता है; शिक्षक हर अनिश्चित अंक को पन्ने से मिलाकर पुष्टि करता है। आपके पुष्टि करने तक कुछ भी अंक-तालिका में नहीं जाता।',
    module: 'परीक्षाएँ',
    examLabel: 'परीक्षा',
    paperLabel: 'प्रश्नपत्र',
    sectionLabel: 'अनुभाग',
    allSections: 'सभी अनुभाग',
    pickExam: 'परीक्षा चुनें',
    pickPaper: 'प्रश्नपत्र चुनें',
    noExams: 'अभी कोई परीक्षा तय नहीं है, इसलिए स्कैन करने को कुछ नहीं है।',
    noPapers: 'इस परीक्षा का अभी कोई प्रश्नपत्र नहीं है।',
    noSignedOff: 'केवल हस्ताक्षरित प्रश्नपत्र की उत्तर-पुस्तिकाएँ स्कैन हो सकती हैं। यह अभी हस्ताक्षरित नहीं है।',
    loadFailed: 'परीक्षाएँ लोड नहीं हो सकीं। कुछ नहीं बदला।',
    loadOffline: 'आप ऑफ़लाइन हैं, इसलिए परीक्षाएँ लोड नहीं हो सकीं।',
    offlineBanner: 'आप ऑफ़लाइन हैं। वापस आने तक स्कैन अपलोड नहीं हो सकते और पढ़े गए अंकों पर निर्णय नहीं हो सकता।',
    noWrite: 'उत्तर-पुस्तिकाएँ स्कैन करने के लिए परीक्षाओं में लिखने की अनुमति चाहिए।',
    addonOffTitle: 'AI ऐड-ऑन बंद है',
    uploadTitle: 'स्कैन अपलोड करें',
    uploadLead: 'हर विद्यार्थी का एक स्कैन: फ़ोटो (JPEG, PNG, WebP) या PDF। दोबारा स्कैन करने पर नया स्कैन जुड़ता है।',
    noPupils: 'इस अनुभाग के लिए इस प्रश्नपत्र की अंक-तालिका में कोई विद्यार्थी नहीं है।',
    chooseScan: 'स्कैन चुनें',
    replaceScan: 'फिर से स्कैन करें',
    scanFor: (name) => `${name} का स्कैन`,
    progress: (done, total) => `${total} में से ${done} अपलोड हुए`,
    status: { waiting: 'स्कैन नहीं', uploading: 'अपलोड हो रहा है', uploaded: 'अपलोड हुआ', failed: 'अपलोड नहीं हुआ', read: 'पढ़ा गया, कतार में', skipped: 'पढ़ा नहीं गया' },
    readAll: 'अपलोड की गई पुस्तिकाएँ Claude से पढ़वाएँ',
    reading: 'Claude पुस्तिकाएँ पढ़ रहा है। इसमें एक मिनट लग सकता है।',
    readLead: 'जिनका पाठ अभी नहीं हुआ ऐसी 40 तक पुस्तिकाएँ पढ़ता है। हर पाठ स्कूल की मासिक AI सीमा में गिना जाता है।',
    readNothing: 'पढ़े जाने के इंतज़ार में कोई अपलोड की गई पुस्तिका नहीं है।',
    readDone: (read, skipped) => `${read} पढ़ी गईं और समीक्षा कतार में · ${skipped} नहीं पढ़ी गईं`,
    remaining: (n) => `${n} पुस्तिकाएँ इंतज़ार में हैं। जारी रखने के लिए फिर से पढ़वाएँ।`,
    skippedTitle: 'पढ़ी नहीं गईं',
    queueTitle: 'समीक्षा कतार',
    queueCounts: (open, flagged, unread) => `${open} समीक्षा के लिए · ${flagged} चिह्नित · ${unread} अभी पढ़ी नहीं गईं`,
    queueEmpty: 'समीक्षा के लिए कुछ नहीं',
    queueEmptyHint: 'स्कैन अपलोड करें और Claude से पढ़वाएँ; हर पाठ यहाँ शिक्षक के इंतज़ार में रहता है।',
    refresh: 'ताज़ा करें',
    flagged: 'पन्ने से मिलाकर देखें',
    clear: 'कोई चिह्न नहीं',
    confidence: (pct) => `${pct}% भरोसा`,
    readBy: (model) => `${model} ने पढ़ा`,
    scanLoading: 'स्कैन लोड हो रहा है',
    scanFailed: 'स्कैन दिखाया नहीं जा सका। आप अंक फिर भी भर सकते हैं।',
    scanNone: 'इस पाठ के लिए कोई स्कैन दर्ज नहीं है।',
    scanPdf: 'यह स्कैन PDF है। पन्ना देखने के लिए इसे खोलें; इस पर क्षेत्र नहीं बनाया जा सकता।',
    regionOn: (q, page) => `प्रश्न ${q} पन्ना ${page} से पढ़ा गया`,
    noRegion: 'पाठ ने नहीं बताया कि पन्ने पर कहाँ है।',
    questionN: (n) => `प्र${n}`,
    aiMark: (marks) => `Claude ने ${marks} पढ़ा`,
    yourMark: 'अंक',
    outOf: (max) => `${max} में से`,
    unreadMark: 'Claude यह अंक पढ़ नहीं सका',
    needsCheck: 'अनिश्चित - जाँचें',
    markMissing: 'अंक भरें।',
    markInvalid: (max) => `0 से ${max} के बीच अंक भरें, दशमलव के दो स्थान तक।`,
    totalTitle: 'कुल',
    writtenTotal: (n) => `पुस्तिका पर लिखा: ${n}`,
    questionsSum: (n) => `प्रश्नों का जोड़ ${n}`,
    mismatch: (written, sum) => `पुस्तिका पर लिखा कुल (${written}) प्रश्नों के जोड़ (${sum}) से नहीं मिलता। पन्ना जाँचें, फिर प्रश्नों के कुल की पुष्टि करें।`,
    agrees: 'प्रश्नों का जोड़ अब लिखे कुल से मिलता है।',
    noWritten: 'पुस्तिका से कोई कुल नहीं पढ़ा गया।',
    confirm: 'अंकों की पुष्टि करें',
    confirming: 'पुष्टि हो रही है',
    confirmed: 'पुष्टि हुई। ये अंक विद्यार्थी के लिए दर्ज हो गए।',
    confirmBlocked: 'पुष्टि से पहले हर चिह्नित प्रश्न का सही अंक चाहिए।',
    reject: 'इस पाठ को अस्वीकार करें',
    rejectTitle: 'आप इस पाठ को क्यों अस्वीकार कर रहे हैं?',
    reasonLabel: 'कारण (अनिवार्य)',
    reasonRequired: 'कारण बताएँ। वह निर्णय के साथ रखा जाता है।',
    rejectSend: 'इस कारण के साथ अस्वीकार करें',
    cancel: 'रद्द करें',
    rejected: 'अस्वीकार किया गया। कुछ दर्ज नहीं हुआ; इस पुस्तिका के अंक हाथ से भरें।',
    consentLink: 'सहमति दर्ज करें',
    refusals: {
      noConsent: 'इस विद्यार्थी की उत्तर-पुस्तिकाओं के लिए माता-पिता की कोई सहमति दर्ज नहीं है। पहले माता-पिता की सहमति दर्ज करें।',
      consentWithdrawn: 'माता-पिता ने इस विद्यार्थी की उत्तर-पुस्तिकाओं की सहमति वापस ले ली है। इस पुस्तिका के अंक हाथ से भरें।',
      addonOff: 'आपके स्कूल के लिए AI ऐड-ऑन बंद है — प्लेटफ़ॉर्म से कहें।',
      capReached: 'आपके स्कूल की मासिक AI सीमा पूरी हो गई। वह अगले महीने फिर खुलेगी, या प्राचार्य सीमा बढ़ा सकते हैं।',
      modelFailed: 'मॉडल विफल रहा, इसलिए कुछ नहीं पढ़ा गया। फिर कोशिश करें।',
      stale: 'यह पाठ पुराना हो चुका है: पढ़ने के बाद अंक-तालिका बदल गई, या नया पाठ इसकी जगह आ गया। कुछ नहीं बदला। कतार ताज़ा करें।',
      expired: 'यह पाठ समाप्त हो गया और अब इसकी पुष्टि नहीं हो सकती। इसे अस्वीकार कर अंक हाथ से भरें, या फिर से पढ़वाएँ।',
      notSignedOff: 'यह प्रश्नपत्र हस्ताक्षरित नहीं है, इसलिए इसकी पुस्तिकाएँ अभी स्कैन नहीं हो सकतीं।',
      notInClass: 'यह विद्यार्थी उस कक्षा में नहीं है जिसने यह प्रश्नपत्र दिया।',
      tooLarge: 'वह फ़ाइल बहुत बड़ी है। फ़ोटो 10 MB और PDF 20 MB तक हो सकती है।',
      unsupported: 'वह फ़ाइल प्रकार काम नहीं करता। JPEG, PNG, WebP या PDF भेजें।',
      alreadyConfirmed: 'इस पुस्तिका का पाठ पहले ही पुष्ट हो चुका है।',
      permission: 'आपकी भूमिका इस प्रश्नपत्र या इस विद्यार्थी तक नहीं पहुँचती।',
      offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
      plain: 'नहीं हुआ। कुछ नहीं बदला — फिर कोशिश करें।',
    },
    studio: {
      value: 'स्कैन और समीक्षा',
      note: 'उत्तर-पुस्तिका के स्कैन अपलोड करें; Claude उन्हें पढ़ता है और शिक्षक हर एक की पुष्टि करता है',
      link: 'उत्तर-पुस्तिकाएँ खोलें',
    },
  },
  consent: {
    title: 'सहमति',
    lead: 'स्कूल हर अभिभावक की सहमति लेता है; यहाँ उसका प्रमाण दर्ज होता है। जिन विद्यार्थियों की किसी उद्देश्य के लिए सहमति लागू नहीं है, वे सूची में हैं ताकि कार्यालय उनसे संपर्क कर सके। यहाँ कुछ भी बदला या मिटाया नहीं जाता: हर बदलाव एक नया रिकॉर्ड है।',
    module: 'सहमति',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका। कुछ नहीं बदला।',
    offlineWrite: 'आप ऑफ़लाइन हैं। सहमति दर्ज करने के लिए कनेक्शन चाहिए।',
    failed: 'यह लोड नहीं हो सका। कुछ नहीं बदला।',
    readOnly: 'आप सहमति पढ़ सकते हैं, दर्ज नहीं कर सकते। दर्ज करने के लिए लिखने की अनुमति चाहिए।',
    actionFailed: 'यह नहीं हो सका। कुछ दर्ज नहीं हुआ।',
    cancel: 'रद्द करें',
    saving: 'सहेजा जा रहा है',
    purposes: {
      school_administration: 'स्कूल प्रशासन',
      ai_answer_sheet_reading: 'उत्तर-पुस्तिकाओं की AI से जाँच',
      classroom_recording: 'कक्षा की रिकॉर्डिंग',
      photo_publication: 'फ़ोटो प्रकाशन',
      ai_performance_analysis: 'प्रगति का AI आकलन',
    },
    purposeTabs: 'उद्देश्य',
    classFilter: 'कक्षा और अनुभाग',
    allClasses: 'सभी कक्षाएँ और अनुभाग',
    registerHeading: (purpose) => `विद्यार्थी: ${purpose}`,
    registerCount: (total) => `${total} विद्यार्थी`,
    stateFilter: 'स्थिति',
    stateFilters: {
      missing: 'सहमति बाकी',
      granted: 'दी गई',
      withdrawn: 'वापस ली गई',
      none: 'कुछ दर्ज नहीं',
      all: 'सभी',
    },
    search: 'नाम या प्रवेश क्रमांक से खोजें',
    classOption: (label, missing) => (missing === 0 ? `${label} · सब पूरा` : `${label} · ${missing} बाकी`),
    noGaps: (purpose) => `आपके दायरे के हर विद्यार्थी की ${purpose} के लिए सहमति लागू है।`,
    noMatches: 'इन फ़िल्टर से कोई विद्यार्थी नहीं मिला।',
    colPupil: 'विद्यार्थी',
    colAdmission: 'प्रवेश क्रमांक',
    colClass: 'कक्षा',
    colGuardian: 'दर्ज अभिभावक',
    colState: 'स्थिति',
    noGuardian: 'कोई दर्ज नहीं',
    stateNone: 'कुछ दर्ज नहीं',
    stateGranted: (since) => `${since} को दी`,
    stateWithdrawn: (since) => `${since} को वापस ली`,
    open: (name) => `${name} खोलें`,
    tickPage: 'इस पेज के उन सभी विद्यार्थियों को चुनें जिनकी सहमति बाकी है',
    tickPupil: (name) => `${name} को चुनें`,
    ticked: (n) => `${n} विद्यार्थी चुने गए`,
    tickLimit: 'एक बार में अधिकतम 200।',
    clearTicks: 'हटाएँ',
    bulkStart: (n) => `${n} के लिए सहमति दर्ज करें`,
    bulkTitle: (n, purpose) => `${n} विद्यार्थियों के लिए सहमति दर्ज करें: ${purpose}`,
    bulkLead: 'एक साथ जमा किए गए फ़ॉर्म के लिए। हर विद्यार्थी के रिकॉर्ड में उसका दर्ज अभिभावक लिखा जाता है; जिनका कोई अभिभावक दर्ज नहीं है, वे छोड़े जाते हैं और सूची में दिखते हैं, ताकि उन्हें एक-एक करके दर्ज किया जा सके।',
    bulkWho: (first, n) => (n > first.length ? `${first.join(', ')} और ${n - first.length} अन्य।` : `${first.join(', ')}।`),
    bulkNoGuardian: (n) => `इनमें से ${n} का कोई एक अभिभावक दर्ज नहीं है; वे छोड़े जाएँगे।`,
    bulkEvidenceHint: 'ये फ़ॉर्म कहाँ रखे हैं: फ़ाइल या बॉक्स का संदर्भ।',
    bulkRecord: (n) => `${n} के लिए दर्ज करें`,
    bulkDone: (n) => `${n} विद्यार्थियों की सहमति दर्ज हुई।`,
    bulkReplayed: (n) => `${n} इसी सबमिट से पहले ही दर्ज थे, दोबारा दर्ज नहीं हुए।`,
    bulkSkipped: (n) => `छोड़े गए: ${n}`,
    skipReasons: {
      not_found: 'आपके विद्यार्थियों में नहीं मिला',
      already_granted: 'सहमति पहले से लागू है',
      no_guardian: 'कोई एक अभिभावक दर्ज नहीं: अलग से दर्ज करें',
      later_record: 'बाद का रिकॉर्ड पहले से दर्ज है',
    },
    unknownPupil: 'एक विद्यार्थी',
    done: 'हो गया',
    back: 'वापस',
    pupilFailed: 'इस विद्यार्थी की सहमति लोड नहीं हो सकी।',
    pupilLoading: 'सहमति लोड हो रही है',
    standing: 'हर उद्देश्य की स्थिति',
    states: { granted: 'दी गई', withdrawn: 'वापस ली गई', none: 'कुछ दर्ज नहीं' },
    historyHeading: 'इतिहास, नया पहले',
    historyEmpty: 'इस विद्यार्थी के लिए कभी कोई सहमति दर्ज नहीं हुई।',
    recordGranted: 'दी गई',
    recordWithdrawn: 'वापस ली गई',
    recordLine: (by, relationship) => `${by} (${relationship}) द्वारा`,
    recordMeta: (method, evidence, notice, recordedBy) =>
      `${method} · रिकॉर्ड: ${evidence} · सूचना ${notice} · दर्ज करने वाले: ${recordedBy}`,
    noEvidence: 'नहीं दिया गया',
    methods: {
      signed_form: 'हस्ताक्षरित फ़ॉर्म',
      digital_signature: 'डिजिटल हस्ताक्षर',
      otp: 'OTP',
      email: 'ईमेल',
      in_person: 'व्यक्तिगत रूप से',
      phone: 'फ़ोन',
      other: 'अन्य',
    },
    grantHeading: 'सहमति दर्ज करें',
    grantLead: 'अभिभावक ने किस बात पर सहमति दी, और स्कूल का अपना रिकॉर्ड।',
    purpose: 'उद्देश्य',
    guardian: 'अभिभावक का नाम',
    relationship: 'विद्यार्थी से संबंध',
    method: 'कैसे सत्यापित हुई',
    evidence: 'स्कूल का प्रमाण संदर्भ',
    evidenceHint: 'फ़ॉर्म क्रमांक, फ़ाइल संदर्भ या संदेश आईडी।',
    notice: 'सूचना का संस्करण',
    noticeHint: 'अभिभावक को दी गई गोपनीयता सूचना।',
    date: 'सहमति की तारीख़',
    dateHint: 'भविष्य की नहीं, और इस उद्देश्य के आख़िरी रिकॉर्ड से पहले की नहीं।',
    note: 'टिप्पणी (वैकल्पिक)',
    recordGrant: 'सहमति दर्ज करें',
    granted: (name, purpose) => `${name} के लिए सहमति दर्ज हुई: ${purpose}।`,
    withdrawHeading: 'वापसी दर्ज करें',
    withdrawLead: 'अभिभावक ने इस उद्देश्य के लिए सहमति वापस ली है। दर्ज होते ही यह लागू हो जाती है।',
    withdrawStart: 'सहमति वापस लें',
    confirmTitle: (purpose) => `${purpose} के लिए सहमति वापस लें?`,
    confirmBody: 'इस सहमति पर निर्भर AI प्रोसेसिंग इस विद्यार्थी के लिए तुरंत बंद हो जाती है। रिकॉर्ड इतिहास में रहता है और हटाया नहीं जा सकता।',
    confirmAction: 'वापसी की पुष्टि करें',
    withdrawn: (name, purpose) => `${name} के लिए वापसी दर्ज हुई: ${purpose}।`,
    required: 'हर वह खाना भरें जो वैकल्पिक नहीं है।',
    badDate: 'अभिभावक ने जिस तारीख़ को सहमति दी, वह भरें।',
    refused: 'तारीख़ या अभिभावक स्वीकार नहीं हुए',
    conflict: 'इसके बाद का रिकॉर्ड पहले से दर्ज है',
    notAllowed: 'आपको इस विद्यार्थी की सहमति दर्ज करने की अनुमति नहीं है।',
  },
  alumni: {
    title: 'पूर्व छात्र और दान',
    lead: 'स्वेच्छा से जुड़े पूर्व छात्रों का रजिस्टर, उनका योगदान, और 80G रसीदों के साथ विद्यालय को दान। दान कभी किसी छात्र के शुल्क विवरण में नहीं आता।',
    module: 'पूर्व छात्र और दान',
    alumniModule: 'पूर्व छात्र',
    donationsModule: 'दान',
    refresh: 'फिर से लोड करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका।',
    offlineWrite: 'आप ऑफ़लाइन हैं। वापस आने तक कुछ दर्ज नहीं हो सकता।',
    failed: 'यह लोड नहीं हो सका।',
    readOnly: 'आप इसे पढ़ सकते हैं, पर आपकी भूमिका यहाँ कुछ दर्ज नहीं कर सकती।',
    actionFailed: 'यह नहीं हो पाया। कुछ नहीं बदला; फिर से कोशिश करें।',
    cancel: 'रद्द करें',
    saving: 'सहेजा जा रहा है…',
    campus: 'परिसर',
    tabs: { giving: 'अभियान और दान', register: 'पूर्व छात्र रजिस्टर' },
    giving: {
      empty: 'अभी कोई अभियान या दान नहीं',
      emptyLead: 'कोई अभियान शुरू करें, या सामान्य कोष में दान दर्ज करें।',
      stats: { raised: 'इस वर्ष जुटाया', donors: 'इस वर्ष दानदाता', campaigns: 'खुले अभियान', pending: 'गेटवे पर लंबित' },
      footnote: 'रसीदों पर 80G विवरण होता है; दान कभी छात्र के शुल्क विवरण में नहीं आता। ऑनलाइन दान सीधे विद्यालय के अपने खाते में जाता है; प्लेटफ़ॉर्म कुछ नहीं लेता।',
      campaigns: 'अभियान',
      noCampaigns: 'अभी कोई अभियान नहीं।',
      of: (goal) => `${goal} में से`,
      donors: (n) => `${n} दानदाता`,
      daysLeft: (n) => `${n} दिन शेष`,
      noEnd: 'कोई अंतिम तिथि नहीं',
      closed: 'बंद',
      closeCampaign: 'अभियान बंद करें',
      campaignClosed: (name) => `${name} बंद हो गया।`,
      addCampaign: 'नया अभियान',
      campaignName: 'नाम',
      purpose: 'किस लिए',
      goal: 'लक्ष्य (₹)',
      startsOn: 'शुरुआत',
      endsOn: 'समाप्ति',
      donationType: 'दान का प्रकार (फ़ॉर्म 10BD)',
      types: { corpus: 'कॉर्पस', specific_grant: 'विशिष्ट अनुदान', others: 'अन्य' },
      saveCampaign: 'अभियान शुरू करें',
      campaignAdded: (name) => `${name} शुरू हो गया।`,
      recent: 'हाल के दान',
      noDonations: 'अभी कोई दान नहीं।',
      status: { pending: 'गेटवे पर लंबित', received: 'प्राप्त', failed: 'भुगतान नहीं हुआ', refunded: 'वापस किया' },
      modes: { online: 'ऑनलाइन', cash: 'नकद', cheque: 'चेक', bank_transfer: 'बैंक ट्रांसफ़र' },
      receipt80g: '80G रसीद',
      receiptNo80g: 'रसीद, 80G नहीं',
      record: 'दान दर्ज करें',
      recordOnline: 'ऑनलाइन दान',
      generalFund: 'सामान्य कोष',
      campaign: 'अभियान',
      donorName: 'दानदाता का नाम',
      donorPan: 'दानदाता का PAN',
      panHint: '₹2,000 से अधिक की 80G रसीद के लिए आवश्यक। वित्त अनुमति के बिना सबको छिपा हुआ दिखता है।',
      panMasked: 'छिपा हुआ',
      panNeeded: '₹2,000 से अधिक की 80G रसीद के लिए दानदाता का PAN चाहिए, या 80G का चयन हटाएँ।',
      panInvalid: 'यह मान्य PAN नहीं है: पाँच अक्षर, चार अंक और एक अक्षर।',
      cashNo80g: '₹2,000 से अधिक नकद पर 80G नहीं मिलता (धारा 80G(5D))। रसीद पर यह लिखा होगा।',
      amount: 'राशि (₹)',
      amountInvalid: 'रुपयों में राशि लिखें।',
      mode: 'प्राप्ति का तरीका',
      instrument: 'चेक संख्या या बैंक संदर्भ',
      receivedOn: 'प्राप्ति तिथि',
      wants80g: 'दानदाता 80G रसीद चाहते हैं',
      address: 'दानदाता का पता (फ़ॉर्म 10BD के लिए)',
      email: 'ईमेल',
      phone: 'फ़ोन',
      saveDonation: 'दर्ज करें और रसीद जारी करें',
      openCheckout: 'चेकआउट खोलें',
      recorded: (number) => `दर्ज हुआ। रसीद ${number} जारी हुई।`,
      checkoutOpened: (order) => `चेकआउट ${order} खुला है। गेटवे भुगतान की पुष्टि करे तब रसीद जारी होगी।`,
      viewReceipt: 'रसीद',
      hideReceipt: 'रसीद छिपाएँ',
      refund: 'वापसी',
      refundNote: 'वापसी का कारण (रद्द रसीद पर छपेगा)',
      confirmRefund: 'वापस करें और रसीद रद्द करें',
      refunded: (number) => `वापस किया गया। रसीद ${number} रद्द हुई और उसकी संख्या बनी रहती है।`,
      receipt: {
        title: 'दान रसीद',
        number: 'रसीद सं.',
        issuedOn: 'तिथि',
        donor: 'किससे प्राप्त',
        pan: 'PAN',
        amount: 'राशि',
        words: 'शब्दों में',
        mode: 'तरीका',
        trust: 'जारीकर्ता',
        registration: '80G पंजीकरण',
        validity: (from, until) => `${from} से ${until} तक मान्य`,
        eligible: 'आयकर अधिनियम, 1961 की धारा 80G के अंतर्गत कटौती योग्य।',
        notEligible: 'धारा 80G के अंतर्गत कटौती योग्य नहीं।',
        cancelled: (note) => `रद्द: ${note}`,
      },
      registration: {
        heading: '80G पंजीकरण',
        none: 'कोई 80G पंजीकरण दर्ज नहीं। दर्ज होने तक रसीदों पर 80G कटौती नहीं होगी।',
        valid: (from, until) => `${from} से ${until} तक मान्य`,
        expired: (from, until) => `आज लागू नहीं (${from} से ${until})। नई रसीदों पर 80G नहीं होगा।`,
        edit: 'पंजीकरण दर्ज करें',
        trustName: 'ट्रस्ट या सोसाइटी',
        trustPan: 'ट्रस्ट का PAN',
        trustAddress: 'ट्रस्ट का पता',
        number: 'पंजीकरण संख्या (URN)',
        validFrom: 'मान्य से',
        validUntil: 'मान्य तक',
        save: 'पंजीकरण सहेजें',
        saved: '80G पंजीकरण सहेजा गया।',
      },
      form10bd: {
        heading: 'फ़ॉर्म 10BD',
        lead: '80G दानों का वार्षिक विवरण, आयकर पोर्टल पर दाखिल करने के लिए डेटा। इसमें पूरे PAN होते हैं, इसलिए केवल वित्त अनुमति वाले इसे डाउनलोड कर सकते हैं।',
        year: 'वित्तीय वर्ष',
        download: 'CSV डाउनलोड करें',
        downloaded: (fy) => `${fy} का फ़ॉर्म 10BD डेटा डाउनलोड हुआ।`,
      },
    },
    register: {
      empty: 'रजिस्टर में अभी कोई पूर्व छात्र नहीं',
      emptyLead: 'पूर्व छात्र तभी जोड़े जाते हैं जब वे स्वयं जुड़ना चाहें।',
      stats: { onRecord: 'दर्ज पूर्व छात्र', newThisYear: 'इस वर्ष जुड़े', contactable: 'संपर्क के लिए सहमत', mentors: 'इस वर्ष मार्गदर्शक' },
      optInOnly: 'यहाँ केवल वे पूर्व छात्र हैं जिन्होंने जुड़ने को कहा। ईमेल और फ़ोन केवल संपर्क के लिए सहमत लोगों के रखे जाते हैं।',
      heading: 'रजिस्टर',
      search: 'नाम से खोजें',
      noAlumni: 'कोई मेल नहीं खाता।',
      batch: (year) => `${year} बैच`,
      add: 'पूर्व छात्र जोड़ें',
      fullName: 'पूरा नाम',
      batchYear: 'विद्यालय छोड़ने का वर्ष',
      optInSource: 'जुड़ने का अनुरोध कैसे किया',
      sources: { form: 'फ़ॉर्म', email: 'ईमेल', event: 'कार्यक्रम में', in_person: 'स्वयं आकर', phone: 'फ़ोन', other: 'अन्य' },
      contactConsent: 'वे संपर्क के लिए सहमत हैं',
      contactHint: 'सहमति के बिना कोई ईमेल या फ़ोन नहीं रखा जाता।',
      email: 'ईमेल',
      phone: 'फ़ोन',
      city: 'शहर',
      occupation: 'व्यवसाय',
      save: 'रजिस्टर में जोड़ें',
      added: (name) => `${name} रजिस्टर में जुड़ गए।`,
      contactable: 'संपर्क योग्य',
      notContactable: 'संपर्क न करें',
      giveConsent: 'संपर्क सहमति दर्ज करें',
      withdrawConsent: 'संपर्क सहमति वापस लें',
      consentChanged: (name) => `${name} की संपर्क सहमति अपडेट हुई।`,
      optOut: 'बाहर निकलें',
      optOutAsk: (name) => `${name} हमेशा के लिए रजिस्टर छोड़ेंगे। उनके संपर्क विवरण हटा दिए जाएँगे।`,
      confirmOptOut: 'बाहर निकलने की पुष्टि करें',
      optedOut: (name) => `${name} रजिस्टर से बाहर हो गए।`,
      giveBack: {
        heading: 'पूर्व छात्रों का योगदान',
        kinds: { career_talk: 'करियर वार्ता', mentorship: 'मार्गदर्शन', internship: 'इंटर्नशिप', content: 'सामग्री', other: 'अन्य' },
        entries: (entries, alumni) => `इस वर्ष ${entries}, ${alumni} पूर्व छात्रों से`,
        none: 'इस वर्ष कुछ दर्ज नहीं।',
        add: 'योगदान दर्ज करें',
        kind: 'क्या किया',
        note: 'विवरण',
        happenedOn: 'कब',
        save: 'दर्ज करें',
        added: (name) => `${name} के लिए दर्ज हुआ।`,
      },
    },
  },
  transportLive: {
    title: 'लाइव ट्रैकिंग',
    lead: 'हर बस अभी कहाँ है, अपने स्टॉप के हिसाब से।',
    module: 'transport',
    openLive: 'लाइव नक्शा',
    back: 'रूट और बसें',
    routes: 'रूट',
    connecting: 'जुड़ रहा है…',
    reconnecting: 'फिर से जुड़ रहा है…',
    refused: 'इस रूट की लाइव जगह देखने की अनुमति आपके पास नहीं है।',
    live: 'लाइव',
    updated: (s) => (s < 60 ? `${s} सेकंड पहले` : `${Math.round(s / 60)} मिनट पहले`),
    offline: 'आप ऑफ़लाइन हैं। नक्शा आख़िरी मिली जगह उसके समय के साथ दिखा रहा है।',
    offlineLead: 'कनेक्शन लौटते ही यह अपने आप अपडेट हो जाएगा।',
    failed: 'लाइव जानकारी लोड नहीं हो सकी। कुछ भी बदला नहीं गया।',
    emptyRoutes: 'अभी कोई रूट नहीं',
    emptyRoutesLead: 'पहले स्टॉप के साथ एक रूट जोड़ें; ट्रिप शुरू होते ही उसकी बस यहाँ दिखेगी।',
    openRoutes: 'रूट खोलें',
    notRunning: 'सड़क पर नहीं',
    notRunningLead: 'क्रू के ट्रिप शुरू करते ही बस यहाँ दिखेगी। ट्रिप के बीच कुछ भी साझा नहीं होता।',
    noFixYet: 'ट्रिप शुरू हो गई। क्रू के फ़ोन से पहली जगह का इंतज़ार है।',
    toSchool: 'स्कूल की ओर',
    fromSchool: 'घर की ओर',
    startedAt: (time) => `${time} पर शुरू`,
    speed: (kmh) => `${kmh} किमी/घंटा`,
    stopsTitle: 'स्टॉप',
    passed: 'निकल गई',
    here: 'स्टॉप पर',
    next: 'अगला',
    pickup: (time) => `पिकअप ${time}`,
    geofence: (m) => `स्टॉप के आसपास ${m} मीटर`,
    driver: 'ड्राइवर',
    attendant: 'सहायक',
    unassigned: 'तय नहीं',
    seats: 'सीटें',
    riders: (riders, capacity) => (capacity === null ? `${riders} सवार` : `${capacity} में से ${riders} सीटें भरी`),
    signalsTitle: 'संकेत',
    allClear: 'इस रूट पर अभी आपके ध्यान लायक कुछ नहीं।',
    stale: (m) => `${m} मिनट से कोई जगह नहीं मिली`,
    staleLead: 'फ़ोन शायद नेटवर्क से बाहर है। नेटवर्क लौटते ही जगहें आ जाएँगी।',
    overspeed: (kmh) => `${kmh} किमी/घंटा`,
    overspeedLead: (limit) => `स्कूल बस की ${limit} किमी/घंटा सीमा से तेज़।`,
    lateStart: (m) => `शुरू नहीं हुई, पहले पिकअप से ${m} मिनट ऊपर`,
    lateStartLead: 'क्रू ने अभी ट्रिप शुरू नहीं की।',
    laterSignals: 'बच्चा चढ़ा पर उतरा नहीं, और बिना योजना के रुकना — ये सुरक्षा अलर्ट के साथ आएँगे।',
    mapLabel: (code) => `रूट ${code} अपने स्टॉप पर, बस वहाँ जहाँ क्रू के फ़ोन ने आख़िरी बार बताया`,
  },
  transport: {
    title: 'परिवहन',
    lead: 'मार्ग और उनके स्टॉप, बेड़ा और उसके कागज़ात, कौन चलाता है और कौन सवार है, और आज की मैनिफ़ेस्ट। लाइव स्थिति और अभिभावक का दृश्य अलग हैं।',
    module: 'परिवहन',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका। कुछ नहीं बदला गया।',
    offlineWrite: 'आप ऑफ़लाइन हैं। जोड़ने, सौंपने और चालक दल बदलने के लिए कनेक्शन चाहिए।',
    failed: 'यह लोड नहीं हो सका। कुछ नहीं बदला गया।',
    readOnly: 'आप इसे पढ़ सकते हैं, बदल नहीं सकते। बदलाव के लिए लिखने की अनुमति चाहिए।',
    actionFailed: 'यह पूरा नहीं हुआ। कुछ नहीं बदला गया।',
    cancel: 'रद्द करें',
    saving: 'सहेज रहे हैं…',
    campus: 'परिसर',
    childSafety: 'बच्चा कहाँ चढ़ता है, यह बाल-सुरक्षा का डेटा है। इसे 90 दिन रखा जाता है।',
    tabs: { routes: 'मार्ग', vehicles: 'वाहन', crew: 'चालक दल', manifest: 'आज की मैनिफ़ेस्ट', preTrip: 'यात्रा-पूर्व जाँच', requests: 'अनुरोध', papers: 'दस्तावेज़', fleetLog: 'सर्विस और ईंधन' },
    papers: {
      lead: 'हर बस और चालक दल के सदस्य के सभी दस्तावेज़, सबसे ज़रूरी पहले। डेस्क को 30, 15 और 7 दिन पहले और उसी दिन याद दिलाया जाता है।',
      expired: 'समाप्त',
      dueSoon: '30 दिन में देय',
      missing: 'दर्ज नहीं',
      showAll: 'सभी दिखाएँ',
      search: 'बस या नाम खोजें',
      everyone: 'सभी',
      vehicles: 'बसें',
      crew: 'चालक दल',
      colWho: 'बस या व्यक्ति',
      colPaper: 'दस्तावेज़',
      colNumber: 'संख्या',
      colExpires: 'समाप्ति',
      colState: 'स्थिति',
      colScan: 'स्कैन',
      names: {
        fitness: 'फिटनेस प्रमाणपत्र',
        insurance: 'बीमा',
        permit: 'परमिट',
        puc: 'पीयूसी',
        road_tax: 'रोड टैक्स',
        licence: 'ड्राइविंग लाइसेंस',
        police_verification: 'पुलिस सत्यापन',
        medical: 'मेडिकल',
        first_aid: 'प्राथमिक चिकित्सा प्रशिक्षण',
      },
      states: { expired: 'समाप्त', due_soon: 'जल्द देय', missing: 'दर्ज नहीं', ok: 'वैध' },
      open: 'खोलें',
      noScan: 'दर्ज नहीं',
      update: 'नवीनीकरण',
      record: 'दर्ज करें',
      editHeading: (paper, who) => `${paper}, ${who}`,
      number: 'संख्या',
      expires: 'समाप्ति तिथि',
      scan: 'स्कैन',
      scanHint: 'फ़ोटो या पीडीएफ़। जो दर्ज है उसे रखने के लिए खाली छोड़ें।',
      save: 'सहेजें',
      cancel: 'रद्द करें',
      saved: (paper, who) => `${who} का ${paper} सहेजा गया।`,
      savedNoScan: 'तारीखें सहेजी गईं, पर स्कैन नहीं गया। स्कैन फिर से भेजें।',
      empty: 'कुछ नहीं मिला',
      emptyLead: 'बस या चालक दल जोड़ें, उनके दस्तावेज़ यहाँ दिखेंगे।',
      noAccess: 'आपको रजिस्टर की पहुँच नहीं है।',
      failed: 'यह लोड नहीं हो सका। फिर कोशिश करें।',
    },
    fleetLog: {
      lead: 'एक बस की रीडिंग, ईंधन और सर्विस। प्रविष्टियाँ बदली नहीं जातीं: सुधार नई प्रविष्टि है।',
      vehicle: 'बस',
      noVehicles: 'पहले बस जोड़ें।',
      from: 'कब से',
      to: 'कब तक',
      km: 'दूरी',
      fuel: 'ईंधन',
      cost: 'खर्च',
      perKm: 'प्रति किमी लागत',
      noDistance: 'दो रीडिंग चाहिए',
      lastReading: 'आखिरी रीडिंग',
      nextService: 'अगली सर्विस',
      noService: 'तय नहीं',
      serviceDue: 'सर्विस देय',
      add: 'प्रविष्टि जोड़ें',
      kind: 'प्रकार',
      kinds: { odometer: 'रीडिंग', fuel: 'ईंधन', service: 'सर्विस' },
      date: 'तारीख',
      odometer: 'ओडोमीटर (किमी)',
      litres: 'लीटर',
      amount: 'राशि (₹)',
      note: 'टिप्पणी',
      nextOn: 'अगली सर्विस की तारीख',
      nextKm: 'अगली सर्विस (किमी)',
      added: 'प्रविष्टि जोड़ी गई।',
      badNumber: 'संख्याएँ जाँचें: रीडिंग पूरे किलोमीटर में हो, और ईंधन में लीटर चाहिए।',
      colDate: 'तारीख',
      colKind: 'प्रकार',
      colOdometer: 'ओडोमीटर',
      colDetail: 'विवरण',
      colCost: 'राशि',
      colBy: 'किसने',
      kmValue: (km) => `${km.toLocaleString('en-IN')} किमी`,
      litresValue: (litres) => `${litres.toLocaleString('en-IN')} ली`,
      empty: 'इन तारीखों में कोई प्रविष्टि नहीं',
      emptyLead: 'रीडिंग जोड़कर शुरू करें: प्रति किमी लागत के लिए दो चाहिए।',
      failed: 'यह लोड नहीं हो सका। फिर कोशिश करें।',
    },
    requests: {
      heading: 'स्टॉप बदलने के अनुरोध',
      lead: 'अभिभावक यहाँ अनुरोध करते हैं। डेस्क की हाँ तक कुछ नहीं बदलता, और अभिभावक को दोनों ही स्थितियों में बताया जाता है।',
      waiting: (n) => (n === 0 ? 'आपके लिए कुछ लंबित नहीं है' : `${n} स्टॉप बदलाव आपकी प्रतीक्षा में`),
      all: 'सभी',
      from: 'अनुरोध कब से',
      to: 'अनुरोध कब तक',
      colPupil: 'विद्यार्थी',
      colMove: 'कहाँ से, कहाँ',
      colWhen: 'कब',
      colSeats: 'बची सीटें',
      colReason: 'क्या कहा गया',
      colStatus: 'स्थिति',
      colDays: 'दिन',
      colSession: 'यात्रा',
      colBy: 'किसने बताया',
      askedBy: (name) => `${name} का अनुरोध`,
      fromDate: 'इस तारीख से',
      everyWeek: (days) => `हर ${days}`,
      seats: (n) => (n === 0 ? 'बस भरी है' : `${n} सीटें`),
      noBus: 'रूट पर बस नहीं',
      approve: 'स्वीकार करें',
      decline: 'अस्वीकार करें',
      end: 'समाप्त करें',
      keep: 'लंबित रहने दें',
      approved: (name) => `${name} के लिए स्वीकृत। अभिभावक को सूचना जाएगी।`,
      declined: (name) => `${name} के लिए अस्वीकृत। अभिभावक कारण पढ़ेंगे।`,
      ended: (name) => `${name} अपने सामान्य स्टॉप पर लौट आए।`,
      declineHeading: (name) => `${name} का बदलाव अस्वीकार करें`,
      declineLead: 'अभिभावक इसे पढ़ेंगे, इसलिए बताएँ कि वे आगे क्या कर सकते हैं।',
      declineReason: 'कारण',
      status: { pending: 'लंबित', approved: 'स्वीकृत', rejected: 'अस्वीकृत', withdrawn: 'वापस लिया', ended: 'समाप्त' },
      session: { morning: 'सुबह', evening: 'शाम', both: 'सुबह और शाम' },
      calledOff: 'रद्द',
      emptyWaiting: 'कोई स्टॉप बदलाव लंबित नहीं',
      empty: 'इन तारीखों में कोई स्टॉप बदलाव नहीं',
      emptyLead: 'जब कोई अभिभावक ऐप से दूसरा स्टॉप माँगेगा, वह यहाँ दिखेगा।',
      notRidingHeading: 'बस से नहीं जा रहे',
      notRidingLead: 'अभिभावक के बताते ही लागू हो जाता है और चालक दल की सूची में दिखता है। स्वीकृति की ज़रूरत नहीं।',
      notRidingEmpty: 'इन दिनों सभी बस से जा रहे हैं।',
      phonedHeading: 'अभिभावक का फ़ोन आया',
      phonedPupil: 'विद्यार्थी खोजें',
      phonedFrom: 'पहला दिन',
      phonedTo: 'आखिरी दिन',
      phonedSave: 'बस से नहीं, दर्ज करें',
      phonedSaved: (name) => `${name} बस से नहीं जाएगा, दर्ज हुआ। चालक दल की सूची में दिखेगा।`,
      callOff: 'अब बस से जाएगा',
      ridingAfterAll: (name) => `${name} फिर चालक दल की सूची में है।`,
      noAccess: 'आपको परिवहन अनुरोधों की पहुँच नहीं है।',
      failed: 'यह लोड नहीं हो सका। फिर कोशिश करें।',
    },
    preTrip: {
      heading: 'यात्रा-पूर्व जाँच',
      from: 'से',
      to: 'तक',
      failedOnly: 'केवल विफल',
      colWhen: 'जाँच का समय',
      colRoute: 'मार्ग',
      colBy: 'किसने',
      colResult: 'परिणाम',
      colPhoto: 'फ़ोटो',
      openPhoto: 'खोलें',
      noPhoto: 'नहीं',
      allPassed: 'सब ठीक',
      byItem: 'हर मद का हाल',
      failedCount: (n) => `${n} विफल`,
      passedCount: (n) => `${n} ठीक`,
      empty: 'इन तारीख़ों में कोई जाँच नहीं',
      emptyLead: 'यात्रा शुरू करने से पहले दल जाँच करता है, तो वह यहाँ दिखती है।',
      emptyFailed: 'इन तारीख़ों में कुछ विफल नहीं हुआ',
      emptyFailedLead: 'विफल मद बस को नहीं रोकती। वह यहाँ आपके निर्णय के लिए आती है।',
      noAccess: 'इस भूमिका को यात्रा-पूर्व जाँच देखने की अनुमति नहीं है।',
      failed: 'यह लोड नहीं हुआ। थोड़ी देर में फिर कोशिश करें।',
      listHeading: 'आपके स्कूल की सूची',
      listPreset: 'यह शुरुआती सूची है। बदलकर सहेजें, तो दल के फ़ोन आपकी सूची पूछेंगे।',
      listOwn: 'हर यात्रा से पहले दल के फ़ोन यही पूछते हैं।',
      itemLabel: (n) => `मद ${n}`,
      remove: 'हटाएँ',
      add: 'जोड़ें',
      addLabel: 'नई मद',
      addPlaceholder: 'सीट बेल्ट',
      duplicate: 'यह मद सूची में पहले से है।',
      save: 'सूची सहेजें',
      saving: 'सहेजा जा रहा है…',
      saved: 'यात्रा-पूर्व सूची सहेज ली गई।',
    },
    emptyRoutes: 'अभी कोई मार्ग नहीं',
    emptyRoutesLead: 'एक मार्ग जोड़ें, फिर उसके स्टॉप उसी क्रम में जिसमें बस उन्हें पार करती है।',
    stats: { routes: 'मार्ग', vehicles: 'वाहन', riders: 'सवार विद्यार्थी', attention: 'ध्यान माँगते कागज़ात' },
    routes: {
      heading: 'मार्ग',
      add: 'मार्ग जोड़ें',
      code: 'कोड',
      name: 'नाम',
      vehicle: 'वाहन',
      noVehicle: 'कोई वाहन नहीं',
      driver: 'चालक',
      attendant: 'सहायक',
      unassigned: 'सौंपा नहीं गया',
      pick: 'खोलें',
      riders: (riders, capacity) => (capacity === null ? `${riders} सवार` : `${capacity} में से ${riders} सीटें`),
      full: 'भरा हुआ',
      seatsLeft: (n) => `${n} सीट बाकी`,
      warnings: { fitness_expired: 'फिटनेस प्रमाणपत्र समाप्त', licence_expired: 'चालक का लाइसेंस समाप्त' },
      added: (code) => `मार्ग ${code} जुड़ा।`,
      changed: 'मार्ग बदल गया।',
      stopsHeading: 'स्टॉप, क्रम से',
      noStops: 'इस मार्ग में अभी कोई स्टॉप नहीं।',
      addStop: 'स्टॉप जोड़ें',
      stopPlace: 'मार्ग पर स्थान',
      stopName: 'स्टॉप का नाम',
      lat: 'अक्षांश',
      lng: 'देशांतर',
      radius: 'जियोफ़ेंस त्रिज्या (मीटर)',
      pickupAt: 'सुबह चढ़ना (HH:MM)',
      dropAt: 'दोपहर उतरना (HH:MM)',
      numberEntry: 'अक्षांश और देशांतर दशमलव डिग्री में लिखें, जैसे 12.9716 और 77.6408। जियोफ़ेंस उस बिंदु के चारों ओर एक वृत्त है।',
      geofence: (m) => `${m} मी जियोफ़ेंस`,
      stopAdded: (name) => `स्टॉप ${name} जुड़ा।`,
      stopProblems: {
        name: 'स्टॉप को नाम दें।',
        seq: 'मार्ग पर स्थान 1 से 200 के बीच एक पूर्ण संख्या है।',
        lat: 'अक्षांश -90 से 90 के बीच की संख्या है।',
        lng: 'देशांतर -180 से 180 के बीच की संख्या है।',
        radius: 'त्रिज्या 20 से 1000 मीटर के बीच एक पूर्ण संख्या है।',
        time: 'समय HH:MM में लिखें, जैसे 07:10।',
      },
      crewHeading: 'वाहन और चालक दल',
      assignHeading: 'इस मार्ग पर विद्यार्थी चढ़ाएँ',
      findPupil: 'नाम या प्रवेश संख्या से विद्यार्थी खोजें',
      noPupil: 'इससे कोई विद्यार्थी नहीं मिला।',
      stopChoice: 'यहाँ चढ़ेगा',
      assign: 'सौंपें',
      assigned: (pupil, stop) => `${pupil} ${stop} पर चढ़ेगा।`,
      refused: 'सौंपा नहीं गया।',
      retired: 'बंद',
    },
    vehicles: {
      heading: 'बेड़ा',
      empty: 'अभी कोई वाहन नहीं',
      emptyLead: 'फ़िटनेस, परमिट और बीमा की तारीखों के साथ वाहन जोड़ें।',
      add: 'वाहन जोड़ें',
      registration: 'पंजीकरण संख्या',
      kind: 'प्रकार',
      kinds: { bus: 'बस', van: 'वैन', car: 'कार' },
      capacity: 'सीटें',
      seats: (n) => `${n} सीटें`,
      papers: { fitness: 'फ़िटनेस', permit: 'परमिट', insurance: 'बीमा' },
      expired: 'समाप्त',
      dueSoon: 'जल्द समाप्त',
      ok: 'मान्य',
      on: (date) => `${date} तक`,
      daysLeft: (n) => `${n} दिन बाकी`,
      daysOver: (n) => `${n} दिन पहले समाप्त`,
      attention: (n) => `${n} वाहन के कागज़ात की तारीख़ निकल चुकी है या 30 दिन में निकलने वाली है।`,
      added: (reg) => `वाहन ${reg} जुड़ा।`,
    },
    crew: {
      heading: 'चालक और सहायक',
      lead: 'किसी कर्मचारी को परिवहन में जोड़ें, फिर उसे किसी मार्ग पर चुनें। चालक के पास लाइसेंस होना चाहिए।',
      none: 'अभी किसी मार्ग पर कोई चालक दल नहीं है।',
      add: 'चालक दल जोड़ें',
      findStaff: 'नाम या कर्मचारी संख्या से खोजें',
      noStaff: 'इससे कोई कर्मचारी नहीं मिला।',
      duty: 'ज़िम्मेदारी',
      duties: { driver: 'चालक', attendant: 'सहायक' },
      licenceNo: 'लाइसेंस संख्या',
      licenceExpiresOn: 'लाइसेंस की समाप्ति',
      added: (name) => `${name} परिवहन में जुड़े।`,
      onRoute: (code) => `मार्ग ${code}`,
    },
    manifest: {
      heading: 'आज की मैनिफ़ेस्ट',
      pick: 'मार्ग',
      today: (date) => `आज, ${date}`,
      empty: 'एक मार्ग चुनें',
      emptyLead: 'मैनिफ़ेस्ट बताती है कि हर स्टॉप पर कौन चढ़ता है और आज क्या दर्ज हुआ।',
      pupils: (n) => `${n} विद्यार्थी`,
      noPupils: 'यहाँ कोई नहीं चढ़ता।',
      state: { none: 'अभी नहीं', board: 'चढ़ा', alight: 'उतरा' },
      notRiding: { morning: 'आज सुबह बस से नहीं', evening: 'आज शाम बस से नहीं', both: 'आज बस से नहीं' },
      outside: 'स्टॉप के जियोफ़ेंस के बाहर दर्ज हुआ',
      remove: 'मार्ग से हटाएँ',
      removed: (name) => `${name} इस मार्ग से हट गए।`,
    },
  },
  facilities: {
    title: 'सुविधाएँ और छात्रावास',
    lead: 'छात्रावास का बिस्तर-ग्रिड, कमरों और स्थानों पर रखरखाव के काम, और बुक किए जा सकने वाले स्थान। छात्रावास शुल्क स्कूल के अपने शुल्क प्रवाह से लिया जाता है; यहाँ कोई पैसा नहीं लिया जाता।',
    module: 'सुविधाएँ',
    hostelModule: 'छात्रावास',
    facilitiesModule: 'सुविधाएँ',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए यह लोड नहीं हो सका। कुछ नहीं बदला गया।',
    offlineWrite: 'आप ऑफ़लाइन हैं। बिस्तर देने, काम दर्ज करने और बुकिंग के लिए कनेक्शन चाहिए।',
    failed: 'यह लोड नहीं हो सका। कुछ नहीं बदला गया।',
    readOnly: 'आप इसे पढ़ सकते हैं, बदल नहीं सकते। बदलाव के लिए लिखने की अनुमति चाहिए।',
    actionFailed: 'यह नहीं हो पाया। कुछ नहीं बदला गया।',
    cancel: 'रद्द करें',
    close: 'बंद करें',
    saving: 'सहेज रहे हैं…',
    campus: 'परिसर',
    tabs: { hostel: 'छात्रावास', maintenance: 'रखरखाव', spaces: 'स्थान' },
    hostel: {
      empty: 'छात्रावास में अभी कोई ब्लॉक नहीं है।',
      emptyLead: 'ब्लॉक, कमरे और बिस्तर छात्रावास स्टाफ़ यहीं जोड़ते हैं; वे ग्रिड के रूप में दिखेंगे।',
      childSafety: 'कौन किस बिस्तर पर है, यह केवल अपने परिसर के छात्रावास स्टाफ़ को दिखता है।',
      stats: { beds: 'बिस्तर', occupied: 'भरे', free: 'खाली', maintenance: 'मरम्मत में' },
      legend: { occupied: 'भरा', free: 'खाली', maintenance: 'मरम्मत में', retired: 'हटाया गया' },
      blockKind: { boys: 'लड़कों का ब्लॉक', girls: 'लड़कियों का ब्लॉक', mixed: 'मिश्रित ब्लॉक' },
      room: (label) => `कमरा ${label}`,
      floor: (floor) => (floor === 0 ? 'भूतल' : `मंज़िल ${floor}`),
      inMaintenance: 'मरम्मत के लिए बंद',
      noRooms: 'इस ब्लॉक में अभी कोई कमरा नहीं है।',
      bedAria: (bed, state, who) => (who ? `बिस्तर ${bed}, ${state}, ${who}` : `बिस्तर ${bed}, ${state}`),
      pickHint: 'बिस्तर देने या उसमें कौन है यह देखने के लिए बिस्तर पर टैप करें।',
      pickHintRead: 'बिस्तर में कौन है यह देखने के लिए बिस्तर पर टैप करें।',
      roomClosed: 'एक खुले रखरखाव कार्य ने यह कमरा बंद कर रखा है। इसके बिस्तर फिर से देने के लिए कार्य बंद करें।',
      addBlock: 'ब्लॉक जोड़ें',
      blockName: 'ब्लॉक का नाम',
      blockKindLabel: 'किनके लिए',
      saveBlock: 'ब्लॉक जोड़ें',
      blockAdded: (name) => `${name} जोड़ा गया।`,
      addRoom: 'कमरा जोड़ें',
      roomLabel: 'कमरा',
      floorLabel: 'मंज़िल',
      bedsLabel: 'बिस्तर',
      saveRoom: 'कमरा जोड़ें',
      roomAdded: (label) => `कमरा ${label} जोड़ा गया।`,
      allotLead: (kind) => `${kind}। केवल वही नामांकित विद्यार्थी दिखते हैं जिनके पास कोई बिस्तर नहीं है।`,
      pupilLabel: 'विद्यार्थी',
      pupilPlaceholder: 'नाम या प्रवेश संख्या',
      searching: 'खोज रहे हैं…',
      noPupils: 'बिना बिस्तर वाला कोई विद्यार्थी नहीं मिला।',
      wrongBlock: 'इस ब्लॉक के लिए उपयुक्त नहीं',
      confirmAllot: 'यह बिस्तर दें',
      allotting: 'दे रहे हैं…',
      allotted: (name, bed) => `${name} को ${bed} दिया गया।`,
      since: (day) => `${day} से इस बिस्तर में।`,
      vacate: 'यह बिस्तर खाली करें',
      vacateAsk: (name) => `${name} को आज से इस बिस्तर से हटाएँ?`,
      vacateNote: 'कारण (वैकल्पिक)',
      confirmVacate: 'खाली करें',
      vacating: 'खाली कर रहे हैं…',
      keep: 'रहने दें',
      vacated: (name) => `${name} ने बिस्तर खाली किया।`,
    },
    maintenance: {
      empty: 'अभी रिपोर्ट करने लायक कोई कार्य, कमरा या स्थान नहीं है।',
      emptyLead: 'पहले छात्रावास के कमरे और स्थान जोड़ें; उन पर दर्ज कार्य यहाँ सूचीबद्ध होंगे।',
      heading: 'रखरखाव के कार्य',
      stats: { open: 'खुले कार्य', urgent: 'अत्यावश्यक', closedRooms: 'मरम्मत के लिए बंद कमरे' },
      filters: { active: 'खुले', closed: 'बंद', all: 'सभी' },
      noTickets: 'इस फ़िल्टर से कोई कार्य नहीं मिला।',
      priority: { low: 'कम', normal: 'सामान्य', urgent: 'अत्यावश्यक' },
      status: { open: 'खुला', assigned: 'सौंपा गया', closed: 'बंद' },
      closesRoom: 'कमरा बंद',
      assignedTo: (name) => `${name} के पास`,
      resolution: (text) => `किया गया: ${text}`,
      raise: 'कार्य दर्ज करें',
      target: 'कमरा या स्थान',
      pickTarget: 'जगह चुनें…',
      roomsGroup: 'छात्रावास के कमरे',
      spacesGroup: 'स्थान',
      priorityLabel: 'प्राथमिकता',
      titleLabel: 'क्या ख़राब है',
      detailLabel: 'और ब्योरा (वैकल्पिक)',
      closesRoomLabel: 'कार्य पूरा होने तक यह कमरा बंद रखें',
      saveTicket: 'कार्य दर्ज करें',
      raising: 'दर्ज कर रहे हैं…',
      raised: (title) => `कार्य दर्ज हुआ: ${title}।`,
      assign: 'सौंपें',
      staffLabel: 'किसे सौंपें',
      staffPlaceholder: 'नाम या कर्मचारी संख्या',
      noStaff: 'इस परिसर में कोई कर्मचारी नहीं मिला।',
      confirmAssign: 'कार्य सौंपें',
      assigning: 'सौंप रहे हैं…',
      assigned: (name) => `कार्य ${name} को सौंपा गया।`,
      closeJob: 'कार्य बंद करें',
      resolutionLabel: 'क्या किया गया',
      confirmClose: 'कार्य बंद करें',
      closing: 'बंद कर रहे हैं…',
      closed: (title) => `बंद हुआ: ${title}।`,
    },
    spaces: {
      empty: 'अभी कोई स्थान नहीं जोड़ा गया है।',
      emptyLead: 'बुक किए जा सकने वाले हॉल, प्रयोगशालाएँ और मैदान यहाँ दिखेंगे।',
      heading: 'स्थान',
      upcoming: (count) => (count === 1 ? '1 बुकिंग आगे' : `${count} बुकिंग आगे`),
      capacity: (count) => `क्षमता ${count}`,
      notBookable: 'बुक नहीं हो सकता',
      bookingsHeading: 'आगामी बुकिंग',
      noBookings: 'कुछ भी बुक नहीं है।',
      addSpace: 'स्थान जोड़ें',
      spaceName: 'नाम',
      kindLabel: 'प्रकार (हॉल, प्रयोगशाला…)',
      capacityLabel: 'क्षमता',
      bookableLabel: 'बुकिंग के लिए खुला',
      saveSpace: 'स्थान जोड़ें',
      spaceAdded: (name) => `${name} जोड़ा गया।`,
      book: 'स्थान बुक करें',
      spaceLabel: 'स्थान',
      dateLabel: 'तारीख़',
      startLabel: 'से',
      endLabel: 'तक',
      purposeLabel: 'किसलिए',
      badTimes: 'बुकिंग शुरू होने के बाद ख़त्म होनी चाहिए।',
      confirmBook: 'बुक करें',
      booking: 'बुक कर रहे हैं…',
      booked: (space) => `${space} बुक हो गया।`,
      cancelBooking: 'रद्द करें',
      cancelling: 'रद्द कर रहे हैं…',
      cancelled: (space) => `${space} की बुकिंग रद्द हुई।`,
    },
  },
  calendarsUi: {
    pickDate: 'तारीख़ चुनें',
    clearDate: 'तारीख़ हटाएँ',
    dayPanel: 'इस दिन',
    pickDay: 'किसी दिन को चुनें, उस दिन का ब्योरा दिखेगा।',
    nothingOnDay: 'इस दिन कुछ नहीं है।',
    addOnDay: 'इस दिन कुछ जोड़ें',
    legend: { event: 'कार्यक्रम', holiday: 'छुट्टी', closure: 'बंदी', exam: 'परीक्षा का दिन' },
    daysOff: 'अवकाश',
    forWhom: (who) => `${who} के लिए`,
    moreChips: (n) => `+${n} और`,
    tt: {
      allSectionsHint: 'सभी अनुभाग दिख रहे हैं। हर पाठ देखने के लिए अनुभाग या शिक्षक चुनें।',
      drillDown: (label) => `${label} खोलें`,
      lessonsInCell: (n) => `${n} पाठ`,
      statLessons: 'प्रति सप्ताह पाठ',
      statSections: 'अनुभाग',
      statTeachers: 'शिक्षक',
      statGaps: 'बिना शिक्षक के पाठ',
      sectionsNote: 'जिनके पाठ इस समय-सारणी में हैं',
      teachersNote: 'जो इस समय-सारणी में पढ़ाते हैं',
      gapsNote: 'जिनमें शिक्षक तय करना है',
      lessonsNote: 'दिख रहे सप्ताह में',
      subjectLegend: 'विषय',
    },
  },
  events: {
    title: 'विद्यालय कैलेंडर',
    lead: 'हर परिसर की छुट्टियाँ, बंदी, परीक्षा के दिन और कार्यक्रम, एक ही कैलेंडर पर। छुट्टी या बंदी वाला दिन उपस्थिति के लिए अवकाश होता है। कार्यक्रम पहले मसौदा होता है जिसे केवल स्टाफ़ देखता है; प्रकाशित करने पर वह अभिभावक और विद्यार्थी ऐप में पहुँचता है।',
    module: 'कार्यक्रम',
    refresh: 'ताज़ा करें',
    offline: 'आप ऑफ़लाइन हैं, इसलिए कार्यक्रम लोड नहीं हो सके। कुछ भी नहीं बदला।',
    offlineWrite: 'आप ऑफ़लाइन हैं। ऑनलाइन होने पर ही कार्यक्रम बदले जा सकेंगे।',
    failed: 'कार्यक्रम लोड नहीं हो सके। कुछ भी नहीं बदला।',
    readOnly: 'आप कार्यक्रम पढ़ सकते हैं, बदल नहीं सकते। बदलने के लिए उस श्रोता-समूह पर कार्यक्रम में लिखने का अधिकार चाहिए।',
    empty: 'अभी कोई कार्यक्रम नहीं',
    emptyLead: 'खेल दिवस, अभिभावक बैठकें और भ्रमण, मसौदा बनते ही आपके परिसरों के यहाँ दिखेंगे।',
    campus: 'परिसर',
    allCampuses: 'सभी परिसर',
    previousMonth: 'पिछला महीना',
    nextMonth: 'अगला महीना',
    thisMonth: 'यह महीना',
    weekdays: ['सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि', 'रवि'],
    gridLabel: 'महीने का ग्रिड',
    moreOnDay: (n) => `+${n} और`,
    newEvent: 'नया कार्यक्रम',
    addHoliday: 'छुट्टी या बंदी जोड़ें',
    eventsHidden: 'छुट्टियाँ, बंदी और परीक्षा के दिन दिख रहे हैं। कार्यक्रम नहीं: उन्हें देखने के लिए कार्यक्रम की पहुँच चाहिए।',
    tally: { published: 'प्रकाशित', draft: 'मसौदे', cancelled: 'रद्द', holidays: 'अवकाश के दिन' },
    status: { draft: 'मसौदा', published: 'प्रकाशित', cancelled: 'रद्द' },
    agenda: 'इस महीने',
    noneThisMonth: 'इस महीने कैलेंडर में कुछ नहीं है।',
    closedDay: 'विद्यालय बंद',
    holidayKinds: { holiday: 'छुट्टी', non_working: 'बंदी', exam: 'परीक्षा का दिन', event: 'कार्यक्रम' },
    allDay: 'पूरा दिन',
    wholeCampus: 'पूरा परिसर',
    audience: { campus: 'पूरा परिसर', class: 'एक कक्षा', section: 'एक अनुभाग' },
    audienceFor: (who) => `${who} के लिए`,
    locationAt: (where) => `स्थान: ${where}`,
    dateRange: (from, to) => `${from} से ${to}`,
    form: {
      newTitle: 'नया कार्यक्रम',
      editTitle: 'कार्यक्रम बदलें',
      eventTitle: 'शीर्षक',
      description: 'विवरण',
      location: 'कहाँ',
      campus: 'परिसर',
      startsOn: 'पहला दिन',
      endsOn: 'आख़िरी दिन',
      endsHint: 'एक ही दिन हो तो खाली छोड़ें।',
      startsAt: 'शुरू',
      endsAt: 'समाप्त',
      timesHint: 'पूरे दिन के कार्यक्रम के लिए दोनों खाली छोड़ें।',
      audience: 'किसके लिए है',
      classLabel: 'कक्षा',
      sectionLabel: 'अनुभाग',
      pickClass: 'कक्षा चुनें',
      pickSection: 'अनुभाग चुनें',
      noClasses: 'कक्षाओं की सूची नहीं मिल सकी, इसलिए केवल पूरा परिसर चुना जा सकता है।',
      createDraft: 'मसौदे के रूप में सहेजें',
      save: 'बदलाव सहेजें',
      saving: 'सहेजा जा रहा है…',
      cancel: 'बंद करें',
      saveFailed: 'कार्यक्रम सहेजा नहीं गया। कुछ भी नहीं बदला।',
    },
    holidayForm: {
      title: 'छुट्टी, बंदी या परीक्षा का दिन जोड़ें',
      lead: 'छुट्टी या बंदी वाला दिन उपस्थिति के लिए अवकाश होता है। हर प्रविष्टि एक परिसर के लिए: पूरे विद्यालय के लिए हर परिसर में जोड़ें।',
      kind: 'प्रकार',
      name: 'शीर्षक',
      add: 'कैलेंडर में जोड़ें',
      adding: 'जोड़ा जा रहा है…',
      added: (title) => `“${title}” विद्यालय कैलेंडर में है।`,
      failed: 'छुट्टी जोड़ी नहीं गई। कुछ भी नहीं बदला।',
      editTitle: 'यह प्रविष्टि बदलें',
      editLead: 'प्रकार, नाम या दिन बदलें। अभिभावक और स्टाफ़ को बदलाव कैलेंडर पर दिखेगा।',
      save: 'बदलाव सहेजें',
      saving: 'सहेजा जा रहा है…',
      saved: (title) => `“${title}” सहेज लिया।`,
      saveFailed: 'प्रविष्टि सहेजी नहीं गई। कुछ भी नहीं बदला।',
      editLabel: (title) => `${title} बदलें`,
      removeLabel: (title) => `${title} हटाएँ`,
      removeTitle: 'कैलेंडर से हटाएँ',
      removeAsk: (title) => `“${title}” को कैलेंडर से हटाएँ? अगर इससे विद्यालय बंद था, तो वे दिन फिर से विद्यालय के दिन हो जाएँगे।`,
      remove: 'हटाएँ',
      removing: 'हटाया जा रहा है…',
      removeKeep: 'रहने दें',
      removed: (title) => `“${title}” कैलेंडर से हट गया।`,
      removeFailed: 'प्रविष्टि हटाई नहीं गई। कुछ भी नहीं बदला।',
    },
    edit: 'बदलें',
    publish: 'प्रकाशित करें',
    publishing: 'प्रकाशित हो रहा है…',
    publishAsk: (title, who) => `“${title}” को ${who} के लिए प्रकाशित करें?`,
    publishNote: 'यह उनके अभिभावक और विद्यार्थी ऐप में दिखेगा, और उन्हें अपनी सूचना-सेटिंग के अनुसार सूचित किया जाएगा।',
    publishConfirm: 'अभी प्रकाशित करें',
    keep: 'रहने दें',
    published: (title) => `“${title}” प्रकाशित हो गया।`,
    cancelEvent: 'कार्यक्रम रद्द करें',
    cancelAsk: (title, published) =>
      published
        ? `“${title}” रद्द करें? यह सबके ऐप से हट जाएगा और उन्हें बताया जाएगा।`
        : `मसौदा “${title}” हटाएँ?`,
    cancelReason: 'कारण, जिन्हें बताया गया उन्हें दिखेगा',
    cancelConfirm: 'कार्यक्रम रद्द करें',
    cancelling: 'रद्द किया जा रहा है…',
    cancelledDone: (title) => `“${title}” रद्द हो गया।`,
    calledOff: (reason) => `रद्द: ${reason}`,
    saved: (title) => `“${title}” सहेज लिया।`,
    actionFailed: 'यह नहीं हो सका। कुछ भी नहीं बदला।',
    problems: {
      title: 'कार्यक्रम को शीर्षक दें।',
      campus: 'परिसर चुनें।',
      start: 'पहला दिन चुनें।',
      end: 'आख़िरी दिन कैलेंडर का कोई दिन नहीं है।',
      order: 'आख़िरी दिन पहले दिन से पहले है।',
      span: 'एक कार्यक्रम एक साल से कम का होता है।',
      times: 'शुरू और समाप्त का समय दोनों दें, या कोई नहीं।',
      timeOrder: 'कार्यक्रम शुरू होने से पहले समाप्त हो रहा है।',
      audience: 'चुनें कि कौन-सी कक्षा या अनुभाग के लिए है।',
    },
  },
  calendar: {
    title: 'विद्यालय कैलेंडर',
    lead: 'हर परिसर की छुट्टियाँ, बंदी, परीक्षा के दिन और कार्यक्रम। सहेजते ही ऐप में दिखते हैं; छुट्टी या बंदी वाला दिन अवकाश गिना जाता है, ऐसा रजिस्टर नहीं जो किसी ने भरा ही नहीं।',
    module: 'उपस्थिति',
    campus: 'परिसर',
    allCampuses: 'सभी परिसर',
    kinds: { holiday: 'छुट्टी', non_working: 'बंदी', exam: 'परीक्षा का दिन', event: 'कार्यक्रम' },
    closed: 'विद्यालय बंद',
    open: 'विद्यालय खुला',
    range: (from, to) => `${from} से ${to}`,
    days: (n) => `${n} दिन`,
    addTitle: 'कैलेंडर में जोड़ें',
    addLead: 'हर प्रविष्टि एक परिसर के लिए है। पूरे विद्यालय की छुट्टी हर परिसर में अलग से जोड़ें।',
    kind: 'प्रकार',
    entryTitle: 'शीर्षक',
    note: 'टिप्पणी',
    startsOn: 'पहला दिन',
    endsOn: 'आख़िरी दिन',
    endsHint: 'एक ही दिन हो तो खाली छोड़ें।',
    add: 'प्रविष्टि जोड़ें',
    save: 'बदलाव सहेजें',
    saving: 'सहेजा जा रहा है…',
    saved: 'सहेज लिया।',
    cancel: 'रद्द करें',
    edit: 'बदलें',
    remove: 'हटाएँ',
    removing: 'हटाया जा रहा है…',
    removeAsk: (title) => `“${title}” को कैलेंडर से हटाएँ?`,
    removeKeep: 'रहने दें',
    readOnly: 'आप कैलेंडर पढ़ सकते हैं, बदल नहीं सकते। बदलने के लिए पूरे परिसर पर उपस्थिति में लिखने का अधिकार चाहिए।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए कैलेंडर लोड नहीं हो सका।',
    offlineWrite: 'आप ऑफ़लाइन हैं। ऑनलाइन होने पर ही कैलेंडर बदला जा सकेगा।',
    failed: 'कैलेंडर लोड नहीं हो सका।',
    saveFailed: 'प्रविष्टि सहेजी नहीं गई। कुछ भी नहीं बदला।',
    removeFailed: 'प्रविष्टि हटाई नहीं गई। कुछ भी नहीं बदला।',
    empty: 'कैलेंडर में अभी कुछ नहीं है।',
    emptyLead: 'आपके परिसरों की छुट्टियाँ, बंदी, परीक्षा के दिन और कार्यक्रम यहाँ दिखेंगे।',
    refresh: 'ताज़ा करें',
    filteredEmpty: 'इस परिसर के कैलेंडर में कुछ नहीं है।',
    problems: {
      title: 'प्रविष्टि को एक शीर्षक दें।',
      start: 'पहला दिन चुनें।',
      end: 'आख़िरी दिन कैलेंडर का कोई दिन नहीं है।',
      order: 'आख़िरी दिन पहले दिन से पहले है।',
      span: 'एक प्रविष्टि एक साल से कम की होनी चाहिए।',
    },
  },
  timetable: {
    title: 'समय-सारणी',
    lead: 'हर परिसर का सप्ताह: दिन का हर पीरियड और उसमें हर कक्षा। जिस कक्षा में शिक्षक नहीं है वह खाली स्थान है, और छिपाया नहीं जाता, दिखाया जाता है।',
    module: 'विद्यार्थी अभिलेख',
    campus: 'परिसर',
    section: 'अनुभाग',
    allSections: 'सभी अनुभाग',
    teacher: 'शिक्षक',
    allTeachers: 'सभी शिक्षक',
    gridTitle: 'सप्ताह',
    gridLead: 'पंक्तियाँ घंटी की सारणी हैं; स्तंभ वे दिन हैं जब परिसर खुलता है, कैलेंडर के अनुसार।',
    lessons: (n) => `${n} कक्षाएँ`,
    gaps: (n) => `${n} खाली स्थान`,
    gapBadge: 'खाली',
    breakRow: 'पढ़ाई का पीरियड नहीं',
    free: 'खाली',
    gapsTitle: 'खाली स्थान',
    gapsLead: 'वे कक्षाएँ जिन्हें पढ़ाने के लिए कोई नियुक्त नहीं है।',
    noGaps: 'कोई खाली स्थान नहीं। हर कक्षा का शिक्षक है।',
    gapRow: (section, subject, day, period) => `${section} · ${subject} · ${day}, ${period}`,
    noSubject: 'कोई विषय नहीं',
    coversTitle: 'विकल्पी शिक्षक',
    coversLead: 'वे कक्षाएँ जिन्हें एक दिन कोई और लेगा। शिक्षक की छुट्टी स्वीकार होने पर खुली रह गई कक्षाएँ यहाँ आ जाती हैं।',
    coversDate: 'दिन',
    noCovers: 'इस दिन किसी विकल्प की ज़रूरत नहीं है।',
    coverBadDate: 'ऐसा दिन चुनें जो कैलेंडर में हो।',
    coverOf: (absent) => `${absent} की जगह`,
    status: { unassigned: 'विकल्प चाहिए', assigned: 'विकल्प तय', cancelled: 'रद्द' },
    coveredBy: (name) => `${name} लेंगे`,
    findCover: 'विकल्प खोजें',
    hideCover: 'सूची छिपाएँ',
    ranking: 'खाली शिक्षक खोजे जा रहे हैं…',
    rankedNote: 'विषय की समानता और मौजूदा भार के क्रम में, सारणी और छुट्टी रजिस्टर से। ये सुझाव हैं: आपके चुनने तक कुछ तय नहीं होता।',
    noCandidates: 'इस कक्षा के लिए कोई खाली और उपलब्ध नहीं है।',
    rankFailed: 'सूची नहीं खुल सकी।',
    fit: { subject: 'यही विषय पढ़ाते हैं', section: 'इसी कक्षा को पढ़ाते हैं', none: 'अन्य विषय' },
    load: (weekly, covers) => `सप्ताह में ${weekly} कक्षाएँ, इस सप्ताह ${covers} विकल्प`,
    assign: 'तय करें',
    assigning: 'तय किया जा रहा है…',
    cancelCover: 'यह विकल्प रद्द करें',
    cancelling: 'रद्द किया जा रहा है…',
    coverFailed: 'विकल्प बदला नहीं जा सका।',
    resolveTitle: 'सप्ताह फिर से बनवाएँ',
    resolveLead: 'सॉल्वर से ऐसा सप्ताह माँगता है जिसमें कोई टकराव न हो और हर कक्षा बनी रहे। यह केवल प्रस्ताव देता है: सारणी तभी बदलती है जब आप प्रस्ताव को अपने नाम से लागू करें।',
    resolve: 'नया सप्ताह प्रस्तावित करें',
    resolving: 'हल किया जा रहा है…',
    outcome: { optimal: 'सबसे संतुलित सप्ताह मिला', feasible: 'समय-सीमा में मान्य सप्ताह मिला' },
    summary: (lessons, moved, gaps) => `${lessons} कक्षाएँ, ${moved} नई जगह पर, ${gaps} बिना शिक्षक`,
    unchanged: 'यह सप्ताह सारणी जैसा ही है।',
    commit: 'यह सप्ताह लागू करें',
    committing: 'लागू किया जा रहा है…',
    discard: 'छोड़ दें',
    discarding: 'छोड़ा जा रहा है…',
    notYet: 'अभी नहीं',
    commitAsk: 'इसे समय-सारणी बना दें? यह इसके अनुभागों की कक्षाओं की जगह ले लेगा।',
    committed: 'प्रस्तावित सप्ताह अब समय-सारणी है।',
    discarded: 'प्रस्ताव छोड़ दिया गया।',
    waiting: 'निर्णय की प्रतीक्षा में प्रस्ताव',
    infeasible: 'कोई सप्ताह सभी नियम पूरे नहीं करता। ये नियम टकराते हैं:',
    timeout: 'सॉल्वर को समय में कोई सप्ताह नहीं मिला। ये नियम टकरा सकते हैं:',
    solverDown: 'सॉल्वर जवाब नहीं दे रहा। थोड़ी देर में फिर कोशिश करें।',
    conflicts: 'टकराते नियम',
    resolveFailed: 'प्रस्ताव नहीं बन सका।',
    readOnly: 'आप समय-सारणी पढ़ सकते हैं, बदल नहीं सकते। उसे बदलने, फिर से बनवाने और विकल्प तय करने के लिए भूमिकाएँ और लेखा में लिखने की अनुमति चाहिए।',
    noCoverAccess: 'विकल्प खोजने के लिए भूमिकाएँ और लेखा पढ़ने की अनुमति चाहिए।',
    offline: 'आप ऑफ़लाइन हैं, इसलिए समय-सारणी नहीं खुल सकी।',
    offlineWrite: 'आप ऑफ़लाइन हैं। विकल्प और सप्ताह में बदलाव ऑनलाइन लौटने पर हो सकेंगे।',
    failed: 'समय-सारणी नहीं खुल सकी।',
    empty: 'इस परिसर की समय-सारणी में अभी कोई कक्षा नहीं है।',
    emptyLead: 'कक्षाएँ लिखने की अनुमति वाला व्यक्ति जोड़ता है, या हल किया हुआ सप्ताह लागू करने से आती हैं।',
    refresh: 'ताज़ा करें',
  },
  timetableCreator: {
    title: 'समय-सारणी बनाएँ',
    lead: 'पाँच चरण: स्कूल का दिन बनाइए, बताइए कि हर कक्षा कौन-सा विषय कितनी बार पढ़ती है, कौन क्या और कितना पढ़ा सकता है, फिर सॉल्वर सप्ताह बनाता है। प्रकाशित करने तक कुछ नहीं बदलता।',
    open: 'समय-सारणी बनाएँ',
    back: 'समय-सारणी पर लौटें',
    steps: { day: 'स्कूल का दिन', curriculum: 'कक्षा के विषय', teachers: 'शिक्षक', generate: 'बनाएँ', review: 'देखें और प्रकाशित करें' },
    stepOf: (n, of) => `चरण ${n} / ${of}`,
    next: 'आगे',
    previous: 'पीछे',
    saving: 'सहेजा जा रहा है…',
    saved: 'सहेजा गया',
    failed: 'यह सहेजा नहीं गया। कुछ नहीं बदला।',
    offline: 'आप ऑफ़लाइन हैं। सहेजने और हल करने के लिए सर्वर चाहिए।',
    readOnly: 'आप देख सकते हैं, पर समय-सारणी बदलने के लिए प्रशासन में लिखने की अनुमति चाहिए।',
    module: 'समय-सारणी',
    dayTitle: 'स्कूल का दिन',
    dayLead: 'दिन कब शुरू होता है, कितने पीरियड और कितने लंबे, और ब्रेक कहाँ आते हैं। हर घंटी का समय अपने आप बनता है; लागू करने से पहले पूरा दिन दिखता है।',
    startsAt: 'दिन शुरू',
    periods: 'पढ़ाई के पीरियड',
    periodMinutes: 'एक पीरियड के मिनट',
    periodName: (n) => `पीरियड ${n}`,
    breaksTitle: 'ब्रेक',
    addBreak: 'ब्रेक जोड़ें',
    breakAfter: 'इस पीरियड के बाद',
    breakMinutes: 'मिनट',
    breakName: 'नाम',
    breakDefault: 'ब्रेक',
    removeBreak: 'हटाएँ',
    preview: 'दिन',
    campus: 'परिसर',
    dropLessons: (n) => `इस दिन में जो पीरियड नहीं रहेंगे, उनमें ${n} कक्षाएँ हैं। आगे बढ़ने पर वे नया सप्ताह बनाने से पहले ही हट जाएँगी।`,
    dropLessonsAction: (n) => `${n} कक्षाएँ हटाकर यह दिन लागू करें`,
    applyDay: 'यह दिन लागू करें',
    dayApplied: 'दिन सहेजा गया। कक्षाएँ अपने पीरियड पर रहती हैं।',
    dayTooLong: 'यह दिन आधी रात के बाद तक चलता है। कम पीरियड, छोटे पीरियड या जल्दी शुरुआत रखें।',
    dayStats: { teaching: 'पढ़ाई के पीरियड', breaks: 'ब्रेक', ends: 'दिन समाप्त', week: 'सप्ताह में पीरियड' },
    weekSlots: (perDay, days) => `${perDay} प्रतिदिन × ${days} दिन`,
    workingDays: (days) => `स्कूल कैलेंडर से कार्यदिवस: ${days}`,
    curriculumTitle: 'कक्षा के विषय',
    notTaken: (k, s) => `${k} में ${s} नहीं पढ़ाया जाता। पीरियड देने के लिए अकादमिक सेटिंग्स में इस कक्षा के लिए इसे चुनें।`,
    curriculumLead: 'हर कक्षा हर विषय के सप्ताह में कितने पीरियड लेती है। हर सेक्शन अपनी कक्षा जैसा चलता है, जब तक आप उसे सेक्शन से अलग न करें। सप्ताह से ज़्यादा माँगने पर कक्षा लाल हो जाती है। केवल अकादमिक सेटिंग्स में कक्षा के लिए चुने गए विषयों को ही पीरियड दिए जा सकते हैं।',
    classCol: 'कक्षा',
    sectionsOf: (n) => `${n} सेक्शन`,
    total: 'कुल',
    fits: (n, cap) => `${cap} में से ${n}`,
    over: (n, cap) => `${cap} में से ${n}: बहुत ज़्यादा`,
    saveClass: 'कक्षा सहेजें',
    sectionsDiffer: (n) => `${n} सेक्शन अलग`,
    sectionsButton: 'सेक्शन',
    sectionsTitle: (k) => `${k}: सेक्शन के अनुसार विषय और पीरियड`,
    sectionsLead: 'जो विषय सेक्शन नहीं पढ़ता उसका निशान हटाएँ, या सप्ताह के अपने पीरियड लिखें। खाली खाना कक्षा जैसा रहता है।',
    sectionCol: 'सेक्शन',
    takesLabel: (sec, sub) => `${sec} में ${sub} पढ़ाया जाता है`,
    differsFromClass: 'कक्षा से अलग',
    sameAsClassAll: 'सभी कक्षा जैसे',
    saveSections: 'सेक्शन सहेजें',
    closeDialog: 'बंद करें',
    askTitle: (k) => `${k} को उसके सेक्शन के लिए सहेजें?`,
    askLead: (n) => `${n} सेक्शन के बदले गए विषयों के अपने पीरियड या विषय हैं। कक्षा की संख्या सभी सेक्शन पर लगाएँ, या सेक्शन जैसे हैं वैसे रखें?`,
    applyToAll: 'सभी सेक्शन पर लगाएँ',
    keepOwn: 'सेक्शन के अपने रखें',
    noClasses: 'इस साल इस परिसर में कोई कक्षा नहीं है। पहले शैक्षणिक सेटिंग्स में जोड़ें।',
    teachersTitle: 'शिक्षक',
    teachersLead: 'हर शिक्षक कौन-से विषय ले सकता है, और अधिकतम कितने पीरियड: सप्ताह में, दिन में, और बिना खाली पीरियड के लगातार। खाली छोड़ें तो कोई सीमा नहीं।',
    subjects: 'पढ़ा सकते हैं',
    perWeek: 'सप्ताह में',
    perDay: 'दिन में',
    inARow: 'लगातार',
    noCap: 'कोई सीमा नहीं',
    load: (planned, cap) => (cap === null ? `${planned} योजना में` : `${cap} में से ${planned} योजना में`),
    saveTeacher: 'सहेजें',
    noTeachers: 'इस परिसर में अभी कोई शिक्षक नहीं। पहले स्टाफ़ जोड़ें।',
    showStaff: (n) => `${n} अन्य स्टाफ़ दिखाएँ`,
    hideStaff: 'केवल शिक्षण स्टाफ़',
    balanceTitle: 'क्या सप्ताह के लिए शिक्षक पूरे हैं?',
    balanceLead: 'हर विषय को सभी सेक्शन में कितने पीरियड चाहिए, और उसके शिक्षक अपनी सीमा में अधिकतम कितने दे सकते हैं।',
    balance: (need, supply) => `चाहिए ${need} · शिक्षक दे सकते हैं ${supply}`,
    uncovered: (classes) => `इसे पढ़ाने वाला कोई शिक्षक इन कक्षाओं में नहीं: ${classes}`,
    takesClasses: 'ये कक्षाएँ पढ़ाते हैं',
    allClasses: 'सभी कक्षाएँ',
    classesButton: 'कक्षाएँ',
    classesTitle: (teacher) => `${teacher} की कक्षाएँ`,
    classesLead: 'वे कक्षाएँ चुनें जो इस शिक्षक को टाइमटेबल में दी जाएँ। दूसरी कक्षा पर Shift दबाकर क्लिक करें तो बीच की सब कक्षाएँ चुनी या हटाई जाती हैं। शिक्षक के सहेजें के साथ सहेजा जाता है।',
    anyClass: 'कोई सीमा नहीं: कोई भी कक्षा दी जा सकती है।',
    classCount: (n) => `${n} कक्षाएँ चुनी गईं`,
    selectAll: 'सभी चुनें',
    clear: 'हटाएँ',
    cancel: 'रद्द करें',
    applyClasses: 'ये कक्षाएँ रखें',
    short: 'कम',
    enough: 'पर्याप्त',
    generateTitle: 'सप्ताह बनाएँ',
    generateLead: 'हर सेक्शन के विषय को शिक्षक मिलता है: सबसे कठिन पहले, सीमा में सबसे ज़्यादा जगह वाले योग्य शिक्षक को। फिर सॉल्वर हर कक्षा ऐसे रखता है कि कोई कक्षा, शिक्षक या कमरा एक समय दो जगह न हो।',
    planStats: { lessons: 'कक्षाएँ', periods: 'सप्ताह में पीरियड', teachers: 'शिक्षक लगे', unstaffed: 'बिना शिक्षक' },
    unstaffedTitle: 'इन्हें अभी कोई नहीं ले सकता',
    unstaffedRow: (section, subject, periods) => `${section} · ${subject} · सप्ताह में ${periods}`,
    generate: 'बनाएँ',
    generating: 'हल हो रहा है…',
    nothingToPlan: 'अभी योजना के लिए कुछ नहीं: पहले कक्षाओं को सप्ताह के पीरियड दें।',
    infeasible: 'कोई सप्ताह इन सभी नियमों पर एक साथ नहीं बैठता।',
    timeout: 'सप्ताह मिलने से पहले सॉल्वर का समय खत्म हो गया। कम नियमों के साथ या फिर से बनाएँ।',
    reviewTitle: 'सप्ताह देखें',
    reviewLead: 'हर विषय का अपना रंग है। किसी कक्षा या शिक्षक के रूप में देखें, फिर प्रकाशित करें। प्रकाशित करने से मौजूदा सप्ताह बदल जाता है।',
    outcome: { optimal: 'सबसे अच्छा संतुलन', feasible: 'सही सप्ताह, संतुलन सबसे अच्छा सिद्ध नहीं' },
    solvedIn: (ms) => `${(ms / 1000).toFixed(1)} सेकंड में हल`,
    byClass: 'कक्षा अनुसार',
    byTeacher: 'शिक्षक अनुसार',
    pickSection: 'सेक्शन',
    pickTeacher: 'शिक्षक',
    free: 'खाली',
    gap: 'शिक्षक नहीं',
    breakBand: 'ब्रेक',
    publish: 'यह सप्ताह प्रकाशित करें',
    publishing: 'प्रकाशित हो रहा है…',
    discard: 'रद्द करें',
    published: 'प्रकाशित। अब यही स्कूल की समय-सारणी है।',
    legend: 'विषय',
  },
  authoring: {
    title: 'पाठ्यक्रम बनाएँ',
    lead: 'अनुभागों और पाठों से पाठ्यक्रम बनाएँ, पाठों को समीक्षा के लिए भेजें, मूल्य तय करें और प्रकाशित करें',
    module: 'पाठ्यक्रम निर्माण',
    listTitle: 'आपके पाठ्यक्रम',
    newCourse: 'नया पाठ्यक्रम',
    learnersLink: 'विद्यार्थी और चर्चा',
    editLink: 'इस पाठ्यक्रम को संपादित करें',
    empty: 'बनाने के लिए अभी कोई पाठ्यक्रम नहीं है',
    emptyLead: 'नया पाठ्यक्रम से शुरू करें। पाठ्यक्रम मसौदे के रूप में शुरू होता है, जिसे केवल कर्मचारी देख सकते हैं।',
    refresh: 'ताज़ा करें',
    offline: 'यह उपकरण ऑफ़लाइन है, इसलिए पाठ्यक्रम नहीं खुल सकते।',
    failed: 'पाठ्यक्रम लोड नहीं हो सके।',
    courseFailed: 'यह पाठ्यक्रम लोड नहीं हो सका।',
    gone: 'यह पाठ्यक्रम अब इस विद्यालय में नहीं है।',
    pickOne: 'बाईं ओर से कोई पाठ्यक्रम चुनें, या नया शुरू करें।',
    emptyLine: 'पाठ्यक्रम मसौदे के रूप में शुरू होता है, जिसे केवल कर्मचारी देख सकते हैं।',
    browseCourses: 'पाठ्यक्रम देखें',
    more: (shown, total) => `${total} में से पहले ${shown} पाठ्यक्रम दिखाए जा रहे हैं`,
    status: { draft: 'मसौदा', published: 'प्रकाशित', archived: 'संग्रहीत' },
    newForm: {
      courseTitle: 'पाठ्यक्रम का शीर्षक',
      summary: 'सारांश',
      year: 'शैक्षणिक वर्ष',
      yearHint: 'जैसे 2026-27। पाठ्यक्रम एक वर्ष का होता है।',
      noCampus: 'पहले ऊपर की पट्टी में परिसर चुनें: पाठ्यक्रम एक परिसर का होता है।',
      create: 'मसौदा बनाएँ',
      creating: 'बनाया जा रहा है',
      cancel: 'रद्द करें',
      titleNeeded: 'पाठ्यक्रम को शीर्षक दें।',
      yearInvalid: 'वर्ष 2026-27 की तरह लिखें।',
    },
    outline: {
      heading: 'अनुभाग और पाठ',
      lead: 'यहाँ का क्रम ही प्लेयर का क्रम है। अनुभाग एक नाम के नीचे पाठों की एक कड़ी है।',
      empty: 'इस पाठ्यक्रम में अभी कोई पाठ नहीं है',
      emptyLead: 'लाइब्रेरी से कोई स्वीकृत पाठ जोड़ें, या नया लिखें। सहेजें दबाने तक कुछ सहेजा नहीं जाता।',
      unsectioned: 'किसी अनुभाग में नहीं',
      sectionName: 'अनुभाग',
      sectionNamePlaceholder: 'नया अनुभाग, जैसे आधार',
      moveSectionUp: (title) => `अनुभाग ${title} को ऊपर ले जाएँ`,
      moveSectionDown: (title) => `अनुभाग ${title} को नीचे ले जाएँ`,
      moveUp: (title) => `${title} को ऊपर ले जाएँ`,
      moveDown: (title) => `${title} को नीचे ले जाएँ`,
      remove: (title) => `${title} को पाठ्यक्रम से हटाएँ`,
      rename: 'नाम बदलें',
      renameTaken: 'इस नाम का अनुभाग पहले से है।',
      moveTo: 'अनुभाग में ले जाएँ',
      required: 'अनिवार्य',
      optional: 'वैकल्पिक',
      locked: 'पिछला पूरा होने तक बंद',
      minutes: (n) => `${n} मिनट`,
      save: 'रूपरेखा सहेजें',
      saving: 'सहेजा जा रहा है',
      saved: 'सहेजा गया',
      unsaved: 'बदलाव अभी सहेजे नहीं गए',
      discard: 'बदलाव छोड़ें',
      split: (title) => `अनुभाग "${title}" दो जगह है। इसके पाठ साथ रखें।`,
      readOnly: 'आप यह पाठ्यक्रम पढ़ सकते हैं। बदलने के लिए स्मार्ट LMS में लिखने की अनुमति चाहिए।',
      kind: { video: 'वीडियो', notes: 'नोट्स', question_bank: 'प्रश्न बैंक', pack: 'पैक', checkpoint: 'जाँच-बिंदु', text: 'पाठ', quiz: 'क्विज़', assignment: 'असाइनमेंट' },
    },
    add: {
      heading: 'लाइब्रेरी से पाठ जोड़ें',
      none: 'जोड़ने के लिए कोई स्वीकृत पाठ नहीं है।',
      failed: 'लाइब्रेरी नहीं पढ़ी जा सकी।',
      add: 'जोड़ें',
      toSection: 'अनुभाग में',
    },
    newLesson: {
      heading: 'नया पाठ लिखें',
      title: 'पाठ का शीर्षक',
      kind: 'प्रकार',
      seconds: 'अवधि (सेकंड में)',
      language: 'भाषा',
      english: 'अंग्रेज़ी',
      hindi: 'हिंदी',
      create: 'समीक्षा के लिए भेजें',
      creating: 'भेजा जा रहा है',
      titleNeeded: 'पाठ को शीर्षक दें।',
      secondsNeeded: 'वीडियो की अवधि सेकंड में चाहिए।',
      mediaNote: 'बनने के बाद वीडियो या फ़ाइल लाइब्रेरी से अपलोड करें। समीक्षक के स्वीकृत करने तक वह पाठ्यक्रम में नहीं जुड़ सकता।',
      created: 'समीक्षा के लिए भेजा गया। स्वीकृत होते ही यह ऊपर की सूची में आ जाएगा।',
    },
    review: {
      heading: 'समीक्षा और प्रकाशन',
      lead: 'पाठ को स्वीकृत करना और प्रकाशित करना, दोनों स्वीकृति की अनुमति वाला व्यक्ति करता है। कोई मॉडल पाठ स्वीकृत नहीं करता।',
      pending: 'समीक्षा की प्रतीक्षा में',
      approved: 'स्वीकृत',
      rejected: 'अस्वीकृत',
      approve: 'स्वीकृत करें',
      reject: 'अस्वीकार करें',
      reason: 'कारण',
      reasonNeeded: 'कारण लिखें: लेखक को उस पर काम करना है।',
      reviewerOnly: 'समीक्षक की प्रतीक्षा है। स्वीकृत करने के लिए स्मार्ट LMS में स्वीकृति की अनुमति चाहिए।',
      nothingWaiting: 'समीक्षा के लिए कोई पाठ प्रतीक्षा में नहीं है।',
      publish: 'पाठ्यक्रम प्रकाशित करें',
      publishing: 'प्रकाशित हो रहा है',
      published: 'यह पाठ्यक्रम प्रकाशित है।',
      publishNeedsReviewer: 'प्रकाशित करने के लिए स्मार्ट LMS में स्वीकृति की अनुमति चाहिए।',
      publishEmpty: 'पहले कम से कम एक पाठ जोड़ें और रूपरेखा सहेजें।',
      publishUnsaved: 'प्रकाशित करने से पहले रूपरेखा सहेजें।',
    },
    price: {
      heading: 'मूल्य',
      lead: 'मूल्य GST से पहले का है। दर विद्यालय तय करता है; GST आपके दिए मूल्य के ऊपर जुड़ता है।',
      price: 'एक सीट का मूल्य (GST से पहले)',
      priceHint: 'रुपये में, जैसे 499 या 499.50',
      gst: 'GST दर (%)',
      gstHint: 'यह आपका विद्यालय तय करता है। 0 का अर्थ छूट प्राप्त आपूर्ति है।',
      sac: 'SAC कोड',
      sacHint: 'चार से आठ अंक। यह हर चालान पर जाता है।',
      creator: 'निर्माता',
      share: 'निर्माता का हिस्सा (%)',
      shareHint: 'GST से पहले के मूल्य का। बाकी विद्यालय रखता है।',
      you: (name) => `${name} (आप)`,
      preview: (price, tax, total) => `${price} + GST ${tax} = प्रति सीट ${total}`,
      save: 'मूल्य सहेजें',
      saving: 'सहेजा जा रहा है',
      saved: 'मूल्य सहेजा गया',
      onSale: 'बिक्री पर',
      offSale: 'बिक्री पर नहीं',
      takeOff: 'बिक्री से हटाएँ',
      needsReviewer: 'मूल्य तय करने के लिए स्मार्ट LMS में स्वीकृति की अनुमति चाहिए।',
      notPublished: 'मूल्य तय करने से पहले पाठ्यक्रम प्रकाशित करें। बिक्री के लिए उसमें एक प्रीमियम पाठ भी होना चाहिए।',
      errors: {
        empty: 'मूल्य लिखें।',
        format: 'मूल्य रुपये में लिखें, जैसे 499 या 499.50।',
        range: 'मूल्य शून्य से अधिक और अधिकतम 10,00,000 रुपये होना चाहिए।',
        rate: 'GST 0 से 50 के बीच होना चाहिए, जैसे 18 या 12.5।',
        sac: 'SAC कोड चार से आठ अंकों का होता है।',
        share: 'निर्माता का हिस्सा 0 से 100 के बीच होना चाहिए।',
      },
    },
    refused: (said) => `सहेजा नहीं गया: ${said}`,
    refusedPlain: 'यह सहेजा नहीं गया। कुछ नहीं बदला।',
    notSentOffline: 'यह उपकरण ऑफ़लाइन है, इसलिए यह भेजा नहीं गया। कुछ नहीं बदला।',
  },
  courses: {
    title: 'पाठ्यक्रम',
    lead: 'हर पाठ्यक्रम की एक संचालित चर्चा हो सकती है: उसके विद्यार्थी शामिल, अभिभावक देखते हुए, और एक शिक्षक उत्तरदायी',
    listTitle: 'इस परिसर के पाठ्यक्रम',
    module: 'पाठ्यक्रम',
    status: { draft: 'मसौदा', published: 'प्रकाशित', archived: 'संग्रहीत' },
    learners: (n) => `${n} विद्यार्थी`,
    items: (n) => `${n} पाठ`,
    more: (shown, total) => `${total} में से पहले ${shown} पाठ्यक्रम दिखाए जा रहे हैं`,
    by: (name) => `${name} द्वारा`,
    discussion: 'पाठ्यक्रम चर्चा',
    discussionLead: 'इस पाठ्यक्रम के सभी लोगों के लिए एक संचालित चैनल',
    notOpened: 'खुली नहीं',
    discussionStatus: { open: 'खुली', archived: 'संग्रहीत' },
    moderatedBy: (name) => `${name} संचालन करते हैं`,
    moderatorUnnamed: 'स्टाफ़ के एक सदस्य द्वारा संचालित',
    yourSeat: (seat) => `आपकी सीट: ${seat}`,
    seats: { member: 'सदस्य', moderator: 'संचालक', observer: 'पर्यवेक्षक' },
    noSeat: 'कोई नहीं',
    noDiscussion: 'इस पाठ्यक्रम की अभी कोई चर्चा नहीं है। इसे खोलें और संचालन करने वाले स्टाफ़ सदस्य का नाम दें।',
    noDiscussionReader: 'इस पाठ्यक्रम की अभी कोई चर्चा नहीं है। Smart LMS पर लिखने की अनुमति वाला शिक्षक इसे खोलता है।',
    seatingRule:
      'खुलते ही, पाठ्यक्रम का हर वह बच्चा जिसका अपना लॉगिन है, विद्यार्थी के रूप में शामिल होता है, और उसके अभिभावक पर्यवेक्षक के रूप में जो पढ़ते हैं पर पोस्ट नहीं करते। इसके बाद सीटें धनवापसी और नाम वापसी के साथ बदलती हैं।',
    open: 'चर्चा खोलें',
    moderator: 'संचालक',
    you: (name) => `${name} (आप)`,
    colleaguesNote: 'आप, और वे स्टाफ़ जिनके साथ आप किसी कक्षा चैनल में हैं। स्कूल जाँचता है कि चुना गया व्यक्ति उसके स्टाफ़ रजिस्टर में है।',
    colleaguesFailed: 'अभी अन्य स्टाफ़ की सूची नहीं मिल सकी, इसलिए आप स्वयं को चुन सकते हैं।',
    name: 'नाम',
    topic: 'विषय (वैकल्पिक)',
    topicPlaceholder: 'इस सप्ताह के पाठों पर प्रश्न',
    // The server names it in English when no name is typed, so the hint says what it will actually be.
    defaultName: (title) => `${title} · Discussion`,
    cancel: 'रद्द करें',
    opening: 'खोली जा रही है…',
    confirmOpen: 'खोलें',
    notSentOffline: 'नहीं खुली। यह उपकरण ऑफ़लाइन है; कुछ भी नहीं भेजा गया।',
    refused: (why) => `नहीं खुली। ${why}`,
    refusedPlain: 'नहीं खुली। स्कूल के सर्वर ने इसे अस्वीकार कर दिया।',
    notSeated: 'आप इस चर्चा में शामिल नहीं हैं, इसलिए इसमें कौन है यह इसके सदस्यों और संचालक को दिखता है।',
    seated: 'शामिल',
    count: (n) => `${n}`,
    seatGroups: { moderators: 'संचालक', staff: 'स्टाफ़', learners: 'विद्यार्थी', guardians: 'अभिभावक (पर्यवेक्षक)' },
    unnamed: 'बिना नाम',
    noLearnersSeated: 'अभी कोई विद्यार्थी शामिल नहीं है।',
    waiting: 'प्रतीक्षा में',
    learnersUnavailable: 'इस पाठ्यक्रम के बच्चों की सूची नहीं पढ़ी जा सकी, इसलिए प्रतीक्षा करने वाले नहीं दिखाए गए।',
    noneWaiting: 'हर नामांकित बच्चे की सीट है।',
    noLogin: 'अपना लॉगिन नहीं',
    guardianReads: 'एक अभिभावक उनके लिए पढ़ते हैं',
    noGuardian: 'कोई अभिभावक शामिल नहीं',
    waitingNote: 'बिना सीट वाले नामांकित बच्चे। स्कूल द्वारा लॉगिन दिए जाने पर बच्चा शामिल हो जाता है।',
    offline: 'यह उपकरण ऑफ़लाइन है, इसलिए पाठ्यक्रम नहीं खुल सकते।',
    failed: 'पाठ्यक्रम लोड नहीं हो सके।',
    empty: 'इस परिसर में अभी कोई पाठ्यक्रम नहीं',
    emptyLead: 'शिक्षक द्वारा पाठ्यक्रम शुरू करने पर वह यहाँ दिखेगा।',
    refresh: 'ताज़ा करें',
    gone: 'यह पाठ्यक्रम अब इस स्कूल में नहीं है।',
    courseFailed: 'यह पाठ्यक्रम लोड नहीं हो सका।',
    rosterOffline: 'यह उपकरण ऑफ़लाइन है, इसलिए शामिल लोगों की सूची नहीं पढ़ी जा सकती।',
    rosterFailed: 'शामिल लोगों की सूची लोड नहीं हो सकी।',
  },
  player: {
    title: 'पाठ प्लेयर',
    lead: 'कैप्शन के साथ पाठ देखें, ट्रांसक्रिप्ट की किसी भी पंक्ति पर जाएँ, और विद्यार्थी की जगह सुरक्षित रखें।',
    module: 'स्मार्ट LMS',
    backToCourses: 'पाठ्यक्रमों पर वापस',
    chapters: 'अध्याय',
    chaptersLead: 'इस पाठ्यक्रम के पाठ, उसी क्रम में जिसमें लिए जाते हैं',
    chapterCount: (n) => `${n} अध्याय`,
    chapterOf: (n, total) => `अध्याय ${n} / ${total}`,
    nowPlaying: 'अभी चल रहा है',
    locked: 'बंद',
    lockedWhy: 'इससे पहले का पाठ पूरा होने पर खुलेगा',
    done: 'पूरा हुआ',
    inProgress: (pct) => `${pct}% देखा गया`,
    required: 'अनिवार्य',
    kindNames: { video: 'वीडियो', notes: 'नोट्स', question_bank: 'प्रश्न', pack: 'पैक', checkpoint: 'चेकपॉइंट', text: 'पाठ', quiz: 'क्विज़', assignment: 'असाइनमेंट' },
    notAVideo: (kind) => `यह अध्याय ${kind} है, वीडियो नहीं, इसलिए यहाँ चलाने को कुछ नहीं है।`,
    noMedia: 'इस पाठ का वीडियो अभी नहीं है। वह अभी अपलोड या प्रोसेस हो रहा है।',
    hlsUnsupported:
      'यह पाठ ऐसे प्रारूप में स्ट्रीम होता है जिसे यह ब्राउज़र नहीं चला सकता। इसे Safari में खोलें, या स्कूल से फ़ाइल प्रति अपलोड करने को कहें।',
    mediaFailed: 'वीडियो चल नहीं सका। थोड़ी देर में फिर कोशिश करें।',
    renewing: 'इस वीडियो का लिंक समाप्त हो गया था, इसलिए नया लिंक लिया गया।',
    controls: 'वीडियो नियंत्रण',
    play: 'चलाएँ',
    pause: 'रोकें',
    mute: 'आवाज़ बंद करें',
    unmute: 'आवाज़ चालू करें',
    back10: '10 सेकंड पीछे',
    forward10: '10 सेकंड आगे',
    seek: 'आगे-पीछे करें',
    speed: 'गति',
    captions: 'कैप्शन',
    captionsOn: 'कैप्शन चालू',
    captionsOff: 'कैप्शन बंद',
    noCaptions: 'इस पाठ के कैप्शन नहीं हैं',
    fullscreen: 'पूरी स्क्रीन',
    position: (now, total) => `${total} में से ${now}`,
    keys: 'कुंजियाँ: स्पेस चलाता और रोकता है, बायाँ और दायाँ 5 सेकंड खिसकाते हैं, J और L 10 सेकंड, C कैप्शन, M आवाज़ बंद, F पूरी स्क्रीन, 0 से 9 उतने दसवें हिस्से पर ले जाते हैं।',
    recordFor: 'जगह किसके लिए सहेजें',
    preview: 'कोई नहीं (पूर्वावलोकन)',
    previewNote: 'पूर्वावलोकन। कोई विद्यार्थी चुना नहीं गया, इसलिए कुछ दर्ज नहीं हो रहा।',
    learnersFailed: 'इस पाठ्यक्रम के विद्यार्थियों की सूची नहीं मिल सकी, इसलिए यह पूर्वावलोकन है और कुछ दर्ज नहीं हो रहा।',
    saveSaved: 'जगह सहेजी गई',
    saveQueued: (offline) =>
      offline ? 'ऑफ़लाइन। जगह यहीं रखी है और कनेक्शन लौटने पर भेजी जाएगी।' : 'अभी सहेजी नहीं गई। फिर से भेजी जाएगी।',
    saveRefused: 'इस विद्यार्थी के लिए जगह सहेजी नहीं जा सकी।',
    saveNoPermission: 'आपको प्रगति दर्ज करने की अनुमति नहीं है, इसलिए यह पूर्वावलोकन है।',
    resumed: (at) => `विद्यार्थी जहाँ रुका था, ${at} से आगे बढ़ाया गया`,
    transcript: 'ट्रांसक्रिप्ट',
    transcriptLead: 'इस पाठ में बोले गए शब्द खोजें और वहाँ पहुँचें',
    search: 'ट्रांसक्रिप्ट में खोजें',
    searchPlaceholder: 'कोई शब्द या वाक्यांश',
    clearSearch: 'खोज हटाएँ',
    searching: 'खोज रहे हैं…',
    matches: (n, total) => `${total} में से ${n} पंक्तियाँ मेल खाती हैं`,
    noMatch: (q, total) => `इस पाठ की ${total} पंक्तियों में “${q}” से कुछ मेल नहीं खाता।`,
    noTranscript: 'इस पाठ का ट्रांसक्रिप्ट नहीं है',
    noTranscriptLead: 'पाठ का ट्रांसक्रिप्शन होने पर कैप्शन और खोज दिखेंगे।',
    transcriptFailed: 'ट्रांसक्रिप्ट लोड नहीं हो सका।',
    transcriptOffline: 'यह डिवाइस ऑफ़लाइन है, इसलिए ट्रांसक्रिप्ट नहीं मिल सकता।',
    retry: 'फिर कोशिश करें',
    jumpTo: (time) => `${time} पर जाएँ`,
    machineLine: (pct) => `मशीन द्वारा लिखा गया, ${pct}% भरोसेमंद`,
    nowSaying: 'अभी यही बोला जा रहा है',
    offline: 'यह डिवाइस ऑफ़लाइन है, इसलिए पाठ प्लेयर स्कूल तक नहीं पहुँच सकता।',
    failed: 'यह पाठ्यक्रम लोड नहीं हो सका।',
    gone: 'यह पाठ्यक्रम अब इस स्कूल में नहीं है।',
    emptyCourse: 'इस पाठ्यक्रम में अभी कोई पाठ नहीं है',
    emptyCourseLead: 'शिक्षक के पाठ्यक्रम में पाठ जोड़ने पर अध्याय यहाँ दिखेंगे।',
    refresh: 'ताज़ा करें',
  },
  exams: {
    title: 'AI परीक्षा स्टूडियो',
    lead: 'ब्लूप्रिंट से छपने लायक प्रश्नपत्र तक। किसी चरण पर क्लिक करके आगे बढ़ें।',
    module: 'परीक्षा और अंकन',
    paperModule: 'इस विषय के प्रश्नपत्र',
    listFailed: 'परीक्षाएँ लोड नहीं हो सकीं। कुछ नहीं बदला।',
    listOffline: 'परीक्षाओं तक पहुँच नहीं हो सकी। कुछ नहीं बदला; कनेक्शन लौटने पर वे फिर लोड होंगी।',
    paperFailed: 'यह प्रश्नपत्र लोड नहीं हो सका। कुछ नहीं बदला।',
    paperOffline: 'इस प्रश्नपत्र तक पहुँच नहीं हो सकी। कुछ नहीं बदला।',
    noExams: 'अभी कोई परीक्षा तय नहीं है',
    noExamsNote: 'एक परीक्षा यानी एक कक्षा, दो तारीख़ों के बीच, प्रश्नपत्रों का एक सेट। उसके प्रश्नपत्र यहीं बनते हैं, एक बार में एक विषय।',
    noExamsReader: 'जब कोई शिक्षक या परीक्षा समन्वयक परीक्षा तय करेगा, वह यहाँ दिखेगी।',
    refresh: 'फिर से लोड करें',
    schedule: 'परीक्षा तय करें',
    scheduleLead: 'एक कक्षा, एक नाम, और वे दिन जब परीक्षा होगी। प्रश्नपत्र बाद में बनते हैं।',
    loadingClasses: 'कक्षाएँ लोड हो रही हैं…',
    klass: 'कक्षा',
    examName: 'परीक्षा का नाम',
    examNameHint: 'सूचना-पट पर जो नाम होगा: सत्र 2, यूनिट टेस्ट 1, प्री-बोर्ड।',
    termLabel: 'सत्र',
    termHint: 'किसी सत्र से न जुड़ी परीक्षा के लिए ख़ाली छोड़ें।',
    startsOn: 'शुरू होने की तारीख़',
    endsOn: 'समाप्ति की तारीख़',
    endsBeforeStarts: 'परीक्षा शुरू होने से पहले ख़त्म नहीं हो सकती।',
    exam: 'परीक्षा',
    window: (from, to) => (from === to ? from : `${from} से ${to}`),
    papersLabel: 'इस परीक्षा के प्रश्नपत्र',
    paperChip: (subject, set, version) => `${subject} · सेट ${set}${version > 1 ? ` v${version}` : ''}`,
    status: { draft: 'मसौदा', in_review: 'विभागाध्यक्ष के पास', signed_off: 'सील', withdrawn: 'वापस लिया' },
    newPaper: 'नया प्रश्नपत्र',
    stepsLabel: 'परीक्षा स्टूडियो के चरण',
    steps: {
      blueprint: {
        title: 'ब्लूप्रिंट तय करें',
        short: 'ढाँचा शिक्षक तय करते हैं; मॉडल केवल उसके भीतर भरता है',
        blurb: 'ढाँचा शिक्षक तय करते हैं; मॉडल केवल उसके भीतर भरता है।',
      },
      draft: {
        title: 'AI प्रश्नपत्र का मसौदा बनाता है',
        short: 'पहले प्रश्न बैंक से, नए प्रश्न केवल कमी पूरी करने के लिए',
        blurb: 'पहले प्रश्न बैंक से, नए प्रश्न केवल कमी पूरी करने के लिए। मॉडल जुड़ने तक प्रश्नपत्र बैंक से या टाइप करके भरा जाता है।',
      },
      review: {
        title: 'शिक्षक समीक्षा करते हैं',
        short: 'कोई भी प्रश्न बदलें, लॉक करें या हटाएँ',
        blurb: 'कोई भी प्रश्न बदलें, लॉक करें या हटाएँ। दोबारा बनाने पर केवल बिना लॉक वाले प्रश्न बदलते हैं।',
      },
      approve: {
        title: 'स्वीकृति और प्रकाशन',
        short: 'विभागाध्यक्ष की स्वीकृति प्रश्नपत्र को परीक्षा तक सील करती है',
        blurb: 'विभागाध्यक्ष की स्वीकृति प्रश्नपत्र को परीक्षा की तारीख़ तक सील करती है। स्वीकृति के बाद नए संस्करण के बिना कोई बदलाव नहीं।',
      },
      grade: {
        title: 'अंकन और प्रतिक्रिया',
        short: 'अंक स्वीकृति के बाद, किसी नामित व्यक्ति द्वारा',
        blurb: 'अंक सील प्रश्नपत्र पर दर्ज होते हैं और विभागाध्यक्ष की स्वीकृति के बाद ही प्रकाशित होते हैं।',
      },
    },
    stepOf: (n, of) => `चरण ${n} / ${of}`,
    back: 'पीछे',
    next: 'अगला चरण',
    blueprintFirst: 'इस परीक्षा का कोई प्रश्नपत्र चुना नहीं गया है। पहले ब्लूप्रिंट तय करें।',
    noPaperReader: 'इस परीक्षा के लिए अभी कोई प्रश्नपत्र नहीं बना है।',
    blueprintFor: (exam, klass) => `${exam}, ${klass} के लिए नया प्रश्नपत्र।`,
    subject: 'विषय',
    noSubjects: 'इस कक्षा में अभी कोई विषय नहीं पढ़ाया जाता। शैक्षणिक सेटिंग में जोड़ें।',
    pickSubject: 'विषय चुनें',
    loadingSubjects: 'विषय लोड हो रहे हैं…',
    setLabel: 'सेट',
    setHint: 'सभी सेट का ब्लूप्रिंट एक ही होता है।',
    set: (label) => `सेट ${label}`,
    setTaken: (label) => `इस विषय के सेट ${label} का एक प्रश्नपत्र पहले से बन रहा है। उसे खोलें या दूसरा सेट चुनें।`,
    totalMarks: 'कुल अंक',
    duration: 'अवधि (मिनट)',
    mixLegend: 'कठिनाई का मिश्रण (%)',
    mixTotal: (n) => `कुल ${n}% (100% में से)`,
    weightageLegend: 'अध्याय भार (%)',
    weightageNone: 'कोई नहीं: ब्लूप्रिंट अध्याय तय नहीं करता।',
    chapter: 'अध्याय',
    chapterPlaceholder: 'द्विघात समीकरण',
    percent: 'प्रतिशत',
    removeChapter: 'अध्याय हटाएँ',
    addChapter: 'अध्याय जोड़ें',
    typesLegend: 'प्रश्नों के प्रकार',
    problems: {
      subject: 'विषय चुनें।',
      marks: 'कुल अंक 1 से 1000 के बीच पूर्ण संख्या हों।',
      duration: 'अवधि 600 तक पूरे मिनटों में हो।',
      mixRange: 'हर कठिनाई का हिस्सा 0 से 100 के बीच पूर्ण संख्या हो।',
      mixSum: 'आसान, मध्यम और कठिन मिलाकर 100% हों।',
      chapterName: 'हर अध्याय का नाम और पूर्ण संख्या में हिस्सा हो।',
      chapterSum: 'अध्याय भार मिलाकर 100% हो, या ख़ाली छोड़ें।',
      types: 'कम से कम एक प्रकार का प्रश्न चुनें।',
    },
    createPaper: 'यह प्रश्नपत्र बनाएँ',
    difficulty: { easy: 'आसान', medium: 'मध्यम', hard: 'कठिन' },
    difficultyLabel: 'कठिनाई',
    types: { mcq: 'बहुविकल्पी', short: 'लघु', long: 'दीर्घ', case: 'केस अध्ययन' },
    bloom: (level) => `ब्लूम ${level}`,
    marks: (n) => `${n} अंक`,
    marksLabel: 'अंक',
    marksOf: (have, of) => `${of} में से ${have}`,
    minutes: (n) => (n % 60 === 0 ? `${n / 60} घंटे` : n > 60 ? `${Math.floor(n / 60)} घंटे ${n % 60} मिनट` : `${n} मिनट`),
    items: (n) => `${n} प्रश्न`,
    setVersion: (set, version) => `सेट ${set} · संस्करण ${version}`,
    chaptersWeighted: (n) => `${n} भारित`,
    anyChapter: 'कोई भी अध्याय',
    anyDifficulty: 'कोई भी कठिनाई',
    rows: {
      classSubject: 'कक्षा और विषय',
      chapters: 'अध्याय',
      chaptersFree: 'ब्लूप्रिंट अध्याय तय नहीं करता',
      marksDuration: 'अंक और अवधि',
      types: 'प्रश्नों के प्रकार',
      typesNote: 'प्रश्नपत्र में क्या हो सकता है',
      fromBank: 'प्रश्न बैंक से',
      fromBankNote: 'हर प्रश्न बैंक वाली कठिनाई रखता है',
      fromModel: 'मॉडल द्वारा बनाए',
      fromModelNote: (n) => (n ? `${n} की अभी किसी नामित व्यक्ति ने पुष्टि नहीं की` : 'हर एक की नामित व्यक्ति ने पुष्टि की'),
      fromModelNone: 'प्रश्न-निर्माण जुड़ने तक कोई नहीं (S4-AI-04)',
      typed: 'शिक्षक द्वारा टाइप किए',
      typedNote: 'इसी प्रश्नपत्र पर, उत्तर-कुंजी के साथ',
      match: 'ब्लूप्रिंट से मेल',
      matchNote: 'अंकों के आधार पर, कठिनाई मिश्रण और अध्याय भार से',
      matchNone: 'ज्ञात कठिनाई वाला प्रश्न जुड़ते ही मापा जाएगा',
      locked: 'लॉक किए गए',
      lockedNote: 'दोबारा बनाने पर नहीं बदलेंगे',
      unconfirmed: 'मॉडल के अपुष्ट प्रश्न',
      unconfirmedNote: 'स्वीकृति से पहले हर एक पर किसी नामित व्यक्ति की पुष्टि चाहिए',
      unapproved: 'स्वीकृति की प्रतीक्षा में बैंक प्रश्न',
      unapprovedNote: 'स्वीकृति से पहले विभागाध्यक्ष इन्हें मंज़ूर करते हैं',
      marks: 'प्रश्नपत्र के अंक',
      marksNote: 'स्वीकृति के समय ब्लूप्रिंट के कुल अंकों के बराबर होने चाहिए',
      hod: 'विभागाध्यक्ष की स्वीकृति',
      hodNote: 'प्रश्नपत्र स्वीकृति के लिए भेजने पर माँगी जाती है',
      hodSigned: (name) => `${name} द्वारा स्वीकृत`,
      sealed: 'सील की अवधि',
      sealedNote: 'स्वीकृति के बाद नए संस्करण के बिना कोई बदलाव नहीं',
      sets: 'सेट',
      setsNote: 'एक ही ब्लूप्रिंट, हर सेट का अलग प्रश्नपत्र',
      ready: 'सील के लिए तैयार',
      readyYes: 'हाँ',
      readyNo: (n) => `${n} बाकी`,
      readyNote: 'जो आप देख सकते हैं उससे गिना गया; अंतिम निर्णय डेटाबेस का है',
      marksSheet: 'अंक',
      marksSheetNote: 'सील प्रश्नपत्र पर दर्ज',
      marksAfterSeal: 'प्रश्नपत्र स्वीकृत होने पर अंक खुलते हैं',
      notStarted: 'शुरू नहीं हुआ',
      entered: (entered, of) => `${of} में से ${entered} बच्चों के अंक दर्ज`,
      marksSigned: 'अंक स्वीकृत किए',
      marksSignedNote: 'किसी नामित व्यक्ति के बिना कभी दर्ज नहीं',
      published: 'परिवारों को प्रकाशित',
      publishedNote: 'केवल स्वीकृत अंक प्रकाशित होते हैं',
      notYet: 'अभी नहीं',
      ocr: 'हस्तलिखित उत्तर-पुस्तिकाएँ (OCR)',
      ocrNote: 'OCR से पढ़कर शिक्षक पुष्टि करते हैं: S4-AI-05',
      notBuilt: 'अभी नहीं बना',
    },
    marksStatus: { entering: 'दर्ज हो रहे हैं', submitted: 'विभागाध्यक्ष के पास', signed_off: 'स्वीकृत', published: 'प्रकाशित' },
    aiTitle: 'AI मसौदा',
    aiLead: 'मॉडल ब्लूप्रिंट के भीतर यह प्रश्नपत्र भरेगा: पहले बैंक के प्रश्न, नए केवल कमी के लिए। वह जो लिखेगा वह एक प्रस्ताव होगा, और किसी नामित व्यक्ति की पुष्टि के बिना प्रश्नपत्र तक नहीं पहुँचेगा।',
    draft: {
      lead: 'Claude उन प्रश्नों को भरता है जिन्हें आपने लॉक नहीं किया, इसी ब्लूप्रिंट के भीतर: पहले बैंक के प्रश्न, नए केवल कमी के लिए। आप मसौदा पढ़ते हैं, फिर पुष्टि करते हैं या अस्वीकार करते हैं।',
      frame: (marks, minutes) => `${marks} अंक · ${minutes} मिनट`,
      mix: (easy, medium, hard) => `आसान ${easy}% · मध्यम ${medium}% · कठिन ${hard}%`,
      chapters: 'अध्याय',
      noChapters: 'अध्यायवार भार तय नहीं है; पूरा विषय दायरे में है।',
      request: 'मसौदा बनाएँ',
      requestAgain: 'फिर से मसौदा बनाएँ',
      working: 'Claude ब्लूप्रिंट के भीतर मसौदा बना रहा है। इसमें एक मिनट लग सकता है।',
      addonOffTitle: 'AI ऐड-ऑन बंद है',
      noPermission: 'मसौदा बनवाने के लिए परीक्षा में लिखने की अनुमति चाहिए। आप प्रश्नपत्र पढ़ सकते हैं, मसौदा नहीं माँग सकते।',
      offline: 'आप ऑफ़लाइन हैं। ऑनलाइन होने तक मसौदा माँगा या तय नहीं किया जा सकता।',
      lockedStay: (n) => `${n} लॉक किए प्रश्न जैसे हैं वैसे ही रहेंगे`,
      reviewTitle: 'मसौदा जाँचें',
      summary: (fromBank, generated) => `${fromBank} बैंक से · ${generated} AI ने लिखे`,
      skipped: (n) => `${n} रिटायर या कमज़ोर बैंक प्रश्न छोड़े गए।`,
      match: (pct, gap) => `ब्लूप्रिंट मेल ${pct}%${gap === null ? '' : ` · अध्याय ${gap}% के भीतर`}`,
      usage: (model, cost, input, output) =>
        `${model} · लागत ${cost} · ${input ?? '-'} टोकन इनपुट, ${output ?? '-'} आउटपुट`,
      fromBank: 'बैंक से',
      aiWritten: 'AI ने लिखा - ध्यान से पढ़ें',
      bankText: 'बैंक का प्रश्न; इसका पाठ बैंक में है।',
      noOptions: 'कोई विकल्प नहीं',
      answerKey: 'उत्तर',
      evidence: 'यह मसौदा क्यों',
      confirm: 'मसौदे की पुष्टि करें',
      reject: 'मसौदा अस्वीकार करें',
      rejectTitle: 'आप यह मसौदा क्यों अस्वीकार कर रहे हैं?',
      reasonLabel: 'कारण (ज़रूरी)',
      reasonRequired: 'कारण बताएँ। वह निर्णय के साथ रखा जाता है।',
      rejectSend: 'इस कारण के साथ अस्वीकार करें',
      cancel: 'रद्द करें',
      confirmed: 'मसौदे की पुष्टि हो गई। प्रश्नपत्र में अब ये प्रश्न और आपके लॉक किए प्रश्न हैं।',
      rejected: 'मसौदा अस्वीकार हुआ। प्रश्नपत्र वैसा ही है।',
      refusals: {
        addonOff: 'आपके स्कूल के लिए AI ऐड-ऑन बंद है — प्लेटफ़ॉर्म से कहें।',
        capReached: 'आपके स्कूल की मासिक AI सीमा पूरी हो गई। वह अगले महीने फिर खुलेगी, या प्राचार्य सीमा बढ़ा सकते हैं।',
        bankTooSmall: 'इस ब्लूप्रिंट के लिए बैंक में पर्याप्त प्रश्न नहीं हैं। और प्रश्न जोड़ें या स्वीकृत करें, या ब्लूप्रिंट ढीला करें।',
        modelFailed: 'मॉडल विफल रहा, इसलिए कुछ नहीं बना। फिर कोशिश करें।',
        notDraft: 'यह प्रश्नपत्र अब मसौदा नहीं है, इसलिए दोबारा नहीं बन सकता।',
        stale: 'यह मसौदा पुराना हो चुका है: बनने के बाद प्रश्नपत्र बदल गया, या नया मसौदा इसकी जगह आ गया। कुछ नहीं बदला। फिर से मसौदा बनाएँ।',
        expired: 'यह मसौदा समाप्त हो गया और अब इसकी पुष्टि नहीं हो सकती। इसे अस्वीकार करें, या फिर से मसौदा बनाएँ।',
        permission: 'आपकी भूमिका इस प्रश्नपत्र तक नहीं पहुँचती।',
        offline: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया।',
        plain: 'नहीं हुआ। कुछ नहीं बदला — फिर कोशिश करें।',
      },
    },
    lockedNote: 'लॉक किए प्रश्न दोबारा बनाने पर बने रहते हैं। बाकी सब उसी ब्लूप्रिंट से फिर बन सकते हैं।',
    unlockedNote: 'जो प्रश्न रखने हैं उन्हें लॉक करें, फिर बाकी दोबारा बनाएँ। ब्लूप्रिंट और कठिनाई मिश्रण वही रहते हैं।',
    addFromBank: 'बैंक से जोड़ें',
    addLead: 'इस विषय के बैंक का एक प्रश्न। मसौदे वाले बैंक प्रश्न को प्रश्नपत्र सील होने से पहले विभागाध्यक्ष की मंज़ूरी चाहिए।',
    addConfirm: 'प्रश्नपत्र में जोड़ें',
    typeQuestion: 'प्रश्न टाइप करें',
    typeLead: 'केवल इसी प्रश्नपत्र के लिए। यह बैंक में नहीं जाता।',
    question: 'प्रश्न',
    answerKey: 'उत्तर-कुंजी',
    answerKeyHint: 'बिना उत्तर वाले प्रश्न का मूल्यांकन नहीं हो सकता।',
    bankLabel: 'बैंक के प्रश्न',
    bankEmpty: 'इस विषय के बैंक में ऐसा कोई प्रश्न नहीं जो पहले से प्रश्नपत्र में न हो।',
    bankNoneMatch: 'कोई बैंक प्रश्न मेल नहीं खाता। कोई फ़िल्टर हटाएँ।',
    paperLabel: 'प्रश्नपत्र',
    paperTitle: (klass, subject, marks) => `प्रश्नपत्र · ${klass} ${subject}, ${marks} अंक`,
    paperSummary: (locked, swapped, shown, total) =>
      `${locked} लॉक · ${swapped} बदले गए · ${total} में से ${shown} प्रश्न दिखाए`,
    filtersLabel: 'दिखाएँ',
    filters: { all: 'सभी', model: 'AI निर्मित', hard: 'कठिन', locked: 'लॉक' },
    noItems: 'इस प्रश्नपत्र में अभी कोई प्रश्न नहीं है। बैंक से जोड़ें या टाइप करें।',
    noneMatch: (filter) => `कोई प्रश्न "${filter}" नहीं है।`,
    sourceBank: 'बैंक से',
    sourceModel: 'AI निर्मित',
    sourceTyped: 'टाइप किया',
    unconfirmed: 'पुष्टि चाहिए',
    awaitingApproval: 'मंज़ूरी की प्रतीक्षा',
    lock: 'लॉक करें',
    locked: 'लॉक है',
    swap: 'प्रश्न बदलें',
    remove: 'हटाएँ',
    approve: 'मंज़ूर करें',
    notConnected: 'अभी जुड़ा नहीं: S3-API-14',
    lockedNoSwap: 'बदलने के लिए पहले अनलॉक करें।',
    lockSwapUnconnected: (item) =>
      `लॉक और बदलना अभी जुड़े नहीं हैं: API में इनके लिए कोई रास्ता नहीं है। ये ${item} के साथ आएँगे।`,
    swapTitle: (ordinal) => `Q${ordinal} बदलें`,
    swapLead: 'उसकी जगह, प्रश्नपत्र में उसी स्थान पर, बैंक का एक प्रश्न। बदला गया प्रश्न रिकॉर्ड में रहता है।',
    swapConfirm: 'इससे बदलें',
    submit: 'विभागाध्यक्ष की स्वीकृति के लिए भेजें',
    awaitingHod: 'स्वीकृति के लिए विभागाध्यक्ष के पास।',
    signOff: 'स्वीकृत करें और सील करें',
    signOffLead: 'आपका नाम प्रश्नपत्र पर जाएगा और यह नीचे की तारीख़ तक सील रहेगा। स्वीकृति के बाद नए संस्करण के बिना कोई बदलाव नहीं।',
    sealedUntil: 'इस तारीख़ तक सील',
    sealedHint: 'परीक्षा की तारीख़। उसके बाद प्रश्नपत्र दिखाया जा सकता है।',
    gateUnconfirmed: (n) => `${n} प्रश्न जो मॉडल ने बनाए और किसी ने पुष्टि नहीं की`,
    gateUnapproved: (n) => `${n} बैंक प्रश्न जो अभी मंज़ूर नहीं हुए`,
    gateMarks: (gap) => (gap > 0 ? `ब्लूप्रिंट से ${gap} अंक कम` : `ब्लूप्रिंट से ${-gap} अंक ज़्यादा`),
    returnPaper: 'कारण बताकर लौटाएँ',
    returnLead: 'प्रश्नपत्र मसौदे के रूप में लेखक के पास लौटता है। बताएँ कि क्या बदलना है।',
    reason: 'कारण',
    cancel: 'रद्द करें',
    sealed: (by, until) => `${by} द्वारा स्वीकृत और ${until} तक सील। इसके प्रश्न नहीं बदल सकते।`,
    inReview: 'स्वीकृति के लिए विभागाध्यक्ष के पास। लौटाए जाने पर ही इसके प्रश्न बदल सकते हैं।',
    withdrawn: 'वापस लिया गया। इस सेट का नया संस्करण इसकी जगह लेता है।',
    mixTitle: 'कठिनाई का मिश्रण',
    chaptersTitle: 'अध्याय भार',
    wanted: (target) => `${target}% चाहिए`,
    gotOf: (actual, target) => `${target}% में से ${actual}%`,
    unknownMarks: (marks) => `${marks} अंकों की कठिनाई दर्ज नहीं है, इसलिए गिने नहीं गए।`,
    outputsTitle: 'परिणाम',
    outputSets: (sets) => (sets.length ? `सेट ${sets.join('/')}` : 'सेट A/B/C'),
    outputs: ['प्रश्नपत्र PDF', 'उत्तर-कुंजी', 'ऑनलाइन टेस्ट', 'हर छात्र का अभ्यास'],
    outputsNote: 'स्वीकृत प्रश्नपत्र से बनते हैं। अभी केवल सेट मौजूद हैं; बाकी नहीं बने।',
    offlineWrite: 'आप ऑफ़लाइन हैं। कुछ नहीं भेजा गया; प्रश्नपत्र वैसा ही है।',
    refused: (why) => `नहीं हुआ। ${why}`,
    refusedPermission: 'नहीं हुआ: आपकी भूमिका इस प्रश्नपत्र तक नहीं पहुँचती।',
    refusedPlain: 'नहीं हुआ। कुछ नहीं बदला — फिर कोशिश करें।',
  },
};

const TABLE: Record<Locale, Strings> = { en, hi };

const KEY = 'campus-os.locale';

export function stringsFor(locale: Locale): Strings {
  return TABLE[locale];
}

export function storedLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(KEY);
    return isLocale(saved) ? saved : preferred();
  } catch {
    return preferred();
  }
}

export function storeLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(KEY, locale);
  } catch {
    // The choice lasts until the tab closes, which is better than refusing to
    // change the language at all.
  }
}

/** What the browser already says, before anybody has chosen. */
function preferred(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag?.split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}

function isLocale(value: string | null | undefined): value is Locale {
  return LOCALES.includes(value as Locale);
}
