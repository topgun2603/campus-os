'use client';

/**
 * What the candidate's screens share: reading the profile and applications
 * through this site's own route handlers (TanStack Query), and drawing the
 * states a read can end in - loading, offline, no permission, error - the
 * same way on each.
 */
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ApplicationList, Candidate } from '../careers-api.ts';
import type { ClientError, Outcome } from '../auth/client.ts';
import { getJson } from '../auth/client.ts';
import { Button } from '../ui/button.tsx';
import { useOnline } from '../ui/motion.tsx';
import { Band, PageWrap, StateView } from '../ui/parts.tsx';

async function read<T>(path: string): Promise<Outcome<T>> {
  return getJson<T>(path);
}

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => read<Candidate>('/api/careers/me'), staleTime: 30_000 });
}

export function useApplications() {
  return useQuery({ queryKey: ['applications'], queryFn: () => read<ApplicationList>('/api/careers/me/applications'), staleTime: 15_000 });
}

/**
 * A failed read, as its state. `expired` and `forbidden` are the
 * no-permission state with a way to sign in that comes back here.
 */
export function FailedRead({ error, next, onRetry }: { error: ClientError; next: string; onRetry: () => void }) {
  const online = useOnline();
  if (error === 'expired' || error === 'forbidden') {
    return <StateView kind="noPermission" action={{ href: `/sign-in?next=${encodeURIComponent(next)}`, label: 'Sign in' }} />;
  }
  const retry = (
    <Button type="button" variant="outline" size="lg" onClick={onRetry}>
      Try again
    </Button>
  );
  if (error === 'offline' || !online) return <StateView kind="offline" action={retry} />;
  if (error === 'busy') return <StateView kind="busy" action={retry} />;
  return <StateView kind="error" action={retry} />;
}

/**
 * Draws a candidate read: the skeleton while it loads (shaped like the
 * screen), the failure state, or the screen.
 */
export function WithRead<T>({ query, skeleton, next, children, band = true }: { query: { data: Outcome<T> | undefined; isPending: boolean; refetch: () => unknown }; skeleton: ReactNode; next: string; children: (data: T) => ReactNode; band?: boolean }) {
  if (query.isPending || !query.data) return <>{skeleton}</>;
  if (!query.data.ok) {
    const failed = <FailedRead error={query.data.error} next={next} onRetry={() => void query.refetch()} />;
    // A screen whose own band failed to load still opens with one, like every page.
    return band ? (
      <>
        <Band className="-mt-16 h-40 pt-16" />
        <PageWrap>{failed}</PageWrap>
      </>
    ) : (
      failed
    );
  }
  return <>{children(query.data.data)}</>;
}

/** "Ananya Krishnan" -> "AK". */
export const nameInitials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => (Array.from(w)[0] ?? '').toUpperCase())
    .join('') || '?';

export const shortDate = (iso: string): string => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));

export const longDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
