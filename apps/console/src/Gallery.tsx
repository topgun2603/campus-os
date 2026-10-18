import { useState } from 'react';
import { CalendarCheck, TriangleAlert } from 'lucide-react';
import {
  Button,
  LoadingLabel,
  Pill,
  Screen,
  SkeletonKpi,
  SkeletonRow,
} from './components/index.js';
import type { ScreenStatus } from './components/index.js';
import {
  Badge,
  Card,
  CellStack,
  SectionLabel,
  StatTile,
  Table,
  TableBody,
  TableCell,
  TableRow,
  TableWrapper,
} from './ui/index.js';

/**
 * Every component, on one page, with the design system's own examples.
 *
 * Not a test - a place to look at them together, which is the only way to
 * notice that two things meant to sit side by side do not.
 *
 * S1-WEB-30 moved the dashboard, the roster, the register, admissions and
 * roles onto `src/ui`, and deleted the four components that nothing rendered
 * any more: the KPI card, the ink panel, the data row and the module tile.
 * Those sections now show the design system's own, and the module tile has no
 * section because the layer has no tile - it was a shape only this page ever
 * drew.
 *
 * The button and the pill below are still the hand-rolled ones, because eight
 * screens outside that item still render them. They go the day the last of
 * those converts, and this page is where you will notice if two families are
 * alive again.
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

      <Section label="Stat tiles · one number, with its denominator">
        <div className="gallery-grid">
          <StatTile
            label="Attendance today"
            value="94.2%"
            delta="+1.8%"
            deltaTone="up"
            note="1,735 of 1,842 present"
            icon={<CalendarCheck />}
            tint="academics"
          />
          <StatTile
            label="At-risk students"
            value="14"
            delta="-2"
            deltaTone="up"
            note="AI flagged, teacher review"
            icon={<TriangleAlert />}
            tint="danger"
          />
        </div>
        <Note>
          Every number carries a denominator or a comparison. A number alone is not a metric — and
          the tone of the delta is given rather than inferred, because “−2 at-risk students” is good
          news. The corner wash is deliberately not a sparkline: a line drawn from nothing reads as a
          trend, and inventing a trend is the one thing these screens forbid.
        </Note>
      </Section>

      <Section label="Data rows · click-through list">
        <TableWrapper>
          <Table>
            <TableBody>
              {[
                { name: 'Aarav Khanna', form: '9-B', why: 'Maths mastery down 22%', tone: 'highRisk' as const, word: 'High' },
                { name: 'Rohan Verma', form: '8-C', why: 'Low LMS engagement', tone: 'pending' as const, word: 'Medium' },
                { name: 'Meera Nair', form: '10-A', why: 'Late submissions rising', tone: 'skipped' as const, word: 'Watch' },
              ].map((row) => (
                <TableRow
                  key={row.name}
                  className="h-[var(--ais-layout-touch-target)]"
                  data-clickable="true"
                >
                  <TableCell>
                    <CellStack title={`${row.name} · ${row.form}`} meta={row.why} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Badge tone={row.tone}>{row.word}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrapper>
        <Note>
          The whole row is the hit target, 44px minimum — a row where only the name is clickable is
          a row that misses on a phone, for somebody holding a register in the other hand. No zebra
          striping and one hairline between rows: this is where a school spends its day.
        </Note>
      </Section>

      <Section label="Ink · live, AI or platform">
        <div className="gallery-grid">
          <Card surface="ink" className="flex flex-col gap-[var(--ais-space-base)]">
            <SectionLabel onInk>Transport · LIVE</SectionLabel>
            <span>
              <span className="text-metric font-extrabold tracking-metric">18/21</span>{' '}
              <span className="text-meta">buses en route</span>
            </span>
          </Card>
          <Card surface="ink" className="flex flex-col gap-[var(--ais-space-base)]">
            <SectionLabel onInk>Student insights · AI PROPOSAL</SectionLabel>
            <span className="text-body">
              Fourteen students flagged for review, each with the evidence behind the flag.
            </span>
            <span className="text-meta">
              Advisory. Nothing is recorded until a named person confirms it.
            </span>
          </Card>
        </div>
        <Note>
          Ink marks the three things that are not ordinary records: live telemetry, AI output and
          platform-side data. An AI panel always says so, because a screen that forgets is a screen
          where a model appears to have decided something.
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
          A skeleton mirrors the final layout, so nothing shifts when the data lands — the tile
          skeleton carries the stat tile's own frame and icon square, and the table skeleton is
          built from the same primitives the loaded table is, which is the only way the two stay in
          agreement. The boxes are hidden from a screen reader and one polite line says what is
          happening; six announced rectangles would describe the wait rather than report it.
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
        <TableWrapper>
          <Table>
            <TableBody>
              {['Aarav Khanna', 'Meera Nair'].map((name) => (
                <TableRow key={name} className="h-[var(--ais-layout-touch-target)]">
                  <TableCell>
                    <CellStack title={`${name} · 9-B`} meta="Present today" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrapper>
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
