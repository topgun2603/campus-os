'use client';

import { Button } from '../src/ui/button';
import { useOnline } from '../src/ui/motion';

/** Anything a page threw; offline when the browser says so. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  return (
    <main id="main" className="grid min-h-dvh place-content-center gap-6 px-4 text-center">
      <h1 className="font-display text-4xl font-bold tracking-[-0.03em]">{online ? 'That did not load.' : 'You are offline.'}</h1>
      <p className="text-lg opacity-70">{online ? 'Nothing is lost. Try it once more.' : 'Connect to the internet and try again.'}</p>
      <div>
        <Button variant="ink" onClick={() => reset()}>
          Try again
        </Button>
      </div>
    </main>
  );
}
