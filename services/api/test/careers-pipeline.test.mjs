import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvOf, fitOf, pipeline } from '../dist/careers/careers-pipeline.js';

/** The pure half of S4-API-60: fit, filters and facets need no database. */
const POSTING = { subject: 'Physics', experienceMin: 3, experienceMax: 6, salaryMax: 60000, requiredTraining: ['bed'], city: 'Pune', board: 'cbse' };

let n = 0;
const who = (over = {}) => ({
  status: 'submitted',
  submittedAt: new Date(Date.UTC(2026, 10, 1, 0, 0, (n += 1))).toISOString(),
  fullName: `Person ${n}`,
  headline: '',
  city: 'Pune',
  experienceYears: 4,
  subjects: ['Physics'],
  boards: ['cbse'],
  expectedMonthly: 50000,
  noticeDays: 30,
  preferredCities: [],
  willingToRelocate: false,
  currentSchool: null,
  currentTitle: null,
  highestEducation: 'master',
  trainingKinds: ['bed'],
  ...over,
});

test('a full match scores a hundred, and each miss costs its weight', () => {
  assert.deepEqual(fitOf(who(), POSTING), { score: 100, met: ['training', 'experience', 'subject', 'pay', 'city', 'board'], missed: [] });
  assert.equal(fitOf(who({ trainingKinds: [] }), POSTING).score, 70);
  assert.equal(fitOf(who({ experienceYears: 7 }), POSTING).score, 75);
  assert.equal(fitOf(who({ experienceYears: 2 }), POSTING).score, 75);
  assert.equal(fitOf(who({ subjects: ['Maths'] }), POSTING).score, 85);
  assert.equal(fitOf(who({ expectedMonthly: 60001 }), POSTING).score, 85);
  assert.equal(fitOf(who({ boards: ['icse'] }), POSTING).score, 95);
  assert.equal(fitOf(who({ expectedMonthly: null }), POSTING).score, 100, 'pay not stated is not a miss');
  const empty = fitOf(who({ trainingKinds: [], experienceYears: 0, subjects: [], boards: [], city: '', expectedMonthly: 99999 }), POSTING);
  assert.equal(empty.score, 0);
  assert.deepEqual(empty.missed, ['training', 'experience', 'subject', 'pay', 'city', 'board']);
});

test('the training needs every kind asked, and a criterion the posting does not set is met', () => {
  const two = { ...POSTING, requiredTraining: ['bed', 'ctet_2'] };
  assert.ok(fitOf(who({ trainingKinds: ['bed'] }), two).missed.includes('training'));
  assert.ok(fitOf(who({ trainingKinds: ['ctet_2', 'bed', 'net'] }), two).met.includes('training'));
  const loose = fitOf(who({ trainingKinds: [], subjects: [], boards: [] }), { ...POSTING, requiredTraining: [], subject: null, city: '', board: '' });
  assert.ok(['training', 'subject', 'city', 'board'].every((k) => loose.met.includes(k)));
  assert.ok(fitOf(who({ experienceYears: 40 }), { ...POSTING, experienceMax: null }).met.includes('experience'), 'no ceiling');
});

test('the city is the applicant’s, a preferred one, or a willingness to move', () => {
  assert.ok(fitOf(who({ city: 'pune' }), POSTING).met.includes('city'), 'case does not matter');
  assert.ok(fitOf(who({ city: 'Delhi', preferredCities: ['PUNE'] }), POSTING).met.includes('city'));
  assert.ok(fitOf(who({ city: 'Delhi', willingToRelocate: true }), POSTING).met.includes('city'));
  assert.ok(fitOf(who({ city: 'Delhi' }), POSTING).missed.includes('city'));
});

test('education compares by rank, and other or none never meets', () => {
  const all = [
    who({ highestEducation: 'bachelor' }),
    who({ highestEducation: 'master' }),
    who({ highestEducation: 'phd' }),
    who({ highestEducation: 'diploma' }),
    who({ highestEducation: 'other' }),
    who({ highestEducation: null }),
  ];
  const got = (education) => pipeline(all, POSTING, { education }).items.map((a) => a.highestEducation).sort();
  assert.deepEqual(got('bachelor'), ['bachelor', 'master', 'phd']);
  assert.deepEqual(got('master'), ['master', 'phd']);
  assert.deepEqual(got('phd'), ['phd']);
  const facets = pipeline(all, POSTING, { education: 'phd' }).facets.education;
  assert.deepEqual(facets.map((f) => f.count), [3, 2, 1, 1], 'counted without the education filter');
});

test('a facet ignores its own filter and obeys the others', () => {
  const all = [
    who({ trainingKinds: ['bed'], currentSchool: 'X' }),
    who({ trainingKinds: ['bed', 'net'] }),
    who({ trainingKinds: ['net'], currentSchool: 'Y', willingToRelocate: true }),
  ];
  const r = pipeline(all, POSTING, { training: ['bed'], employed: true });
  assert.equal(r.total, 3);
  assert.equal(r.matching, 1);
  assert.deepEqual(r.facets.training, [{ value: 'bed', count: 1 }, { value: 'net', count: 1 }], 'employed applies, training does not');
  assert.equal(r.facets.employed, 1, 'training applies, employed does not');
  assert.equal(r.facets.relocate, 0);
  assert.deepEqual(r.facets.status, [{ value: 'submitted', count: 1 }]);
});

test('q wants every word, in the name, headline, school or title', () => {
  const all = [who({ fullName: 'Asha Verma', currentTitle: 'HOD Physics' }), who({ fullName: 'Bala', headline: 'Physics teacher', currentSchool: 'Greenwood High' })];
  const names = (q) => pipeline(all, POSTING, { q }).items.map((a) => a.fullName);
  assert.deepEqual(names('asha hod'), ['Asha Verma']);
  assert.equal(names('physics').length, 2);
  assert.deepEqual(names('greenwood bala'), ['Bala']);
  assert.deepEqual(names('asha greenwood'), []);
});

test('the sorts break ties by newest, and an unstated pay goes last', () => {
  const a = who({ experienceYears: 4, expectedMonthly: 50000 });
  const b = who({ experienceYears: 4, expectedMonthly: null });
  const c = who({ experienceYears: 9, expectedMonthly: 40000, trainingKinds: [] });
  const order = (sort) => pipeline([a, b, c], POSTING, {}, sort).items.map((x) => x.fullName);
  assert.deepEqual(order('newest'), [c.fullName, b.fullName, a.fullName]);
  assert.deepEqual(order('experience'), [c.fullName, b.fullName, a.fullName]);
  assert.deepEqual(order('expected'), [c.fullName, a.fullName, b.fullName]);
  assert.deepEqual(order('fit'), [b.fullName, a.fullName, c.fullName]);
});

test('a cell that a spreadsheet would run is made text, and quoting follows RFC 4180', () => {
  for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx']) assert.ok(csvCell(bad).replace(/^"/, '').startsWith("'"), JSON.stringify(bad));
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(12), '12');
  assert.equal(csvCell(false), 'false');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell('x=y'), 'x=y', 'only a leading character matters');
  assert.equal(csvOf(['A', 'B'], [[1, 'x,y']]), '\uFEFFA,B\r\n1,"x,y"\r\n');
});
