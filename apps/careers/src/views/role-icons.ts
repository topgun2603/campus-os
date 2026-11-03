import {
  Atom,
  Baby,
  BookOpen,
  Bus,
  Calculator,
  ClipboardList,
  ConciergeBell,
  FlaskConical,
  HeartHandshake,
  Landmark,
  Library,
  MessageCircleHeart,
  Shapes,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '../careers-api.ts';

/** One drawn sign per role, for the role tiles and the board's filter. */
export const ROLE_ICON: Record<Role, LucideIcon> = {
  pgt: Atom,
  tgt: BookOpen,
  prt: Shapes,
  'pre-primary': Baby,
  'special-educator': HeartHandshake,
  'sports-coach': Trophy,
  coordinator: ClipboardList,
  'vice-principal': Landmark,
  counsellor: MessageCircleHeart,
  librarian: Library,
  'lab-assistant': FlaskConical,
  accountant: Calculator,
  'transport-manager': Bus,
  'front-office': ConciergeBell,
};
