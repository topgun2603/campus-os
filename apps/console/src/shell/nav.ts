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
  /** Whether this section can carry a badge of things awaiting a human. */
  readonly canAwait?: boolean;
}

export interface NavGroup {
  readonly pillar: string;
  readonly items: readonly NavItem[];
}

export const NAV: readonly NavGroup[] = [
  {
    pillar: 'Today',
    items: [{ label: 'Dashboard', to: '/', module: 'student_records' }],
  },
  {
    pillar: 'People',
    items: [{ label: 'Students', to: '/students', module: 'student_records' }],
  },
  {
    pillar: 'Academics',
    items: [
      { label: 'Attendance', to: '/attendance', module: 'attendance' },
      { label: 'Exams', to: '/exams', module: 'exams_grading', canAwait: true },
      { label: 'Learning', to: '/lms', module: 'smart_lms' },
    ],
  },
  {
    pillar: 'Money',
    items: [
      { label: 'Fee structure', to: '/fees', module: 'fee_structure' },
      { label: 'Invoices', to: '/invoices', module: 'invoicing_payments', canAwait: true },
    ],
  },
  {
    pillar: 'Operations',
    items: [{ label: 'Transport', to: '/transport', module: 'transport' }],
  },
  {
    pillar: 'Governance',
    items: [{ label: 'Roles & audit', to: '/governance', module: 'roles_audit' }],
  },
];
