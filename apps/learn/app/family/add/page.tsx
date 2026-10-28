import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TeacherCannotAddChild } from '../../../src/auth/account';
import { AddChildForm } from '../../../src/auth/add-child';
import { consentText } from '../../../src/auth/bff';
import { AuthShell } from '../../../src/auth/shell';
import { PageWrap, StateView } from '../../../src/ui/parts';
import { currentWho } from '../../session';
import { requestStrings } from '../../strings';

export const metadata: Metadata = {
  title: 'Add your child',
  robots: { index: false, follow: false },
};

/**
 * "Add your child", where the welcome screen points a parent. Signed out goes
 * to sign-in and back; a teacher account is told children belong to a parent
 * account; the consent wording not loading is the error state, because a
 * child is never added without it.
 */
export default async function AddChildPage() {
  const [{ locale, t }, who] = await Promise.all([requestStrings(), currentWho()]);
  if (!who) redirect('/sign-in?next=%2Ffamily%2Fadd');
  if (who.kind === 'teacher') {
    return (
      <AuthShell t={t} aside={false}>
        <TeacherCannotAddChild t={t} />
      </AuthShell>
    );
  }
  const consent = await consentText({});
  if (consent.kind !== 'ok') {
    return (
      <PageWrap>
        <StateView kind="error" t={{ ...t, errorTitle: t.addChildTitle, errorBody: t.consentUnavailable }} action={{ href: '/family/add', label: t.retry }} />
      </PageWrap>
    );
  }
  return (
    <AuthShell t={t} aside={false}>
      <AddChildForm locale={locale} consent={{ version: consent.version, body: consent.body }} />
    </AuthShell>
  );
}
