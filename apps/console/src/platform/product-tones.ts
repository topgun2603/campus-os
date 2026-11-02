import type { Icon } from '../shell/icons.js';
import type { ProductKey } from './products.source.js';

/** Each product's colour, wherever the console draws it (S4-PLT-07, S4-PLT-09). */
export const PRODUCT_TONES: Record<ProductKey, { band: string; chip: string; icon: Parameters<typeof Icon>[0]['name'] }> = {
  school_erp: { band: 'from-[#2563EB] via-[#1D4ED8] to-[#1E3A8A]', chip: 'bg-[#DBEAFE] text-[#1E40AF]', icon: 'school' },
  lms: { band: 'from-[#9333EA] via-[#7E22CE] to-[#4C1D95]', chip: 'bg-[#F3E8FF] text-[#6B21A8]', icon: 'learning' },
  transport: { band: 'from-[#F59E0B] via-[#EA580C] to-[#9A3412]', chip: 'bg-[#FEF3C7] text-[#92400E]', icon: 'transport' },
  marketplace: { band: 'from-[#10B981] via-[#059669] to-[#065F46]', chip: 'bg-[#D1FAE5] text-[#065F46]', icon: 'brands' },
  careers: { band: 'from-[#F43F5E] via-[#E11D48] to-[#881337]', chip: 'bg-[#FFE4E6] text-[#9F1239]', icon: 'alumni' },
};
