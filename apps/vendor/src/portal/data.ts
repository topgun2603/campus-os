'use client';

/**
 * The portal's reads from the browser, through this site's /api/vendor
 * routes (the access token lives only there), on TanStack Query so the
 * sidebar, the top bar and the page share one fetch. Never throws to the
 * page: an error is a word the screen has a state for.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ClientError } from '../auth/client.ts';
import { useOnline } from '../ui/motion.tsx';
import type { VendorKyc, VendorOrder, VendorPayouts } from '../vendor/model.ts';

export class ReadError extends Error {
  constructor(readonly kind: ClientError | 'notFound' | 'invalid') {
    super(kind);
  }
}

const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export async function getJson<T>(path: string): Promise<T> {
  if (offline()) throw new ReadError('offline');
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
  } catch {
    throw new ReadError(offline() ? 'offline' : 'unreachable');
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // A proxy's HTML page: the status says enough.
  }
  if (response.ok) return data as T;
  throw new ReadError(typeof data['error'] === 'string' ? (data['error'] as ClientError) : response.status === 429 ? 'busy' : 'server');
}

export interface Overview {
  kyc: VendorKyc;
  orders: VendorOrder[] | null;
  payouts: VendorPayouts | null;
  problems: { orders: string | null; payouts: string | null };
}

const retry = (count: number, error: unknown) => count < 2 && error instanceof ReadError && (error.kind === 'server' || error.kind === 'unreachable');

/** A session that ended goes back to sign-in, and comes back here after. */
export function useSignInOnExpiry(error: unknown) {
  useEffect(() => {
    if (error instanceof ReadError && error.kind === 'expired') {
      window.location.assign(`/sign-in?reason=expired&next=${encodeURIComponent(window.location.pathname)}`);
    }
  }, [error]);
}

export function useOverview() {
  const online = useOnline();
  const q = useQuery<Overview, Error>({
    queryKey: ['overview'],
    queryFn: () => getJson<Overview>('/api/vendor/overview'),
    retry,
    staleTime: 30_000,
  });
  useSignInOnExpiry(q.error);
  // Back online after an offline start: load without being asked.
  const { refetch, error } = q;
  useEffect(() => {
    if (online && error instanceof ReadError && error.kind === 'offline') void refetch();
  }, [online, error, refetch]);
  return q;
}

/** After a write: everything the portal shows is read again. */
export function useRefreshAll() {
  const client = useQueryClient();
  return () => client.invalidateQueries();
}

export const errorKind = (error: unknown, online: boolean): string => (!online ? 'offline' : error instanceof ReadError ? error.kind : 'server');
