import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, DataTable, Pill, Screen, Select, Skeleton, SkeletonTable } from '../components/index.js';
import type { Column, ScreenStatus } from '../components/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { rupees } from '../money.js';
import { StaffError } from './staff.source.js';
import { StaffLoginPhone } from './StaffLoginPhone.js';
import type {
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
  StaffSource,
  StaffStatus,
} from './staff.source.js';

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
 */
const PAGE_SIZE = 10;

/**
 * The statuses the filters offer, typed against the contract.
 *
 * Listed rather than derived because a filter is a set of choices somebody
 * made - on_leave is in the contract and is worth filtering by, and if the
 * API adds one, this failing to compile is the right way to find out.
 */
const STAFF_STATUSES: StaffStatus[] = ['active', 'on_leave', 'suspended', 'left'];
const LEAVE_STATUSES: LeaveStatus[] = ['pending', 'approved', 'rejected'];

export type StaffTab = 'register' | 'payroll' | 'leave';

export interface StaffScreenProps {
  source: StaffSource;
}

export function StaffScreen({ source }: StaffScreenProps) {
  const t = useStrings();
  const [tab, setTab] = useState<StaffTab>('register');

  return (
    <div className="hr">
      <header className="hr-head">
        <h1 className="ais-type-page-title">{t.hr.title}</h1>
      </header>

      <Tabs tab={tab} onTab={setTab} t={t} />

      {tab === 'register' ? <Register source={source} /> : null}
      {tab === 'payroll' ? <Payroll source={source} /> : null}
      {tab === 'leave' ? <Leave source={source} /> : null}
    </div>
  );
}

function Tabs({ tab, onTab, t }: { tab: StaffTab; onTab: (next: StaffTab) => void; t: Strings }) {
  const tabs: { value: StaffTab; label: string }[] = [
    { value: 'register', label: t.hr.tabRegister },
    { value: 'payroll', label: t.hr.tabPayroll },
    { value: 'leave', label: t.hr.tabLeave },
  ];

  return (
    // A tablist rather than three buttons: it is one setting with three
    // positions, and a screen reader should be told that rather than left
    // to infer it from the styling.
    <div className="hr-tabs" role="tablist" aria-label={t.hr.title}>
      {tabs.map((one) => {
        const on = tab === one.value;
        return (
          <button
            key={one.value}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? 'hr-tab hr-tab--on' : 'hr-tab'}
            onClick={() => onTab(one.value)}
          >
            {on ? (
              <motion.span
                layoutId="hr-tab-marker"
                className="hr-tab-marker"
                transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="hr-tab-label">{one.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ----------------------------------------------------------- the register

function Register({ source }: { source: StaffSource }) {
  const { user, branch } = useTenant();
  const t = useStrings();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  // The contract's own union, so a filter cannot send a status the server
  // has never heard of and silently get nothing back.
  const [status, setStatus] = useState<StaffStatus | null>(null);
  const [page, setPage] = useState(1);
  const [listed, setListed] = useState<StaffPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  /** Whose app login phone is open, if anybody's. */
  const [phoneFor, setPhoneFor] = useState<StaffMember | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .register({
        branchId: branch?.id,
        status: status ?? undefined,
        q: q || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (mine === token.current) setListed(result);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setListed(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, branch, status, q, page]);

  useEffect(load, [load]);

  const columns = useMemo<Column<StaffMember>[]>(
    () => [
      {
        id: 'name',
        header: t.hr.colPerson,
        cell: ({ row }) => (
          <span className="hr-who">
            <span className="ais-type-row-title">{row.original.fullName}</span>
            <span className="hr-empno ais-type-meta">{row.original.employeeNo}</span>
          </span>
        ),
      },
      {
        id: 'designation',
        header: t.hr.colRole,
        cell: ({ row }) => (
          <span className="ais-type-body">
            {row.original.designation ?? row.original.category ?? t.hr.notRecorded}
          </span>
        ),
      },
      {
        id: 'joined',
        header: t.hr.colJoined,
        cell: ({ row }) => <span className="hr-date ais-type-body">{row.original.joinedOn}</span>,
      },
      {
        id: 'login',
        header: t.hr.colLogin,
        // Said plainly rather than implied. Most support staff have no
        // account, and a blank cell reads as one that failed to load. The
        // phone is the teacher app's sign-in, so it is shown, and a click
        // sets it (S3-API-13).
        cell: ({ row }) => (
          <button
            type="button"
            className="ais-type-meta cursor-pointer border-0 bg-transparent p-0 text-left underline-offset-4 hover:underline"
            onClick={() => setPhoneFor(row.original)}
            title={t.appAccess.staffTitle}
          >
            {row.original.loginPhone ?? (row.original.hasLogin ? t.hr.hasLogin : t.hr.noLogin)}
          </button>
        ),
      },
      {
        id: 'status',
        header: t.hr.colStatus,
        // Only an unusual status gets a badge: sixty rows each saying
        // "active" hides the one that says "suspended".
        cell: ({ row }) =>
          row.original.status === 'active' ? null : (
            <Pill tone={row.original.status === 'left' ? 'skipped' : 'highRisk'}>
              {row.original.status}
            </Pill>
          ),
      },
    ],
    [t],
  );

  const total = listed?.total ?? 0;

  return (
    <section className="hr-panel" aria-label={t.hr.tabRegister}>
      <div className="hr-filters">
        <label className="hr-search">
          <span className="sr-only">{t.hr.search}</span>
          <input
            className="hr-search-input ais-type-body"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t.hr.search}
          />
        </label>
        <Select
          label={t.hr.statusFilter}
          value={status ?? ''}
          onChange={(next) => {
            setStatus(next ? (next as StaffStatus) : null);
            setPage(1);
          }}
          clearable
          placeholder={t.hr.everybody}
          options={STAFF_STATUSES.map((value) => ({ value, label: t.hr.staffStatus[value] ?? value }))}
        />
      </div>

      <Screen
        status={registerStatus({
          t,
          listed,
          failure,
          filtered: status !== null || q !== '',
          roles: user.roles,
          onRetry: load,
          onClear: () => {
            setStatus(null);
            setText('');
            setQ('');
            setPage(1);
          },
        })}
        skeleton={<SkeletonTable columns={columns.map((c) => String(c.header))} rows={PAGE_SIZE} />}
      >
        <DataTable
          label={t.hr.tabRegister}
          columns={columns}
          data={listed?.items ?? []}
          pager={{ kind: 'pages', page, pageSize: PAGE_SIZE, total, onPage: setPage }}
        />
      </Screen>

      {phoneFor ? (
        <StaffLoginPhone
          source={source}
          staff={phoneFor}
          roles={user.roles}
          onClose={() => setPhoneFor(null)}
          onSaved={load}
        />
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------- the payroll

function Payroll({ source }: { source: StaffSource }) {
  const { user, branch } = useTenant();
  const t = useStrings();
  const [runs, setRuns] = useState<PayrollRun[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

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

  return (
    <section className="hr-panel" aria-label={t.hr.tabPayroll}>
      <OpenRun source={source} onOpened={load} />

      <Screen
        status={panelStatus({
          t,
          data: runs,
          failure,
          roles: user.roles,
          onRetry: load,
          what: t.hr.runsFailed,
          empty: {
            what: t.hr.noRuns,
            action: t.hr.refresh,
          },
        })}
        skeleton={
          <div className="hr-runs">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} height={54} />
            ))}
          </div>
        }
      >
        <ul className="hr-runs">
          {(runs ?? []).map((run) => (
            <li key={run.id}>
              <button
                type="button"
                className={openId === run.id ? 'hr-run hr-run--on' : 'hr-run'}
                aria-expanded={openId === run.id}
                onClick={() => setOpenId(openId === run.id ? null : run.id)}
              >
                <span className="hr-run-period ais-type-row-title">{monthOf(run.period)}</span>
                <RunStatus status={run.status} t={t} />
                <span className="hr-run-net ais-type-row-title">{rupees(run.netPaise)}</span>
                <span className="hr-run-count ais-type-meta">{t.hr.payslipCount(run.payslips)}</span>
              </button>
              {openId === run.id ? <RunDetail id={run.id} source={source} onChanged={load} /> : null}
            </li>
          ))}
        </ul>
      </Screen>
    </section>
  );
}

/**
 * Opening a run for a month.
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
function OpenRun({ source, onOpened }: { source: StaffSource; onOpened: () => void }) {
  const { branch } = useTenant();
  const t = useStrings();
  const [month, setMonth] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'refused'>('idle');
  const [refused, setRefused] = useState(0);

  // Without a campus there is nothing to open a run for: a payroll run
  // belongs to one campus, and "every campus" is not a campus.
  if (!branch) {
    return <p className="hr-needs-branch ais-type-body">{t.hr.pickACampus}</p>;
  }

  return (
    <form
      className="hr-open"
      onSubmit={(e) => {
        e.preventDefault();
        if (!month) return;
        setState('sending');
        source
          .openRun(branch.id, `${month}-01`)
          .then(() => {
            setState('idle');
            setMonth('');
            onOpened();
          })
          .catch((error: unknown) => {
            setRefused(error instanceof StaffError ? error.status : 0);
            setState('refused');
          });
      }}
    >
      <label className="hr-open-month">
        <span className="ais-type-meta">{t.hr.openFor(branch.name)}</span>
        <input
          className="hr-open-input ais-type-body"
          type="month"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setState('idle');
          }}
        />
      </label>
      <Button type="submit" disabled={!month || state === 'sending'}>
        {state === 'sending' ? t.hr.opening : t.hr.openRun}
      </Button>
      {state === 'refused' ? (
        <span className="hr-refused ais-type-meta" role="status">
          {writeRefusal(t, refused, t.hr.runExists)}
        </span>
      ) : null}
    </form>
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
  return <Pill tone={tone}>{t.hr.runStatus[status] ?? status}</Pill>;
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
        <Skeleton width="50%" />
        <Skeleton width="70%" />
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
      <PayslipTable slips={run.slips} t={t} />

      <div className="hr-run-totals ais-type-meta">
        {t.hr.totals(rupees(run.grossPaise), rupees(run.deductionPaise), rupees(run.netPaise))}
      </div>

      {refused !== null ? (
        <p className="hr-refused ais-type-meta" role="status">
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
            <Button destructive onClick={() => decide('cancelled')}>
              {t.hr.cancelRun}
            </Button>
          </div>
        </>
      ) : (
        <p className="hr-sealed ais-type-meta">{t.hr.sealedExplained}</p>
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
    source
      .register({ branchId: branch?.id, status: 'active', pageSize: 100 })
      .then((page) => setPeople(page.items))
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
        <Skeleton width="60%" />
      ) : components.length === 0 ? (
        // A school with no salary structure cannot be paid by this screen,
        // and saying so beats an empty list that looks like a bug.
        <p className="ais-type-body">{t.hr.noComponents}</p>
      ) : (
        <div className="hr-lines">
          {components.map((component) => (
            <label key={component.id} className="hr-line">
              <span className="ais-type-meta">
                {component.name}
                {component.kind === 'deduction' ? ` · ${t.hr.deduction}` : ''}
                {component.statutory ? ` · ${t.hr.statutory}` : ''}
              </span>
              <input
                className="hr-line-input ais-type-body"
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
        <span className="ais-type-meta">{t.hr.lopDays}</span>
        <input
          className="hr-line-input ais-type-body"
          type="number"
          min="0"
          step="0.5"
          value={lop}
          onChange={(e) => setLop(e.target.value)}
        />
      </label>

      {refused !== null ? (
        <p className="hr-refused ais-type-meta" role="status">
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
export function PayslipTable({ slips, t }: { slips: Payslip[]; t: Strings }) {
  if (slips.length === 0) {
    return <p className="hr-empty-run ais-type-body">{t.hr.nobodyOnRun}</p>;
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
        </tr>
      </thead>
      <tbody>
        {slips.map((slip) => (
          <tr key={slip.id}>
            <th scope="row">
              <span className="ais-type-body">{slip.staffName}</span>
              {slip.lopDays > 0 ? (
                <span className="hr-lop ais-type-meta">{t.hr.lop(slip.lopDays)}</span>
              ) : null}
            </th>
            <td>{rupees(slip.grossPaise)}</td>
            <td>{rupees(slip.deductionPaise)}</td>
            <td className="hr-net">{rupees(slip.netPaise)}</td>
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

function Leave({ source }: { source: StaffSource }) {
  const { user } = useTenant();
  const t = useStrings();
  const [status, setStatus] = useState<LeaveStatus | null>('pending');
  const [list, setList] = useState<LeaveRequest[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [states, setStates] = useState<Record<string, LeaveState>>({});

  const load = useCallback(() => {
    setFailure(null);
    setStates({});
    source
      .leave(status ?? undefined)
      .then(setList)
      .catch((error: unknown) => {
        setList(null);
        setFailure(error instanceof StaffError ? error.status : 0);
      });
  }, [source, status]);

  useEffect(load, [load]);

  const set = (id: string, next: LeaveState) =>
    setStates((current) => ({ ...current, [id]: next }));

  const decide = (request: LeaveRequest, verdict: LeaveVerdict, note: string) => {
    set(request.id, { kind: 'sending' });
    source
      .decideLeave(request.id, verdict, note || undefined)
      .then((updated) => {
        setList((current) =>
          current ? current.map((r) => (r.id === updated.id ? updated : r)) : current,
        );
        set(request.id, { kind: 'idle' });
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

  return (
    <section className="hr-panel" aria-label={t.hr.tabLeave}>
      <div className="hr-filters">
        <Select
          label={t.hr.statusFilter}
          value={status ?? ''}
          onChange={(next) => setStatus(next ? (next as LeaveStatus) : null)}
          clearable
          placeholder={t.hr.everyRequest}
          options={LEAVE_STATUSES.map((value) => ({
            value,
            label: t.hr.leaveStatus[value] ?? value,
          }))}
        />
      </div>

      <Screen
        status={panelStatus({
          t,
          data: list,
          failure,
          roles: user.roles,
          onRetry: load,
          what: t.hr.leaveFailed,
          empty: {
            what: status === 'pending' ? t.hr.noLeavePending : t.hr.noLeaveAtAll,
            action: t.hr.refresh,
          },
        })}
        skeleton={
          <div className="hr-leaves">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} height={48} />
            ))}
          </div>
        }
      >
        <ul className="hr-leaves">
          {(list ?? []).map((request) => (
            <li key={request.id} className="hr-leave">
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
      </Screen>
    </section>
  );
}

/**
 * One leave request.
 *
 * The dates are inclusive of both ends and the day count comes from the
 * server, which computes it - the fourteenth to the sixteenth is three
 * days, and a console that counted it itself could send two, which reaches
 * payroll as the wrong deduction.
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
  return (
    <article className="hr-leave-row" data-state={state.kind}>
      <div className="hr-leave-what">
        <span className="ais-type-row-title">{request.staffName}</span>
        <span className="ais-type-meta">
          {t.hr.leaveDates(request.startsOn, request.endsOn, request.days)} · {request.leaveType}
        </span>
        {request.reason ? <p className="hr-leave-why ais-type-body">{request.reason}</p> : null}
        {request.decisionNote ? (
          <p className="hr-leave-note ais-type-meta">{request.decisionNote}</p>
        ) : null}
      </div>

      <div className="hr-leave-act">
        {request.status !== 'pending' ? (
          <Pill tone={request.status === 'approved' ? 'paid' : 'skipped'}>
            {t.hr.leaveStatus[request.status] ?? request.status}
          </Pill>
        ) : state.kind === 'asking' ? (
          <form
            className="hr-leave-ask"
            onSubmit={(e) => {
              e.preventDefault();
              onConfirm(state.verdict, state.note.trim());
            }}
          >
            <label className="hr-leave-note-field">
              <span className="ais-type-meta">{t.hr.noteOptional}</span>
              <textarea
                className="hr-leave-input ais-type-body"
                rows={2}
                value={state.note}
                onChange={(e) => onNote(e.target.value)}
                autoFocus
              />
            </label>
            <div className="hr-leave-buttons">
              <Button type="submit" destructive={state.verdict === 'rejected'}>
                {state.verdict === 'approved' ? t.hr.confirmApprove : t.hr.confirmReject}
              </Button>
              <Button variant="secondary" onClick={onCancel}>
                {t.hr.cancel}
              </Button>
            </div>
          </form>
        ) : state.kind === 'sending' ? (
          <span className="ais-type-meta" role="status">
            {t.hr.deciding}
          </span>
        ) : state.kind === 'outOfReach' ? (
          /*
           * Not offered again. Unlike a clash, pressing approve a second time
           * asks the same question of the same grants and gets the same 403;
           * what changes the answer is the principal widening the role.
           */
          <span className="hr-refused ais-type-meta" role="status">
            {t.hr.outOfReach}
          </span>
        ) : (
          /*
           * Refused, and still a live request.
           *
           * The clash is the exclusion constraint in words - not "something
           * went wrong", because the reader needs to know their approval
           * did not happen and why. But the request is still pending and
           * rejecting it is still open to them, so the buttons come back
           * under the message. A row that only said "no" would be a dead
           * end somebody has to reload the page to escape.
           */
          <div className="hr-leave-decide">
            {state.kind === 'clash' || state.kind === 'failed' ? (
              <span className="hr-refused ais-type-meta" role="status">
                {state.kind === 'clash' ? t.hr.leaveClash : t.hr.decisionFailed}
              </span>
            ) : null}
            <div className="hr-leave-buttons">
              <Button onClick={() => onAsk('approved')}>{t.hr.approve}</Button>
              <Button destructive onClick={() => onAsk('rejected')}>
                {t.hr.reject}
              </Button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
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
      <p className="hr-refused ais-type-meta" role="status">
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

