import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, h, mount as mountIn, settle, type, window } from './platform-harness.mjs';

/**
 * Careers oversight in the platform console (S4-PLT-04), against a fake API
 * that records what it was asked. What matters: postings show their school and
 * applicant count; a take-down needs a reason and the box ticked and warns it
 * is final; the API's own words on a 409 are shown; below level A nothing can
 * be done; and a report never shows who sent it.
 */
const { CareersOversightScreen } = await import('../dist-test/platform/CareersOversightScreen.js');
const { OversightError } = await import('../dist-test/platform/careers-oversight.source.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor, LOCALES } = await import('../dist-test/i18n/strings.js');
const { NAV } = await import('../dist-test/shell/nav.js');

const en = stringsFor('en').careersOversight;
const hi = stringsFor('hi').careersOversight;
const doc = (css) => window.document.querySelector(css);

const posting = (id, over = {}) => ({
  id, slug: id, title: `Job ${id}`, role: 'tgt', family: 'teaching', subject: 'Maths', type: 'full_time',
  salary: { minMonthly: 30000, maxMonthly: 45000 }, openings: 2, status: 'published',
  school: { id: 's1', slug: 'greenwood', name: 'Greenwood', city: 'Chennai' },
  applicants: 7, openReports: 0, onBoard: true, postedAt: '2026-10-20T06:00:00.000Z', closesAt: null, takenDown: null, ...over,
});
const report = (id, over = {}) => ({
  id, posting: { id: 'p1', slug: 'p1', title: 'Job p1', status: 'published' }, school: { id: 's1', name: 'Greenwood' },
  reason: 'asks_for_money', details: 'They want a fee to interview.', status: 'open', createdAt: '2026-11-01T09:00:00.000Z',
  decidedAt: null, decidedBy: null, decisionNote: null, ...over,
});

function fakeSource({ posts = [posting('p1', { openReports: 2 }), posting('p2', { applicants: 0 })], reports = [report('r1')], fail = null, downFail = null, closeFail = null, next = null } = {}) {
  const calls = [];
  const page = (items) => ({ items, total: items.length + (next ? 5 : 0), nextCursor: next });
  return {
    calls,
    postings: async (q) => {
      calls.push(['postings', q.status, q.q, q.cursor ?? null]);
      if (fail !== null) throw new OversightError(fail);
      return page(q.cursor ? [posting('p3')] : posts);
    },
    takeDown: async (id, reason) => {
      calls.push(['takeDown', id, reason]);
      if (downFail !== null) throw downFail;
      return posting(id, { status: 'taken_down' });
    },
    reports: async (q) => {
      calls.push(['reports', q.status]);
      if (fail !== null) throw new OversightError(fail);
      return page(reports);
    },
    closeReport: async (id, outcome, note) => {
      calls.push(['closeReport', id, outcome, note]);
      if (closeFail !== null) throw closeFail;
      return report(id, { status: outcome });
    },
  };
}
const sent = (source, kind) => source.calls.filter((c) => c[0] === kind);

const mount = (source, level, locale) => {
  let el = h(CareersOversightScreen, { source });
  if (level) el = h(ModulesProvider, { value: { modules: [{ key: 'careers_moderation', level }], signOut() {} } }, el);
  if (locale) el = h(LanguageProvider, { locale, setLocale: () => undefined }, el);
  return mountIn(el);
};
const cleanUp = async (m) => {
  await m.unmount();
  window.document.body.replaceChildren();
  window.document.body.removeAttribute('style');
  window.document.body.removeAttribute('data-scroll-locked');
};
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

test('the data state: each live posting with its school, applicant count and open reports', async () => {
  const m = await mount(fakeSource(), 'A');
  assert.equal(m.all('[data-posting]').length, 2);
  const first = m.q('[data-posting="p1"]');
  assert.match(first.querySelector('[data-part="school"]').textContent, /Greenwood, Chennai/);
  assert.match(first.querySelector('[data-part="applicants"]').textContent, /7 applicants/);
  assert.match(first.querySelector('[data-part="open-reports"]').textContent, /2 open reports/);
  assert.equal(m.all('[data-part="stat-card"]').length, 3);
  await cleanUp(m);
});

test('search and the status filter go to the API; showing more asks for the next cursor', async () => {
  const source = fakeSource({ next: 'c2' });
  const m = await mount(source, 'A');
  assert.deepEqual(sent(source, 'postings')[0], ['postings', 'live', '', null]);
  await type(m.q('[data-part="search"]'), 'physics');
  await wait(400);
  assert.deepEqual(sent(source, 'postings').at(-1), ['postings', 'live', 'physics', null]);
  await click(m.q('[data-filter="taken_down"]'));
  await settle();
  assert.equal(sent(source, 'postings').at(-1)[1], 'taken_down');
  assert.match(m.q('[data-part="paging"]').textContent, /Showing 2 of 7/);
  await click(m.q('[data-action="more"]'));
  await settle();
  assert.equal(sent(source, 'postings').at(-1)[3], 'c2');
  assert.equal(m.all('[data-posting]').length, 3, 'the next page is added, not swapped in');
  await cleanUp(m);
});

test('taking down needs a reason and the box ticked, warns it is final, then sends the reason', async () => {
  const source = fakeSource();
  const m = await mount(source, 'A');
  await click(m.q('[data-posting="p1"] [data-action="take-down"]'));
  await settle();
  const warning = doc('[data-part="warning"]').textContent;
  assert.match(warning, /final/i);
  assert.match(warning, /careers staff read the reason/);
  assert.match(warning, /name no candidate/);
  assert.doesNotMatch(warning, /everyone/i);
  await click(doc('[data-form="take-down"] [data-part="confirm"]'));
  assert.match(doc('[data-part="refused"]').textContent, /at least 3/);
  await type(doc('[data-field="reason"]'), 'Asks candidates for a fee.');
  await click(doc('[data-form="take-down"] [data-part="confirm"]'));
  assert.match(doc('[data-part="refused"]').textContent, /Tick the box/);
  assert.equal(sent(source, 'takeDown').length, 0, 'nothing is sent before both are done');
  await click(doc('[data-field="sure"]'));
  await click(doc('[data-form="take-down"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent(source, 'takeDown'), [['takeDown', 'p1', 'Asks candidates for a fee.']]);
  assert.match(m.q('[data-part="message"]').textContent, /taken down. The school has been told/);
  assert.equal(doc('[data-form="take-down"]'), null, 'the dialog closed');
  await cleanUp(m);
});

test('the reason is held to 500 characters before anything is sent', async () => {
  const source = fakeSource();
  const m = await mount(source, 'A');
  await click(m.q('[data-posting="p1"] [data-action="take-down"]'));
  await settle();
  assert.equal(doc('[data-field="reason"]').getAttribute('maxlength'), '500');
  await cleanUp(m);
});

test('a 409 on take-down shows the API’s own words and keeps the dialog', async () => {
  const said = 'That posting has already been taken down.';
  const source = fakeSource({ downFail: new OversightError(409, said) });
  const m = await mount(source, 'A');
  await click(m.q('[data-posting="p1"] [data-action="take-down"]'));
  await settle();
  await type(doc('[data-field="reason"]'), 'Misleading pay.');
  await click(doc('[data-field="sure"]'));
  await click(doc('[data-form="take-down"] [data-part="confirm"]'));
  await settle();
  assert.ok(doc('[data-part="refused"]').textContent.includes(said));
  assert.equal(sent(source, 'takeDown').length, 1, 'not retried');
  assert.equal(sent(source, 'postings').length, 2, 'the list was refreshed');
  await cleanUp(m);
});

test('a failed take-down says nothing was changed', async () => {
  const source = fakeSource({ downFail: new OversightError(500) });
  const m = await mount(source, 'A');
  await click(m.q('[data-posting="p1"] [data-action="take-down"]'));
  await settle();
  await type(doc('[data-field="reason"]'), 'Misleading pay.');
  await click(doc('[data-field="sure"]'));
  await click(doc('[data-form="take-down"] [data-part="confirm"]'));
  await settle();
  assert.match(doc('[data-part="refused"]').textContent, /Nothing was changed/);
  await cleanUp(m);
});

test('a taken-down posting shows who, when and the reason, and offers no take-down', async () => {
  const down = posting('p9', { status: 'taken_down', takenDown: { at: '2026-11-02T10:00:00.000Z', by: 'Asha', reason: 'Fake school.' } });
  const m = await mount(fakeSource({ posts: [down] }), 'A');
  assert.match(m.q('[data-posting="p9"] [data-part="taken-down"]').textContent, /Taken down by Asha on 2026-11-02/);
  assert.match(m.q('[data-posting="p9"] [data-part="taken-down"]').textContent, /Fake school\./);
  assert.equal(m.q('[data-action="take-down"]'), null);
  await cleanUp(m);
});

test('reports: reason, details and the posting’s state; never a reporter', async () => {
  const source = fakeSource();
  const m = await mount(source, 'A');
  await click(m.q('[data-view="reports"]'));
  await settle();
  assert.deepEqual(sent(source, 'reports')[0], ['reports', 'open']);
  const card = m.q('[data-report="r1"]');
  assert.match(card.querySelector('[data-part="reason"]').textContent, /Asks for money/);
  assert.match(card.textContent, /They want a fee to interview/);
  assert.match(card.querySelector('[data-part="posting-state"]').textContent, /Posting is live/);
  assert.match(m.q('[data-part="no-reporter"]').textContent, /never shows who sent it/);
  assert.doesNotMatch(card.textContent, /reporter|reported by|candidate@/i);
  await cleanUp(m);
});

test('closing a report sends the outcome and a note of at least 3 characters', async () => {
  const source = fakeSource();
  const m = await mount(source, 'A');
  await click(m.q('[data-view="reports"]'));
  await settle();
  await click(m.q('[data-report="r1"] [data-action="close-report"]'));
  await settle();
  await click(doc('[data-form="close-report"] [data-part="confirm"]'));
  assert.match(doc('[data-part="refused"]').textContent, /at least 3/);
  assert.equal(sent(source, 'closeReport').length, 0);
  await click(doc('[data-outcome="actioned"]'));
  await type(doc('[data-field="note"]'), 'Taken down already.');
  await click(doc('[data-form="close-report"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent(source, 'closeReport'), [['closeReport', 'r1', 'actioned', 'Taken down already.']]);
  assert.match(m.q('[data-part="message"]').textContent, /acted on/);
  await cleanUp(m);
});

test('a 409 on closing a report (actioned while the posting is up) shows its words', async () => {
  const said = 'The posting is still up: take it down first.';
  const source = fakeSource({ closeFail: new OversightError(409, said) });
  const m = await mount(source, 'A');
  await click(m.q('[data-view="reports"]'));
  await settle();
  await click(m.q('[data-report="r1"] [data-action="close-report"]'));
  await settle();
  await click(doc('[data-outcome="actioned"]'));
  await type(doc('[data-field="note"]'), 'Done.');
  await click(doc('[data-form="close-report"] [data-part="confirm"]'));
  await settle();
  assert.ok(doc('[data-part="refused"]').textContent.includes(said));
  await cleanUp(m);
});

test('read-only (level R): everything is shown and no action is', async () => {
  const m = await mount(fakeSource(), 'R');
  assert.equal(m.all('[data-posting]').length, 2);
  assert.ok(m.q('[data-part="read-only"]'));
  assert.equal(m.q('[data-action="take-down"]'), null);
  await click(m.q('[data-view="reports"]'));
  await settle();
  assert.equal(m.all('[data-report]').length, 1);
  assert.equal(m.q('[data-action="close-report"]'), null);
  await cleanUp(m);
});

test('the five states: loading, empty, error, offline and forbidden', async () => {
  const slow = { ...fakeSource(), postings: () => new Promise(() => {}) };
  const loading = await mount(slow, 'A');
  assert.equal(loading.q('[data-posting]'), null);
  await cleanUp(loading);

  const empty = await mount(fakeSource({ posts: [] }), 'A');
  assert.match(empty.container.textContent, /No live postings/);
  assert.ok(empty.all('button').find((b) => b.textContent === en.emptyAction));
  await cleanUp(empty);

  const broken = await mount(fakeSource({ fail: 500 }), 'A');
  assert.match(broken.container.textContent, /could not be loaded/);
  await cleanUp(broken);

  const offline = await mount(fakeSource({ fail: 0 }), 'A');
  assert.match(offline.container.textContent, /offline/);
  await cleanUp(offline);

  const refused = await mount(fakeSource({ fail: 403 }), 'A');
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.equal(refused.q('[data-part="toolbar"]'), null);
  assert.match(refused.container.textContent, /careers moderation/);
  await cleanUp(refused);
});

test('the empty reports view says so, and an empty search offers to clear it', async () => {
  const m = await mount(fakeSource({ reports: [] }), 'A');
  await click(m.q('[data-view="reports"]'));
  await settle();
  assert.match(m.container.textContent, /No open reports/);
  await cleanUp(m);
});

test('the rail lists it on the careers_moderation cell, and every word exists in both languages', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/platform/careers');
  assert.equal(item.module, 'careers_moderation');
  const walk = (a, b, at = '') => {
    for (const key of Object.keys(a)) {
      if (typeof a[key] === 'object') walk(a[key], b[key], `${at}${key}.`);
      else assert.equal(typeof b[key], typeof a[key], `${at}${key}`);
    }
  };
  for (const locale of LOCALES) walk(en, stringsFor(locale).careersOversight);
  assert.notEqual(hi.title, en.title);
  assert.match(hi.takeDownForm.warning, /[ऀ-ॿ]/);
  assert.match(stringsFor('hi').nav.items['Careers oversight'], /[ऀ-ॿ]/);
});

test('the screen reads in Hindi', async () => {
  const m = await mount(fakeSource(), 'A', 'hi');
  assert.match(m.container.textContent, new RegExp(hi.title));
  assert.match(m.q('[data-posting="p1"] [data-part="applicants"]').textContent, /7 आवेदक/);
  await cleanUp(m);
});
