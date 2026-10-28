'use client';

import { useEffect, useState } from 'react';
import { pickLocale, stringsFor } from '../src/i18n';
import { useOnline } from '../src/ui/motion';
import { StateView } from '../src/ui/parts';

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
    <div className="page">
      <StateView kind={online ? 'error' : 'offline'} t={t} />
      <div className="more">
        <button type="button" className="btn btn-ghost" onClick={() => reset()}>
          {t.retry}
        </button>
      </div>
    </div>
  );
}
