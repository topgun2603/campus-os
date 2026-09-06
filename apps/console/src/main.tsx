import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { AppShell } from './shell/AppShell.js';
import { TenantProvider } from './shell/tenant-context.js';
import { devFixture } from './dev-fixture.js';
import { Gallery } from './Gallery.js';
import { InkPanel } from './components/index.js';
import './styles.css';
import './components/components.css';
import './gallery.css';

/**
 * The shell, with the component gallery in it.
 *
 * Screens arrive as their own items: the dashboard is S1-WEB-05, the student
 * list S1-WEB-06. Until then the content area holds the parts those screens
 * will be assembled from, so they can be looked at in the frame they will live
 * in rather than on a white page of their own.
 */
function App() {
  const base = useMemo(() => devFixture(), []);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [termId, setTermId] = useState<string | null>(base.term?.id ?? null);

  const value = {
    ...base,
    branch: base.branches.find((b) => b.id === branchId) ?? null,
    setBranch: setBranchId,
    term: base.terms.find((t) => t.id === termId) ?? null,
    setTerm: setTermId,
  };

  return (
    <TenantProvider value={value}>
      <AppShell awaiting={{ Exams: 3, Invoices: 12 }} context={<GalleryContext />}>
        <Gallery />
      </AppShell>
    </TenantProvider>
  );
}

/**
 * The context column, which is where ink panels actually belong.
 *
 * Showing one here as well as in the gallery is deliberate: an ink panel on a
 * paper page and an ink panel in the column beside a screen are not the same
 * object to look at, and the column is the one that ships.
 */
function GalleryContext() {
  return (
    <InkPanel kind="platform" title="Console" action="Docs →">
      <p className="ais-type-body" style={{ margin: 0 }}>
        The shell is here and so are its parts. Screens are assembled from them next: the
        dashboard is S1-WEB-05, the student list S1-WEB-06.
      </p>
    </InkPanel>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('No #root element. index.html and main.tsx disagree.');

createRoot(root).render(
  <StrictMode>
    {/*
      The single place prefers-reduced-motion is honoured. "user" means Framer
      Motion reads the operating system setting and drops transforms for
      anybody who has asked for less movement - so no component has to
      remember, and none of them can forget.
    */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
