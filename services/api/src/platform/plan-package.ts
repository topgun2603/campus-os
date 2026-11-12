import { UnprocessableEntityException } from '@nestjs/common';
import { isPlugInModuleKey, PLUG_IN_MODULE_KEYS, PLUG_IN_MODULES, plugInModule, type PlugInModuleKey } from './plug-in-modules';
import { isProductKey, modulesOfProducts, PRODUCT_KEYS, PRODUCTS, type ProductKey, UNDER_EVERY_PRODUCT } from './products';
import { ADDON_MODULES, SCHOOL_MODULES } from './school-modules';

/**
 * A plan is a package: products, and the optional plug-in modules inside them
 * it includes (ADR-0033, S4-API-61). Everything else about a plan - its module
 * list, what assigning it writes - follows from these two lists, here.
 */
export interface PlanPackage {
  products: ProductKey[];
  optionalModules: PlugInModuleKey[];
}

/**
 * The package as the operator chose it, checked: at least one product, every
 * key known, each optional module optional and inside a chosen product, and
 * every need that always holds met. A need that holds only when fees are
 * collected through us (Hostel and Store on Accounts) is a fact about a
 * school, not a package, so it is checked when a module is switched, not here.
 * Refused with 422 and what is wrong; returned in catalogue order.
 */
export function cleanPackage(products: readonly string[], optionalModules: readonly string[]): PlanPackage {
  const addons = [...products, ...optionalModules].filter((m) => (ADDON_MODULES as readonly string[]).includes(m));
  if (addons.length > 0) {
    throw new UnprocessableEntityException(
      `${addons.join(', ')} is an add-on, bought beside a plan and switched per school, not something a package holds.`,
    );
  }
  const unknownProducts = products.filter((p) => !isProductKey(p));
  if (unknownProducts.length > 0) {
    throw new UnprocessableEntityException(`Not a product: ${unknownProducts.join(', ')}. A package holds ${PRODUCT_KEYS.join(', ')}.`);
  }
  const chosen = PRODUCT_KEYS.filter((k) => products.includes(k));
  if (chosen.length === 0) throw new UnprocessableEntityException('A package holds at least one product.');

  const unknownModules = optionalModules.filter((m) => !isPlugInModuleKey(m));
  if (unknownModules.length > 0) {
    throw new UnprocessableEntityException(`Not a plug-in module: ${unknownModules.join(', ')}.`);
  }
  const included = PLUG_IN_MODULE_KEYS.filter((k) => optionalModules.includes(k));
  for (const key of included) {
    const m = plugInModule(key);
    if (m.core) {
      throw new UnprocessableEntityException(
        `${m.name} is core to ${PRODUCTS[m.product].name}: it comes with the product, and a package does not list it.`,
      );
    }
    if (!chosen.includes(m.product)) {
      throw new UnprocessableEntityException(
        `${m.name} is inside ${PRODUCTS[m.product].name}, which this package does not hold.`,
      );
    }
    for (const need of m.needs) {
      if (need.when) continue;
      const needed = plugInModule(need.module);
      const has = chosen.includes(needed.product) && (needed.core || included.includes(needed.key));
      if (!has) throw new UnprocessableEntityException(`${m.name} needs ${needed.name}. ${need.why}`);
    }
  }
  return { products: chosen, optionalModules: included };
}

/** The optional modules of the package's products it leaves out: switched off for a school on it. */
export const leftOut = (p: PlanPackage): PlugInModuleKey[] =>
  PLUG_IN_MODULES.filter((m) => !m.core && p.products.includes(m.product) && !p.optionalModules.includes(m.key)).map(
    (m) => m.key,
  );

/**
 * The school modules the package opens: its products' modules and the shared
 * ones, less the keys of every optional module it leaves out. Exactly what the
 * gate (0276) opens for a school holding these products with those switched
 * off; it is the plan's `modules`, kept for reading.
 */
export function packageModules(p: PlanPackage): string[] {
  const off = new Set<string>(leftOut(p).flatMap((k) => plugInModule(k).permissionKeys));
  const open = modulesOfProducts(p.products);
  return SCHOOL_MODULES.filter((m) => open.includes(m) && !off.has(m));
}

/**
 * The package a hand-picked module list belongs to, as migration 0276 converts
 * one: a product when any of its own modules is listed (not counting the three
 * every product brings), the School ERP when only those three are, and each
 * optional module any of whose keys is listed. The console's plan form uses
 * the same rule until it chooses products itself (S4-PLT-60).
 */
export function packageOfModules(modules: readonly string[]): PlanPackage {
  const shared = UNDER_EVERY_PRODUCT as readonly string[];
  let products = PRODUCT_KEYS.filter((k) =>
    (PRODUCTS[k].modules as readonly string[]).some((m) => !shared.includes(m) && modules.includes(m)),
  );
  if (products.length === 0 && modules.some((m) => shared.includes(m))) products = ['school_erp'];
  const optionalModules = PLUG_IN_MODULES.filter(
    (m) => !m.core && products.includes(m.product) && m.permissionKeys.some((k) => modules.includes(k)),
  ).map((m) => m.key);
  return { products, optionalModules };
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

export const samePackage = (a: PlanPackage, b: PlanPackage): boolean =>
  sameSet(a.products, b.products) && sameSet(a.optionalModules, b.optionalModules);
