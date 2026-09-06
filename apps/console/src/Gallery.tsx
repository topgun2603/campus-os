import { useState } from 'react';
import {
  Button,
  DataRow,
  InkPanel,
  KpiCard,
  LoadingLabel,
  ModuleTile,
  Pill,
  Screen,
  SkeletonKpi,
  SkeletonRow,
} from './components/index.js';
import type { ScreenStatus } from './components/index.js';

/**
 * Every component, on one page, with the design system's own examples.
 *
 * Not a test - a place to look at them together, which is the only way to
 * notice that two things meant to sit side by side do not. It replaces the
 * placeholder in the shell until the real screens arrive with S1-WEB-05 and
 * S1-WEB-06.
 */
export function Gallery() {
  return (
    <div className="gallery">
      <h1 className="ais-type-page-title">Components</h1>

      <Section label="Buttons · 20px radius pill">
        <div className="gallery-row">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button destructive>Delete student</Button>
          <Button disabled>Disabled</Button>
          <ConfirmInPlace />
        </div>
        <Note>
          Confirmed actions become their own done state in place — press “Approve”. There are no
          toasts in this product: a message that appears elsewhere and then leaves takes the answer
          with it. Destructive actions are secondary, never red-filled.
        </Note>
      </Section>

      <Section label="Status pills · semantic pairs">
        <div className="gallery-row">
          <Pill tone="paid">Paid</Pill>
          <Pill tone="pending">Pending</Pill>
          <Pill tone="highRisk">High risk</Pill>
          <Pill tone="selected">Selected</Pill>
          <Pill tone="read">Read</Pill>
          <Pill tone="skipped">Skipped</Pill>
        </div>
      </Section>

      <Section label="Module tiles · quick action">
        <div className="gallery-grid">
          <ModuleTile title="Admissions" sub="42 open" tone="academics" />
          <ModuleTile title="Exam Studio" sub="Due Fri" tone="exams" />
          <ModuleTile title="Fee run" sub="₹1.26 Cr" tone="finance" />
          <ModuleTile title="Timetable" sub="4 subs" tone="operations" />
        </div>
        <Note>
          Two-letter marks instead of icons — an ERP has forty-odd modules and no icon set survives
          that honestly. The mark is derived from the title, so nobody invents a second one for the
          same module.
        </Note>
      </Section>

      <Section label="KPI cards">
        <div className="gallery-grid">
          <KpiCard
            label="Attendance today"
            value="94.2%"
            delta="+1.8%"
            deltaTone="good"
            note="1,735 of 1,842 present"
          />
          <KpiCard
            label="At-risk students"
            value="14"
            delta="-2"
            deltaTone="good"
            note="AI flagged, teacher review"
          />
        </div>
        <Note>
          Every KPI carries a denominator or a comparison. A number alone is not a metric, so the
          note is a required property rather than an optional one — and the tone of the delta is
          given rather than inferred, because “−2 at-risk students” is good news.
        </Note>
      </Section>

      <Section label="Data rows · click-through list">
        <div className="gallery-list">
          <DataRow
            title="Aarav Khanna · 9-B"
            meta="Maths mastery down 22%"
            status={<Pill tone="highRisk">High</Pill>}
          />
          <DataRow
            title="Rohan Verma · 8-C"
            meta="Low LMS engagement"
            status={<Pill tone="pending">Medium</Pill>}
          />
          <DataRow
            title="Meera Nair · 10-A"
            meta="Late submissions rising"
            status={<Pill tone="skipped">Watch</Pill>}
          />
        </div>
        <Note>
          The whole row is the hit target, 44px minimum — a row where only the name is clickable is
          a row that misses on a phone, for somebody holding a register in the other hand.
        </Note>
      </Section>

      <Section label="Ink panels · live, AI or platform">
        <div className="gallery-grid">
          <InkPanel kind="live" title="Transport" action="Fleet map →">
            <span className="ais-type-metric">18/21</span>{' '}
            <span className="ais-type-meta">buses en route</span>
          </InkPanel>
          <InkPanel kind="ai" title="Student insights">
            <span className="ais-type-body">
              Fourteen students flagged for review, each with the evidence behind the flag.
            </span>
          </InkPanel>
        </div>
        <Note>
          Ink marks the three things that are not ordinary records: live telemetry, AI output and
          platform-side data. An AI panel always says so — the footer is on the component, not on
          each screen, because a screen that forgets is a screen where a model appears to have
          decided something.
        </Note>
      </Section>

      <Section label="Skeletons · the shape of what is coming">
        <div className="gallery-grid">
          <SkeletonKpi />
          <SkeletonKpi />
        </div>
        <div className="gallery-list">
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
        <LoadingLabel>Loading students</LoadingLabel>
        <Note>
          A skeleton mirrors the final layout, so nothing shifts when the data lands — these are
          built from the same classes as the KPI card and the data row, which is the only way the
          two stay in agreement. The boxes are hidden from a screen reader and one polite line says
          what is happening; six announced rectangles would describe the wait rather than report
          it.
        </Note>
      </Section>

      <Section label="Five screen states">
        <StateSwitcher />
        <Note>
          Every screen ships all five, so they are one primitive rather than five decisions taken
          again per screen. Offline is not among the choices below because it is not one: it is a
          banner over content that stays readable, and the checkbox turns it on across whichever
          state is showing.
        </Note>
      </Section>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="gallery-section">
      <h2 className="ais-type-section-label gallery-heading">{label}</h2>
      {children}
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="gallery-note ais-type-body">{children}</p>;
}

/**
 * The five states, switchable.
 *
 * Reading that a screen has five states is not the same as watching one move
 * between them, which is where you notice that the empty state and the loading
 * state are different heights.
 */
const STATES: { key: string; status: ScreenStatus }[] = [
  { key: 'Loading', status: { kind: 'loading' } },
  { key: 'Ready', status: { kind: 'ready' } },
  {
    key: 'Empty',
    status: {
      kind: 'empty',
      what: 'No students in 9-B yet',
      action: 'Add a student',
      importPath: 'Import from a spreadsheet',
    },
  },
  {
    key: 'Error',
    status: {
      kind: 'error',
      what: 'Students could not be loaded.',
      wrote: 'nothing',
      traceId: 'trc_01J8XQ4M2K',
      onRetry: () => undefined,
    },
  },
  {
    key: 'No permission',
    status: {
      kind: 'noPermission',
      module: 'fees',
      roles: ['class_teacher'],
      onRefused: () => undefined,
    },
  },
];

function StateSwitcher() {
  const [which, setWhich] = useState('Loading');
  const [offline, setOffline] = useState(false);
  const status = STATES.find((s) => s.key === which)?.status ?? { kind: 'ready' as const };

  return (
    <div className="gallery-states">
      <div className="gallery-row">
        {STATES.map((s) => (
          <Button
            key={s.key}
            variant={s.key === which ? 'primary' : 'secondary'}
            onClick={() => setWhich(s.key)}
          >
            {s.key}
          </Button>
        ))}
        <label className="gallery-toggle ais-type-meta">
          <input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} />
          Offline
        </label>
      </div>

      <Screen
        status={status}
        {...(offline ? { offline: { since: '14:32', queued: 3 } } : {})}
        skeleton={
          <div className="gallery-list">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
            <LoadingLabel>Loading students</LoadingLabel>
          </div>
        }
      >
        <div className="gallery-list">
          <DataRow title="Aarav Khanna · 9-B" meta="Present today" />
          <DataRow title="Meera Nair · 9-B" meta="Present today" />
        </div>
      </Screen>
    </div>
  );
}

/** The done state, so it can actually be pressed rather than only described. */
function ConfirmInPlace() {
  const [done, setDone] = useState(false);
  return (
    <Button done={done} doneLabel="Approved" onClick={() => setDone(true)}>
      Approve
    </Button>
  );
}
