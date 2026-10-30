'use client';

/**
 * One TanStack Query client for the site's lists (S4-PUB-19), so a page and
 * the table beside it share what they fetched, and a list opened twice in a
 * visit does not ask twice inside its stale time. Made per browser tab, never
 * on the server: a client shared across requests would share data across
 * people.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { refetchOnWindowFocus: false, gcTime: 5 * 60_000 },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
