import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Which commission rule prices a sale (S4-PAY-02): the precedence table and
 * the window boundaries, as a pure function. The API test proves the
 * checkout uses it and snapshots its choice.
 */
const { resolveCommission, inForce } = await import('../dist/payments/commission-rule.js');

const T0 = new Date('2026-11-01T00:00:00Z');
const at = (hours) => new Date(T0.getTime() + hours * 3_600_000);

let n = 0;
const rule = (over) => ({
  id: `r${++n}`,
  sellerKind: 'creator',
  scope: 'default',
  scopeRef: null,
  rateBp: 3000,
  gstRateBp: 1800,
  platformAccountRef: 'acc_platform',
  effectiveFrom: at(-1000),
  effectiveTo: null,
  promoLabel: null,
  ...over,
});

const sale = (over = {}) => ({
  sellerKind: 'creator',
  courseRef: 'entry-1',
  creatorRef: 'tenant-1',
  categoryRef: 'maths',
  at: at(0),
  ...over,
});

const creatorDefault = rule({ rateBp: 3000 });
const schoolDefault = rule({ sellerKind: 'school', rateBp: 1000 });
const category = rule({ scope: 'category', scopeRef: 'maths', rateBp: 2500 });
const creator = rule({ scope: 'creator', scopeRef: 'tenant-1', rateBp: 2000 });
const course = rule({ scope: 'course', scopeRef: 'entry-1', rateBp: 1500 });
const all = [creatorDefault, schoolDefault, category, creator, course];

test('course beats creator beats category beats default', () => {
  assert.equal(resolveCommission(all, sale()).id, course.id);
  assert.equal(resolveCommission(all, sale({ courseRef: 'entry-2' })).id, creator.id);
  assert.equal(resolveCommission(all, sale({ courseRef: 'entry-2', creatorRef: 'tenant-2' })).id, category.id);
  assert.equal(
    resolveCommission(all, sale({ courseRef: 'entry-2', creatorRef: 'tenant-2', categoryRef: 'music' })).id,
    creatorDefault.id,
  );
  assert.equal(
    resolveCommission(all, sale({ courseRef: 'entry-2', creatorRef: 'tenant-2', categoryRef: null })).id,
    creatorDefault.id,
    'a course with no category falls to the default',
  );
});

test('a school sale takes school rules only, and never a creator scope', () => {
  const schoolSale = sale({ sellerKind: 'school', courseRef: 'entry-9', creatorRef: 'tenant-1' });
  assert.equal(resolveCommission(all, schoolSale).id, schoolDefault.id);
  const schoolCategory = rule({ sellerKind: 'school', scope: 'category', scopeRef: 'maths', rateBp: 500 });
  assert.equal(resolveCommission([...all, schoolCategory], schoolSale).id, schoolCategory.id);
});

test('within a scope the latest started wins; one not yet started does not count', () => {
  const older = rule({ scope: 'category', scopeRef: 'art', rateBp: 2200, effectiveFrom: at(-48) });
  const newer = rule({ scope: 'category', scopeRef: 'art', rateBp: 1800, effectiveFrom: at(-1) });
  const future = rule({ scope: 'category', scopeRef: 'art', rateBp: 100, effectiveFrom: at(5) });
  const got = resolveCommission([creatorDefault, older, newer, future], sale({ courseRef: 'x', creatorRef: 'y', categoryRef: 'art' }));
  assert.equal(got.id, newer.id);
});

test('a promotion: from inclusive, to exclusive, and the rule under it returns after', () => {
  const promo = rule({
    scope: 'category',
    scopeRef: 'maths',
    rateBp: 1000,
    effectiveFrom: at(10),
    effectiveTo: at(12),
    promoLabel: 'Diwali',
  });
  const rules = [creatorDefault, category, promo];
  const s = (h) => sale({ courseRef: 'x', creatorRef: 'y', at: at(h) });
  assert.equal(resolveCommission(rules, s(9.99)).id, category.id, 'before it starts');
  assert.equal(resolveCommission(rules, s(10)).id, promo.id, 'from is inclusive');
  assert.equal(resolveCommission(rules, s(11.99)).id, promo.id);
  assert.equal(resolveCommission(rules, s(12)).id, category.id, 'to is exclusive: the older rule is back');
  assert.equal(inForce(promo, at(10)), true);
  assert.equal(inForce(promo, at(12)), false);
});

test('an ended override with nothing else in its scope falls through to the next scope', () => {
  const ended = rule({ scope: 'course', scopeRef: 'entry-1', rateBp: 0, effectiveFrom: at(-10), effectiveTo: at(-5) });
  assert.equal(resolveCommission([creatorDefault, creator, ended], sale()).id, creator.id);
});

test('no rule of the seller kind in force is null, never a guess', () => {
  assert.equal(resolveCommission([schoolDefault], sale()), null);
  assert.equal(resolveCommission([rule({ effectiveFrom: at(1) })], sale()), null);
  assert.equal(resolveCommission([], sale()), null);
});
