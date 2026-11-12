import { motion } from 'framer-motion';
import type { Strings } from '../i18n/strings.js';
import { cn } from '../lib/cn.js';
import type { PlanList } from './plans.source.js';

/**
 * What a package is made of (ADR-0033, S4-PLT-60): five product cards to tick,
 * and under each ticked product its optional plug-in modules, on by default.
 * The product's core modules come with it and are only counted here, not
 * choosable.
 */
export type CatalogueProduct = NonNullable<PlanList['products']>[number];

export interface PlanCatalogue {
  products: NonNullable<PlanList['products']>;
  shared: readonly string[];
}

type ProductKey = keyof Strings['platformProducts']['names'];

/** A product's name in the console's language; the API's for one no string names yet. */
export function productName(t: Strings, key: string, fallback?: string): string {
  return t.platformProducts.names[key as ProductKey] ?? fallback ?? key;
}

/** A module's name: the console's, else the catalogue's. */
const optionalName = (t: Strings, m: CatalogueProduct['optionalModules'][number]): string =>
  t.planModules.items[m.key]?.name ?? m.name;

/** The package's products as small chips, by name and in the order given. */
export function ProductChips({ keys, t, part = 'product-chips' }: { keys: readonly string[]; t: Strings; part?: string }) {
  if (keys.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5" data-part={part}>
      {keys.map((key) => (
        <span
          key={key}
          data-product-chip={key}
          className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[12px] font-semibold text-foreground"
        >
          {productName(t, key)}
        </span>
      ))}
    </span>
  );
}

/** Ticking a product takes its optional modules with it, on; unticking drops them. */
export function toggleProduct(
  product: CatalogueProduct,
  products: readonly string[],
  optional: readonly string[],
): { products: string[]; optionalModules: string[] } {
  const own = product.optionalModules.map((m) => m.key);
  if (products.includes(product.key)) {
    return { products: products.filter((k) => k !== product.key), optionalModules: optional.filter((k) => !own.includes(k)) };
  }
  return { products: [...products, product.key], optionalModules: [...optional, ...own.filter((k) => !optional.includes(k))] };
}

export function PackagePicker({
  catalogue,
  products,
  optionalModules,
  disabled,
  onChange,
  t,
}: {
  catalogue: PlanCatalogue;
  products: readonly string[];
  optionalModules: readonly string[];
  /** A plan schools are on: its package cannot change under them. */
  disabled: boolean;
  onChange: (next: { products: string[]; optionalModules: string[] }) => void;
  t: Strings;
}) {
  const p = t.platformTenants;
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0" data-part="package-picker" disabled={disabled}>
      <legend className="cos-type-section-label mb-1 p-0">{p.packageLabel}</legend>
      <p className="m-0 text-meta text-muted-foreground">{p.packageHint}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {catalogue.products.map((product) => {
          const chosen = products.includes(product.key);
          const optionalKeys = new Set(product.optionalModules.flatMap((m) => m.permissionKeys));
          const core = product.modules.filter((m) => !optionalKeys.has(m));
          return (
            <div
              key={product.key}
              data-product={product.key}
              className={cn(
                'flex flex-col gap-2.5 rounded-2xl border p-4 transition-colors',
                chosen ? 'border-primary bg-card shadow-raised' : 'border-border bg-card',
                disabled && 'opacity-70',
              )}
            >
              <label className="flex cursor-pointer items-center gap-2.5 text-[15px] font-bold text-foreground">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={chosen}
                  disabled={disabled}
                  data-product-toggle={product.key}
                  onChange={() => onChange(toggleProduct(product, products, optionalModules))}
                />
                {productName(t, product.key, product.name)}
              </label>
              {chosen ? (
                <motion.div
                  className="flex flex-col gap-2"
                  initial={{ opacity: 0, y: 2 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  <span
                    className="text-meta text-muted-foreground"
                    data-part="core-included"
                    title={core.map((m) => t.planModules.items[m]?.name ?? m).join(', ')}
                  >
                    {p.coreIncluded(core.length)}
                  </span>
                  {product.optionalModules.map((m) => (
                    <label key={m.key} className="flex cursor-pointer items-center gap-2 text-body text-foreground">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={optionalModules.includes(m.key)}
                        disabled={disabled}
                        data-optional={m.key}
                        onChange={() =>
                          onChange({
                            products: [...products],
                            optionalModules: optionalModules.includes(m.key)
                              ? optionalModules.filter((k) => k !== m.key)
                              : [...optionalModules, m.key],
                          })
                        }
                      />
                      {optionalName(t, m)}
                    </label>
                  ))}
                </motion.div>
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
