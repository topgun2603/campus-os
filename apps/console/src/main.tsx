import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './shell/AppShell.js';
import { TenantProvider } from './shell/tenant-context.js';
import { devFixture } from './dev-fixture.js';
import './styles.css';

/**
 * The shell, and nothing inside it yet.
 *
 * Screens arrive as their own items: the dashboard is S1-WEB-05, the student
 * list S1-WEB-06. What this proves is the frame - 238px ink rail, fluid
 * content, a context column that drops below the main area on a narrow window.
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
      <AppShell awaiting={{ Exams: 3, Invoices: 12 }} context={<PlaceholderContext />}>
        <PlaceholderContent />
      </AppShell>
    </TenantProvider>
  );
}

function PlaceholderContent() {
  return (
    <div>
      <h1 className="ais-type-page-title">Dashboard</h1>
      <p className="ais-type-body" style={{ color: 'var(--ais-color-text-muted)' }}>
        The shell is here; the screens are not. This area is where S1-WEB-05 puts the KPI tiles
        and the attendance-versus-fees chart.
      </p>
    </div>
  );
}

function PlaceholderContext() {
  return (
    <div>
      <div className="ais-type-section-label" style={{ color: 'var(--ais-color-text-faint)' }}>
        Context column
      </div>
      <p className="ais-type-body" style={{ color: 'var(--ais-color-text-muted)' }}>
        Live, AI or approval content sits here. Narrow the window past 1100px and it moves below
        the main area rather than being squeezed.
      </p>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('No #root element. index.html and main.tsx disagree.');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
