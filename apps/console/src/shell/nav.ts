import type { IconName } from './icons.js';
import type { Tint } from '../ui/tint.js';

/**
 * The console's sections, grouped by pillar: the rail lists the pillars, and
 * the tabs above the page list the sections of the current one (S4-WEB-55).
 *
 * The design system: "Grouped by pillar; badge counts only for things needing a
 * human." So a badge is not a count of records — it is a count of decisions
 * waiting on someone. A number beside Students saying how many students exist
 * is noise; a number beside Approvals saying how many are waiting is the reason
 * to look.
 *
 * `module` is the permission module from authz/default-matrix.json. Nothing
 * filters on it yet: the console has no way to ask which modules the signed-in
 * person may see, which is S1-WEB-09.
 */
export interface NavItem {
  readonly label: string;
  readonly to: string;
  /** The permission module this section reads. */
  readonly module: string;
  /**
   * Required, and required on purpose.
   *
   * Collapsed, the icon is the only thing left of a section, so a section
   * without one is an empty square a person has to click to identify. Putting
   * it here rather than in a lookup keyed by label means adding a section
   * without an icon does not compile, instead of shipping and being noticed
   * later by whoever was collapsing the rail that day.
   */
  readonly icon: IconName;
  /**
   * The colour of the section's icon on the rail (S4-WEB-20, the owner's
   * reference look). A tint name, never a colour: the value is
   * `tint.<hue>.onRail` in packages/tokens. Neighbours differ, so the rail
   * can be scanned by colour as well as by shape.
   */
  readonly hue: Tint;
  /** Whether this section can carry a badge of things awaiting a human. */
  readonly canAwait?: boolean;
  /**
   * A second module that also opens this section. Facilities & hostel is two
   * cells (README row 24): a warden holds only `hostel`, an estates manager only
   * `facilities`, and both must see the section in the rail.
   */
  readonly alsoModule?: string;
  /**
   * A section that is nothing but writes on its module: holding it read-only
   * opens a page that can only refuse, so the rail does not offer it.
   */
  readonly writes?: true;
}

/**
 * One entry on the rail (owner, 2026-11-05, S4-WEB-55). The rail holds pillars
 * and nothing else; the sections under the current pillar are the tabs above
 * the page, so the pillar needs an icon and a colour of its own.
 */
export interface NavGroup {
  readonly pillar: string;
  readonly icon: IconName;
  readonly hue: Tint;
  readonly items: readonly NavItem[];
}

/**
 * Whether the rail should light this item only on its exact path.
 *
 * The rail matches by prefix so that a sub-page keeps its section lit: a
 * student profile at /students/student-003 belongs to Students, and a rail that
 * went dark there would be telling the reader they had left the section they
 * are plainly still in.
 *
 * That breaks the moment one nav path is a prefix of another. /settings is a
 * prefix of /settings/academic, so standing on Academic settings lit Settings
 * as well - the rail claiming the reader was in two sections at once, which is
 * worse than being wrong, because there is nothing to correct it against.
 *
 * So: exact exactly when another nav item lives underneath this one. Derived
 * from the table rather than listed by hand, because a hand-kept list of this
 * is a list that goes stale the next time a section gains a sub-page. It
 * subsumes the special case the rail used to carry for "/" - every path starts
 * with "/", so the dashboard has always needed this.
 */
export function isExactPath(to: string, all: readonly string[] = NAV_PATHS): boolean {
  const under = to.endsWith('/') ? to : `${to}/`;
  return all.some((other) => other !== to && other.startsWith(under));
}

export const NAV: readonly NavGroup[] = [
  {
    pillar: 'Today',
    icon: 'dashboard',
    hue: 'blue',
    items: [{ label: 'Dashboard', to: '/', module: 'student_records', icon: 'dashboard', hue: 'blue' }],
  },
  {
    pillar: 'People',
    icon: 'students',
    hue: 'purple',
    items: [
      /*
       * Admissions before Students, because that is the order a child
       * arrives in: an application becomes a student, and a school's year
       * starts at the enquiry rather than at the roll.
       *
       * It also puts the section that can carry a badge at the top of the
       * pillar, which is where an eye goes looking for one - an application
       * sitting at "offered" is waiting on a human, and that is the whole
       * point of the badge rule.
       *
       * It reads student_records, the same module the roster does, rather
       * than one of its own: a registrar who cannot see the roll cannot
       * check whether a sibling is already enrolled. The API agrees - every
       * admissions route is gated on student_records.
       */
      {
        label: 'Admissions',
        to: '/admissions',
        module: 'student_records',
        icon: 'admissions', hue: 'teal',
        canAwait: true,
      },
      { label: 'Students', to: '/students', module: 'student_records', icon: 'students', hue: 'blue' },
      /*
       * Beside the roster because it is the roster changing: moving a class is
       * many moves of the kind a student's own record allows one at a time,
       * under the same grant (S4-WEB-46).
       */
      { label: 'Promote a class', to: '/promote', module: 'student_records', icon: 'rollover', hue: 'green', writes: true },
      /*
       * Hiring for the school (S4-WEB-50): postings and the pipeline of applicants. Read-only
       * holders of careers still see everything, so it is not `writes`.
       */
      { label: 'Careers', to: '/careers', module: 'careers', icon: 'briefcase', hue: 'amber' },
      /*
       * Under People rather than under Money, although payroll is money
       * going out.
       *
       * The module decides it: staff_hr_payroll is one permission covering
       * the register, the runs and leave, and a school grants it to an HR
       * person rather than splitting it across two pillars. Putting the
       * payroll half under Money would mean one section that half a
       * person's permission reaches.
       *
       * Leave waiting on a head of department is a decision waiting on a
       * human, so it can carry a badge.
       */
      {
        label: 'Staff & payroll',
        to: '/staff',
        module: 'staff_hr_payroll',
        icon: 'staff', hue: 'purple',
        canAwait: true,
      },
      /*
       * Teacher appraisal (S4-WEB-07): the structure document's "Teacher Appraisal &
       * Performance". Its own cell (README row 25), not staff_hr_payroll, because an
       * appraisal is read by the teacher and their appraiser and not by accounts.
       */
      { label: 'Teacher appraisal', to: '/appraisal', module: 'appraisal', icon: 'appraisal', hue: 'amber' },
      /*
       * student_records, like admissions: a certificate states facts about
       * a child from the child's record, so whoever may read the record is
       * who may say what it contains. That is the module the API gates it
       * on, and the rail agrees with the API rather than guessing.
       *
       * No badge. A certificate is issued on request and nothing sits in a
       * queue waiting for a person, which is what the badge rule is for.
       */
      {
        label: 'Certificates',
        to: '/certificates',
        module: 'student_records',
        icon: 'certificates', hue: 'rose',
      },
    ],
  },
  {
    pillar: 'Academics',
    icon: 'academic',
    hue: 'teal',
    items: [
      { label: 'Attendance', to: '/attendance', module: 'attendance', icon: 'attendance', hue: 'green' },
      /*
       * Last night's AI readings of my pupils, to approve before a family
       * sees one (S4-WEB-96). Beside Attendance because both are the
       * teacher's first look of the morning. exams_grading, the cell that
       * decides a reading, and only its write: a reader of marks has nothing
       * to do here. Each draft is a decision waiting on a human, so it can
       * carry a badge - though no count is fed to the rail yet (routes.tsx,
       * S4-WEB-20), so it shows none.
       */
      {
        label: 'AI readings to review',
        to: '/ai-readings',
        module: 'exams_grading',
        icon: 'sparkle', hue: 'purple',
        canAwait: true,
        writes: true,
      },
      /*
       * The school calendar: holidays, closures, exam days and events on one
       * page (S4-WEB-90). Events (S4-WEB-05) and the school calendar
       * (S3-WEB-11) were two pages drawing the same holidays on the same grid.
       * events R reads the events; attendance is the cell the calendar's
       * holidays are written under, since they decide whether a register is
       * owed - either opens the page, and each shows only its own half. /events
       * still answers and sends people here. No badge: nothing here waits on a
       * human.
       */
      { label: 'School calendar', to: '/calendar', module: 'events', alsoModule: 'attendance', icon: 'calendar', hue: 'amber' },
      /*
       * The timetable (S3-WEB-01): grid, gaps, covers and re-solve.
       *
       * student_records, because that is the cell that reads the grid, the bell
       * schedule and the day's covers (README row 19). Writing, re-solving and
       * assigning a cover are roles_audit W, which the screen reads from the
       * person's own grants.
       */
      { label: 'Timetable', to: '/timetable', module: 'student_records', icon: 'timetable', hue: 'teal' },
      /*
       * The exam planner (S4-WEB-102); the AI Studio stays at /exams/studio,
       * one link away. /exams still answers, and sends anybody who types it here.
       */
      { label: 'Exams', to: '/exams/planner', module: 'exams_grading', icon: 'exams', hue: 'purple', canAwait: true },
      { label: 'Learning', to: '/lms', module: 'smart_lms', icon: 'learning', hue: 'blue' },
      /*
       * Doubts and study groups, beside the library they come out of.
       *
       * smart_lms, like the library and like every chat route: the handoff
       * has ten modules, chat is filed under Smart LMS, and a school grants
       * the two together. A group waiting for a teacher is a decision waiting
       * on a human, so it can carry a badge.
       */
      {
        label: 'Doubts & groups',
        to: '/lms/doubts',
        module: 'smart_lms',
        icon: 'doubts', hue: 'amber',
        canAwait: true,
      },
      /*
       * Courses and their moderated discussions (S3-WEB-08).
       *
       * smart_lms, like the rest of Learning: a course, its playlist and its
       * discussion are all read at R and opened at W on that one cell. No
       * badge - nothing here queues for a person.
       */
      { label: 'Courses', to: '/lms/courses', module: 'smart_lms', icon: 'courses', hue: 'green' },
      /*
       * Building a course (S3-WEB-06), beside the screen that runs one. Kept as
       * its own screen and linked both ways rather than folded into Courses:
       * owner question D1 asks, and the default is to keep it.
       */
      { label: 'Author courses', to: '/lms/author', module: 'smart_lms', icon: 'author', hue: 'rose' },
      /*
       * Academic settings: the classes, sections and subjects a school runs.
       *
       * Under Academics, last, because it is the structure the three above are
       * done inside - you need a class before you can mark its attendance. It
       * sat under Governance for an afternoon on the argument that configuring
       * the school is administration, which is true of the lookup lists and
       * wrong here: somebody hunting for "where do I add 11-C" looks under the
       * word Academics, and a rail is a table of contents rather than an
       * argument about what counts as administration.
       *
       * student_records rather than roles_audit, deliberately, and it does not
       * match the write. Reading is open to everybody who may read a student -
       * the shape of the school is not a secret from the people running it, and
       * the API gates the GET exactly this way. Authoring needs roles_audit at
       * W, which the screen checks for itself and draws read-only without. A
       * rail entry gated on the write would hide the screen from a class
       * teacher who is perfectly entitled to look at it.
       *
       * No badge: nothing here waits on a human.
       */
      {
        label: 'Academic settings',
        to: '/settings/academic',
        module: 'student_records',
        icon: 'academic', hue: 'teal',
      },
    ],
  },
  {
    pillar: 'Money',
    icon: 'fees',
    hue: 'green',
    items: [
      { label: 'Fee structure', to: '/fees', module: 'fee_structure', icon: 'fees', hue: 'green' },
      {
        label: 'Invoices',
        to: '/invoices',
        module: 'invoicing_payments',
        icon: 'invoices', hue: 'amber',
        canAwait: true,
      },
      /*
       * Fee-default risk (S4-WEB-10): a model suggests which overdue bills to
       * chase and a person confirms or rejects each. invoicing_payments, and the
       * screen itself demands W: a reader gets the no-permission state.
       */
      { label: 'Fee risk', to: '/fee-risk', module: 'invoicing_payments', icon: 'risk', hue: 'rose' },
      /*
       * The GSTIN every tax invoice is issued under (S3-WEB-09).
       *
       * invoicing_payments, like the API's GET: what is recorded here is
       * printed on the invoices above. Changing it needs A on that module,
       * which the screen checks for itself and draws read-only without. No
       * badge: nothing here waits on a human.
       */
      {
        label: 'GST registration',
        to: '/settings/gst',
        module: 'invoicing_payments',
        icon: 'tax', hue: 'purple',
      },
    ],
  },
  {
    pillar: 'Operations',
    icon: 'transport',
    hue: 'amber',
    items: [
      /*
       * Library & inventory (S4-WEB-03): the handoff's /library, with its own
       * `library` cell (README row 22) because the matrix has no row for it.
       * R searches and reads, W issues and returns. No badge: an overdue book
       * is a number on the screen, not a decision waiting in a queue.
       */
      { label: 'Library', to: '/library', module: 'library', icon: 'library', hue: 'blue' },
      /*
       * Inventory (S4-WEB-36): the stock the school keeps, hands out and lends,
       * beside the library it took the equipment list from. Its own `inventory`
       * cell (ADR-0029); R reads, W receives and issues, A writes off and corrects.
       */
      { label: 'Inventory', to: '/inventory', module: 'inventory', icon: 'inventory', hue: 'teal' },
      /*
       * Facilities & hostel (S4-WEB-04): the handoff's /facilities. Two cells
       * (README row 24) because who sleeps in which bed is child-safety data
       * and jobs and spaces are not: the rail shows the section to either, and
       * the screen draws only the tabs the person's cells allow.
       */
      { label: 'Facilities & hostel', to: '/facilities', module: 'facilities', alsoModule: 'hostel', icon: 'facilities', hue: 'teal' },
      { label: 'Transport', to: '/transport', module: 'transport', icon: 'transport', hue: 'amber' },
      /*
       * Alumni & donations (S4-WEB-06): the handoff's /alumni. Two cells
       * (README row 27) because donations are money and the register is not:
       * the rail shows the section to either, and the screen draws only the
       * tabs the person's cells allow.
       */
      { label: 'Alumni & donations', to: '/alumni', module: 'alumni', alsoModule: 'donations', icon: 'alumni', hue: 'purple' },
    ],
  },
  {
    pillar: 'Group',
    icon: 'benchmark',
    hue: 'blue',
    items: [
      /*
       * The group / franchise console (S4-GRP-01): campuses compared by
       * metric. On its own group_benchmarking cell, so somebody without it -
       * every preset but the principal - never sees the pillar.
       */
      { label: 'Benchmarking', to: '/group/benchmark', module: 'group_benchmarking', icon: 'benchmark', hue: 'blue' },
      /*
       * Consolidated finance (S4-GRP-02): the group P&L. On its own
       * group_finance cell, a money module, so a grant narrowed to sections
       * never opens it.
       */
      { label: 'Consolidated finance', to: '/group/finance', module: 'group_finance', icon: 'ledger', hue: 'green' },
    ],
  },
  {
    pillar: 'Governance',
    icon: 'governance',
    hue: 'purple',
    items: [
      /*
       * Three questions, three tabs (S4-WEB-89): who holds which role, what a
       * role may open, and what happened. The role editor had no tab of its
       * own and was reached only through a link inside the trail.
       */
      { label: 'People & access', to: '/governance/people', module: 'roles_audit', icon: 'access', hue: 'teal' },
      { label: 'Roles & permissions', to: '/governance/roles', module: 'roles_audit', icon: 'governance', hue: 'purple' },
      { label: 'Audit trail', to: '/governance', module: 'roles_audit', icon: 'trail', hue: 'purple' },
      /*
       * Settings is the lists the school picks from.
       *
       * Under Governance rather than a pillar of its own: deciding what
       * everybody in the school may choose from is administration, and it
       * belongs beside roles for the same reason - both are a school
       * configuring itself rather than recording anything.
       */
      /*
       * Consent evidence (S4-WEB-11, ADR-0018): the school collects a guardian's
       * consent and this is where the office sees who it still lacks. Gated on
       * its own `consent` cell, so a principal and a teacher reading the gap
       * list see it and a clerk without the cell does not.
       */
      { label: 'Consent', to: '/consent', module: 'consent', icon: 'consent', hue: 'green' },
      /* Parents' requests to see, correct or erase a child's data (S4-PLT-20). */
      { label: 'Data requests', to: '/data-requests', module: 'consent', icon: 'privacy', hue: 'teal' },
      /* The school's Claude model and monthly cap (S4-WEB-12), on its own claude_addon cell. */
      { label: 'Claude add-on', to: '/settings/claude', module: 'claude_addon', icon: 'sparkle', hue: 'rose' },
      /* Ask the platform for help (S4-PLT-02), on the school's own `support` cell. */
      { label: 'Support', to: '/support', module: 'support', icon: 'support', hue: 'teal' },
      { label: 'Settings', to: '/settings', module: 'roles_audit', icon: 'settings', hue: 'blue' },
      /* Every campus of the school (owner, 2026-11-02). */
      { label: 'Campuses', to: '/settings/campuses', module: 'roles_audit', icon: 'campus', hue: 'teal' },
      /* The school's own modules, and asking for one (S4-PLT-09): asking is a support ticket. */
      { label: 'Modules', to: '/settings/modules', module: 'support', icon: 'plug', hue: 'purple' },
    ],
  },
  {
    /*
     * The platform operator's own area (S4-PLT-05). Each entry reads its own
     * /me cell, so partial cells show partial entries and a school user, who
     * holds none of them, never sees these pillars at all. The API stays the
     * boundary; this only stops the rail lying. Five pillars rather than one
     * since S4-WEB-55: thirty sections do not fit in a row of tabs.
     */
    pillar: 'Platform',
    icon: 'home',
    hue: 'blue',
    items: [
      /* The platform home (S4-PLT-13): what needs the operator, first. */
      { label: 'Home', to: '/platform/home', module: 'platform_tenants', icon: 'home', hue: 'blue' },
      /* Which school holds this phone or email, with a reason, audited (S4-PLT-31). */
      { label: 'Find a person', to: '/platform/find', module: 'platform_tenants', icon: 'findPerson', hue: 'purple' },
      /* Tell every school at once: a banner on their console (S4-PLT-17). */
      { label: 'Announcements', to: '/platform/announcements', module: 'platform_tenants', icon: 'megaphone', hue: 'amber' },
      /* Everything the platform did, by whom and why (S4-PLT-14). */
      { label: 'Audit trail', to: '/platform/audit', module: 'platform_tenants', icon: 'trail', hue: 'teal' },
      /* Who works on the platform and what each may do (S4-PLT-15). */
      { label: 'Platform team', to: '/platform/team', module: 'platform_tenants', icon: 'team', hue: 'purple' },
    ],
  },
  {
    pillar: 'Schools',
    icon: 'school',
    hue: 'teal',
    items: [
      { label: 'Schools', to: '/platform/tenants', module: 'platform_tenants', icon: 'school', hue: 'blue' },
      /* Each new school's setup checklist, and who is stuck (S4-PLT-26). */
      { label: 'Onboarding', to: '/platform/onboarding', module: 'platform_tenants', icon: 'rocket', hue: 'blue' },
      /* A school's students, staff and parents from its spreadsheets (S4-PLT-29). */
      { label: 'Import centre', to: '/platform/imports', module: 'platform_tenants', icon: 'upload', hue: 'green' },
      /* Every school moving to the next academic year (S4-PLT-28). */
      { label: 'Year rollover', to: '/platform/rollover', module: 'platform_tenants', icon: 'rollover', hue: 'teal' },
      /* Per board classes, subjects and grading; per state holidays; applied to a school (S4-PLT-38). */
      { label: 'Board templates', to: '/platform/templates', module: 'platform_tenants', icon: 'layout', hue: 'teal' },
      { label: 'Adoption health', to: '/platform/adoption', module: 'platform_tenants', icon: 'health', hue: 'green' },
      /* How likely principals and parents are to recommend us, by school and quarter (S4-PLT-41). */
      { label: 'NPS', to: '/platform/nps', module: 'platform_tenants', icon: 'gauge', hue: 'purple' },
      /* Every live job across the schools, taking one down, and candidates' reports (S4-PLT-04). Its own cell, careers_moderation, so moderating jobs is not moderating the Learn marketplace (S4-API-54). */
      { label: 'Careers oversight', to: '/platform/careers', module: 'careers_moderation', icon: 'careersWatch', hue: 'amber' },
    ],
  },
  {
    pillar: 'Revenue',
    icon: 'billing',
    hue: 'green',
    items: [
      /* Invoices, payments, overdue schools and GST (S4-PLT-21). */
      { label: 'Billing', to: '/platform/billing', module: 'platform_tenants', icon: 'billing', hue: 'green' },
      { label: 'Plans', to: '/platform/plans', module: 'platform_tenants', icon: 'plans', hue: 'purple' },
      /* Renewals and trial ends, with ARR, risk and outreach (S4-PLT-27). */
      { label: 'Renewals', to: '/platform/renewals', module: 'platform_tenants', icon: 'renew', hue: 'amber' },
      /* Overdue platform invoices: reminders, and suspension a person decides (S4-PLT-32). */
      { label: 'Overdue follow-up', to: '/platform/overdue', module: 'platform_tenants', icon: 'overdue', hue: 'rose' },
      /* Leads from enquiry to demo, trial and won, with the next step and its owner (S4-PLT-37). */
      { label: 'Sales pipeline', to: '/platform/sales', module: 'platform_tenants', icon: 'funnel', hue: 'purple' },
      /* Products, modules and students priced for a principal, numbered and printed (S4-PLT-36). */
      { label: 'Quotes', to: '/platform/quotes', module: 'platform_tenants', icon: 'quote', hue: 'green' },
      /* Texts and WhatsApp per school against the plan allowance (S4-PLT-30). */
      { label: 'Message usage', to: '/platform/messages', module: 'platform_tenants', icon: 'message', hue: 'green' },
    ],
  },
  {
    pillar: 'Support',
    icon: 'support',
    hue: 'rose',
    items: [
      /* The support desk and adoption health (S4-PLT-02), each on its own cell. */
      { label: 'Support desk', to: '/platform/support', module: 'platform_support', icon: 'support', hue: 'teal' },
      /* First reply and resolution against targets, and satisfaction (S4-PLT-33). */
      { label: 'Support response times', to: '/platform/support-times', module: 'platform_tenants', icon: 'stopwatch', hue: 'teal' },
      /* Every school's DPDP data requests, overdue first (S4-PLT-20). */
      { label: 'Data requests', to: '/platform/data-requests', module: 'platform_tenants', icon: 'privacy', hue: 'rose' },
    ],
  },
  {
    pillar: 'System',
    icon: 'pulse',
    hue: 'purple',
    items: [
      { label: 'System health', to: '/platform/system', module: 'platform_tenants', icon: 'pulse', hue: 'green' },
      { label: 'Integrations', to: '/platform/integrations', module: 'platform_tenants', icon: 'connections', hue: 'teal' },
      /* A new feature to a few schools first (S4-PLT-19). */
      { label: 'Feature flags', to: '/platform/flags', module: 'platform_tenants', icon: 'flag', hue: 'purple' },
      /* Which builds phones are on, and the minimum that forces an update (S4-PLT-25). */
      { label: 'App versions', to: '/platform/apps', module: 'platform_tenants', icon: 'phone', hue: 'blue' },
      /* The Claude add-on switch per school (S4-WEB-12), on its own platform_ai_addon cell. */
      { label: 'Claude add-on switch', to: '/platform/claude-addon', module: 'platform_ai_addon', icon: 'sparkle', hue: 'purple' },
      /* Claude usage and insights across the schools (owner, 2026-11-01). */
      { label: 'Claude usage', to: '/platform/claude-usage', module: 'platform_ai_addon', icon: 'usage', hue: 'purple' },
    ],
  },
  {
    /* The marketplace's sellers and what they and buyers pay (S4-PLT-51, ADR-0032). */
    pillar: 'Marketplace',
    icon: 'commission',
    hue: 'amber',
    items: [
      { label: 'Sellers and pricing', to: '/platform/sellers', module: 'marketplace_vendors', icon: 'commission', hue: 'teal' },
      /* KYC and bank changes waiting for a person (S4-MKT-04). */
      { label: 'Seller reviews', to: '/platform/vendors', module: 'marketplace_vendors', icon: 'sellerReview', hue: 'amber' },
    ],
  },
  {
    /*
     * The LMS is a separate product with its own admin area (S4-PLT-06,
     * ADR-0025): everything the Learn marketplace's staff decide, in one
     * section. Its cells are the LMS operator's preset and not the school
     * support role's, so each sees only their own pillar.
     */
    pillar: 'Learn marketplace',
    icon: 'learning',
    hue: 'rose',
    items: [
      { label: 'Course reviews', to: '/platform/reviews', module: 'network_review', icon: 'review', hue: 'green' },
      /* Shorts creators send for the feed (S4-WEB-21), on the market_moderation cell. */
      { label: 'Shorts review', to: '/platform/shorts', module: 'market_moderation', icon: 'shorts', hue: 'rose' },
      /* What learners write on a course: reviews and reported doubts (S4-WEB-23). */
      { label: 'Reviews & doubts', to: '/platform/community', module: 'market_moderation', icon: 'community', hue: 'amber' },
      /* Reported courses and creators' payouts (S4-WEB-17), each on its own cell. */
      { label: 'Reported courses', to: '/platform/reported', module: 'market_moderation', icon: 'reported', hue: 'rose' },
      /*
       * Creators and their KYC (S4-WEB-14), on creator_kyc. The same cell name
       * sits in a creator's own tenant for their own KYC; creators work in the
       * marketplace studio (apps/learn), not here, and the API's platform
       * guard refuses this queue to anyone outside the platform tenant.
       */
      { label: 'Creators', to: '/platform/creators', module: 'creator_kyc', icon: 'creators', hue: 'teal' },
      { label: 'Creator payouts', to: '/platform/payouts', module: 'creator_payouts', icon: 'payouts', hue: 'green' },
      { label: 'Network commission', to: '/platform/commission', module: 'network_commission', icon: 'commission', hue: 'amber' },
      { label: 'Refund disputes', to: '/platform/disputes', module: 'network_disputes', icon: 'dispute', hue: 'rose' },
      /* Sales, commission, refunds, signups and completion (S4-WEB-16), on the marketplace_analytics cell. */
      { label: 'Marketplace', to: '/platform/marketplace', module: 'marketplace_analytics', icon: 'analytics', hue: 'blue' },
      /* A white-label customer's name, colours and domain (S4-PLT-08), on the white_label cell. */
      { label: 'White-label brands', to: '/platform/brands', module: 'white_label', icon: 'brands', hue: 'purple' },
    ],
  },
];

/**
 * The pillars and sections these modules open; a pillar left with nothing is
 * gone. Null means nobody has said - a test rendering the shell alone, or a build
 * before /v1/me/context existed - and then everything shows: the absence of an
 * answer is not the answer "nothing", and treating it as one would empty the
 * rail on the first request that failed.
 */
export function reachableNav(
  modules: ReadonlySet<string> | null,
  writable: ReadonlySet<string> | null = modules,
): NavGroup[] {
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !modules ||
        (item.writes ? writable?.has(item.module) === true : modules.has(item.module)) ||
        (item.alsoModule !== undefined && modules.has(item.alsoModule)),
    ),
  })).filter((group) => group.items.length > 0);
}

/** Every destination in the rail, which is what `isExactPath` reads. */
export const NAV_PATHS: readonly string[] = NAV.flatMap((g) => g.items.map((i) => i.to));
