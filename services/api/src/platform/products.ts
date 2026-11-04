import type { SchoolModule } from './school-modules';

/**
 * The five products we sell, each a named set of school modules (ADR-0026).
 *
 * Kept in code beside the module list, because what a product IS is a
 * decision the owner made and a release ships, not something an operator
 * edits on a Tuesday. What a product COSTS is data (product_price, DEC-10):
 * an operator sets it, and nothing here names a rupee.
 *
 * Every school module belongs to exactly one product. products-catalogue
 * tests fail when a module is added to the matrix and to no product, or to
 * two - otherwise a product's price quietly starts covering, or missing,
 * something new. The same lists are written once more in SQL, as
 * app_product_modules (0235), because the gate is in the database; the test
 * asserts the two are equal.
 *
 * Careers holds no module yet: its network (S4-PLT-04) is built last
 * (META-79), and a product with nothing in it opens nothing.
 */
export const PRODUCTS = {
  school_erp: {
    name: 'School ERP',
    modules: [
      'student_records',
      'attendance',
      'exams_grading',
      'fee_structure',
      'invoicing_payments',
      'staff_hr_payroll',
      'ai_student_insights',
      'fee_payments',
      'homework_submissions',
      'library',
      'hostel',
      'facilities',
      'appraisal',
      'events',
      'consent',
      'alumni',
      'donations',
      'group_benchmarking',
      'support',
      'group_finance',
      'roles_audit',
    ],
  },
  lms: { name: 'LMS', modules: ['smart_lms', 'learning_progress', 'course_purchases'] },
  transport: { name: 'Transport', modules: ['transport', 'transport_requests'] },
  marketplace: { name: 'Marketplace', modules: ['school_store', 'marketplace_purchase'] },
  careers: { name: 'Careers', modules: [] },
} as const satisfies Record<string, { name: string; modules: readonly SchoolModule[] }>;

export type ProductKey = keyof typeof PRODUCTS;

export const PRODUCT_KEYS = Object.keys(PRODUCTS) as ProductKey[];

export const isProductKey = (key: string): key is ProductKey => (PRODUCT_KEYS as string[]).includes(key);

/**
 * What every product brings with it, whichever one a school holds: the roster
 * (ADR-0026 - "the roster comes free with any product"), who may do what in
 * the school, and a way to ask us for help. A Transport-only school still has
 * pupils, still authors its own roles, and still raises a ticket.
 *
 * These stay owned by the School ERP for pricing; holding any product opens
 * them too.
 */
export const UNDER_EVERY_PRODUCT = ['student_records', 'roles_audit', 'support'] as const satisfies readonly SchoolModule[];

/** The modules a set of held products opens: theirs, and the shared ones when any is held. */
export function modulesOfProducts(held: readonly ProductKey[]): string[] {
  if (held.length === 0) return [];
  const open = new Set<string>(UNDER_EVERY_PRODUCT);
  for (const key of held) for (const m of PRODUCTS[key].modules) open.add(m);
  return [...open];
}
