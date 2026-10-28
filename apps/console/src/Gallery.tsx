import { useState } from 'react';
import {
  BookOpenCheck,
  CalendarCheck,
  CalendarDays,
  Check,
  Eye,
  GraduationCap,
  Library,
  Megaphone,
  PlaySquare,
  Plus,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { cn } from './lib/cn.js';
import { useStrings } from './i18n/context.js';
import { ACCENTS, useAccent } from './shell/accent.js';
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
  BarChart,
  Card,
  CellStack,
  ChartCard,
  DonutChart,
  EmptyState,
  EventList,
  FunnelChart,
  InkPanel,
  Legend,
  ListCard,
  NoticeList,
  RingGauge,
  RowAction,
  RowActions,
  SectionLabel,
  StatCard,
  StatCardSkeleton,
  StatRow,
  StatTile,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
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
 * roles onto `src/ui`, and with them the four components in the old family
 * that nothing rendered any more: the KPI card and the data row are the stat
 * tile and the table now, the ink panel moved into the layer whole because
 * the AI footer on it is a product rule rather than a style, and the module
 * tile is gone with no replacement - it was a shape only this page ever drew.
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

      <ReferenceLook />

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
          <InkPanel kind="live" title="Transport" action="Fleet map →">
            <span className="text-metric font-extrabold tracking-metric">18/21</span>{' '}
            <span className="text-meta">buses en route</span>
          </InkPanel>
          <InkPanel kind="ai" title="Student insights">
            <span className="text-body">
              Fourteen students flagged for review, each with the evidence behind the flag.
            </span>
          </InkPanel>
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

/**
 * The reference look (S4-WEB-20), every piece on one page.
 *
 * The numbers below are specimens for looking at the components, not any
 * school's figures - the page says so where they are shown. The real
 * dashboard reads its own, and an unbuilt metric there reads "Unavailable",
 * which the stat card on this page demonstrates too.
 */
function ReferenceLook() {
  return (
    <>
      <Section label="Colour themes · the school's, or your own">
        <ThemeGallery />
        <Note>
          The school picks the console's colour in Settings; anybody may override it for their own login from the
          palette in the top bar, and "School colour" there puts it back. Light, dark and system stay a separate,
          per-person switch. Every palette is in packages/tokens and checked for contrast in both themes.
        </Note>
      </Section>

      <Section label="Type · before and after">
        <TypeComparison />
      </Section>

      <Section label="Stat cards · tinted, with an icon tile and a delta (specimen numbers)">
        <StatRow>
          <StatCard
            label="Total students"
            value="1,248"
            tint="blue"
            icon={<GraduationCap />}
            delta={{ text: '5.4% from last year', tone: 'good', direction: 'up' }}
          />
          <StatCard
            label="Examinations"
            value="24"
            tint="green"
            icon={<BookOpenCheck />}
            delta={{ text: '20% from last year', tone: 'good', direction: 'up' }}
          />
          <StatCard
            label="Fees overdue"
            value="₹3.4 L"
            tint="amber"
            icon={<Wallet />}
            delta={{ text: '12 more than last month', tone: 'bad', direction: 'up' }}
          />
          <StatCard label="Library visits" value={null} tint="purple" icon={<Library />} />
        </StatRow>
        <StatRow>
          <StatCardSkeleton />
          <StatCardSkeleton />
        </StatRow>
        <Note>
          The fourth card has nothing measuring it, so it says Unavailable rather than 0. The tone of a delta is given,
          not read off its sign: twelve more overdue bills is up, and bad. Below, the loading skeleton - the same
          frame, tile and lines, so nothing moves when the number lands.
        </Note>
      </Section>

      <Section label="Charts · bar, donut, funnel, ring (specimen numbers)">
        <div className="grid gap-[var(--ais-space-base)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))]">
          <ChartCard title="Examination overview" action={<span>View all →</span>}>
            <BarChart
              categories={['Unit test', 'Mid term', 'Pre final', 'Final']}
              series={[
                { label: 'Scheduled', tint: 'blue', values: [10, 6, 4, 4] },
                { label: 'Completed', tint: 'green', values: [6, 4, 2, 2] },
                { label: 'Pending', tint: 'amber', values: [4, 2, 2, 2] },
              ]}
            />
          </ChartCard>
          <ChartCard title="Result summary">
            <DonutChart
              centreLabel="Students"
              segments={[
                { label: 'Pass', value: 811, tint: 'green' },
                { label: 'First division', value: 250, tint: 'blue' },
                { label: 'Second division', value: 125, tint: 'amber' },
                { label: 'Fail', value: 62, tint: 'rose' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Admissions pipeline">
            <FunnelChart
              conversionLabel="Conversion rate"
              stages={[
                { label: 'Enquiries', value: 1324, tint: 'blue' },
                { label: 'Applications', value: 842, tint: 'teal' },
                { label: 'Shortlisted', value: 428, tint: 'amber' },
                { label: 'Admitted', value: 238, tint: 'purple' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Fee collection · this month">
            <RingGauge part={78} whole={100} label="Collected" tint="green">
              <Legend
                className="min-w-[140px] flex-1"
                items={[
                  { label: 'Collected', value: 0, tint: 'green' },
                  { label: 'Pending', value: 0, tint: 'amber' },
                  { label: 'Overdue', value: 0, tint: 'rose' },
                ]}
              />
            </RingGauge>
          </ChartCard>
          <ChartCard title="Transport punctuality">
            <RingGauge part={null} whole={null} label="On time" tint="teal" />
          </ChartCard>
          <ChartCard title="Attendance by class">
            <BarChart categories={[]} series={[]} />
          </ChartCard>
        </div>
        <Note>
          Drawn here, not taken from a charting library: every mark is a tint token, so a colour theme or the dark
          switch repaints them, and every movement is a transform that MotionConfig stills for a reduced-motion reader.
          The last two show what a chart says when nothing measures it yet - Unavailable, and Nothing to chart yet - at
          the same height the chart would take.
        </Note>
      </Section>

      <Section label="Notices and upcoming events">
        <div className="grid gap-[var(--ais-space-base)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
          <ListCard title="Important notices" icon={<Megaphone />} footer={<span>View all notices →</span>}>
            <NoticeList
              items={[
                { id: 'n1', title: 'Final examination schedule', body: 'The final examination schedule has been published.', date: '2026-10-20', tint: 'rose', isNew: true },
                { id: 'n2', title: 'Result declaration', body: 'Pre-final results will be declared on 25 October.', date: '2026-10-18', tint: 'blue' },
                { id: 'n3', title: 'Parent-teacher meeting', body: 'PTM will be held on 30 October.', date: '2026-10-16', tint: 'green' },
              ]}
            />
          </ListCard>
          <ListCard title="Upcoming examinations" icon={<CalendarDays />} footer={<span>View full schedule →</span>}>
            <EventList
              items={[
                { id: 'e1', title: 'Science - unit test', meta: 'Class 9', date: '2026-11-03', time: '10:00 AM', tint: 'purple' },
                { id: 'e2', title: 'Mathematics - unit test', meta: 'Class 8', date: '2026-11-06', time: '10:00 AM', tint: 'blue' },
                { id: 'e3', title: 'English - mid term', meta: 'Class 10', date: '2026-11-12', time: '09:30 AM', tint: 'teal' },
              ]}
            />
          </ListCard>
        </div>
      </Section>

      <Section label="Table · outlined row actions">
        <ListCard title="Recent examination results" footer={<span>View all results →</span>}>
          <TableWrapper className="shadow-none">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Examination</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Pass %</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[
                  { name: 'Pre-final examination 2026-27', form: 'Class 10', n: 85, pass: '92.9%' },
                  { name: 'Mid term examination 2026-27', form: 'Class 9', n: 120, pass: '90.8%' },
                  { name: 'Unit test 3', form: 'Class 8', n: 110, pass: '88.2%' },
                ].map((row) => (
                  <TableRow key={row.name} className="h-[var(--ais-layout-touch-target)]" data-clickable="true">
                    <TableCell className="font-semibold">{row.name}</TableCell>
                    <TableCell>{row.form}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.n}</TableCell>
                    <TableCell className="text-right font-semibold text-success tabular-nums">{row.pass}</TableCell>
                    <TableCell>
                      <RowActions label={`Actions for ${row.name}`}>
                        <RowAction>
                          <Eye aria-hidden="true" />
                          View results
                        </RowAction>
                      </RowActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableWrapper>
        </ListCard>
        <Note>
          The whole row is still the hit target. A row action is the second thing a row offers, outlined in the action
          colour rather than filled, so a column of them does not shout - and pressing one does not also open the row.
        </Note>
      </Section>

      <Section label="Empty state · fills the screen, one primary action">
        <EmptyState
          tint="rose"
          icon={<PlaySquare />}
          title="No courses to author yet"
          line="A course starts as a draft that only staff can see."
          action={{ label: 'New course', icon: <Plus className="size-4" />, onClick: () => undefined }}
        />
        <Note>
          For a whole screen with nothing in it - the first morning, when a school decides whether this works. A
          picture of what will be here, one line, and the one action that fills it. Never Refresh: refreshing an empty
          list returns the same empty list.
        </Note>
      </Section>
    </>
  );
}

/** Each colour theme as a tiny console: its rail, its current-section pill, and a primary button. */
function ThemeGallery() {
  const accent = useAccent();
  const t = useStrings();
  return (
    <div className="grid gap-[var(--ais-space-base)] [grid-template-columns:repeat(auto-fit,minmax(128px,1fr))]">
      {ACCENTS.map((option) => {
        const on = accent?.accent === option;
        return (
          <button
            key={option}
            type="button"
            data-accent={option}
            aria-pressed={on}
            onClick={() => accent?.setUserAccent(option)}
            className={cn(
              'group flex flex-col overflow-hidden rounded-card border bg-card text-left shadow-card transition-shadow hover:shadow-raised',
              'outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'border-primary ring-2 ring-primary' : 'border-border',
            )}
          >
            <span className="flex h-24">
              <span className="flex w-14 flex-col gap-1.5 bg-ink p-2">
                <span className="h-2 w-6 rounded-full bg-ai" />
                <span className="h-3 rounded-[4px] bg-primary" />
                <span className="h-1.5 w-8 rounded-full bg-[var(--ais-tint-green-on-rail)]" />
                <span className="h-1.5 w-7 rounded-full bg-[var(--ais-tint-amber-on-rail)]" />
                <span className="h-1.5 w-8 rounded-full bg-[var(--ais-tint-purple-on-rail)]" />
              </span>
              <span className="flex flex-1 flex-col gap-1.5 bg-background p-2">
                <span className="h-2 w-2/3 rounded-full bg-border-strong" />
                <span className="flex gap-1">
                  <span className="h-6 flex-1 rounded-[5px] bg-[var(--ais-tint-blue-bg)]" />
                  <span className="h-6 flex-1 rounded-[5px] bg-[var(--ais-tint-green-bg)]" />
                </span>
                <span className="mt-auto h-4 w-12 rounded-full bg-primary" />
              </span>
            </span>
            <span className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="text-body font-semibold">{t.look.accents[option]}</span>
              {on ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The type the console had, beside the type it has.
 *
 * The left column is written out by hand on purpose - it is a specimen of
 * values that are no longer in the tokens (30px/800/-0.8px Plus Jakarta Sans
 * titles, a 13px body), kept here so the change can be judged by eye.
 */
const OLD = {
  title: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 30, fontWeight: 800, letterSpacing: '-0.8px', lineHeight: 1.15 },
  metric: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 27, fontWeight: 800, letterSpacing: '-0.8px', lineHeight: 1.1 },
  card: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 16, fontWeight: 700, letterSpacing: '-0.2px', lineHeight: 1.25 },
  body: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 13, fontWeight: 500, lineHeight: 1.6 },
  meta: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 11.5, fontWeight: 500, lineHeight: 1.45 },
} as const;

function TypeComparison() {
  return (
    <div className="grid gap-[var(--ais-space-base)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))]">
      <Card className="flex flex-col gap-3 opacity-90">
        <SectionLabel>Before · Plus Jakarta Sans, 800, −0.8px</SectionLabel>
        <span style={OLD.title}>Student records</span>
        <span style={OLD.metric}>1,248</span>
        <span style={OLD.card}>Attendance this week</span>
        <span style={OLD.body}>Aarav Khanna was absent on Monday and Tuesday. His guardian has been told by SMS.</span>
        <span style={OLD.body}>आरव खन्ना सोमवार और मंगलवार को अनुपस्थित थे।</span>
        <span style={OLD.meta}>ADM-2026-0412 · Class 9-B · updated 14:32</span>
      </Card>
      <Card className="flex flex-col gap-3">
        <SectionLabel>After · Lexend titles, Figtree text, no negative tracking</SectionLabel>
        <span className="ais-type-page-title">Student records</span>
        <span className="ais-type-metric">1,248</span>
        <span className="ais-type-card-title">Attendance this week</span>
        <span className="ais-type-body">Aarav Khanna was absent on Monday and Tuesday. His guardian has been told by SMS.</span>
        <span className="ais-type-body">आरव खन्ना सोमवार और मंगलवार को अनुपस्थित थे।</span>
        <span className="ais-type-body">ஆரவ் கன்னா திங்கள், செவ்வாய் வரவில்லை.</span>
        <span className="ais-type-meta">ADM-2026-0412 · Class 9-B · updated 14:32</span>
      </Card>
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
