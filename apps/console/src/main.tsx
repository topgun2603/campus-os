import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { RouterProvider } from '@tanstack/react-router';
import { makeRouter } from './app/router.js';
import { TenantProvider } from './shell/tenant-context.js';
import { devFixture } from './dev-fixture.js';
import './styles.css';
import './components/components.css';
import './gallery.css';
import './students/students.css';
import './app/routes.css';

/**
 * The console.
 *
 * The router owns the shell, because the shell is on every page and the screen
 * inside it is the part that changes. Which screens exist is `app/routes.tsx`;
 * this file is only the three things wrapped around them - the school context,
 * the motion settings, and the router.
 *
 * The `location.hash` switch that stood in for routing is gone, along with the
 * two links that explained it.
 */
function App() {
  const base = useMemo(() => devFixture(), []);
  const router = useMemo(() => makeRouter(), []);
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
      <RouterProvider router={router} />
    </TenantProvider>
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
