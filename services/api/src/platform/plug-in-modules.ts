import type { ProductKey } from './products';
import type { SchoolModule } from './school-modules';

/**
 * The fourteen plug-in modules: what a school holds inside the products it
 * buys (ADR-0029, S4-API-41).
 *
 * Owner, 2026-11-01: "I just need the 5 products, not 13 sellable products,
 * but the 13 modules should be able to plug and play". A product is what we
 * sell (products.ts); a plug-in module is a named group of permission keys -
 * the module cells on role_grant - that a school has or does not have inside
 * it. Its core modules come with the product; its optional ones are switched
 * per school (S4-API-42).
 *
 * Kept in code beside the product list, like it, because what a module
 * contains ships with a release. Its price is data (DEC-10), never here.
 *
 * plug-in-modules tests fail when a permission key belongs to no plug-in
 * module or to two, when a module's keys are not all in its product, and when
 * a dependency names a module that does not exist.
 */

export const PLUG_IN_MODULE_KEYS = [
  'administrative',
  'academics',
  'examinations',
  'accounts',
  'library',
  'inventory',
  'hostel',
  'events',
  'sports',
  'communication',
  'learning',
  'transport',
  'store',
  'careers',
] as const;

export type PlugInModuleKey = (typeof PLUG_IN_MODULE_KEYS)[number];

/**
 * One module needs another. `when` names the condition under which it does,
 * for a dependency that holds only sometimes; absent, it always does.
 */
export interface ModuleNeed {
  readonly module: PlugInModuleKey;
  readonly when?: 'fees_collected_through_us';
  readonly why: string;
}

export interface PlugInModule {
  readonly key: PlugInModuleKey;
  readonly name: string;
  /** The product that owns it, and whose price covers it. */
  readonly product: ProductKey;
  /** Comes with the product, and cannot be switched off inside it. */
  readonly core: boolean;
  /**
   * Comes with every product, not only its own (ADR-0029: the Administrative
   * roster and Communication are under every product).
   */
  readonly everyProduct: boolean;
  /** The permission module keys (role_grant cells) it is today. */
  readonly permissionKeys: readonly SchoolModule[];
  /** Keys the ADR gives it that do not exist yet; listed so nobody invents a second home for them. */
  readonly plannedKeys: readonly string[];
  readonly needs: readonly ModuleNeed[];
}

const define = (m: Omit<PlugInModule, 'everyProduct' | 'plannedKeys' | 'needs'> & Partial<PlugInModule>): PlugInModule => ({
  everyProduct: false,
  plannedKeys: [],
  needs: [],
  ...m,
});

/** In the ADR-0029 table's order: the School ERP's, then each other product's. */
export const PLUG_IN_MODULES: readonly PlugInModule[] = [
  define({
    key: 'administrative',
    name: 'Administrative',
    product: 'school_erp',
    core: true,
    everyProduct: true,
    permissionKeys: [
      'student_records',
      'staff_hr_payroll',
      'roles_audit',
      'consent',
      'support',
      'alumni',
      'donations',
      'group_benchmarking',
    ],
  }),
  define({
    key: 'academics',
    name: 'Academics',
    product: 'school_erp',
    core: true,
    permissionKeys: ['attendance', 'homework_submissions', 'ai_student_insights', 'appraisal'],
    plannedKeys: ['timetable'],
  }),
  define({
    key: 'examinations',
    name: 'Examinations',
    product: 'school_erp',
    core: false,
    permissionKeys: ['exams_grading'],
    needs: [{ module: 'academics', why: 'Report cards are built from classes, subjects and attendance.' }],
  }),
  define({
    key: 'accounts',
    name: 'Accounts',
    product: 'school_erp',
    core: false,
    permissionKeys: ['fee_structure', 'invoicing_payments', 'fee_payments', 'group_finance'],
  }),
  define({ key: 'library', name: 'Library', product: 'school_erp', core: false, permissionKeys: ['library'] }),
  define({
    key: 'inventory',
    name: 'Inventory',
    product: 'school_erp',
    core: false,
    permissionKeys: ['inventory'],
  }),
  define({
    key: 'hostel',
    name: 'Hostel',
    product: 'school_erp',
    core: false,
    permissionKeys: ['hostel', 'facilities'],
    needs: [
      { module: 'accounts', when: 'fees_collected_through_us', why: 'Hostel fees are invoiced and collected by Accounts.' },
    ],
  }),
  define({ key: 'events', name: 'Events', product: 'school_erp', core: false, permissionKeys: ['events'] }),
  define({ key: 'sports', name: 'Sports', product: 'school_erp', core: false, permissionKeys: [], plannedKeys: ['sports'] }),
  define({
    key: 'communication',
    name: 'Communication',
    product: 'school_erp',
    core: true,
    everyProduct: true,
    /*
     * chat (ADR-0035, S4-API-110): conversations between the school, teachers,
     * pupils and families. Like Administrative's staff register, the key is the
     * School ERP's own and opens with the ERP, not with every product - the
     * owner kept a Transport-only school out of chat. Notices and push are the
     * planned key, still S4-API-43's, and are what a Transport-only parent is
     * messaged by.
     */
    permissionKeys: ['chat'],
    plannedKeys: ['communication'],
  }),
  define({
    key: 'learning',
    name: 'Learning',
    product: 'lms',
    core: true,
    permissionKeys: ['smart_lms', 'learning_progress', 'course_purchases'],
  }),
  define({ key: 'transport', name: 'Transport', product: 'transport', core: true, permissionKeys: ['transport', 'transport_requests'] }),
  define({
    key: 'store',
    name: 'Store',
    product: 'marketplace',
    core: true,
    permissionKeys: ['school_store', 'marketplace_purchase'],
    needs: [
      { module: 'accounts', when: 'fees_collected_through_us', why: 'Orders are paid and settled through Accounts.' },
    ],
  }),
  define({ key: 'careers', name: 'Careers', product: 'careers', core: true, permissionKeys: ['careers'] }),
];

export const isPlugInModuleKey = (key: string): key is PlugInModuleKey =>
  (PLUG_IN_MODULE_KEYS as readonly string[]).includes(key);

export const plugInModule = (key: PlugInModuleKey): PlugInModule => {
  const found = PLUG_IN_MODULES.find((m) => m.key === key);
  if (!found) throw new Error(`No plug-in module ${key}`);
  return found;
};

/** The plug-in module a permission key belongs to, or undefined for an add-on or a platform key. */
export const plugInModuleOf = (permissionKey: string): PlugInModule | undefined =>
  PLUG_IN_MODULES.find((m) => (m.permissionKeys as readonly string[]).includes(permissionKey));
