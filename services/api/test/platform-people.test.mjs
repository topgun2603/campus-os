import test from 'node:test';
import assert from 'node:assert/strict';

/* Find a person (S4-PLT-31): what support sees of a name, and of the number it searched for. */
const { maskName, maskTerm } = await import('../dist/platform/people.js');

test('a name: the first, and the initial of the rest', () => {
  assert.equal(maskName('Lakshmi Raghavan'), 'Lakshmi R.');
  assert.equal(maskName('  Joseph  d Souza '), 'Joseph D.');
  assert.equal(maskName('Ravi'), 'Ravi');
  assert.equal(maskName(''), '');
});

test('the term searched for, masked in the audit and on screen', () => {
  assert.equal(maskTerm('+919876500011', null), '+91 98•••••011');
  assert.equal(maskTerm(null, 'principal@greenwood.example'), 'p•••@greenwood.example');
});
