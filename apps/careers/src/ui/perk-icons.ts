/** The icon for each perk key, shared by the job card and the job page. */
import { BedDouble, BusFront, HeartPulse, HandCoins, PiggyBank, ShieldCheck, Soup, GraduationCap, CalendarCheck, type LucideIcon } from 'lucide-react';
import type { PerkKey } from '../careers-api.ts';

export const PERK_ICON: Record<PerkKey, LucideIcon> = {
  pf: PiggyBank,
  esi: ShieldCheck,
  gratuity: HandCoins,
  medical: HeartPulse,
  housing: BedDouble,
  meals: Soup,
  transport: BusFront,
  child_fee_waiver: GraduationCap,
  paid_leave: CalendarCheck,
};
