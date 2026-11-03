import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { signInMethods } from '../../src/auth/bff';
import { SignUpFlow } from '../../src/auth/flows';
import { safeNext } from '../../src/auth/session';
import { AuthShell } from '../../src/auth/shell';
import { siteName } from '../../src/site';
import { currentWho } from '../session';

export const metadata: Metadata = { title: 'Start selling', robots: { index: false, follow: false } };

/** A seller signs up (S4-API-48): the business, then a proof. The vendor starts in KYC draft. */
export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [who, params, methods] = await Promise.all([currentWho(), searchParams, signInMethods({})]);
  if (who) redirect('/dashboard');
  const next = safeNext(typeof params['next'] === 'string' ? params['next'] : null, '/kyc');
  return (
    <AuthShell name={siteName()} aside="sign-up">
      <SignUpFlow methods={methods} next={next} />
    </AuthShell>
  );
}
