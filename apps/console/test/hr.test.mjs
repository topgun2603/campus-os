import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * Staff, payroll and leave.
 *
 * Two of the database's refusals are what this screen is careful about,
 * and both are tested here as the screen's behaviour rather than as the
 * database's: a paid run is sealed by a trigger, and two approved leaves
 * for one person cannot overlap. The second is an exclusion constraint,
 * which means two heads of department can both see no conflict and both
 * press approve - so the loser has to be told what actually happened.
 */
const {
  PayslipTable,
  LeaveRow,
  RunStatus,
  RunUnopened,
  monthOf,
  registerStatus,
  registerQuery,
  registerFiltered,
  withRegisterFilter,
  withRegisterSort,
  withRegisterPageSize,
  clearRegisterFilters,
  FRESH_REGISTER,
  REGISTER_SORTABLE,
  panelStatus,
  writeRefusal,
} = await import('../dist-test/staff/StaffScreen.js');
const { apiStaffSource, StaffError } = await import('../dist-test/staff/staff.source.js');
const { rupees } = await import('../dist-test/money.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { NAV } = await import('../dist-test/shell/nav.js');

const t = stringsFor('en');

const slip = (over = {}) => ({
  id: 's1',
  staffId: 'p1',
  staffName: 'Meera Iyer',
  grossPaise: 4000000,
  deductionPaise: 480000,
  netPaise: 3520000,
  lopDays: 0,
  lines: [],
  ...over,
});

const request = (over = {}) => ({
  id: 'l1',
  staffId: 'p1',
  staffName: 'Meera Iyer',
  leaveType: 'Casual leave',
  startsOn: '2026-05-04',
  endsOn: '2026-05-06',
  days: 3,
  status: 'pending',
  reason: 'Family wedding in Madurai.',
  decisionNote: null,
  ...over,
});

const noop = () => undefined;
const leaveRow = (state, over) =>
  renderToStaticMarkup(
    h(LeaveRow, {
      request: request(over),
      state,
      t,
      onAsk: noop,
      onNote: noop,
      onCancel: noop,
      onConfirm: noop,
    }),
  );

// ------------------------------------------------------------- the money

test('paise become rupees the Indian way, at the lakh and not the thousand', () => {
  /*
   * Pinned to the examples in the finance contract. The finance endpoints
   * return a display string and the staff ones return bare paise, so this
   * helper exists in the console until they agree - and this test is what
   * stops the two drifting apart quietly.
   */
  assert.equal(rupees(1284500), '₹12,845');
  // The two examples the finance service's own comment gives: 1234500
  // paise groups as thousands, 123456700 breaks at the lakh instead.
  assert.equal(rupees(1234500), '₹12,345');
  assert.equal(rupees(123456700), '₹12,34,567');
  assert.equal(rupees(0), '₹0');
});

// ----------------------------------------------------------- the payroll

test('a run is named by the month it pays, not by a date', () => {
  assert.equal(monthOf('2026-04-01'), 'April 2026');
  assert.equal(monthOf('2026-12-01'), 'December 2026');
  // Whatever arrives that is not a date is shown rather than swallowed as
  // "Invalid Date", which is the worst possible label for a payroll run.
  assert.equal(monthOf('nonsense'), 'nonsense');
});

test('only a paid run is final, and a status nobody wrote a word for still reads', () => {
  assert.match(renderToStaticMarkup(h(RunStatus, { status: 'paid', t })), /data-tone="paid"/);
  assert.match(renderToStaticMarkup(h(RunStatus, { status: 'cancelled', t })), /data-tone="skipped"/);
  assert.match(renderToStaticMarkup(h(RunStatus, { status: 'draft', t })), /Draft/);
  // A status from a newer server renders its key rather than nothing.
  assert.match(renderToStaticMarkup(h(RunStatus, { status: 'reopened', t })), /reopened/);
});

test('every figure on a payslip comes from the server', () => {
  /*
   * The database keeps a payslip as the sum of its lines and a run as the
   * sum of its payslips. A console that totalled the lines itself would
   * eventually disagree with the payslip somebody was handed.
   */
  const html = renderToStaticMarkup(h(PayslipTable, { slips: [slip()], t }));
  assert.match(html, /₹40,000/);
  assert.match(html, /₹4,800/);
  assert.match(html, /₹35,200/);
});

test('loss of pay is said on the row, because it is why the net looks wrong', () => {
  const html = renderToStaticMarkup(h(PayslipTable, { slips: [slip({ lopDays: 1.5 })], t }));
  assert.match(html, /1\.5 days loss of pay/);
  // And a full month says nothing at all: it is the ordinary case.
  assert.ok(!renderToStaticMarkup(h(PayslipTable, { slips: [slip()], t })).includes('loss of pay'));
});

test('a run with nobody on it says so rather than drawing an empty table', () => {
  const html = renderToStaticMarkup(h(PayslipTable, { slips: [], t }));
  assert.match(html, /Nobody is on this run yet/);
  assert.ok(!html.includes('<table'));
});

test('the payslip table is a table, with headers a screen reader can use', () => {
  const html = renderToStaticMarkup(h(PayslipTable, { slips: [slip()], t }));
  assert.match(html, /<caption class="sr-only">/);
  assert.match(html, /scope="col"/);
  // The person is the row's header, not a cell: the figures are about them.
  assert.match(html, /scope="row"/);
});

// -------------------------------------------------------------- the leave

test('a waiting request offers both decisions', () => {
  const html = leaveRow({ kind: 'idle' });
  assert.match(html, /Approve/);
  assert.match(html, /Reject/);
});

test('the dates and the day count come from the server', () => {
  // The fourteenth to the sixteenth is three days. A console that counted
  // it itself could send two, which reaches payroll as the wrong deduction.
  const html = leaveRow({ kind: 'idle' });
  assert.match(html, /2026-05-04 to 2026-05-06/);
  assert.match(html, /3 days/);
  assert.match(html, /Casual leave/);
});

test('one day of leave is not "1 days"', () => {
  const html = leaveRow({ kind: 'idle' }, { endsOn: '2026-05-04', days: 1 });
  assert.match(html, /2026-05-04/);
  assert.match(html, /1 day</);
  assert.doesNotMatch(html, /1 days/);
});

test('a decided request shows its outcome and its note, and offers nothing', () => {
  const html = leaveRow({ kind: 'idle' }, { status: 'approved', decisionNote: 'Cover arranged.' });
  assert.match(html, /data-tone="paid"/);
  assert.match(html, /Cover arranged/);
  assert.ok(!html.includes('<button'));
});

test('overlapping leave is explained, not reported as a failure', () => {
  /*
   * The exclusion constraint. Two heads of department both see no conflict
   * because checking with a SELECT first is a race; the database settles
   * it, and the loser needs to know their approval did not happen and why.
   */
  const html = leaveRow({ kind: 'clash' });
  assert.match(html, /Approved leave already covers some of those days/);
});

test('and losing that race is not a dead end', () => {
  // The request is still pending and rejecting it is still open. A row
  // that only said "no" would need a page reload to escape.
  const html = leaveRow({ kind: 'clash' });
  assert.match(html, /Approve/);
  assert.match(html, /Reject/);
});

test('while it is in flight the row offers no second press', () => {
  const html = leaveRow({ kind: 'sending' });
  assert.match(html, /Recording…/);
  assert.ok(!html.includes('<button'));
  assert.match(html, /role="status"/);
});

test('approving is one press; rejecting asks for a reason in a dialog, not inline', () => {
  // A refusal with no reason is the one decision the requester phones about,
  // so Reject opens a dialog that needs one. The dialog lives in a portal and
  // is not in the row's own markup until it is opened.
  const html = leaveRow({ kind: 'idle' });
  assert.match(html, /Approve/);
  assert.doesNotMatch(html, /Reason, shown with the decision/);
  assert.doesNotMatch(html, /A note, if you want one/);
});

test('a request is a card with the person, the kind of leave and a status', () => {
  const html = leaveRow({ kind: 'idle' });
  assert.match(html, /Meera Iyer/);
  assert.match(html, /Casual leave/);
  assert.match(html, /Waiting/);
  assert.match(html, /Family wedding in Madurai/);
});

// ------------------------------------------------------- out of reach (S2-API-15)

test('leave on a campus the role does not cover says so, and offers nothing to press again', () => {
  const html = leaveRow({ kind: 'outOfReach' });
  assert.match(html, /a campus your role does not cover/);
  assert.match(html, /role="status"/);
  // Approving again asks the same grants the same question.
  assert.ok(!html.includes('<button'));
  assert.doesNotMatch(html, /did not reach the server/);
});

test('a refused write is told apart by status: reach, the database, or the wire', () => {
  assert.equal(writeRefusal(t, 403, t.hr.runSealed), t.hr.outOfReach);
  assert.equal(writeRefusal(t, 409, t.hr.runSealed), t.hr.runSealed);
  assert.equal(writeRefusal(t, 409, t.hr.alreadyOnRun), t.hr.alreadyOnRun);
  assert.equal(writeRefusal(t, 0, t.hr.runSealed), t.hr.decisionFailed);
  assert.equal(writeRefusal(t, 500, t.hr.runExists), t.hr.decisionFailed);
});

test('a run on another campus says so instead of loading forever', () => {
  const html = renderToStaticMarkup(h(RunUnopened, { t, status: 403, onRetry: noop }));
  assert.match(html, /This run is for a campus your role does not cover/);
  // Another try changes nothing; the role has to.
  assert.ok(!html.includes('<button'));
});

test('a run that failed to open for any other reason offers another try', () => {
  const html = renderToStaticMarkup(h(RunUnopened, { t, status: 500, onRetry: noop }));
  assert.match(html, /could not be opened/);
  assert.match(html, /Check again/);
  assert.doesNotMatch(html, /campus your role/);
});

test('a 403 on a run is carried through the source as a 403', async () => {
  const source = apiStaffSource({
    GET: async () => ({ data: undefined, response: { ok: false, status: 403 } }),
  });
  await assert.rejects(source.run('r1'), (error) => error instanceof StaffError && error.status === 403);
});

// -------------------------------------------------------------- the states

test('a refusal is not a failure, on any of the three tabs', () => {
  const s = registerStatus({
    t,
    listed: null,
    failure: 403,
    filtered: false,
    roles: ['hod'],
    onRetry: noop,
    onClear: noop,
  });
  assert.equal(s.kind, 'noPermission');
  assert.deepEqual(s.roles, ['hod']);
});

test('nobody on the register and nobody matching are different sentences', () => {
  const page = { items: [], page: 1, pageSize: 10, total: 0 };
  const base = { t, listed: page, failure: null, roles: ['hod'], onRetry: noop, onClear: noop };
  assert.match(registerStatus({ ...base, filtered: false }).what, /Nobody is on the register/);
  assert.match(registerStatus({ ...base, filtered: true }).what, /Nobody matches/);
});

test('no leave waiting is good news and reads like it', () => {
  const s = panelStatus({
    t,
    data: [],
    failure: null,
    roles: ['hod'],
    onRetry: noop,
    what: t.hr.leaveFailed,
    empty: { what: t.hr.noLeavePending, action: t.hr.refresh },
  });
  assert.equal(s.kind, 'empty');
  assert.match(s.what, /No leave is waiting on you/);
});

test('a list panel that failed says nothing was written', () => {
  const s = panelStatus({
    t,
    data: null,
    failure: 500,
    roles: ['hod'],
    onRetry: noop,
    what: t.hr.runsFailed,
    empty: { what: 'x', action: 'y' },
  });
  assert.equal(s.kind, 'error');
  assert.equal(s.wrote, 'nothing');
});

// -------------------------------------------------------------- the source

test('a run is opened for a month, and the day is the API’s to truncate', async () => {
  let sent = null;
  const client = {
    POST: (path, options) => {
      sent = { path, body: options.body };
      return Promise.resolve({ data: undefined, response: { ok: true, status: 201 } });
    },
  };
  await apiStaffSource(client).openRun('branch-main', '2026-04-01');
  assert.equal(sent.path, '/v1/staff/payroll');
  assert.deepEqual(sent.body, { branchId: 'branch-main', period: '2026-04-01' });
});

test('a payslip carries positive amounts and the component decides the sign', async () => {
  /*
   * Whether a component adds or subtracts is its own kind, not a minus
   * sign somebody types - a typed minus in front of a deduction would
   * subtract it twice.
   */
  let sent = null;
  const client = {
    POST: (path, options) => {
      sent = { path, params: options.params, body: options.body };
      return Promise.resolve({ data: {}, response: { ok: true, status: 201 } });
    },
  };
  await apiStaffSource(client).addPayslip(
    'run-1',
    'p1',
    [
      { componentId: 'c-basic', amountPaise: 4000000 },
      { componentId: 'c-pf', amountPaise: 480000 },
    ],
    1.5,
  );

  assert.equal(sent.params.path.id, 'run-1');
  assert.equal(sent.body.staffId, 'p1');
  assert.ok(sent.body.lines.every((l) => l.amountPaise > 0));
  assert.equal(sent.body.lopDays, 1.5);
});

test('a run with no loss of pay does not send lopDays at all', async () => {
  let body = null;
  const client = {
    POST: (_p, options) => {
      body = options.body;
      return Promise.resolve({ data: {}, response: { ok: true, status: 201 } });
    },
  };
  await apiStaffSource(client).addPayslip('run-1', 'p1', [
    { componentId: 'c', amountPaise: 100 },
  ]);
  // Not `lopDays: undefined`, which serialises to a key the server strips.
  assert.deepEqual(Object.keys(body).sort(), ['lines', 'staffId']);
});

test('a record is corrected, left, and deleted through the staff routes', async () => {
  const calls = [];
  const client = {
    PATCH: (path, options) => {
      calls.push(['PATCH', path, options.params.path.id, options.body]);
      return Promise.resolve({ data: { id: 'p1', status: 'left' }, response: { ok: true, status: 200 } });
    },
    DELETE: (path, options) => {
      calls.push(['DELETE', path, options.params.path.id, options.body]);
      return Promise.resolve({ response: { ok: true, status: 204 } });
    },
  };
  const source = apiStaffSource(client);
  const updated = await source.updateStaff('p1', { status: 'left', leftOn: '2026-10-01', statusNote: 'Resigned' });
  assert.equal(updated.status, 'left');
  await source.deleteStaff('p1', 'Entered twice');
  assert.deepEqual(calls[0].slice(0, 3), ['PATCH', '/v1/staff/{id}', 'p1']);
  assert.equal(calls[0][3].leftOn, '2026-10-01');
  assert.deepEqual(calls[1], ['DELETE', '/v1/staff/{id}', 'p1', { reason: 'Entered twice' }]);
});

test('a refused delete carries the server’s own sentence, so the form can say why', async () => {
  const client = {
    DELETE: () =>
      Promise.resolve({
        error: { message: 'Meera has payslips on record. Mark them as left instead.' },
        response: { ok: false, status: 409 },
      }),
  };
  await assert.rejects(apiStaffSource(client).deleteStaff('p1', 'oops'), (error) => {
    assert.ok(error instanceof StaffError);
    assert.equal(error.status, 409);
    assert.match(error.message, /payslips on record/);
    return true;
  });
});

test('the status is carried through, because 409 means something specific here', async () => {
  const client = {
    POST: () => Promise.resolve({ data: undefined, response: { ok: false, status: 409 } }),
  };
  await assert.rejects(apiStaffSource(client).decideLeave('l1', 'approved'), (error) => {
    assert.ok(error instanceof StaffError);
    assert.equal(error.status, 409);
    return true;
  });
});

// ---------------------------------------------------------------- the rail

test('staff and payroll are one section, because they are one permission', () => {
  /*
   * Under People rather than Money, although payroll is money going out.
   * staff_hr_payroll is one permission covering the register, the runs and
   * leave; splitting the payroll half into Money would make one section
   * that half a person's permission reaches.
   */
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/staff');
  assert.ok(item, 'staff is not in the rail');
  assert.equal(item.module, 'staff_hr_payroll');
  assert.equal(item.icon, 'staff');
  assert.equal(item.canAwait, true);

  const people = NAV.find((g) => g.pillar === 'People');
  assert.ok(people.items.some((i) => i.to === '/staff'));
});

test('Hindi has every key English has', () => {
  const hi = stringsFor('hi');
  assert.notEqual(hi.hr.title, t.hr.title);
  assert.equal(Object.keys(hi.hr.runStatus).length, Object.keys(t.hr.runStatus).length);
  assert.equal(Object.keys(hi.hr.staffStatus).length, Object.keys(t.hr.staffStatus).length);
  assert.match(hi.hr.lop(2), /2/);
});

// ------------------------------------------------- the stat cards, loading

const { StaffScreen } = await import('../dist-test/staff/StaffScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { tenant } = await import('./fixture.mjs');

test('while the register loads the stat cards are skeletons, not "Unavailable"', () => {
  // S4-WEB-28's walk of the rail: the four cards were drawn with no value
  // while the first read was out, and a card with no value says the number is
  // not measured - which reads as a fault on every slow morning.
  const pending = () => new Promise(() => undefined);
  const source = { register: pending, leave: pending, runs: pending };
  const html = renderToStaticMarkup(h(TenantProvider, { value: tenant() }, h(StaffScreen, { source })));
  assert.equal((html.match(/data-skeleton="stat-card"/g) ?? []).length, 4);
  assert.ok(!/Unavailable/.test(html), 'a loading card says it is unavailable');
});

// ----------------------------------------------- the register's filters and order

test('every filter and the order reach the source as the API’s own params', () => {
  let view = FRESH_REGISTER;
  view = withRegisterFilter(view, { q: 'asha', status: 'on_leave', category: 'teaching', department: 'Science', designation: 'Teacher', login: 'no' });
  view = withRegisterSort(view, 'joinedOn', true);
  assert.deepEqual(registerQuery('b1', view), {
    branchId: 'b1',
    status: 'on_leave',
    q: 'asha',
    category: 'teaching',
    department: 'Science',
    designation: 'Teacher',
    hasLogin: false,
    sort: 'joinedOn',
    desc: true,
    page: 1,
    pageSize: 25,
  });
  assert.equal(registerQuery('b1', withRegisterFilter(FRESH_REGISTER, { login: 'yes' })).hasLogin, true);
});

test('nothing set means nothing sent: the server’s own order and no filters', () => {
  const q = registerQuery(undefined, FRESH_REGISTER);
  for (const key of ['status', 'q', 'category', 'department', 'designation', 'hasLogin', 'sort', 'desc']) {
    assert.equal(q[key], undefined, key);
  }
});

test('changing a filter, the order or the page size goes back to page one', () => {
  const onPageFour = { ...FRESH_REGISTER, page: 4 };
  assert.equal(withRegisterFilter(onPageFour, { status: 'left' }).page, 1);
  assert.equal(withRegisterFilter(onPageFour, { q: 'x' }).page, 1);
  assert.equal(withRegisterSort(onPageFour, 'name', true).page, 1);
  assert.equal(withRegisterPageSize(onPageFour, 50).page, 1);
  assert.equal(withRegisterPageSize(onPageFour, 50).pageSize, 50);
});

test('only the columns the API can order by are sortable, and anything else is ignored', () => {
  assert.deepEqual([...REGISTER_SORTABLE].sort(), ['category', 'department', 'designation', 'joinedOn', 'name', 'status']);
  assert.equal(withRegisterSort(FRESH_REGISTER, 'login', false).sort.by, null);
});

test('empty because of the filters offers to clear them, and clearing keeps the order', () => {
  const view = withRegisterSort(withRegisterFilter(FRESH_REGISTER, { category: 'support' }), 'name', true);
  assert.equal(registerFiltered(view), true);
  const cleared = clearRegisterFilters({ ...view, pageSize: 50 });
  assert.equal(registerFiltered(cleared), false);
  assert.deepEqual(cleared.sort, { by: 'name', descending: true });
  assert.equal(cleared.pageSize, 50);
  let cleared_by = 0;
  const s = registerStatus({
    t,
    listed: { items: [], page: 1, pageSize: 25, total: 0 },
    failure: null,
    filtered: true,
    roles: ['hod'],
    onRetry: noop,
    onClear: () => (cleared_by += 1),
  });
  assert.equal(s.kind, 'empty');
  assert.equal(s.action, t.hr.clear);
  s.onAction();
  assert.equal(cleared_by, 1);
});

test('a register that failed to load is an error with a retry, not an empty list', () => {
  const s = registerStatus({ t, listed: null, failure: 500, filtered: true, roles: ['hod'], onRetry: noop, onClear: noop });
  assert.equal(s.kind, 'error');
});

test('the register source sends the filters and order to GET /v1/staff, and a refusal is a StaffError', async () => {
  let sent = null;
  const client = {
    GET: (path, options) => {
      sent = { path, query: options.params.query };
      return Promise.resolve({ data: { items: [], page: 1, pageSize: 25, total: 0 }, response: { ok: true, status: 200 } });
    },
  };
  await apiStaffSource(client).register(
    registerQuery('b1', withRegisterSort(withRegisterFilter(FRESH_REGISTER, { category: 'transport', designation: 'Driver', login: 'yes' }), 'department', true)),
  );
  assert.equal(sent.path, '/v1/staff');
  assert.deepEqual(sent.query, {
    branchId: 'b1',
    category: 'transport',
    designation: 'Driver',
    hasLogin: true,
    sort: 'department',
    desc: true,
    page: 1,
    pageSize: 25,
  });
  const failing = { GET: () => Promise.resolve({ data: undefined, response: { ok: false, status: 500 } }) };
  await assert.rejects(apiStaffSource(failing).register({}), StaffError);
});

test('the register loads as a table skeleton, with the columns it will have', () => {
  const pending = () => new Promise(() => undefined);
  const source = { register: pending, leave: pending, runs: pending };
  const html = renderToStaticMarkup(h(TenantProvider, { value: tenant() }, h(StaffScreen, { source })));
  assert.match(html, new RegExp(t.hr.colDesignation));
});

// ------------------------------------------- salary components (S4-WEB-92)

const { SalaryComponents, groupComponents, movedOrder, lacksUsual, componentsStatus } = await import(
  '../dist-test/staff/SalaryComponents.js'
);

const comp = (id, kind, ordinal, extra = {}) => ({
  id,
  key: id,
  name: id.toUpperCase(),
  kind,
  statutory: false,
  active: true,
  inUse: false,
  ordinal,
  ...extra,
});
const structure = [
  comp('pf', 'deduction', 0, { statutory: true }),
  comp('basic', 'earning', 1),
  comp('hra', 'earning', 2),
  comp('pt', 'deduction', 3, { statutory: true }),
];

test('components group as a payslip reads: earnings first, each in the school’s order', () => {
  const g = groupComponents(structure);
  assert.deepEqual(g.earning.map((c) => c.id), ['basic', 'hra']);
  assert.deepEqual(g.deduction.map((c) => c.id), ['pf', 'pt']);
});

test('moving a component moves it within its group and sends every id once', () => {
  assert.deepEqual(movedOrder(structure, 'hra', -1), ['hra', 'basic', 'pf', 'pt']);
  assert.deepEqual(movedOrder(structure, 'pf', 1), ['basic', 'hra', 'pt', 'pf']);
  // Already at the end of its group: nothing to send.
  assert.equal(movedOrder(structure, 'basic', -1), null);
  assert.equal(movedOrder(structure, 'pt', 1), null);
  assert.equal(movedOrder(structure, 'nobody', 1), null);
});

test('the usual set is offered only while something in it is missing', () => {
  assert.equal(lacksUsual(structure), true);
  const full = ['basic', 'hra', 'da', 'conveyance', 'special', 'pf', 'esi', 'pt', 'tds'].map((k, i) =>
    comp(k, i < 5 ? 'earning' : 'deduction', i),
  );
  assert.equal(lacksUsual(full), false);
});

test('the five states: a 403 asks for the role, a failure retries, none offers the usual set', () => {
  const base = { t, roles: ['accounts'], onRetry: noop, onUsual: noop };
  assert.equal(componentsStatus({ ...base, list: null, failure: 403 }).kind, 'noPermission');
  const failed = componentsStatus({ ...base, list: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.onRetry, noop);
  assert.equal(componentsStatus({ ...base, list: null, failure: null }).kind, 'loading');
  let usual = 0;
  const empty = componentsStatus({ ...base, list: [], failure: null, onUsual: () => usual++ });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.action, t.hr.sc.usual);
  empty.onAction();
  assert.equal(usual, 1);
  assert.equal(componentsStatus({ ...base, list: structure, failure: null }).kind, 'ready');
});

test('the tab loads as a skeleton, inside its own labelled region', () => {
  const source = { manageComponents: () => new Promise(() => undefined) };
  const html = renderToStaticMarkup(h(TenantProvider, { value: tenant() }, h(SalaryComponents, { source, addSignal: 0 })));
  assert.match(html, /data-part="salary-components"/);
  assert.match(html, /aria-label="Salary components"/);
  assert.match(html, /What a payslip is made of/);
});

test('the source reads and shapes components at their own paths, and a refusal carries the server’s sentence', async () => {
  const calls = [];
  const answer = [comp('basic', 'earning', 0)];
  const client = {
    GET: (path) => {
      calls.push(['GET', path]);
      return Promise.resolve({ data: answer, response: { ok: true, status: 200 } });
    },
    POST: (path, options) => {
      calls.push(['POST', path, options.body]);
      if (options.body?.name === 'Basic') {
        return Promise.resolve({
          error: { message: 'There is already a component called Basic.' },
          response: { ok: false, status: 409 },
        });
      }
      return Promise.resolve({ data: answer, response: { ok: true, status: 200 } });
    },
    PATCH: (path, options) => {
      calls.push(['PATCH', path, options.params.path.id, options.body]);
      return Promise.resolve({ data: answer, response: { ok: true, status: 200 } });
    },
    PUT: (path, options) => {
      calls.push(['PUT', path, options.body]);
      return Promise.resolve({ data: answer, response: { ok: true, status: 200 } });
    },
    DELETE: (path, options) => {
      calls.push(['DELETE', path, options.params.path.id]);
      return Promise.resolve({
        error: { message: 'BASIC is on a payslip or a salary, so it stays for the record.' },
        response: { ok: false, status: 409 },
      });
    },
  };
  const source = apiStaffSource(client);
  assert.deepEqual(await source.manageComponents(), answer);
  await source.addUsualComponents();
  await source.amendComponent('c1', { active: false });
  await source.orderComponents(['b', 'a']);
  await assert.rejects(source.addComponent({ name: 'Basic', kind: 'earning', statutory: false }), (e) => {
    assert.ok(e instanceof StaffError);
    assert.equal(e.status, 409);
    assert.match(e.message, /already a component called Basic/);
    return true;
  });
  await assert.rejects(source.deleteComponent('c1'), (e) => e instanceof StaffError && e.status === 409);
  assert.deepEqual(calls, [
    ['GET', '/v1/staff/salary-components/manage'],
    ['POST', '/v1/staff/salary-components/usual', undefined],
    ['PATCH', '/v1/staff/salary-components/{id}', 'c1', { active: false }],
    ['PUT', '/v1/staff/salary-components/order', { ids: ['b', 'a'] }],
    ['POST', '/v1/staff/salary-components', { name: 'Basic', kind: 'earning', statutory: false }],
    ['DELETE', '/v1/staff/salary-components/{id}', 'c1'],
  ]);
});

test('Hindi carries every salary component string English has', () => {
  const hi = stringsFor('hi');
  assert.deepEqual(Object.keys(hi.hr.sc).sort(), Object.keys(t.hr.sc).sort());
  assert.notEqual(hi.hr.tabComponents, t.hr.tabComponents);
});

// ------------------------------------- salaries and drafting a run (S4-WEB-97)

const { paiseFromRupees, dayBefore, firstOfNextMonth, splitLines, StaffSalary } = await import('../dist-test/staff/StaffSalary.js');
const { DraftEveryone } = await import('../dist-test/staff/PayrollDraft.js');
const { everyoneActive } = await import('../dist-test/staff/StaffScreen.js');

test('rupees typed as a school types them become paise, and nothing else does', () => {
  assert.equal(paiseFromRupees('40000'), 4_000_000);
  assert.equal(paiseFromRupees('40,000.50'), 4_000_050);
  assert.equal(paiseFromRupees(' ₹ 1,200 '), 120_000);
  // A minus is never how a deduction is written: the component's kind is.
  assert.equal(paiseFromRupees('-500'), null);
  assert.equal(paiseFromRupees('0'), null);
  assert.equal(paiseFromRupees('forty'), null);
  assert.equal(paiseFromRupees(''), null);
});

test('a raise ends the old figure the day before the new one, across months and years', () => {
  assert.equal(dayBefore('2026-11-01'), '2026-10-31');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(dayBefore('2028-03-01'), '2028-02-29');
  assert.equal(firstOfNextMonth(new Date(2026, 10, 14)), '2026-12-01');
  assert.equal(firstOfNextMonth(new Date(2026, 11, 31)), '2027-01-01');
});

test('a line has ended only once its last day has passed; future figures are current', () => {
  const line = (id, effectiveFrom, effectiveTo) => ({ id, effectiveFrom, effectiveTo, current: false });
  const { current, ended } = splitLines(
    [line('open', '2026-01-01', null), line('old', '2025-01-01', '2025-12-31'), line('today', '2026-01-01', '2026-11-14'), line('next', '2026-12-01', null)],
    '2026-11-14',
  );
  assert.deepEqual(current.map((l) => l.id), ['open', 'today', 'next']);
  assert.deepEqual(ended.map((l) => l.id), ['old']);
});

test('the payroll picker reads every active person, page after page, not the first hundred', async () => {
  const asked = [];
  const people = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}` }));
  const source = {
    register: async (q) => {
      asked.push(q);
      const start = (q.page - 1) * q.pageSize;
      return { items: people.slice(start, start + q.pageSize), total: people.length, page: q.page, pageSize: q.pageSize };
    },
  };
  const all = await everyoneActive(source, 'branch-1');
  assert.equal(all.length, 250);
  assert.deepEqual(asked.map((q) => [q.page, q.pageSize, q.status, q.branchId]), [
    [1, 200, 'active', 'branch-1'],
    [2, 200, 'active', 'branch-1'],
  ]);
});

test('the salary section loads as rows, and a draft run offers to put everyone on it', () => {
  const pending = () => new Promise(() => undefined);
  const salary = renderToStaticMarkup(
    h(TenantProvider, { value: tenant() }, h(StaffSalary, { staffId: 's1', source: { salary: pending, components: pending }, canWrite: true })),
  );
  assert.match(salary, /data-part="salary-loading"/);
  const run = { id: 'r1', status: 'draft', slips: [] };
  const draft = renderToStaticMarkup(h(TenantProvider, { value: tenant() }, h(DraftEveryone, { run, source: {}, onDrafted: noop })));
  assert.match(draft, /Put everyone on the run/);
  assert.match(draft, /already on the run is left as they are/);
});

test('the source reaches salary lines and the draft at their own paths, and carries refusals', async () => {
  const calls = [];
  const lines = [{ id: 'l1' }];
  const reply = (data) => Promise.resolve({ data, response: { ok: true, status: 200 } });
  const client = {
    GET: (path, o) => (calls.push(['GET', path, o.params.path]), reply(lines)),
    POST: (path, o) => {
      calls.push(['POST', path, o.params.path, o.body]);
      if (path === '/v1/staff/payroll/{id}/draft' && o.params.path.id === 'sealed') {
        return Promise.resolve({ error: { message: 'This run is approved; only a draft run takes payslips.' }, response: { ok: false, status: 409 } });
      }
      return reply(path.endsWith('/draft') ? { run: {}, added: 2, alreadyOn: 0, skipped: [], omitted: [] } : lines);
    },
    PATCH: (path, o) => (calls.push(['PATCH', path, o.params.path, o.body]), reply(lines)),
    DELETE: (path, o) => (calls.push(['DELETE', path, o.params.path]), reply(lines)),
  };
  const source = apiStaffSource(client);
  await source.salary('s1');
  await source.addSalary('s1', { componentId: 'c1', amountPaise: 100, effectiveFrom: '2026-12-01' });
  await source.endSalary('s1', 'l1', '2026-11-30');
  await source.removeSalary('s1', 'l1');
  assert.equal((await source.draftRun('r1')).added, 2);
  await assert.rejects(source.draftRun('sealed'), (e) => e instanceof StaffError && e.status === 409 && /only a draft run/.test(e.message));
  assert.deepEqual(calls.slice(0, 5), [
    ['GET', '/v1/staff/{id}/salary', { id: 's1' }],
    ['POST', '/v1/staff/{id}/salary', { id: 's1' }, { componentId: 'c1', amountPaise: 100, effectiveFrom: '2026-12-01' }],
    ['PATCH', '/v1/staff/{id}/salary/{lineId}', { id: 's1', lineId: 'l1' }, { effectiveTo: '2026-11-30' }],
    ['DELETE', '/v1/staff/{id}/salary/{lineId}', { id: 's1', lineId: 'l1' }],
    ['POST', '/v1/staff/payroll/{id}/draft', { id: 'r1' }, undefined],
  ]);
});

test('Hindi carries every salary and draft string English has', () => {
  const hi = stringsFor('hi');
  assert.deepEqual(Object.keys(hi.hr.pay).sort(), Object.keys(t.hr.pay).sort());
  assert.deepEqual(Object.keys(hi.hr.draft).sort(), Object.keys(t.hr.draft).sort());
  assert.equal(hi.hr.sd.tabs.salary, 'वेतन');
  assert.match(t.hr.draft.summary(3, 1), /3 payslips added; 1 already on the run/);
  assert.match(t.hr.draft.skipped(1), /1 person has no salary/);
});
