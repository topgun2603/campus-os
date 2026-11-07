/** The five worlds, in the order the site walks through them. */
export type WorldKey = 'erp' | 'learn' | 'transport' | 'vendor' | 'careers';

export const PRODUCTS: readonly { key: WorldKey; name: string; line: string; href: string; dot: string }[] = [
  { key: 'erp', name: 'ERP', line: 'The whole school, one record', href: '/erp', dot: 'var(--cos-color-surface-ink)' },
  { key: 'learn', name: 'Learn', line: 'Courses that pull children in', href: '/learn', dot: 'var(--cos-brand-learn-base)' },
  { key: 'transport', name: 'Transport', line: 'Every bus, every child, right now', href: '/transport', dot: 'var(--cos-brand-transport-look-cta)' },
  { key: 'vendor', name: 'Vendor', line: 'Sell to every school, once', href: '/vendor', dot: 'var(--cos-brand-vendor-base)' },
  { key: 'careers', name: 'Careers', line: 'Teachers and the schools that need them', href: '/careers', dot: 'var(--cos-brand-careers-look-cta)' },
];

export const nextAfter = (key: WorldKey) => PRODUCTS[(PRODUCTS.findIndex((p) => p.key === key) + 1) % PRODUCTS.length]!;
