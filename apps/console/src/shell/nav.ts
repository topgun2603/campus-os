import type { IconName } from './icons.js';

/**
 * The nav rail, grouped by pillar.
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
  /** Whether this section can carry a badge of things awaiting a human. */
  readonly canAwait?: boolean;
}

export interface NavGroup {
  readonly pillar: string;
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
    items: [{ label: 'Dashboard', to: '/', module: 'student_records', icon: 'dashboard' }],
  },
  {
    pillar: 'People',
    items: [
      { label: 'Students', to: '/students', module: 'student_records', icon: 'students' },
      /*
       * Admissions reads student_records, the same module the roster does.
       *
       * Not a module of its own: an application becomes a student, and a
       * school that let somebody run admissions without seeing the roll
       * would have a registrar who cannot check whether a sibling is
       * already enrolled. The API agrees - every admissions route is
       * gated on student_records.
       *
       * It can carry a badge: an application sitting at "offered" is
       * waiting on a human, which is what the badge rule means.
       */
      {
        label: 'Admissions',
        to: '/admissions',
        module: 'student_records',
        icon: 'admissions',
        canAwait: true,
      },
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
        icon: 'staff',
        canAwait: true,
      },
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
        icon: 'certificates',
      },
    ],
  },
  {
    pillar: 'Academics',
    items: [
      { label: 'Attendance', to: '/attendance', module: 'attendance', icon: 'attendance' },
      { label: 'Exams', to: '/exams', module: 'exams_grading', icon: 'exams', canAwait: true },
      { label: 'Learning', to: '/lms', module: 'smart_lms', icon: 'learning' },
    ],
  },
  {
    pillar: 'Money',
    items: [
      { label: 'Fee structure', to: '/fees', module: 'fee_structure', icon: 'fees' },
      {
        label: 'Invoices',
        to: '/invoices',
        module: 'invoicing_payments',
        icon: 'invoices',
        canAwait: true,
      },
    ],
  },
  {
    pillar: 'Operations',
    items: [{ label: 'Transport', to: '/transport', module: 'transport', icon: 'transport' }],
  },
  {
    pillar: 'Governance',
    items: [
      { label: 'Roles & audit', to: '/governance', module: 'roles_audit', icon: 'governance' },
      /*
       * Settings is the lists the school picks from.
       *
       * Under Governance rather than a pillar of its own: deciding what
       * everybody in the school may choose from is administration, and it
       * belongs beside roles for the same reason - both are a school
       * configuring itself rather than recording anything.
       */
      { label: 'Settings', to: '/settings', module: 'roles_audit', icon: 'settings' },
      /*
       * Academic settings: the classes, sections and subjects a school runs.
       *
       * Its own section rather than a tab inside Settings. The two are not the
       * same kind of thing and were never going to sit well together - a lookup
       * option is a label and an ordinal, while a class carries an academic
       * year and a set of sections beneath it. A tab also makes it unlinkable:
       * this is the screen somebody will be sent to ("add 11-C before Monday"),
       * and a path that opens the wrong half is a path nobody can send.
       *
       * Under Governance beside Settings, for the reason written above it -
       * configuring what the school is made of is administration rather than
       * recording anything. Not under Academics, which is the work done inside
       * those classes: attendance, exams, learning.
       *
       * student_records rather than roles_audit, deliberately, and it does not
       * match the write. Reading is open to everybody who may read a student -
       * the shape of the school is not a secret from the people running it, and
       * the API gates the GET exactly this way. Authoring needs roles_audit at
       * W, which the screen checks for itself and draws read-only without. A
       * rail entry gated on the write would hide the screen from a class
       * teacher who is perfectly entitled to look at it.
       */
      {
        label: 'Academic settings',
        to: '/settings/academic',
        module: 'student_records',
        icon: 'academic',
      },
    ],
  },
];

/** Every destination in the rail, which is what `isExactPath` reads. */
export const NAV_PATHS: readonly string[] = NAV.flatMap((g) => g.items.map((i) => i.to));
