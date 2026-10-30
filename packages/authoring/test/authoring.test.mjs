import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../dist/index.js';

/**
 * The shared authoring rules (S4-PUB-06). The console's own tests still cover
 * these through its re-export; what is held here is what a drag adds - a
 * section dropped anywhere, a lesson dropped into another section - and the
 * failure paths of each: an index off the end, a lesson that is not there.
 */
const lesson = (id, section) => ({
  contentItemId: id,
  title: id,
  kind: 'video',
  durationSeconds: 60,
  isRequired: true,
  lockedUntilPreviousComplete: false,
  sectionTitle: section,
});
const ids = (lessons) => lessons.map((l) => `${l.sectionTitle ?? '-'}:${l.contentItemId}`).join(' ');

const course = [lesson('a1', 'A'), lesson('a2', 'A'), lesson('b1', 'B'), lesson('c1', 'C'), lesson('c2', 'C')];

test('a section dragged to the top or the bottom moves as one run', () => {
  assert.equal(ids(A.reorderSections(course, 2, 0)), 'C:c1 C:c2 A:a1 A:a2 B:b1');
  assert.equal(ids(A.reorderSections(course, 0, 2)), 'B:b1 C:c1 C:c2 A:a1 A:a2');
  assert.equal(ids(A.moveSection(course, 1, -1)), 'B:b1 A:a1 A:a2 C:c1 C:c2');
});

test('a section drag off either end, or onto itself, changes nothing', () => {
  for (const [from, to] of [[0, 3], [-1, 0], [5, 1], [1, 1]]) {
    assert.equal(ids(A.reorderSections(course, from, to)), ids(course));
  }
  assert.equal(ids(A.moveSection(course, 0, -1)), ids(course));
});

test('a lesson dropped into another section takes its title and lands at the index', () => {
  assert.equal(ids(A.moveLessonTo(course, 'c2', 'A', 0)), 'A:c2 A:a1 A:a2 B:b1 C:c1');
  assert.equal(ids(A.moveLessonTo(course, 'c2', 'A', 1)), 'A:a1 A:c2 A:a2 B:b1 C:c1');
  assert.equal(ids(A.moveLessonTo(course, 'a1', 'B', 9)), 'A:a2 B:b1 B:a1 C:c1 C:c2');
  // Within its own section: the index is among the others.
  assert.equal(ids(A.moveLessonTo(course, 'a1', 'A', 1)), 'A:a2 A:a1 B:b1 C:c1 C:c2');
  assert.equal(A.splitSection(A.moveLessonTo(course, 'b1', 'C', 1)), null);
});

test('a lesson moved into a section that does not exist yet starts it at the end', () => {
  assert.equal(ids(A.moveLessonTo(course, 'a1', 'New', 0)), 'A:a2 B:b1 C:c1 C:c2 New:a1');
  assert.equal(ids(A.moveLessonTo(course, 'a1', '  ', 0)), 'A:a2 B:b1 C:c1 C:c2 -:a1');
});

test('moving a lesson that is not in the course changes nothing', () => {
  assert.equal(ids(A.moveLessonTo(course, 'zz', 'A', 0)), ids(course));
  assert.equal(ids(A.moveLesson(course, 'zz', 1)), ids(course));
  // The edge of a section is the end of an arrow move.
  assert.equal(ids(A.moveLesson(course, 'a2', 1)), ids(course));
});

test('the last lesson out of a section takes the section with it', () => {
  const next = A.moveLessonTo(course, 'b1', 'A', 2);
  assert.deepEqual(
    A.sectionsOf(next).map((s) => s.title),
    ['A', 'C'],
  );
});

test('running time reads like a course card', () => {
  assert.equal(A.runningTime(95), '2 min');
  assert.equal(A.runningTime(3600), '1 h');
  assert.equal(A.runningTime(3725), '1 h 2 min');
  assert.equal(A.runningTime(0), null);
  assert.equal(A.runningTime(null), null);
});

test('money: rupees in Indian grouping, negatives signed, and a price that is not money refused', () => {
  assert.equal(A.rupees(5888200), '₹58,882.00');
  assert.equal(A.rupees(9900), '₹99.00');
  assert.equal(A.rupees(-2995), '-₹29.95');
  assert.deepEqual(A.parseRupees('₹1,499.5'), { ok: true, value: 149950 });
  assert.deepEqual(A.parseRupees('abc'), { ok: false, reason: 'format' });
  assert.deepEqual(A.parseRupees(''), { ok: false, reason: 'empty' });
  assert.deepEqual(A.parseRupees('0'), { ok: false, reason: 'range' });
  assert.equal(A.taxOf(49900, 1800), 8982);
});
