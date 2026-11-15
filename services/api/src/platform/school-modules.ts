/**
 * The modules a school can have, and so the modules a plan can include.
 *
 * A constant rather than a read of authz/default-matrix.json, because the
 * matrix file is found relative to the working directory and a running server
 * must not depend on where it was started. platform-plans-api.test.mjs asserts
 * this list equals the matrix's, less the add-ons, so the two cannot drift
 * without a red test.
 *
 * An add-on is a matrix module that no plan includes: it is bought beside a
 * plan, and the gate opens it on the platform's switch alone (0135). So
 * `claude_addon` (S4-API-03) is in ADDON_MODULES and not here.
 */
export const SCHOOL_MODULES = [
  'student_records',
  'attendance',
  'exams_grading',
  'fee_structure',
  'invoicing_payments',
  'staff_hr_payroll',
  'ai_student_insights',
  'smart_lms',
  'chat',
  'learning_progress',
  'course_purchases',
  'fee_payments',
  'homework_submissions',
  'library',
  'inventory',
  'hostel',
  'facilities',
  'appraisal',
  'events',
  'transport',
  'transport_requests',
  'consent',
  'alumni',
  'donations',
  'group_benchmarking',
  'school_store',
  'marketplace_purchase',
  'careers',
  'support',
  'group_finance',
  'roles_audit',
] as const;

export type SchoolModule = (typeof SCHOOL_MODULES)[number];

export const isSchoolModule = (key: string): key is SchoolModule =>
  (SCHOOL_MODULES as readonly string[]).includes(key);

/** Matrix modules a school buys beside its plan; the gate opens each on its own switch. */
export const ADDON_MODULES = ['claude_addon'] as const;
