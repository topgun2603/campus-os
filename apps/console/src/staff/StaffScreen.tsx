import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarOff,
  Check,
  FileText,
  Hourglass,
  KeyRound,
  Landmark,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Smartphone,
  Trash2,
  Upload,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { DataTable, Skeleton as LegacySkeleton, Screen, SkeletonTable } from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import {
  Avatar,
  Badge,
  DatePicker,
  Pagination,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  StatCard,
  StatCardSkeleton,
  StatRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { SalaryComponents } from './SalaryComponents.js';
import { ImportStaff } from './ImportStaff.js';
import { DraftEveryone } from './PayrollDraft.js';
import { PayslipPrintDialog } from './PayslipPrintDialog.js';
import type { PayslipPrintTarget } from './payslip-print.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { rupees } from '../money.js';
import { StaffError } from './staff.source.js';
import { StaffLoginPhone } from './StaffLoginPhone.js';
import { DeleteStaffDialog, MarkStatusDialog } from './StaffForms.js';
import { StaffDialog } from './StaffDialog.js';
import { StudentPhoto } from '../students/StudentPhoto.js';
import type {
  LeavePage,
  LeaveRequest,
  LeaveStatus,
  LeaveVerdict,
  PayrollRun,
  PayrollRunDetail,
  Payslip,
  RunVerdict,
  SalaryComponent,
  StaffMember,
  StaffPage,
  StaffQuery,
  StaffSort,
  StaffSource,
  StaffStatus,
} from './staff.source.js';
import { MonthInput } from '../ui/index.js';

/**
 * Staff, payroll and leave.
 *
 * Three things one person does, behind one permission - a school grants
 * `staff_hr_payroll` or it does not - so they are three tabs rather than
 * three screens. Splitting them would mean three refusals to handle where
 * there is one, and a bursar moving between the register and a run would
 * lose their place each time.
 *
 * Two of the database's refusals are the whole reason this screen is
 * careful. A paid run is sealed by a trigger, so the buttons come from the
 * run's own `editable` flag rather than from this file's opinion of which
 * statuses are final. And two approved leaves for one person cannot
 * overlap, enforced by an exclusion constraint - which means two heads of
 * department can both see no conflict, both press approve, and one of them
 * has to be told, properly, that they lost.
 *
 * S4-WEB-25 gives it the owner's reference look: a row of stat cards, a
 * segmented control with counts, and every list inside a card with an avatar
 * and a status badge, so nothing sits bare on the page background.
 */
const PAGE_SIZE = 10;

const STAFF_STATUSES: StaffStatus[] = ['active', 'on_leave', 'suspended', 'left'];
const LEAVE_STATUSES: LeaveStatus[] = ['pending', 'approved', 'rejected'];

export type StaffTab = 'register' | 'payroll' | 'leave' | 'components';

export interface StaffScreenProps {
  source: StaffSource;
}

/** What the header cards and the tab counts are made of. Null is "unavailable". */
interface Overview {
  total: number | null;
  active: number | null;
  onLeaveToday: number | null;
  leaveWaiting: number | null;
  lastRun: PayrollRun | null;
  runsNeedingAction: number | null;
}

const NO_OVERVIEW: Overview = {
  total: null,
  active: null,
  onLeaveToday: null,
  leaveWaiting: null,
  lastRun: null,
  runsNeedingAction: null,
};

function useOverview(source: StaffSource): { overview: Overview; loaded: boolean; refresh: () => void } {
  const { branch } = useTenant();
  const [overview, setOverview] = useState<Overview>(NO_OVERVIEW);
  const [loaded, setLoaded] = useState(false);
  const token = useRef(0);

  const refresh = useCallback(() => {
    const mine = ++token.current;
    const today = new Date().toISOString().slice(0, 10);
    const orNull = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
    Promise.all([
      orNull(source.register({ branchId: branch?.id, pageSize: 1 })),
      orNull(source.register({ branchId: branch?.id, status: 'active', pageSize: 1 })),
      // Counts, not lists: a page of one carries the total.
      orNull(source.leave({ status: 'pending', pageSize: 1 })),
      orNull(source.leave({ status: 'approved', from: today, to: today, pageSize: 1 })),
      orNull(source.runs(branch?.id)),
    ]).then(([all, active, pending, approved, runs]) => {
      if (mine !== token.current) return;
      setOverview({
        total: all?.total ?? null,
        active: active?.total ?? null,
        leaveWaiting: pending ? pending.total : null,
        onLeaveToday: approved ? approved.total : null,
        lastRun: runs?.[0] ?? null,
        runsNeedingAction: runs ? runs.filter((r) => r.status === 'draft' || r.status === 'approved').length : null,
      });
      setLoaded(true);
    });
  }, [source, branch]);

  useEffect(refresh, [refresh]);
  return { overview, loaded, refresh };
}

export function StaffScreen({ source }: StaffScreenProps) {
  const t = useStrings();
  const [tab, setTab] = useState<StaffTab>('register');
  const { overview, loaded, refresh } = useOverview(source);
  // The header's primary action opens a sheet that belongs to the tab; the
  // counter changes each press so the same tab can be told twice.
  const [addSignal, setAddSignal] = useState(0);
  const [runSignal, setRunSignal] = useState(0);
  const [componentSignal, setComponentSignal] = useState(0);
  // The spreadsheet import (S4-WEB-120), and a key that remounts the register
  // once people have landed so it shows them.
  const [importing, setImporting] = useState(false);
  const [registerKey, setRegisterKey] = useState(0);
  const importStaff = source.importStaff?.bind(source);
  // Shaping the salary structure is Admin on payroll (S4-API-95). Unknown
  // modules show the tab, and the server's 403 is the no-permission state.
  const modules = useModules();
  const shapesPay =
    !modules || modules.modules.some((m) => m.key === 'staff_hr_payroll' && m.level === 'A');

  const run = overview.lastRun;
  return (
    <div className="hr flex flex-col gap-[var(--cos-space-loose)]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="cos-type-page-title m-0">{t.hr.title}</h1>
        {tab === 'register' ? (
          <span className="flex flex-wrap items-center gap-2">
            {importStaff ? (
              <Button variant="secondary" data-part="import-staff-open" onClick={() => setImporting(true)}>
                <Upload aria-hidden="true" />
                {t.hr.importStaff}
              </Button>
            ) : null}
            <Button onClick={() => setAddSignal((n) => n + 1)}>
              <Plus aria-hidden="true" />
              {t.hr.addStaff}
            </Button>
          </span>
        ) : tab === 'payroll' ? (
          <Button onClick={() => setRunSignal((n) => n + 1)}>
            <Plus aria-hidden="true" />
            {t.hr.openRunTitle}
          </Button>
        ) : tab === 'components' ? (
          <Button onClick={() => setComponentSignal((n) => n + 1)}>
            <Plus aria-hidden="true" />
            {t.hr.sc.add}
          </Button>
        ) : null}
      </header>

      {/* Skeletons until the register lands: a card with no value draws
          "Unavailable", which says the number is not measured rather than
          that it is on the way. */}
      <StatRow>
        {!loaded ? (
          Array.from({ length: 4 }, (_, i) => <StatCardSkeleton key={i} />)
        ) : (
          <>
            <StatCard
              tint="blue"
              icon={<Users />}
              label={t.hr.statTotal}
              value={loaded && overview.total !== null ? String(overview.total) : null}
              note={overview.active !== null ? t.hr.statTotalNote(overview.active) : null}
            />
            <StatCard
              tint="teal"
              icon={<CalendarOff />}
              label={t.hr.statOnLeave}
              value={loaded && overview.onLeaveToday !== null ? String(overview.onLeaveToday) : null}
              note={t.hr.statOnLeaveNote}
            />
            <StatCard
              tint="amber"
              icon={<Hourglass />}
              label={t.hr.statLeaveWaiting}
              value={loaded && overview.leaveWaiting !== null ? String(overview.leaveWaiting) : null}
              note={t.hr.statLeaveWaitingNote}
            />
            <StatCard
              tint="purple"
              icon={<Landmark />}
              label={t.hr.statLastRun}
              value={loaded && run ? rupees(run.netPaise) : null}
              note={run ? `${monthOf(run.period)} · ${t.hr.runStatus[run.status] ?? run.status}` : null}
            />
          </>
        )}
      </StatRow>

      <Tabs
        tab={tab}
        onTab={setTab}
        t={t}
        counts={{ payroll: overview.runsNeedingAction ?? 0, leave: overview.leaveWaiting ?? 0 }}
        shapesPay={shapesPay}
      />

      {tab === 'register' ? (
        <Register key={registerKey} source={source} addSignal={addSignal} onChanged={refresh} />
      ) : null}
      {importing && importStaff ? (
        <ImportStaff
          source={{ ...source, importStaff }}
          onClose={() => setImporting(false)}
          onImported={() => {
            refresh();
            setRegisterKey((k) => k + 1);
          }}
        />
      ) : null}
      {tab === 'payroll' ? <Payroll source={source} runSignal={runSignal} onChanged={refresh} /> : null}
      {tab === 'leave' ? <Leave source={source} onChanged={refresh} /> : null}
      {tab === 'components' && shapesPay ? <SalaryComponents source={source} addSignal={componentSignal} /> : null}
    </div>
  );
}

/**
 * The three tabs as a segmented control.
 *
 * A tablist rather than three buttons: it is one setting with three
 * positions, and a screen reader should be told that rather than left to
 * infer it from the styling. The count is a Badge, and only where something
 * is waiting - a zero on every tab says nothing.
 */
function Tabs({
  tab,
  onTab,
  t,
  counts,
  shapesPay,
}: {
  tab: StaffTab;
  onTab: (next: StaffTab) => void;
  t: Strings;
  counts: { payroll: number; leave: number };
  shapesPay: boolean;
}) {
  const tabs: { value: StaffTab; label: string; count: number }[] = [
    { value: 'register', label: t.hr.tabRegister, count: 0 },
    { value: 'payroll', label: t.hr.tabPayroll, count: counts.payroll },
    { value: 'leave', label: t.hr.tabLeave, count: counts.leave },
    ...(shapesPay ? [{ value: 'components' as const, label: t.hr.tabComponents, count: 0 }] : []),
  ];

  return (
    <div
      className="inline-flex w-fit max-w-full gap-1 self-start rounded-pill border border-border bg-muted p-1"
      role="tablist"
      aria-label={t.hr.title}
    >
      {tabs.map((one) => {
        const on = tab === one.value;
        return (
          <button
            key={one.value}
            type="button"
            role="tab"
            aria-selected={on}
            className={cn(
              'inline-flex h-9 items-center gap-2 rounded-pill px-5 text-body font-semibold outline-none',
              'transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              on
                ? 'bg-card text-foreground shadow-card'
                : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => onTab(one.value)}
          >
            {one.label}
            {one.count > 0 ? (
              <Badge tone="pending" aria-label={t.hr.tabCount(one.count)}>
                {one.count}
              </Badge>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** One card with the same padding on all three tabs, so nothing floats on the page. */
function Panel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card role="region" className="flex flex-col gap-[var(--cos-space-base)]" aria-label={label}>
      {children}
    </Card>
  );
}

/** The status of one member of staff, as a badge. */
function StaffStatusBadge({ status, t }: { status: string; t: Strings }) {
  const tone =
    status === 'active' ? 'paid' : status === 'on_leave' ? 'pending' : status === 'suspended' ? 'highRisk' : 'skipped';
  return <Badge tone={tone}>{t.hr.staffStatus[status] ?? status}</Badge>;
}

/** The role, from the real fields: the designation, else the category, else the plain words. */
function roleOf(m: StaffMember, t: Strings): { label: string; recorded: boolean } {
  const label = m.designation ?? (m.category ? (t.hr.categories[m.category] ?? m.category) : null);
  return label ? { label, recorded: true } : { label: t.hr.notRecorded, recorded: false };
}

// ----------------------------------------------------------- the register

/*
 * What the register is showing: the filters, the order and the page.
 *
 * One value rather than six states, so that "any change to the filters or the
 * order goes back to page one" is a rule in one place rather than six
 * setState calls that each have to remember it. Staying on page four of a
 * list that has just been re-cut shows an arbitrary slice of the school.
 */
export type LoginFilter = 'any' | 'yes' | 'no';

export interface RegisterView {
  q: string;
  status: StaffStatus | null;
  category: string | null;
  department: string | null;
  designation: string | null;
  login: LoginFilter;
  sort: { by: StaffSort | null; descending: boolean };
  page: number;
  pageSize: number;
}

export const REGISTER_PAGE_SIZES = [10, 25, 50, 100] as const;

export const FRESH_REGISTER: RegisterView = {
  q: '',
  status: null,
  category: null,
  department: null,
  designation: null,
  login: 'any',
  sort: { by: null, descending: false },
  page: 1,
  pageSize: 25,
};

/** The columns the API can order by. A header that sorts nothing is a caret that lies. */
export const REGISTER_SORTABLE: readonly StaffSort[] = [
  'name',
  'designation',
  'department',
  'category',
  'status',
  'joinedOn',
];

export type RegisterFilters = Pick<
  RegisterView,
  'q' | 'status' | 'category' | 'department' | 'designation' | 'login'
>;

/** A filter changed: the page goes back to the first. */
export function withRegisterFilter(view: RegisterView, change: Partial<RegisterFilters>): RegisterView {
  return { ...view, ...change, page: 1 };
}

/** The order changed: the page goes back to the first. */
export function withRegisterSort(view: RegisterView, by: string, descending: boolean): RegisterView {
  const known = REGISTER_SORTABLE.find((k) => k === by);
  return { ...view, sort: { by: known ?? null, descending }, page: 1 };
}

/** Rows per page changed: the page goes back to the first. */
export function withRegisterPageSize(view: RegisterView, pageSize: number): RegisterView {
  return { ...view, pageSize, page: 1 };
}

export function registerFiltered(view: RegisterView): boolean {
  return (
    view.q !== '' ||
    view.status !== null ||
    view.category !== null ||
    view.department !== null ||
    view.designation !== null ||
    view.login !== 'any'
  );
}

/** Clearing leaves the order and the page size, which are not filters. */
export function clearRegisterFilters(view: RegisterView): RegisterView {
  return { ...FRESH_REGISTER, sort: view.sort, pageSize: view.pageSize };
}

/** What the screen asks the source for. Only what is set is sent. */
export function registerQuery(branchId: string | undefined, view: RegisterView): StaffQuery {
  return {
    branchId,
    status: view.status ?? undefined,
    q: view.q || undefined,
    category: view.category ?? undefined,
    department: view.department ?? undefined,
    designation: view.designation ?? undefined,
    hasLogin: view.login === 'any' ? undefined : view.login === 'yes',
    sort: view.sort.by ?? undefined,
    desc: view.sort.descending || undefined,
    page: view.page,
    pageSize: view.pageSize,
  };
}

const CATEGORIES = ['teaching', 'administration', 'support', 'transport'] as const;

function Register({
  source,
  addSignal,
  onChanged,
}: {
  source: StaffSource;
  addSignal: number;
  onChanged: () => void;
}) {
  const { user, branch } = useTenant();
  const t = useStrings();
  // Whether this person may change the register, from the modules their
  // roles reach. Unknown (no modules context, as in a test) is "yes": the
  // API is the boundary, and a 403 still turns the dialog read-only.
  const modules = useModules();
  const canWrite =
    !modules || modules.modules.some((m) => m.key === 'staff_hr_payroll' && (m.level === 'W' || m.level === 'A'));
  const [text, setText] = useState('');
  const [view, setView] = useState<RegisterView>(FRESH_REGISTER);
  const [listed, setListed] = useState<StaffPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [options, setOptions] = useState<{ departments: string[]; designations: string[] }>({
    departments: [],
    designations: [],
  });
  /** Whose app login phone is open, if anybody's. */
  const [phoneFor, setPhoneFor] = useState<StaffMember | null>(null);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [marking, setMarking] = useState<StaffMember | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);

  useEffect(() => {
    if (addSignal > 0) setAdding(true);
  }, [addSignal]);

  // Typing is not a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = text.trim();
      setView((v) => (v.q === next ? v : withRegisterFilter(v, { q: next })));
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  // The lists the filters offer are the school's own Settings lists. A school
  // that cannot read them still has the search and the other filters.
  useEffect(() => {
    let live = true;
    if (typeof source.formOptions !== 'function') return undefined;
    source
      .formOptions()
      .then((o) => {
        if (live)
          setOptions({
            departments: o.departments.map((d) => d.label),
            designations: o.designations.map((d) => d.label),
          });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .register(registerQuery(branch?.id, view))
      .then((result) => {
        if (mine === token.current) setListed(result);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setListed(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, branch, view]);

  useEffect(load, [load]);

  const changed = () => {
    load();
    onChanged();
  };

  const total = listed?.total ?? 0;
  const filtered = registerFiltered(view);
  const clearFilters = () => {
    setText('');
    setView(clearRegisterFilters);
  };
  const screenStatus = registerStatus({
    t,
    listed,
    failure,
    filtered,
    roles: user.roles,
    onRetry: load,
    onClear: clearFilters,
  });

  const pager = useMemo(
    () => ({
      kind: 'pages' as const,
      page: view.page,
      pageSize: view.pageSize,
      total,
      onPage: (page: number) => setView((v) => ({ ...v, page })),
      onPageSize: (size: number) => setView((v) => withRegisterPageSize(v, size)),
      sizes: REGISTER_PAGE_SIZES,
    }),
    [view.page, view.pageSize, total],
  );

  const columns = useMemo<Column<StaffMember>[]>(
    () => [
      {
        id: 'name',
        header: t.hr.colPerson,
        cell: ({ row }) => {
          const m = row.original;
          return (
            <span className="flex items-center gap-3">
              <StudentPhoto
                name={m.fullName}
                {...(m.hasPhoto ? { url: source.photoPath(m.id, m.photoUpdatedAt) } : {})}
              />
              <span className="flex min-w-0 flex-col">
                <span className="cos-type-row-title">{m.fullName}</span>
                <span className="cos-type-meta text-muted-foreground">{m.employeeNo}</span>
              </span>
            </span>
          );
        },
      },
      {
        id: 'designation',
        header: t.hr.colDesignation,
        cell: ({ row }) =>
          row.original.designation ? (
            <Badge tone="selected">{row.original.designation}</Badge>
          ) : (
            <span className="cos-type-meta text-muted-foreground">{t.hr.notRecorded}</span>
          ),
      },
      {
        id: 'department',
        header: t.hr.colDepartment,
        cell: ({ row }) => <span className="cos-type-body">{row.original.department ?? '—'}</span>,
      },
      {
        id: 'category',
        header: t.hr.colCategory,
        cell: ({ row }) => (
          <span className="cos-type-body">
            {row.original.category ? (t.hr.categories[row.original.category] ?? row.original.category) : '—'}
          </span>
        ),
      },
      {
        id: 'status',
        header: t.hr.colStatus,
        cell: ({ row }) => <StaffStatusBadge status={row.original.status} t={t} />,
      },
      {
        // Not sortable: whether somebody can sign in is a filter, not an order.
        id: 'login',
        header: t.hr.colLogin,
        cell: ({ row }) => {
          const m = row.original;
          // Said plainly rather than implied: most support staff have no
          // account. The phone is the teacher app's sign-in, so a click
          // sets it (S3-API-13).
          return (
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent p-0"
              onClick={() => setPhoneFor(m)}
              title={t.appAccess.staffTitle}
            >
              <Badge tone={m.hasLogin ? 'read' : 'skipped'} className="gap-1.5">
                {m.hasLogin ? (
                  <Smartphone className="size-3.5" aria-hidden="true" />
                ) : (
                  <KeyRound className="size-3.5" aria-hidden="true" />
                )}
                {m.loginPhone ?? (m.hasLogin ? t.hr.hasLogin : t.hr.noLogin)}
              </Badge>
            </button>
          );
        },
      },
      {
        id: 'joinedOn',
        header: t.hr.colJoined,
        cell: ({ row }) => <span className="cos-type-body whitespace-nowrap">{row.original.joinedOn}</span>,
      },
      {
        id: 'actions',
        header: t.hr.colActions,
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="text-right">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t.hr.rowActions(m.fullName)}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => setEditing(m)}>
                    <Pencil /> {t.hr.editStaff}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMarking(m)}>
                    <UserMinus /> {t.hr.markStatus}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={() => setDeleting(m)}>
                    <Trash2 /> {t.hr.deleteStaff}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [t, source],
  );

  const empty =
    screenStatus.kind === 'empty' && !filtered ? (
      <EmptyState
        tint="blue"
        icon={<Users />}
        title={t.hr.emptyRegisterTitle}
        line={t.hr.emptyRegisterLine}
        action={{ label: t.hr.addStaff, onClick: () => setAdding(true), icon: <Plus /> }}
      />
    ) : null;

  const choose = (
    label: string,
    value: string | null,
    values: readonly { value: string; label: string }[],
    set: (v: string | null) => void,
  ) => (
    <div className="w-44">
      <Select
        label={label}
        value={value ?? ''}
        onChange={(next) => set(next ? next : null)}
        clearable
        placeholder={t.hr.anyOption}
        options={[...values]}
      />
    </div>
  );

  return (
    <section aria-label={t.hr.tabRegister} className="flex flex-col gap-[var(--cos-space-base)]">
      {empty ?? (
        <Card className="flex flex-col gap-[var(--cos-space-base)]">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-56 flex-1">
              <span className="sr-only">{t.hr.search}</span>
              <Input
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t.hr.search}
              />
            </label>
            {choose(
              t.hr.statusFilter,
              view.status,
              STAFF_STATUSES.map((value) => ({ value, label: t.hr.staffStatus[value] ?? value })),
              (v) => setView((c) => withRegisterFilter(c, { status: v as StaffStatus | null })),
            )}
            {choose(
              t.hr.categoryFilter,
              view.category,
              CATEGORIES.map((value) => ({ value, label: t.hr.categories[value] ?? value })),
              (v) => setView((c) => withRegisterFilter(c, { category: v })),
            )}
            {options.departments.length > 0
              ? choose(
                  t.hr.departmentFilter,
                  view.department,
                  options.departments.map((d) => ({ value: d, label: d })),
                  (v) => setView((c) => withRegisterFilter(c, { department: v })),
                )
              : null}
            {options.designations.length > 0
              ? choose(
                  t.hr.designationFilter,
                  view.designation,
                  options.designations.map((d) => ({ value: d, label: d })),
                  (v) => setView((c) => withRegisterFilter(c, { designation: v })),
                )
              : null}
            {choose(
              t.hr.loginFilter,
              view.login === 'any' ? null : view.login,
              [
                { value: 'yes', label: t.hr.loginYes },
                { value: 'no', label: t.hr.loginNo },
              ],
              (v) => setView((c) => withRegisterFilter(c, { login: v === 'yes' || v === 'no' ? v : 'any' })),
            )}
            {filtered ? (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                {t.hr.clear}
              </Button>
            ) : null}
          </div>

          <Screen
            status={screenStatus}
            skeleton={
              <SkeletonTable columns={columns.map((c) => String(c.header))} rows={Math.min(view.pageSize, 10)} />
            }
          >
            <DataTable
              label={t.hr.tabRegister}
              columns={columns}
              data={listed?.items ?? []}
              pager={pager}
              sort={{
                by: view.sort.by,
                descending: view.sort.descending,
                sortable: REGISTER_SORTABLE,
                onSort: (by, descending) => setView((v) => withRegisterSort(v, by, descending)),
              }}
            />
          </Screen>
        </Card>
      )}

      <StaffDialog
        open={adding || editing !== null}
        staff={editing}
        source={source}
        canWrite={canWrite}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onSaved={changed}
      />
      <MarkStatusDialog staff={marking} source={source} onClose={() => setMarking(null)} onSaved={changed} />
      <DeleteStaffDialog staff={deleting} source={source} onClose={() => setDeleting(null)} onSaved={changed} />

      {phoneFor ? (
        <StaffLoginPhone
          source={source}
          staff={phoneFor}
          roles={user.roles}
          onClose={() => setPhoneFor(null)}
          onSaved={changed}
        />
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------- the payroll

function Payroll({
  source,
  runSignal,
  onChanged,
}: {
  source: StaffSource;
  runSignal: number;
  onChanged: () => void;
}) {
  const { user, branch } = useTenant();
  const t = useStrings();
  const [runs, setRuns] = useState<PayrollRun[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    if (runSignal > 0) setSheet(true);
  }, [runSignal]);

  const load = useCallback(() => {
    setFailure(null);
    source
      .runs(branch?.id)
      .then(setRuns)
      .catch((error: unknown) => {
        setRuns(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, branch]);

  useEffect(load, [load]);

  const changed = () => {
    load();
    onChanged();
  };

  const decide = (run: PayrollRun, verdict: RunVerdict) => {
    setRefused(null);
    source
      .decideRun(run.id, verdict)
      .then(changed)
      .catch((error: unknown) => {
        setRefused(writeRefusal(t, error instanceof StaffError ? error.status : 0, t.hr.runSealed));
        load();
      });
  };

  const status = panelStatus({
    t,
    data: runs,
    failure,
    roles: user.roles,
    onRetry: load,
    what: t.hr.runsFailed,
    empty: { what: t.hr.noRuns, action: t.hr.refresh },
  });

  const empty =
    status.kind === 'empty' ? (
      <EmptyState
        tint="purple"
        icon={<FileText />}
        title={t.hr.emptyRunsTitle}
        line={t.hr.emptyRunsLine}
        action={{ label: t.hr.openRunTitle, onClick: () => setSheet(true), icon: <Plus /> }}
      />
    ) : null;

  return (
    <section aria-label={t.hr.tabPayroll} className="flex flex-col gap-[var(--cos-space-base)]">
      {empty ?? (
        <Card className="flex flex-col gap-[var(--cos-space-base)]">
          {refused ? (
            <p className="hr-refused cos-type-meta m-0" role="status">
              {refused}
            </p>
          ) : null}
          <Screen
            status={status}
            skeleton={
              <div className="flex flex-col gap-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <LegacySkeleton key={i} height={48} />
                ))}
              </div>
            }
          >
            <div className="overflow-x-auto rounded-inner border border-border">
              <Table aria-label={t.hr.tabPayroll}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t.hr.colMonth}</TableHead>
                    <TableHead>{t.hr.colStaffCount}</TableHead>
                    <TableHead>{t.hr.colGross}</TableHead>
                    <TableHead>{t.hr.colNet}</TableHead>
                    <TableHead>{t.hr.colRunStatus}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.hr.rowActions('')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(runs ?? []).flatMap((run) => [
                    <TableRow key={run.id} data-clickable="true" onClick={() => setOpenId(openId === run.id ? null : run.id)}>
                      <TableCell>
                        <span className="flex items-center gap-3">
                          <span className="flex size-9 items-center justify-center rounded-inner bg-[var(--cos-tint-purple-bg)] text-[var(--cos-tint-purple-ink)]">
                            <CalendarDays className="size-4" aria-hidden="true" />
                          </span>
                          <span className="cos-type-row-title">{monthOf(run.period)}</span>
                        </span>
                      </TableCell>
                      <TableCell>{t.hr.payslipCount(run.payslips)}</TableCell>
                      <TableCell className="tabular-nums">{rupees(run.grossPaise)}</TableCell>
                      <TableCell className="cos-type-row-title tabular-nums">{rupees(run.netPaise)}</TableCell>
                      <TableCell>
                        <RunStatus status={run.status} t={t} />
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t.hr.rowActions(monthOf(run.period))}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setOpenId(openId === run.id ? null : run.id)}>
                              <FileText /> {t.hr.viewRun}
                            </DropdownMenuItem>
                            {run.status === 'draft' ? (
                              <DropdownMenuItem onSelect={() => decide(run, 'approved')}>
                                <Check /> {t.hr.approveRun}
                              </DropdownMenuItem>
                            ) : null}
                            {run.status === 'approved' ? (
                              <DropdownMenuItem onSelect={() => decide(run, 'paid')}>
                                <Check /> {t.hr.markPaid}
                              </DropdownMenuItem>
                            ) : null}
                            {run.status === 'draft' || run.status === 'approved' ? (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem destructive onSelect={() => decide(run, 'cancelled')}>
                                  <X /> {t.hr.cancelRun}
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>,
                    openId === run.id ? (
                      <TableRow key={`${run.id}-open`} className="hover:bg-transparent">
                        <TableCell colSpan={6} className="bg-muted/40">
                          <RunDetail id={run.id} source={source} onChanged={changed} />
                        </TableCell>
                      </TableRow>
                    ) : null,
                  ])}
                </TableBody>
              </Table>
            </div>
          </Screen>
        </Card>
      )}

      <OpenRun open={sheet} source={source} onClose={() => setSheet(false)} onOpened={changed} />
    </section>
  );
}

/**
 * Opening a run for a month, in a sheet.
 *
 * A month input rather than a date picker, because a run pays a month and
 * the API truncates whatever day it is given to the first. Asking for a
 * day and then ignoring two thirds of the answer is a control that lies
 * about what it does.
 *
 * One run per campus per month; a second is a 409, which is said here
 * rather than checked first - two clerks opening April at the same moment
 * both see no run.
 */
function OpenRun({
  open,
  source,
  onClose,
  onOpened,
}: {
  open: boolean;
  source: StaffSource;
  onClose: () => void;
  onOpened: () => void;
}) {
  const { branch } = useTenant();
  const t = useStrings();
  const [month, setMonth] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'refused'>('idle');
  const [refused, setRefused] = useState(0);

  useEffect(() => {
    if (open) {
      setMonth('');
      setState('idle');
    }
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent>
        <div className="flex flex-col gap-1 pr-8">
          <SheetTitle>{t.hr.openRunTitle}</SheetTitle>
          <SheetDescription>{t.hr.openRunLead}</SheetDescription>
        </div>
        {/* Without a campus there is nothing to open a run for: a payroll run
            belongs to one campus, and "every campus" is not a campus. */}
        {!branch ? (
          <p className="hr-needs-branch cos-type-body m-0">{t.hr.pickACampus}</p>
        ) : (
          <form
            className="flex flex-1 flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!month) return;
              setState('sending');
              source
                .openRun(branch.id, `${month}-01`)
                .then(() => {
                  setState('idle');
                  onOpened();
                  onClose();
                })
                .catch((error: unknown) => {
                  setRefused(error instanceof StaffError ? error.status : 0);
                  setState('refused');
                });
            }}
          >
            <Field label={t.hr.openFor(branch.name)}>
              <MonthInput
                value={month}
                onChange={(v) => {
                  setMonth(v);
                  setState('idle');
                }}
                required
              />
            </Field>
            {state === 'refused' ? (
              <p className="hr-refused cos-type-meta m-0 text-destructive" role="status">
                {writeRefusal(t, refused, t.hr.runExists)}
              </p>
            ) : null}
            <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.hr.cancel}
              </Button>
              <Button type="submit" disabled={!month || state === 'sending'}>
                {state === 'sending' ? t.hr.opening : t.hr.openRun}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * The status of a run, which is the only thing that decides what may happen
 * to it.
 *
 * Paid is the terminal one and the database seals it. The pill is not the
 * enforcement - the `editable` flag on the run is - but it is what tells
 * somebody why the buttons went away.
 */
export function RunStatus({ status, t }: { status: string; t: Strings }) {
  const tone = status === 'paid' ? 'paid' : status === 'cancelled' ? 'skipped' : 'pending';
  return <Badge tone={tone}>{t.hr.runStatus[status] ?? status}</Badge>;
}

function RunDetail({
  id,
  source,
  onChanged,
}: {
  id: string;
  source: StaffSource;
  onChanged: () => void;
}) {
  const t = useStrings();
  const [run, setRun] = useState<PayrollRunDetail | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [refused, setRefused] = useState<number | null>(null);
  const [printing, setPrinting] = useState<PayslipPrintTarget | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .run(id)
      .then(setRun)
      .catch((error: unknown) => {
        // Not a skeleton forever: a run that will not open says why.
        setRun(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, id]);

  useEffect(load, [load]);

  if (!run) {
    if (failure !== null) return <RunUnopened t={t} status={failure} onRetry={load} />;
    return (
      <div className="hr-run-body">
        <LegacySkeleton width="50%" />
        <LegacySkeleton width="70%" />
      </div>
    );
  }

  const decide = (status: RunVerdict) => {
    setRefused(null);
    source
      .decideRun(run.id, status)
      .then((updated) => {
        setRun(updated);
        onChanged();
      })
      .catch((error: unknown) => {
        setRefused(error instanceof StaffError ? error.status : 0);
        // A 409 means the run was sealed under them. Re-read it, so the
        // buttons become the ones that actually exist.
        if (error instanceof StaffError && error.status === 409) load();
      });
  };

  return (
    <div className="hr-run-body">
      {/*
        Printing is reading, so it is offered on every run, sealed or not:
        a paid run's payslips are the ones most often asked for again. A
        draft prints stamped as one, for checking on paper (S4-WEB-158).
      */}
      {run.slips.length > 0 ? (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            data-action="print-run"
            onClick={() => setPrinting({ kind: 'run', runId: run.id, label: monthOf(run.period) })}
          >
            <Printer aria-hidden="true" />
            {t.hr.payslipPrint.printAll}
          </Button>
        </div>
      ) : null}

      <PayslipTable
        slips={run.slips}
        t={t}
        onPrint={(slip) => setPrinting({ kind: 'one', runId: run.id, payslipId: slip.id, label: slip.staffName })}
      />

      <PayslipPrintDialog target={printing} source={source} onClose={() => setPrinting(null)} />

      <div className="hr-run-totals cos-type-meta">
        {t.hr.totals(rupees(run.grossPaise), rupees(run.deductionPaise), rupees(run.netPaise))}
      </div>

      {refused !== null ? (
        <p className="hr-refused cos-type-meta" role="status">
          {writeRefusal(t, refused, t.hr.runSealed)}
        </p>
      ) : null}

      {/*
        The buttons come from the run's own `editable` flag, not from a
        list of statuses in this file. A paid run is sealed by a trigger,
        and a console with its own idea of which statuses are final would
        offer a button the database refuses the first time a school's
        workflow differs.
      */}
      {run.editable ? (
        <>
          {/* A draft is the only state anybody may be added in. An
              approved run is a set of figures somebody signed. */}
          {run.status === 'draft' ? (
            <DraftEveryone
              run={run}
              source={source}
              onDrafted={(updated) => {
                setRun(updated);
                onChanged();
              }}
            />
          ) : null}
          {run.status === 'draft' ? (
            <AddToRun
              run={run}
              source={source}
              onAdded={(updated) => {
                setRun(updated);
                onChanged();
              }}
            />
          ) : null}

          <div className="hr-run-actions">
            {run.status === 'draft' ? (
              <Button onClick={() => decide('approved')}>{t.hr.approveRun}</Button>
            ) : null}
            {run.status === 'approved' ? (
              <Button onClick={() => decide('paid')}>{t.hr.markPaid}</Button>
            ) : null}
            <Button variant="destructive" onClick={() => decide('cancelled')}>
              {t.hr.cancelRun}
            </Button>
          </div>
        </>
      ) : (
        <p className="hr-sealed cos-type-meta">{t.hr.sealedExplained}</p>
      )}
    </div>
  );
}

/**
 * Putting somebody on a draft run.
 *
 * The components come from the server - this is what `S2-API-07` exists
 * for, and before it a console could open a run and never put anybody on
 * it. One amount box per component, blank meaning "not on this payslip",
 * because that is how a payroll clerk reads a salary structure: down the
 * list, filling in what applies.
 *
 * Amounts are always positive. Whether a component adds or subtracts is
 * the component's own `kind`, not a minus sign somebody types - a typed
 * minus in front of a deduction would subtract it twice.
 */
/** Every active member of staff on a campus, however many pages that takes. */
export async function everyoneActive(source: Pick<StaffSource, 'register'>, branchId: string | undefined): Promise<StaffMember[]> {
  const all: StaffMember[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const got = await source.register({ branchId, status: 'active', page, pageSize: 200 });
    all.push(...got.items);
    if (got.items.length === 0 || all.length >= got.total) break;
  }
  return all;
}

export function AddToRun({
  run,
  source,
  onAdded,
}: {
  run: PayrollRunDetail;
  source: StaffSource;
  onAdded: (updated: PayrollRunDetail) => void;
}) {
  const { branch } = useTenant();
  const t = useStrings();
  const [open, setOpen] = useState(false);
  const [components, setComponents] = useState<SalaryComponent[] | null>(null);
  const [people, setPeople] = useState<StaffMember[]>([]);
  const [staffId, setStaffId] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [lop, setLop] = useState('');
  const [refused, setRefused] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    source
      .components()
      .then(setComponents)
      .catch(() => setComponents([]));
    // Every active person, page by page: a picker that stopped at the first
    // hundred hid the hundred-and-first from payroll (S4-WEB-97).
    everyoneActive(source, branch?.id)
      .then(setPeople)
      .catch(() => setPeople([]));
  }, [open, source, branch]);

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t.hr.addSomebody}
      </Button>
    );
  }

  // Somebody already on this run cannot be added twice, and the API says
  // so with a 409. Leaving them out of the picker is the kinder half of
  // the same rule; the 409 below is still handled, because the run can
  // change under an open form.
  const alreadyOn = new Set(run.slips.map((s) => s.staffId));
  const choices = people.filter((p) => !alreadyOn.has(p.id));

  const lines = Object.entries(amounts)
    .map(([componentId, value]) => ({ componentId, amountPaise: Math.round(Number(value) * 100) }))
    .filter((line) => Number.isFinite(line.amountPaise) && line.amountPaise > 0);

  const ready = staffId !== '' && lines.length > 0;

  return (
    <form
      className="hr-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        setRefused(null);
        source
          .addPayslip(run.id, staffId, lines, lop ? Number(lop) : undefined)
          .then((updated) => {
            setOpen(false);
            setStaffId('');
            setAmounts({});
            setLop('');
            onAdded(updated);
          })
          .catch((error: unknown) => {
            setRefused(error instanceof StaffError ? error.status : 0);
          });
      }}
    >
      <Select
        label={t.hr.whoToAdd}
        value={staffId}
        onChange={setStaffId}
        placeholder={t.hr.chooseSomebody}
        options={choices.map((p) => ({ value: p.id, label: p.fullName, hint: p.employeeNo }))}
      />

      {components === null ? (
        <LegacySkeleton width="60%" />
      ) : components.length === 0 ? (
        // A school with no salary structure cannot be paid by this screen,
        // and saying so beats an empty list that looks like a bug.
        <p className="cos-type-body">{t.hr.noComponents}</p>
      ) : (
        <div className="hr-lines">
          {components.map((component) => (
            <label key={component.id} className="hr-line">
              <span className="cos-type-meta">
                {component.name}
                {component.kind === 'deduction' ? ` · ${t.hr.deduction}` : ''}
                {component.statutory ? ` · ${t.hr.statutory}` : ''}
              </span>
              <input
                className="hr-line-input cos-type-body"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                // Rupees in the box, paise on the wire. Asking a clerk to
                // type 4000000 for forty thousand is how a salary gets an
                // extra zero.
                placeholder="0"
                value={amounts[component.id] ?? ''}
                onChange={(e) =>
                  setAmounts((current) => ({ ...current, [component.id]: e.target.value }))
                }
              />
            </label>
          ))}
        </div>
      )}

      <label className="hr-line">
        <span className="cos-type-meta">{t.hr.lopDays}</span>
        <input
          className="hr-line-input cos-type-body"
          type="number"
          min="0"
          step="0.5"
          value={lop}
          onChange={(e) => setLop(e.target.value)}
        />
      </label>

      {refused !== null ? (
        <p className="hr-refused cos-type-meta" role="status">
          {writeRefusal(t, refused, t.hr.alreadyOnRun)}
        </p>
      ) : null}

      <div className="hr-leave-buttons">
        <Button type="submit" disabled={!ready}>
          {t.hr.addToRun}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>
          {t.hr.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * A run's payslips, and what each is made of.
 *
 * Every figure here comes from the database, which keeps a payslip as the
 * sum of its lines and a run as the sum of its payslips. Nothing in this
 * component adds anything up - a console that totalled the lines itself
 * would eventually disagree with the payslip somebody was handed.
 */
export function PayslipTable({
  slips,
  t,
  onPrint,
}: {
  slips: Payslip[];
  t: Strings;
  /** Each row's Print button (S4-WEB-158); no column without it. */
  onPrint?: (slip: Payslip) => void;
}) {
  if (slips.length === 0) {
    return <p className="hr-empty-run cos-type-body">{t.hr.nobodyOnRun}</p>;
  }

  return (
    <table className="hr-slips">
      <caption className="sr-only">{t.hr.payslipsCaption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.hr.colPerson}</th>
          <th scope="col">{t.hr.colGross}</th>
          <th scope="col">{t.hr.colDeductions}</th>
          <th scope="col">{t.hr.colNet}</th>
          {onPrint ? <th scope="col"><span className="sr-only">{t.hr.payslipPrint.printOne}</span></th> : null}
        </tr>
      </thead>
      <tbody>
        {slips.map((slip) => (
          <tr key={slip.id}>
            <th scope="row">
              <span className="cos-type-body">{slip.staffName}</span>
              {slip.lopDays > 0 ? (
                <span className="hr-lop cos-type-meta">{t.hr.lop(slip.lopDays)}</span>
              ) : null}
            </th>
            <td>{rupees(slip.grossPaise)}</td>
            <td>{rupees(slip.deductionPaise)}</td>
            <td className="hr-net">{rupees(slip.netPaise)}</td>
            {onPrint ? (
              <td>
                <Button
                  variant="ghost"
                  size="sm"
                  data-action="print-payslip"
                  aria-label={t.hr.payslipPrint.printOneFor(slip.staffName)}
                  onClick={() => onPrint(slip)}
                >
                  <Printer aria-hidden="true" />
                  {t.hr.payslipPrint.printOne}
                </Button>
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// --------------------------------------------------------------- the leave

/** What this session has done to a leave request. */
type LeaveState =
  | { kind: 'idle' }
  | { kind: 'asking'; verdict: LeaveVerdict; note: string }
  | { kind: 'sending' }
  | { kind: 'clash' }
  | { kind: 'failed' }
  /** A 403: the person is on a campus this role does not cover. */
  | { kind: 'outOfReach' };

/** Cards are taller than table rows, so a page holds fewer. */
export const LEAVE_PAGE_SIZES = [10, 25, 50] as const;

function Leave({ source, onChanged }: { source: StaffSource; onChanged: () => void }) {
  const { user } = useTenant();
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const [status, setStatusOnly] = useState<LeaveStatus | null>('pending');
  // Leave with any day between from and to; empty means no bound.
  const [range, setRangeOnly] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(LEAVE_PAGE_SIZES[0]);
  const [list, setList] = useState<LeavePage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [states, setStates] = useState<Record<string, LeaveState>>({});
  // A filter that changes what matches starts again from the first page.
  const setStatus = (next: LeaveStatus | null) => {
    setStatusOnly(next);
    setPage(1);
  };
  const setRange = (next: { from: string; to: string }) => {
    setRangeOnly(next);
    setPage(1);
  };
  const dated = Boolean(range.from || range.to);

  const load = useCallback(() => {
    setFailure(null);
    setStates({});
    source
      .leave({ status: status ?? undefined, from: range.from, to: range.to, page, pageSize })
      .then((got) => {
        // Deciding the last request on a page leaves it empty: step back onto one that exists.
        const last = Math.max(1, Math.ceil(got.total / got.pageSize));
        if (!got.items.length && got.page > last) setPage(last);
        else setList(got);
      })
      .catch((error: unknown) => {
        setList(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, status, range.from, range.to, page, pageSize]);

  useEffect(load, [load]);

  const set = (id: string, next: LeaveState) => setStates((current) => ({ ...current, [id]: next }));

  const decide = (request: LeaveRequest, verdict: LeaveVerdict, note: string) => {
    set(request.id, { kind: 'sending' });
    source
      .decideLeave(request.id, verdict, note || undefined)
      .then((updated) => {
        setList((current) => {
          if (!current) return current;
          // Leaving the Waiting filter: a decided request is no longer in it.
          return status === 'pending'
            ? { ...current, items: current.items.filter((r) => r.id !== updated.id), total: current.total - 1 }
            : { ...current, items: current.items.map((r) => (r.id === updated.id ? updated : r)) };
        });
        set(request.id, { kind: 'idle' });
        onChanged();
      })
      .catch((error: unknown) => {
        const code = error instanceof StaffError ? error.status : 0;
        /*
         * 409 here is the exclusion constraint: approved leave already
         * covers some of those days. Two heads of department can both see
         * no conflict and both press approve, because checking with a
         * SELECT first is a race - the database is what settles it, and
         * the loser has to be told what actually happened rather than
         * shown a generic failure.
         */
        set(
          request.id,
          code === 409 ? { kind: 'clash' } : code === 403 ? { kind: 'outOfReach' } : { kind: 'failed' },
        );
      });
  };

  const screenStatus = panelStatus({
    t,
    data: list ? list.items : null,
    failure,
    roles: user.roles,
    onRetry: load,
    what: t.hr.leaveFailed,
    empty: {
      what: status === 'pending' ? t.hr.noLeavePending : t.hr.noLeaveAtAll,
      action: t.hr.refresh,
    },
  });

  const filters: { value: LeaveStatus | null; label: string }[] = [
    { value: 'pending', label: t.hr.leavePending },
    { value: 'approved', label: t.hr.leaveApproved },
    { value: 'rejected', label: t.hr.leaveRejected },
    { value: null, label: t.hr.leaveAll },
  ];
  void LEAVE_STATUSES;

  return (
    <section aria-label={t.hr.tabLeave} className="flex flex-col gap-[var(--cos-space-base)]">
      <div className="flex flex-wrap items-center gap-3" data-part="leave-filters">
      <div
        className="inline-flex w-fit gap-1 rounded-pill border border-border bg-card p-1 shadow-card"
        role="group"
        aria-label={t.hr.statusFilter}
      >
        {filters.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={status === f.value}
            onClick={() => setStatus(f.value)}
            className={cn(
              'h-8 rounded-pill px-4 text-meta font-semibold outline-none transition-colors',
              'focus-visible:ring-2 focus-visible:ring-ring',
              status === f.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
        <span className="flex flex-wrap items-center gap-2" role="group" aria-label={t.hr.leaveDateRange} data-part="leave-dates">
          <DatePicker
            className="w-40"
            label={t.hr.leaveFrom}
            placeholder={t.hr.leaveFrom}
            locale={locale}
            value={range.from}
            clearLabel={t.hr.clearLeaveDates}
            onChange={(from) => setRange({ from, to: from && range.to && from > range.to ? '' : range.to })}
          />
          <DatePicker
            className="w-40"
            label={t.hr.leaveTo}
            placeholder={t.hr.leaveTo}
            locale={locale}
            value={range.to}
            clearLabel={t.hr.clearLeaveDates}
            {...(range.from ? { min: range.from } : {})}
            onChange={(to) => setRange({ ...range, to })}
          />
          {dated ? (
            <Button variant="ghost" size="sm" data-part="clear-dates" onClick={() => setRange({ from: '', to: '' })}>
              {t.hr.clearLeaveDates}
            </Button>
          ) : null}
        </span>
      </div>

      {screenStatus.kind === 'empty' ? (
        dated ? (
          <EmptyState
            tint="blue"
            icon={<CalendarDays />}
            title={t.hr.noLeaveInDatesTitle}
            line={t.hr.noLeaveInDates}
          />
        ) : (
          <EmptyState
            tint={status === 'pending' ? 'green' : 'blue'}
            icon={<CalendarDays />}
            title={status === 'pending' ? t.hr.noLeaveTitle : t.hr.noLeaveTitleAll}
            line={status === 'pending' ? t.hr.noLeavePending : t.hr.noLeaveAtAll}
          />
        )
      ) : (
        <Screen
          status={screenStatus}
          skeleton={
            <div className="flex flex-col gap-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Card key={i}>
                  <LegacySkeleton height={56} />
                </Card>
              ))}
            </div>
          }
        >
          <ul className="m-0 flex list-none flex-col gap-3 p-0" data-part="leave-list">
            {(list?.items ?? []).map((request) => (
              <li key={request.id}>
                <LeaveRow
                  request={request}
                  state={states[request.id] ?? { kind: 'idle' }}
                  t={t}
                  onAsk={(verdict) => set(request.id, { kind: 'asking', verdict, note: '' })}
                  onNote={(note) => {
                    const current = states[request.id];
                    if (current?.kind === 'asking') set(request.id, { ...current, note });
                  }}
                  onCancel={() => set(request.id, { kind: 'idle' })}
                  onConfirm={(verdict, note) => decide(request, verdict, note)}
                />
              </li>
            ))}
          </ul>
          {list && list.total > LEAVE_PAGE_SIZES[0] ? (
            <div data-part="leave-pager">
              <Pagination
                shown={list.items.length}
                pager={{
                  kind: 'pages',
                  page: list.page,
                  pageSize,
                  total: list.total,
                  onPage: setPage,
                  onPageSize: (size: number) => {
                    setPageSize(size);
                    setPage(1);
                  },
                  sizes: LEAVE_PAGE_SIZES,
                }}
              />
            </div>
          ) : null}
        </Screen>
      )}
    </section>
  );
}

/** A tint for the kind of leave: decoration by name, not a meaning. */
function leaveTint(kind: string): 'blue' | 'rose' | 'green' | 'purple' | 'amber' {
  const k = kind.toLowerCase();
  if (k.includes('casual')) return 'blue';
  if (k.includes('sick') || k.includes('medical')) return 'rose';
  if (k.includes('earned') || k.includes('privilege')) return 'green';
  if (k.includes('unpaid') || k.includes('loss')) return 'amber';
  return 'purple';
}

const LEAVE_WASH: Record<ReturnType<typeof leaveTint>, string> = {
  blue: 'bg-[var(--cos-tint-blue-bg)] text-[var(--cos-tint-blue-ink)]',
  rose: 'bg-[var(--cos-tint-rose-bg)] text-[var(--cos-tint-rose-ink)]',
  green: 'bg-[var(--cos-tint-green-bg)] text-[var(--cos-tint-green-ink)]',
  amber: 'bg-[var(--cos-tint-amber-bg)] text-[var(--cos-tint-amber-ink)]',
  purple: 'bg-[var(--cos-tint-purple-bg)] text-[var(--cos-tint-purple-ink)]',
};

/**
 * One leave request, as a card.
 *
 * The dates are inclusive of both ends and the day count comes from the
 * server, which computes it - the fourteenth to the sixteenth is three
 * days, and a console that counted it itself could send two, which reaches
 * payroll as the wrong deduction.
 *
 * Approve is one press; Reject opens a dialog asking why, because a refusal
 * with no reason is the one decision the requester will phone about.
 */
export function LeaveRow({
  request,
  state,
  t,
  onAsk,
  onNote,
  onCancel,
  onConfirm,
}: {
  request: LeaveRequest;
  state: LeaveState;
  t: Strings;
  onAsk: (verdict: LeaveVerdict) => void;
  onNote: (note: string) => void;
  onCancel: () => void;
  onConfirm: (verdict: LeaveVerdict, note: string) => void;
}) {
  const pending = request.status === 'pending';
  const tone = request.status === 'approved' ? 'paid' : request.status === 'rejected' ? 'highRisk' : 'pending';
  const rejecting = state.kind === 'asking' && state.verdict === 'rejected' ? state : null;

  return (
    <Card
      className="flex flex-wrap items-start gap-x-4 gap-y-3"
      data-state={state.kind}
      role="article"
    >
      <Avatar name={request.staffName} size="lg" />

      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="cos-type-row-title">{request.staffName}</span>
          <span
            className={cn(
              'inline-flex items-center rounded-pill px-2.5 py-0.5 text-meta font-semibold',
              LEAVE_WASH[leaveTint(request.leaveType)],
            )}
          >
            {request.leaveType}
          </span>
          <Badge tone={tone}>{t.hr.leaveStatus[request.status] ?? request.status}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
          <span className="cos-type-meta">{leaveRange(request)}</span>
          <span className="rounded-chip bg-muted px-2 py-0.5 text-meta font-semibold text-foreground">
            {t.hr.daysChip(request.days)}
          </span>
        </div>
        {request.reason ? <p className="cos-type-body m-0 text-muted-foreground">{request.reason}</p> : null}
        {request.decisionNote ? (
          <p className="hr-leave-note cos-type-meta m-0 text-muted-foreground">{request.decisionNote}</p>
        ) : null}
        {state.kind === 'clash' || state.kind === 'failed' ? (
          <span className="hr-refused cos-type-meta text-destructive" role="status">
            {state.kind === 'clash' ? t.hr.leaveClash : t.hr.decisionFailed}
          </span>
        ) : null}
        {state.kind === 'outOfReach' ? (
          /*
           * Not offered again. Unlike a clash, pressing approve a second time
           * asks the same question of the same grants and gets the same 403;
           * what changes the answer is the principal widening the role.
           */
          <span className="hr-refused cos-type-meta text-destructive" role="status">
            {t.hr.outOfReach}
          </span>
        ) : null}
      </div>

      {pending && state.kind === 'sending' ? (
        <span className="cos-type-meta self-center text-muted-foreground" role="status">
          {t.hr.deciding}
        </span>
      ) : pending && state.kind !== 'outOfReach' ? (
        <div className="flex items-center gap-2 self-center">
          <Button size="sm" onClick={() => onConfirm('approved', '')}>
            <Check aria-hidden="true" />
            {t.hr.approve}
          </Button>
          <Button size="sm" variant="destructive" onClick={() => onAsk('rejected')}>
            <X aria-hidden="true" />
            {t.hr.reject}
          </Button>
        </div>
      ) : null}

      <Dialog open={rejecting !== null} onOpenChange={(next) => (next ? undefined : onCancel())}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.hr.rejectTitle(request.staffName)}</DialogTitle>
            <DialogDescription>{leaveRange(request)}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (rejecting && rejecting.note.trim()) onConfirm('rejected', rejecting.note.trim());
            }}
          >
            <Field label={t.hr.rejectReason}>
              <Textarea
                rows={3}
                value={rejecting?.note ?? ''}
                onChange={(e) => onNote(e.target.value)}
                maxLength={300}
                autoFocus
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onCancel}>
                {t.hr.cancel}
              </Button>
              <Button type="submit" variant="destructive" disabled={!rejecting?.note.trim()}>
                {t.hr.confirmReject}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** '2026-05-04 to 2026-05-06', or the one day when it is one. */
function leaveRange(r: LeaveRequest): string {
  return r.days === 1 || r.startsOn === r.endsOn ? r.startsOn : `${r.startsOn} to ${r.endsOn}`;
}

// --------------------------------------------------------------- the states

/**
 * What a refused write says, by status.
 *
 * 409 is the database refusing and means something specific in each place -
 * a sealed run, somebody already on it, a month already opened - so the
 * caller names it. 403 on a write is reach: the person, leave or run is on a
 * campus this role does not cover (S2-API-15). Neither is "that did not
 * reach the server", which is what anything else is.
 */
export function writeRefusal(t: Strings, status: number, clash: string): string {
  if (status === 409) return clash;
  if (status === 403) return t.hr.outOfReach;
  return t.hr.decisionFailed;
}

/**
 * A run that would not open, in place of its payslips.
 *
 * Before S2-API-15 a failed open left the skeleton drawn forever. A 403 is a
 * run on a campus this role does not cover, which another try will not
 * change, so it is said and not retried; anything else offers the retry.
 */
export function RunUnopened({
  t,
  status,
  onRetry,
}: {
  t: Strings;
  status: number;
  onRetry: () => void;
}) {
  return (
    <div className="hr-run-body">
      <p className="hr-refused cos-type-meta" role="status">
        {status === 403 ? t.hr.runOutOfReach : t.hr.runFailed}
      </p>
      {status === 403 ? null : (
        <Button variant="secondary" onClick={onRetry}>
          {t.hr.refresh}
        </Button>
      )}
    </div>
  );
}

/** '2026-04-01' -> 'April 2026'. A run pays a month, not a day. */
export function monthOf(period: string): string {
  const date = new Date(`${period.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return period;
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function registerStatus({
  t,
  listed,
  failure,
  filtered,
  roles,
  onRetry,
  onClear,
}: {
  t: Strings;
  listed: StaffPage | null;
  failure: number | null;
  filtered: boolean;
  roles: readonly string[];
  onRetry: () => void;
  onClear: () => void;
}): ScreenStatus {
  if (failure !== null) return refusal(t, failure, t.hr.registerFailed, roles, onRetry);
  if (!listed) return { kind: 'loading' };
  if (listed.items.length === 0) {
    return filtered
      ? { kind: 'empty', what: t.hr.nobodyMatches, action: t.hr.clear, onAction: onClear }
      : { kind: 'empty', what: t.hr.nobodyOnRegister, action: t.hr.refresh, onAction: onRetry };
  }
  return { kind: 'ready' };
}

/** The five states for the two list panels, which have no filter to clear. */
export function panelStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
  what,
  empty,
}: {
  t: Strings;
  data: unknown[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  what: string;
  empty: { what: string; action: string };
}): ScreenStatus {
  if (failure !== null) return refusal(t, failure, what, roles, onRetry);
  if (!data) return { kind: 'loading' };
  if (data.length === 0) {
    return { kind: 'empty', what: empty.what, action: empty.action, onAction: onRetry };
  }
  return { kind: 'ready' };
}

/**
 * A refusal is not a failure.
 *
 * 403 here means somebody may read the register and not the payroll, which
 * their principal can change and the helpdesk cannot.
 */
function refusal(
  t: Strings,
  status: number,
  what: string,
  roles: readonly string[],
  onRetry: () => void,
): ScreenStatus {
  if (status === 403) {
    return {
      kind: 'noPermission',
      module: t.hr.title.toLowerCase(),
      roles: [...roles],
      onRefused: () => undefined,
    };
  }
  return { kind: 'error', what, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry };
}

