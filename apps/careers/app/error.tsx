'use client';

import { Button } from '../src/ui/button';
import { useOnline } from '../src/ui/motion';
import { Band, PageWrap, StateView } from '../src/ui/parts';

/**
 * Anything a page threw. Offline when the browser says so (a client-side
 * navigation that could not reach the server), the error state otherwise.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  return (
    <>
      <Band className="-mt-16 h-40 pt-16" />
      <PageWrap>
        <StateView
          kind={online ? 'error' : 'offline'}
          action={
            <Button type="button" variant="outline" size="lg" onClick={() => reset()}>
              Try again
            </Button>
          }
        />
      </PageWrap>
    </>
  );
}
