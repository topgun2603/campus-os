/**
 * The modules a school can have, and so the modules a plan can include.
 *
 * A constant rather than a read of authz/default-matrix.json, because the
 * matrix file is found relative to the working directory and a running server
 * must not depend on where it was started. platform-plans-api.test.mjs asserts
 * this list equals the matrix's, so the two cannot drift without a red test.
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
  'learning_progress',
  'course_purchases',
  'fee_payments',
  'homework_submissions',
  'library',
  'hostel',
  'facilities',
  'appraisal',
  'events',
  'transport',
  'consent',
  'roles_audit',
] as const;

export type SchoolModule = (typeof SCHOOL_MODULES)[number];

export const isSchoolModule = (key: string): key is SchoolModule =>
  (SCHOOL_MODULES as readonly string[]).includes(key);
