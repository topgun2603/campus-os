import type { Metadata } from 'next';
import { Button } from '../src/ui/button';
import { Logo } from '../src/ui/brand';
import { StateView } from '../src/ui/states';
import { siteName } from '../src/site';

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-lg rounded-card border bg-card shadow-card">
        <div className="border-b px-6 py-4">
          <a href="/" aria-label={`${siteName()} home`}>
            <Logo name={siteName()} size={28} />
          </a>
        </div>
        <StateView
          kind="notFound"
          action={
            <Button asChild>
              <a href="/dashboard">Go to your dashboard</a>
            </Button>
          }
        />
      </div>
    </main>
  );
}
