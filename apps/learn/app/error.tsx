'use client';

import { useEffect, useState } from 'react';
import { pickLocale, stringsFor } from '../src/i18n';
import { Button } from '../src/ui/button';
import { useOnline } from '../src/ui/motion';
import { PageWrap, StateView } from '../src/ui/parts';

/**
 * Anything a page threw. Offline when the browser says so (a client-side
 * navigation that could not reach the server), the error state otherwise.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  const [locale, setLocale] = useState<string | undefined>(undefined);
  useEffect(() => setLocale(document.documentElement.lang), []);
  const t = stringsFor(pickLocale(locale));
  return (
    <PageWrap>
      <StateView kind={online ? 'error' : 'offline'} t={t} />
      <div className="-mt-4 flex justify-center">
        <Button type="button" variant="outline" onClick={() => reset()}>
          {t.retry}
        </Button>
      </div>
    </PageWrap>
  );
}
