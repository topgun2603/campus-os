import type { Metadata } from 'next';
import { SignedInAlready } from '../../src/auth/account';
import { signInMethods } from '../../src/auth/bff';
import { SignUpFlow } from '../../src/auth/flows';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

export const metadata: Metadata = {
  title: 'Create your account',
  robots: { index: false, follow: false },
};

/**
 * Sign-up for adults: a parent or learner, or a teacher (`?as=teacher`
 * preselects it). No age question and no child path (ADR-0020 section 4).
 */
export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ locale, t }, who, params, methods] = await Promise.all([requestStrings(), currentWho(), searchParams, signInMethods({})]);
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null);
  return (
    <AuthShell t={t}>
      {who ? (
        <SignedInAlready t={t} who={who} next={next} />
      ) : (
        <SignUpFlow locale={locale} next={next} initialKind={params['as'] === 'teacher' ? 'teacher' : 'learner'} methods={methods} />
      )}
    </AuthShell>
  );
}
