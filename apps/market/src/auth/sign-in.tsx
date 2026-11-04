'use client';

/**
 * Signing in: a school buyer with the console account they already have (no
 * second password to remember), or a parent with a code to their phone. In
 * a demo, one tap signs in as a sample buyer of either kind.
 */
import { ArrowRight, Building2, Smartphone, UserRound, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Appear, Shake, Spinner } from '../ui/motion.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx';

const field = 'h-12 w-full rounded-xl border border-input bg-card px-4 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15';

const MESSAGES: Record<string, string> = {
  'wrong-credentials': 'That email and password do not match an account at this school.',
  'wrong-code': 'That code is not right, or it has expired. Ask for a new one.',
  unreachable: 'We could not reach the school’s system. Check your connection and try again.',
  busy: 'Too many tries. Wait a minute and try again.',
  invalid: 'Check the details and try again.',
  csrf: 'This page has been open a long time. Reload it and try again.',
};

async function postJson(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { status: 0, data: { error: 'unreachable' } };
  }
}

export function SignIn({ next, demo, initial }: { next: string; demo: boolean; initial: 'school' | 'parent' }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [phoneSent, setPhoneSent] = useState<string | null>(null);

  const fail = (code: unknown) => {
    setError(MESSAGES[String(code)] ?? 'Something went wrong. Try again in a moment.');
    setNonce((n) => n + 1);
  };

  const demoAs = async (as: 'school' | 'parent' | 'shopper') => {
    setBusy(as);
    setError(null);
    const r = await postJson('/api/auth/demo', { as });
    if (r.status === 200) window.location.href = next;
    else {
      setBusy(null);
      fail(r.data['error']);
    }
  };

  const school = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy('school-form');
    setError(null);
    const r = await postJson('/api/auth/school', { school: f.get('school'), email: f.get('email'), password: f.get('password') });
    if (r.status === 200) window.location.href = next;
    else {
      setBusy(null);
      fail(r.data['error']);
    }
  };

  const parent = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy('parent-form');
    setError(null);
    if (!phoneSent) {
      const r = await postJson('/api/auth/parent/code', { school: f.get('school'), phone: f.get('phone') });
      setBusy(null);
      if (r.status === 200) setPhoneSent(String(r.data['phone']));
      else fail(r.data['error']);
      return;
    }
    const r = await postJson('/api/auth/parent/verify', { school: f.get('school'), phone: phoneSent, code: f.get('code') });
    if (r.status === 200) window.location.href = next;
    else {
      setBusy(null);
      fail(r.data['error']);
    }
  };

  return (
    <div>
      <h1 className="display text-[28px] leading-tight sm:text-[34px]">
        Welcome <span>back.</span>
      </h1>
      <p className="mt-3 text-[15px] text-muted-foreground">Sign in to order, track and collect. Schools use their console account.</p>

      {demo ? (
        <div className="mt-8 space-y-3">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Try it with a sample buyer</p>
          {(
            [
              ['shopper', UserRound, 'Priya Nair', 'Anyone buying for themselves: no school needed'],
              ['school', Building2, 'Anita Rao', 'Purchase officer, Greenfield Public School · 3 campuses'],
              ['parent', Users, 'Rahul Menon', 'Parent of Aarav (Class 6) and Diya (Class 2)'],
            ] as const
          ).map(([as, Icon, name, sub]) => (
            <button
              key={as}
              type="button"
              onClick={() => demoAs(as)}
              disabled={busy !== null}
              className={cn('group flex w-full items-center gap-4 rounded-2xl border bg-card p-4 text-left shadow-soft hover:border-foreground/30 disabled:opacity-60', initial === as && 'border-foreground/30')}
            >
              <span className={cn('grid size-12 flex-none place-items-center rounded-xl', as === 'school' ? 'bg-ink text-white' : as === 'parent' ? 'bg-secondary text-secondary-foreground' : 'bg-accent text-accent-foreground')}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Continue as {name}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{sub}</span>
              </span>
              {busy === as ? <Spinner className="size-5" /> : <ArrowRight className="size-5 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />}
            </button>
          ))}
          <div className="flex items-center gap-3 pt-4 text-[12px] text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or with a real account <span className="h-px flex-1 bg-border" />
          </div>
        </div>
      ) : null}

      <Shake nonce={nonce}>
        <Appear show={error !== null}>
          <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-[14px] text-destructive">
            {error}
          </p>
        </Appear>
      </Shake>

      <Tabs defaultValue={initial} className="mt-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="school">School</TabsTrigger>
          <TabsTrigger value="parent">Parent</TabsTrigger>
        </TabsList>
        <TabsContent value="school">
          <form onSubmit={school} className="mt-5 space-y-3" noValidate>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">School code</span>
              <input name="school" required autoComplete="organization" placeholder="greenfield" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">Work email</span>
              <input name="email" type="email" required autoComplete="username" placeholder="purchase@yourschool.in" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">Password</span>
              <input name="password" type="password" required autoComplete="current-password" className={field} />
            </label>
            <Button type="submit" variant="ink" size="lg" className="mt-2 w-full" disabled={busy !== null}>
              {busy === 'school-form' ? <Spinner className="size-5" /> : null} Sign in to buy for your school
            </Button>
          </form>
        </TabsContent>
        <TabsContent value="parent">
          <form onSubmit={parent} className="mt-5 space-y-3" noValidate>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">Your child&rsquo;s school code</span>
              <input name="school" required placeholder="greenfield" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">Mobile number</span>
              <input name="phone" type="tel" required inputMode="tel" autoComplete="tel-national" placeholder="98450 12345" className={field} readOnly={phoneSent !== null} />
            </label>
            {phoneSent ? (
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium">The 6-digit code we sent to {phoneSent}</span>
                <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={cn(field, 'tracking-[0.4em]')} />
              </label>
            ) : null}
            <Button type="submit" variant="ink" size="lg" className="mt-2 w-full" disabled={busy !== null}>
              {busy === 'parent-form' ? <Spinner className="size-5" /> : <Smartphone aria-hidden="true" />} {phoneSent ? 'Sign in' : 'Send me a code'}
            </Button>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
