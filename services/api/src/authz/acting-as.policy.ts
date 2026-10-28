import { SetMetadata } from '@nestjs/common';
import type { PermissionRequirement } from './permission.decorator';

/**
 * What a platform operator acting as one of a school's users may never do
 * (S4-PLT-03, ADR-0021) - in one place, asked by PermissionGuard on every
 * route before anything else, so no controller has to remember it.
 *
 * Reads are what the session is for and always pass to the ordinary check,
 * which answers with the user's own grants. A write passes only when the
 * route declares a school module and that module is not one of these:
 *
 *   money      payout account, refunds, payments, payroll, donations, the
 *              Claude add-on's spend: the escrow rule, and the two-person
 *              rule for the linked account, are not things a third person
 *              in somebody else's name takes part in.
 *   consent    a guardian's consent is the guardian's own act.
 *   roles      who holds what is the school's to author.
 *
 * And it fails closed: a write that declares no module at all - confirming
 * a model's proposal (AI confirm, which reads its module from the row), an
 * approval decision, anything on the platform - is refused too. A new
 * undeclared write route is therefore refused while acting as somebody
 * until somebody decides otherwise, rather than allowed until somebody
 * notices. The only way past is `AllowWhileActingAs`, and its one use is
 * signing out, which is how the session ends.
 *
 * A read-only session (a parent's or a pupil's account) may write nothing.
 */
export const NOT_WHILE_ACTING_AS: Readonly<Record<string, 'money' | 'consent' | 'roles'>> = {
  invoicing_payments: 'money',
  fee_payments: 'money',
  course_purchases: 'money',
  donations: 'money',
  staff_hr_payroll: 'money',
  claude_addon: 'money',
  consent: 'consent',
  roles_audit: 'roles',
};

export type ActingAsRefusal = 'read_only' | 'money' | 'consent' | 'roles' | 'undeclared';

export const ALLOW_WHILE_ACTING_AS = 'authz:allow-while-acting-as';

/** For signing out, and nothing else: it is how an acting-as session ends. */
export const AllowWhileActingAs = () => SetMetadata(ALLOW_WHILE_ACTING_AS, true);

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function actingAsRefusal(input: {
  method: string;
  requirement: PermissionRequirement | undefined;
  readOnly: boolean;
  allowed: boolean;
}): ActingAsRefusal | null {
  if (SAFE.has(input.method.toUpperCase())) return null;
  if (input.allowed) return null;
  if (input.readOnly) return 'read_only';
  if (!input.requirement) return 'undeclared';
  return NOT_WHILE_ACTING_AS[input.requirement.module] ?? null;
}

export const ACTING_AS_REFUSED: Readonly<Record<ActingAsRefusal, string>> = {
  read_only: 'You are acting as a parent or pupil, which is read-only. Nothing can be changed in their name.',
  money: 'Money cannot be moved, refunded or redirected while acting as somebody. The school does it itself.',
  consent: 'Consent cannot be recorded or withdrawn while acting as somebody. It is the family’s own act.',
  roles: 'Roles and permissions cannot be changed while acting as somebody.',
  undeclared:
    'Not while acting as somebody: confirming an AI proposal, deciding an approval and every platform action are the person’s own.',
};
