import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { Icon } from '../shell/icons.js';
import type { Strings } from '../i18n/strings.js';
import { cn } from '../lib/cn.js';
import type { PlanList } from './plans.source.js';
import { PRODUCT_TONES } from './product-tones.js';

/**
 * What a package is made of (ADR-0033, S4-PLT-60): five product cards to tick,
 * and under each ticked product its optional plug-in modules, on by default.
 * The product's core modules come with it and are only counted here, not
 * choosable.
 *
 * S4-PLT-62 drew it for the package dialog: tinted cards ticked by the whole
 * card, one line on what each product is, and the optional modules as pills.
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
      <legend className="sr-only">{p.packageLabel}</legend>
      <p className="m-0 text-meta text-muted-foreground">{p.packageHint}</p>
      {/*
        The checkbox is still there, for the keyboard and a screen reader, only
        drawn as the tick in the corner. items-start, so a ticked card growing
        its modules does not stretch its neighbour into an empty box.
      */}
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
        {catalogue.products.map((product) => {
          const chosen = products.includes(product.key);
          const tone = PRODUCT_TONES[product.key as keyof typeof PRODUCT_TONES];
          const optionalKeys = new Set(product.optionalModules.flatMap((m) => m.permissionKeys));
          const core = product.modules.filter((m) => !optionalKeys.has(m));
          return (
            <motion.div
              layout="position"
              key={product.key}
              data-product={product.key}
              className={cn(
                'flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-[border-color,box-shadow]',
                chosen
                  ? 'border-primary shadow-[0_0_0_1px_var(--color-primary),0_12px_28px_-16px_var(--color-primary)]'
                  : 'border-border hover:border-border-strong',
                disabled && 'opacity-60',
              )}
            >
              <label className={cn('flex items-start gap-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={chosen}
                  disabled={disabled}
                  data-product-toggle={product.key}
                  onChange={() => onChange(toggleProduct(product, products, optionalModules))}
                />
                <span
                  className={cn(
                    'flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm [&_svg]:size-5',
                    tone?.band ?? 'from-slate-400 to-slate-600',
                  )}
                  aria-hidden="true"
                >
                  {tone ? <Icon name={tone.icon} /> : null}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-bold leading-tight text-foreground">{productName(t, product.key, product.name)}</span>
                  <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted-foreground">
                    {t.platformProducts.blurbs[product.key as ProductKey] ?? ''}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-0.5 flex size-5 flex-none items-center justify-center rounded-full border transition-colors',
                    'peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background',
                    chosen ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-card',
                  )}
                >
                  {chosen ? <Check className="size-3.5" strokeWidth={3} /> : null}
                </span>
              </label>
              {chosen ? (
                <motion.div
                  className="flex flex-col gap-2 border-t border-dashed border-border pt-3"
                  initial={{ opacity: 0, y: -2 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span
                    className="text-[12px] font-semibold text-muted-foreground"
                    data-part="core-included"
                    title={core.map((m) => t.planModules.items[m]?.name ?? m).join(', ')}
                  >
                    {p.coreIncluded(core.length)}
                  </span>
                  {product.optionalModules.length > 0 ? (
                    <span className="flex flex-wrap gap-1.5">
                      {product.optionalModules.map((m) => {
                        const on = optionalModules.includes(m.key);
                        return (
                          <label
                            key={m.key}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12.5px] font-semibold transition-colors',
                              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                              disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                              on
                                ? 'border-primary/40 bg-primary/10 text-primary'
                                : 'border-border bg-card text-muted-foreground line-through decoration-muted-foreground/50 hover:text-foreground',
                            )}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={on}
                              disabled={disabled}
                              data-optional={m.key}
                              onChange={() =>
                                onChange({
                                  products: [...products],
                                  optionalModules: on ? optionalModules.filter((k) => k !== m.key) : [...optionalModules, m.key],
                                })
                              }
                            />
                            {on ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
                            {optionalName(t, m)}
                          </label>
                        );
                      })}
                    </span>
                  ) : null}
                </motion.div>
              ) : null}
            </motion.div>
          );
        })}
      </div>
    </fieldset>
  );
}
