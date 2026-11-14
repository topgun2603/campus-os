import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { tenant } from './fixture.mjs';

/**
 * Roles and audit.
 *
 * The trail is the half that exists. What matters most here is the detail
 * panel: it renders values the API has already masked, and its job is to make
 * "hidden from you" look different from "empty", because a teacher who reads a
 * blank medical note as an absent one has been misled by a screen rather than
 * by a permission.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { AuditScreen, DetailPanel, ActorPill, ExportPanel, auditStatus, when } = await import(
  '../dist-test/audit/AuditScreen.js'
);
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { Screen } = await import('../dist-test/ui/index.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const status = (over = {}) =>
  auditStatus({
    t,
    page: null,
    failure: null,
    filters: { entity: '', actor: '' },
    roles: ['principal'],
    onRetry: () => undefined,
    onClear: () => undefined,
    ...over,
  });

const entry = (over = {}) => ({
  id: 'evt-1',
  occurredAt: '2026-09-06T10:14:02.113Z',
  action: 'student.updated',
  entityType: 'student',
  entityId: 'stu-1',
  actorLabel: 'Lakshmi Raghavan',
  actorRole: 'principal',
  actorKind: 'user',
  summary: 'Asha Menon renamed',
  reason: null,
  impersonatedBy: null,
  hasChanges: true,
  ...over,
});

const detail = (over = {}) => ({
  ...entry(),
  changes: [{ field: 'fullName', before: 'Asha Menon', after: 'Asha S Menon' }],
  withheldFields: [],
  valuesVisible: true,
  withheldReason: null,
  ...over,
});

const panel = (over = {}) =>
  renderToStaticMarkup(h(DetailPanel, { detail: detail(over), onClose: () => {} }));

const screen = (props = {}) =>
  renderToStaticMarkup(
    h(
      TenantProvider,
      { value: tenant() },
      h(AuditScreen, { load: () => new Promise(() => {}), open: () => new Promise(() => {}), ...props }),
    ),
  );

// -------------------------------------------------------------- the screen

test('the screen says what it is before it says anything else', async () => {
  // Append-only is the property a school is relying on when they open this,
  // and it is not obvious from a list of rows.
  const html = screen();
  assert.match(html, /Roles &amp; audit/);
  assert.match(html, /Append-only/);
});

test('the designer is linked, and the half still missing is named', async () => {
  // The permission designer landed with S1-WEB-12, so the trail links to it
  // rather than apologising for it. Chains are not built (S4-API-92), and the
  // note once blamed S2-WEB-05, the approvals queue that had long shipped.
  const html = screen();
  assert.match(html, /href="\/governance\/roles"/);
  assert.match(html, /Edit what each role may open/);
  assert.match(html, /Each approval is one\s+decision/);
  assert.match(html, /chains of signatures/);
  assert.ok(!html.includes('S2-WEB-05'));
});

test('the loading state is rows, not a spinner', async () => {
  assert.match(screen(), /data-slot="skeleton"/);
});

// ------------------------------------------------------------- five states

test('a trail that failed to load says nothing was written, and how to quote it', async () => {
  // Effects do not run here, so the screen is never seen failing; the state
  // it would show is rendered through the same Screen instead.
  let retried = 0;
  const s = status({ failure: 500, onRetry: () => (retried += 1) });
  assert.equal(s.kind, 'error');
  assert.equal(s.wrote, 'nothing');
  assert.match(s.traceId, /^web_/);
  const html = renderToStaticMarkup(h(Screen, { status: s, skeleton: h('i') }, h('p', null, 'rows')));
  assert.ok(html.includes(s.traceId), 'the trace id is not on the page');
  assert.ok(!html.includes('rows'), 'the trail drew under its own error');
  s.onRetry();
  assert.equal(retried, 1);
});

test('a request that never reached the server is an error, not a page left loading', async () => {
  // Status 0 is falsy. Read as "no failure", it left the skeleton breathing
  // forever on a dropped connection.
  assert.equal(status({ failure: 0 }).kind, 'error');
});

test('a refusal is not a failure', async () => {
  const s = status({ failure: 403 });
  assert.equal(s.kind, 'noPermission');
  assert.deepEqual(s.roles, ['principal']);
});

test('an empty trail and a filter that matched nothing say different things', async () => {
  const none = status({ page: { items: [] } });
  const filtered = status({ page: { items: [] }, filters: { entity: 'student', actor: '' } });
  assert.equal(none.kind, 'empty');
  assert.equal(filtered.kind, 'empty');
  assert.notEqual(none.what, filtered.what);
  assert.equal(filtered.action, t.audit.clearFilters);
  assert.equal(status({ page: { items: [entry()] } }).kind, 'ready');
});

// -------------------------------------------------------------- the export

test('taking a copy of everything is a button, not a request form', async () => {
  // "Without asking" is the part of the non-negotiable that matters. An export
  // somebody has to request from us is an export we could decline, and a
  // school evaluating a vendor is right to read it that way.
  const html = renderToStaticMarkup(h(ExportPanel, { start: () => {} }));
  assert.match(html, /Export everything/);
  assert.match(html, /Every record this school holds/);
});

test('the export says what it leaves out, on the button’s own card', async () => {
  // Somebody comparing the file against their old system needs to know the gap
  // is deliberate rather than a failed export - and needs to know before they
  // download it, not from a manifest line they may never read.
  const html = renderToStaticMarkup(h(ExportPanel, { start: () => {} }));
  assert.match(html, /Credentials and sessions are left out/);
});

// --------------------------------------------------------------- the actor

test('an AI actor is visible without reading the row', async () => {
  // "AI proposes, a human commits." A trail where the two look alike is a
  // trail that cannot show the rule held.
  const html = renderToStaticMarkup(h(ActorPill, { entry: entry({ actorKind: 'ai' }) }));
  assert.match(html, /AI/);
  assert.match(html, /data-tone="selected"/);
});

test('an impersonated action says so above everything else', async () => {
  // A support operator acting as a principal is the single most important
  // thing about a row, and it outranks what kind of actor they were.
  const html = renderToStaticMarkup(
    h(ActorPill, { entry: entry({ impersonatedBy: 'Support: priya@campus-os.example' }) }),
  );
  assert.match(html, /impersonated/);
  assert.match(html, /data-tone="highRisk"/);
});

test('an ordinary human action carries no badge', async () => {
  // Most rows are people doing their jobs. A badge on every one is a badge on
  // none.
  assert.equal(renderToStaticMarkup(h(ActorPill, { entry: entry() })), '');
});

// -------------------------------------------------------------- the detail

test('the diff shows what a field changed from and to', async () => {
  const html = panel();
  assert.match(html, /fullName/);
  assert.match(html, /Asha Menon/);
  assert.match(html, /Asha S Menon/);
});

test('an empty value reads as empty, not as a blank cell', async () => {
  // A blank cell is indistinguishable from a rendering bug.
  const html = panel({ changes: [{ field: 'gender', before: null, after: 'F' }] });
  assert.match(html, /empty/);
});

test('a field absent from one side shows a dash rather than "undefined"', async () => {
  const html = panel({ changes: [{ field: 'fullName', after: 'Asha Menon' }] });
  assert.match(html, /—/);
  assert.ok(!html.includes('undefined'));
});

test('withheld fields are named as hidden, not as empty', async () => {
  // The distinction the whole endpoint exists for: a teacher reading a blank
  // medical note as an absent one has been misled by a screen rather than by a
  // permission.
  const html = panel({ withheldFields: ['medicalNotes', 'counsellorNotes'] });
  assert.match(html, /hidden by your role, not empty/);
  assert.match(html, /medicalNotes, counsellorNotes/);
});

test('the panel does not say whether a withheld field changed', async () => {
  // The API deliberately does not tell it, and the copy must not imply it
  // knows: "the medical notes changed, but not what to" publishes that a child
  // had a note edited on a particular afternoon.
  const html = panel({ withheldFields: ['medicalNotes'] });
  assert.match(html, /Whether it changed is not shown either/);
});

test('a module this person does not hold shows the event and no values', async () => {
  const html = panel({
    valuesVisible: false,
    withheldReason: 'no_permission',
    changes: [],
  });
  assert.match(html, /module your role does not include/);
  assert.match(html, /student.updated/);
  assert.ok(!html.includes('Asha'));
});

test('a record with no registered reader says so differently', async () => {
  // "Nobody has decided what of this may be read" is a fact about us, not
  // about the reader's role.
  const html = panel({ valuesVisible: false, withheldReason: 'unknown_entity', changes: [] });
  assert.match(html, /no reader yet/);
});

test('a reason given for an action is shown, because it is the point of asking', async () => {
  const html = panel({ reason: 'Parent produced the birth certificate' });
  assert.match(html, /Reason given/);
  assert.match(html, /birth certificate/);
});

test('an event with nothing recorded says so rather than drawing an empty table', async () => {
  const html = panel({ changes: [], hasChanges: false });
  assert.match(html, /Nothing was recorded/);
  assert.ok(!html.includes('<table'));
});

// ----------------------------------------------------------------- the time

test('a timestamp is rendered as a date somebody can quote on the phone', async () => {
  const shown = when('2026-09-06T10:14:02.113Z');
  assert.ok(!shown.includes('T'), 'an ISO string reached the screen');
  assert.match(shown, /Sep/);
});
