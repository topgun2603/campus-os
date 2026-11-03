'use client';

import { Button } from '../src/ui/button';
import { useOnline } from '../src/ui/motion';
import { StateView } from '../src/ui/states';

/**
 * Anything a page threw. Offline when the browser says so (a client-side
 * navigation that could not reach the server), the error state otherwise.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-lg rounded-card border bg-card shadow-card">
        <StateView
          kind={online ? 'error' : 'offline'}
          action={
            <Button variant="outline" onClick={() => reset()}>
              Try again
            </Button>
          }
        />
      </div>
    </main>
  );
}
