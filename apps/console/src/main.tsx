import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { AppShell } from './shell/AppShell.js';
import { TenantProvider } from './shell/tenant-context.js';
import { devFixture } from './dev-fixture.js';
import { Gallery } from './Gallery.js';
import { InkPanel } from './components/index.js';
import { StudentsScreen } from './students/StudentsScreen.js';
import { devStudentSource } from './students/students.dev.js';
import './styles.css';
import './components/components.css';
import './gallery.css';
import './students/students.css';

/**
 * The shell, with a screen in it.
 *
 * There is no router yet - the nav rail renders real hrefs and nothing catches
 * them, which is S1-WEB-10. Until it lands the hash picks the view, so both
 * the student list and the component gallery can be opened without one. That
 * is a stand-in and it is meant to be deleted, not extended.
 */
function useHashView(): string {
  const [hash, setHash] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.hash,
  );
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}
function App() {
  const base = useMemo(() => devFixture(), []);
  const source = useMemo(() => devStudentSource(), []);
  const view = useHashView();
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
        {view === '#gallery' ? <Gallery /> : <StudentsScreen source={source} />}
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
        The student list is the first real screen. <a href="#gallery">Open the component gallery</a>{' '}
        or <a href="#students">go back to students</a> — routing proper is S1-WEB-10.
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
