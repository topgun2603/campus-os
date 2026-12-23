import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

/**
 * The AI reading card on the student profile (S4-AI-11).
 *
 * Held here: the card is marked "Written with AI" with its as-of date and its
 * status (a draft until a teacher approves it); strengths and concerns carry
 * the figures they cite; next steps; Read again only when the server would
 * take it, and its new draft replaces the old; the five states (loading,
 * empty, offline, failed, no permission) and the calm ones (no consent,
 * consent withdrawn, add-on off, cap reached); the card in the profile's
 * ai-reading slot; Hindi; and no role names in the card's source.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/students/s-1',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AiReadingCard } = await import('../dist-test/students/profile/AiReadingCard.js');
const { ProfileError } = await import('../dist-test/students/profile/profile.source.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const en = stringsFor('en').profile.aiReading;
const noop = () => undefined;

const figure = (key, label, value, area = 'attendance') => ({ key, area, label, value });
const reading = (over = {}) => ({
  id: 'r-1',
  studentId: 's-1',
  status: 'draft',
  writtenWithAi: true,
  asOf: '2026-11-13T15:30:00.000Z',
  createdAt: '2026-11-13T16:10:00.000Z',
  mode: 'nightly',
  summary: 'Steady attendance and strong mathematics; homework is slipping.',
  strengths: [
    { point: 'Mathematics is well above the class.', figures: [figure('result_1', 'Half yearly, Mathematics', '88%; class average 71%', 'results')] },
  ],
  concerns: [
    { point: 'Two homework tasks were not handed in.', figures: [figure('homework_60d', 'Homework due in the last 60 days', '8 set, 6 handed in', 'homework')] },
  ],
  nextSteps: [{ step: 'Agree a homework routine at home.' }],
  figures: [],
  model: 'anthropic/claude-sonnet-5-5',
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  ...over,
});
const page = (over = {}) => ({
  studentId: 's-1',
  consent: 'granted',
  addon: { enabled: true, capReached: false },
  canRead: true,
  items: [reading()],
  ...over,
});

function fakeSource({ list = page(), fail = null, readNow = reading({ id: 'r-2', mode: 'on_demand', summary: 'A fresh reading.' }), hang = false } = {}) {
  const calls = { list: 0, readNow: 0 };
  return {
    calls,
    source: {
      list: async () => {
        calls.list += 1;
        if (hang) return new Promise(() => undefined);
        if (fail !== null) throw new ProfileError(fail);
        return structuredClone(list);
      },
      readNow: async () => {
        calls.readNow += 1;
        if (readNow instanceof Error) throw readNow;
        return structuredClone(readNow);
      },
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

async function mount(fake, { locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(LanguageProvider, { locale, setLocale: noop }, h(AiReadingCard, { studentId: 's-1', source: fake.source })));
  });
  await settle();
  return {
    container,
    card: () => container.querySelector('[data-part="ai-reading"]'),
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    text: () => container.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

test('a reading: marked AI, its as-of date and status, points with their figures, next steps', async () => {
  const m = await mount(fakeSource());
  assert.equal(m.card().dataset.state, 'ready');
  assert.equal(m.$('[data-part="written-with-ai"]').textContent, en.writtenWithAi);
  assert.match(m.$('[data-part="as-of"]').textContent, /From the figures as of .*2026/);
  assert.equal(m.$('[data-part="status"]').textContent, en.status.draft);
  assert.match(m.text(), new RegExp(en.draftNote.slice(0, 20)));
  assert.match(m.$('[data-part="summary"]').textContent, /Steady attendance/);
  const strength = m.$('[data-part="strengths"]');
  assert.match(strength.textContent, /Mathematics is well above/);
  assert.match(strength.querySelector('[data-figure="result_1"]').textContent, /Half yearly, Mathematics: 88%; class average 71%/);
  assert.ok(m.$('[data-part="concerns"] [data-figure="homework_60d"]'));
  assert.match(m.$('[data-part="next-steps"]').textContent, /homework routine/);
  await m.unmount();
});

test('an approved reading says so, with no draft note', async () => {
  const m = await mount(fakeSource({ list: page({ items: [reading({ status: 'approved', decidedBy: 'Ms Rao' })] }) }));
  assert.equal(m.$('[data-part="status"]').textContent, en.status.approved);
  assert.doesNotMatch(m.text(), new RegExp(en.draftNote.slice(0, 20)));
  await m.unmount();
});

test('Read again files a fresh draft that replaces the old one', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-action="read-again"]'));
  await settle();
  assert.equal(fake.calls.readNow, 1);
  assert.match(m.$('[data-part="summary"]').textContent, /A fresh reading/);
  assert.equal(m.$('[data-reading]').dataset.reading, 'r-2');
  await m.unmount();
});

test('a failed Read again says so and leaves the reading as it was', async () => {
  const m = await mount(fakeSource({ readNow: new ProfileError(502) }));
  await click(m.$('[data-action="read-again"]'));
  await settle();
  assert.equal(m.$('[data-part="read-error"]').textContent, en.readFailed);
  assert.match(m.$('[data-part="summary"]').textContent, /Steady attendance/);
  await m.unmount();
});

test('loading draws a skeleton; empty says one is written overnight', async () => {
  const loading = await mount(fakeSource({ hang: true }));
  assert.equal(loading.card().dataset.state, 'loading');
  assert.equal(loading.card().getAttribute('aria-busy'), 'true');
  await loading.unmount();

  const empty = await mount(fakeSource({ list: page({ items: [] }) }));
  assert.equal(empty.card().dataset.state, 'empty');
  assert.match(empty.text(), new RegExp(en.none.slice(0, 20)));
  assert.ok(empty.$('[data-action="read-again"]'), 'the first reading can be asked for now');
  await empty.unmount();
});

test('refused is a calm no-permission line; failed and offline offer Try again', async () => {
  const denied = await mount(fakeSource({ fail: 403 }));
  assert.equal(denied.card().dataset.state, 'denied');
  assert.match(denied.$('[data-state="no-permission"]').textContent, new RegExp(en.denied));
  assert.equal(denied.$('[data-action="read-again"]'), null);
  await denied.unmount();

  const fake = fakeSource({ fail: 500 });
  const failed = await mount(fake);
  assert.equal(failed.card().dataset.state, 'failed');
  assert.equal(failed.$('[role="alert"]').textContent, en.failed);
  await click(failed.$('[data-action="retry"]'));
  await settle();
  assert.equal(fake.calls.list, 2);
  await failed.unmount();

  online = false;
  const offline = await mount(fakeSource({ fail: 0 }));
  assert.equal(offline.card().dataset.state, 'offline');
  assert.match(offline.text(), new RegExp(en.offline));
  online = true;
  await offline.unmount();
});

test('no consent, consent withdrawn, add-on off, cap reached: calm, and no Read again', async () => {
  const cases = [
    [{ consent: 'none' }, 'noConsent'],
    [{ consent: 'withdrawn' }, 'consentWithdrawn'],
    [{ addon: { enabled: false, capReached: false } }, 'addonOff'],
    [{ addon: { enabled: true, capReached: true } }, 'capReached'],
  ];
  for (const [over, key] of cases) {
    const m = await mount(fakeSource({ list: page({ ...over, canRead: false, items: [] }) }));
    assert.equal(m.card().dataset.state, key, key);
    assert.equal(m.$(`[data-calm="${key}"]`).textContent, en[key]);
    assert.equal(m.$('[data-action="read-again"]'), null, key);
    assert.equal(m.$('[role="alert"]'), null, `${key} is not an error`);
    await m.unmount();
  }
  // A reading written before consent was withdrawn is still shown to staff, with the reason beside it.
  const m = await mount(fakeSource({ list: page({ consent: 'withdrawn', canRead: false }) }));
  assert.ok(m.$('[data-reading="r-1"]'));
  assert.ok(m.$('[data-calm="consentWithdrawn"]'));
  await m.unmount();
});

test('Hindi: the card is in Hindi, and every key has both', async () => {
  const hi = stringsFor('hi').profile.aiReading;
  const m = await mount(fakeSource(), { locale: 'hi' });
  assert.equal(m.$('[data-part="written-with-ai"]').textContent, hi.writtenWithAi);
  assert.equal(m.$('[data-part="status"]').textContent, hi.status.draft);
  assert.match(m.text(), new RegExp(hi.strengths));
  assert.match(m.text(), new RegExp(hi.readAgain));
  await m.unmount();
  const walk = (a, b, path) => {
    for (const [k, v] of Object.entries(a)) {
      assert.equal(typeof b[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, b[k], `${path}.${k}`);
    }
  };
  walk(en, hi, 'aiReading');
  // The new consent purpose and the usage kind are named in both languages too.
  for (const locale of ['en', 'hi']) {
    const t = stringsFor(locale);
    assert.ok(t.consent.purposes.ai_performance_analysis, `${locale} consent purpose`);
    assert.ok(t.claudeUsage.kinds.reading, `${locale} usage kind`);
  }
});

test('S4-WEB-157: the profile route fills the ai-reading slot only while the card is switched on, and it is off', () => {
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /AI_READING_SHOWN \? <AiReadingCard studentId=\{studentId\} source=\{aiReadingSource\} \/> : undefined/);
  assert.match(routes, /export const AI_READING_SHOWN: boolean = false;/, 'set aside until the owner brings it back');
});

test('the card carries no role names and no hand-rolled transitions', () => {
  for (const file of ['AiReadingCard.tsx', 'ai-reading.source.ts']) {
    const src = readFileSync(join(HERE, '..', 'src', 'students', 'profile', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[|'(teacher|principal|accountant|parent|admin)'/.test(src), file);
    assert.ok(!/transition-|animate-|@keyframes/.test(src), file);
  }
});
