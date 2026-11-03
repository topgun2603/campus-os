'use client';

import { StateView } from '../src/ui/parts';
import { Button } from '../src/ui/button';
import { useOnline } from '../src/ui/motion';

/** Anything a page throws: the error state, or the offline one if that is why. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const online = useOnline();
  return (
    <StateView
      kind={online ? 'error' : 'offline'}
      action={
        <Button variant="outline" size="lg" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
