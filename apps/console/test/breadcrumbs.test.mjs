import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The breadcrumb trail above a screen off the rail (S4-WEB-133). Owner,
 * 2026-11-20: after opening Marks from the exam planner there was no way back
 * that said where back was.
 */
const { trailFor } = await import('../dist-test/shell/trail.js');
const { TrailView } = await import('../dist-test/shell/Breadcrumbs.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { NAV } = await import('../dist-test/shell/nav.js');

const en = stringsFor('en');

test('mark entry sits under Exams, which goes to the planner', () => {
  const trail = trailFor('/exams/marks', { exam: 'e1', paper: 'p1' });
  assert.deepEqual(trail, { parents: [{ navLabel: 'Exams', to: '/exams/planner' }], leaf: 'marks' });
  assert.deepEqual(trailFor('/exams/marks/'), trail && { ...trail }, 'a trailing slash is the same screen');
});

test('answer sheets go back to the paper they were opened from', () => {
  assert.deepEqual(trailFor('/exams/scans', { paper: 'p 1' }).parents.at(-1), { leaf: 'studio', to: '/exams/studio?paper=p%201' });
  assert.deepEqual(trailFor('/exams/scans', {}).parents.at(-1), { leaf: 'studio', to: '/exams/studio' });
});

test('every screen reached from another one has a trail', () => {
  for (const path of [
    '/exams/marks', '/exams/internal', '/exams/studio', '/exams/scans', '/settings/assessment',
    '/students/abc', '/timetable/create', '/transport/live', '/lms/courses/c1/play',
    '/platform/creators/x', '/platform/schools/x', '/platform/reviews/r1/preview',
  ]) {
    assert.ok(trailFor(path), path);
  }
});

test('a screen on the rail has no trail: the rail already says where it is', () => {
  for (const group of NAV) for (const item of group.items) assert.equal(trailFor(item.to), null, item.to);
  assert.equal(trailFor('/students'), null);
  assert.equal(trailFor('/students/abc/edit'), null, 'only the paths the trail knows');
});

test('every parent crumb names a real rail entry and links where that entry does', () => {
  const rail = new Map(NAV.flatMap((g) => g.items.map((i) => [i.label, i.to])));
  for (const path of ['/exams/marks', '/exams/scans', '/settings/assessment', '/students/a', '/timetable/create', '/transport/live', '/lms/courses/c/play', '/platform/creators/x', '/platform/schools/x', '/platform/reviews/r/preview']) {
    for (const crumb of trailFor(path).parents) {
      if (!('navLabel' in crumb)) continue;
      assert.equal(rail.get(crumb.navLabel), crumb.to, `${path}: ${crumb.navLabel}`);
    }
  }
});

test('the trail draws parents as links and this screen as the current page', () => {
  const html = renderToStaticMarkup(h(TrailView, { trail: trailFor('/exams/marks'), t: en }));
  assert.match(html, /<nav aria-label="Where you are"/);
  assert.match(html, /<a[^>]*href="\/exams\/planner"[^>]*>Exams<\/a>/);
  assert.match(html, /<span aria-current="page"[^>]*>Mark entry<\/span>/);
  assert.doesNotMatch(html, /href="[^"]*marks/, 'the current screen is not a link to itself');
});

test('the trail speaks the reader\'s language', () => {
  for (const locale of ['hi', 'ta']) {
    const t = stringsFor(locale);
    const html = renderToStaticMarkup(h(TrailView, { trail: trailFor('/exams/scans', { paper: 'p' }), t }));
    assert.ok(html.includes(t.trail.scans), locale);
    assert.ok(html.includes(t.trail.studio), locale);
    assert.notEqual(t.trail.marks, en.trail.marks, locale);
  }
});
